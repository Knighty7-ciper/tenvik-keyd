import assert from "node:assert/strict";
import { createServer, type AddressInfo, type Socket } from "node:net";
import test from "node:test";

import {
  decodeLength,
  encodeSentence,
  RouterOsClient,
  usesTls,
} from "./routeros";

function withEnv(values: Record<string, string | undefined>, run: () => Promise<void>) {
  const previous = new Map<string, string | undefined>();
  for (const [key, value] of Object.entries(values)) {
    previous.set(key, process.env[key]);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  return run().finally(() => {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

test("RouterOS TLS is selected for API-SSL port 8729", () => {
  assert.equal(usesTls({ port: 8729 }), true);
  assert.equal(usesTls({ port: 8728 }), false);
  assert.equal(usesTls({ port: 8728, tls: true }), true);
});

test("RouterOS refuses TLS when no trusted CA is configured", async () => {
  await withEnv({
    ROUTEROS_API_PORT: "8729",
    ROUTEROS_API_TLS: "true",
    ROUTEROS_API_CA: undefined,
    ROUTEROS_API_ALLOW_PLAINTEXT: undefined,
  }, async () => {
    const client = new RouterOsClient({
      host: "192.0.2.1",
      username: "test",
      password: "not-a-real-password",
    });
    await assert.rejects(
      client.login(),
      /ROUTEROS_API_CA is not configured/,
    );
  });
});

test("RouterOS login with a freshly reset account sends admin and a blank password", async () => {
  const loginSentences: string[][] = [];
  const server = createServer((socket: Socket) => {
    let buffer: Buffer = Buffer.alloc(0);
    socket.on("data", (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      const parsed = takeSentences(buffer);
      buffer = parsed.rest;
      for (const words of parsed.sentences) {
        loginSentences.push(words);
        socket.write(encodeSentence(["!done"]));
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;

  try {
    await withEnv(
      {
        ROUTEROS_API_ALLOW_PLAINTEXT: "true",
        ROUTEROS_API_TLS: "false",
        ROUTEROS_API_PORT: undefined,
        ROUTEROS_API_CA: undefined,
      },
      async () => {
        const client = new RouterOsClient({
          host: "127.0.0.1",
          port,
          username: "admin",
          password: "",
        });
        try {
          await client.login();
        } finally {
          client.close();
        }
      },
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  assert.equal(loginSentences.length, 1);
  assert.deepEqual(loginSentences[0], ["/login", "=name=admin", "=password="]);
});

test("RouterOS refuses plaintext API unless explicitly opted in", async () => {
  await withEnv({
    ROUTEROS_API_PORT: "8728",
    ROUTEROS_API_TLS: "false",
    ROUTEROS_API_CA: undefined,
    ROUTEROS_API_ALLOW_PLAINTEXT: undefined,
  }, async () => {
    const client = new RouterOsClient({
      host: "192.0.2.1",
      username: "test",
      password: "not-a-real-password",
    });
    await assert.rejects(
      client.login(),
      /Plaintext RouterOS API is disabled/,
    );
  });
});

/** Split complete client sentences out of a buffer, leaving any partial tail. */
function takeSentences(buffer: Buffer): { sentences: string[][]; rest: Buffer } {
  const sentences: string[][] = [];
  let offset = 0;
  let words: string[] = [];
  while (offset < buffer.length) {
    const first = buffer[offset]!;
    const size =
      (first & 0x80) === 0
        ? 1
        : (first & 0xc0) === 0x80
          ? 2
          : (first & 0xe0) === 0xc0
            ? 3
            : (first & 0xf0) === 0xe0
              ? 4
              : 5;
    if (buffer.length < offset + size) break;
    const { len } = decodeLength(buffer, offset);
    if (buffer.length < offset + size + len) break;
    const word = buffer
      .subarray(offset + size, offset + size + len)
      .toString("utf8");
    offset += size + len;
    if (len === 0) {
      if (words.length > 0) sentences.push(words);
      words = [];
    } else {
      words.push(word);
    }
  }
  return { sentences, rest: buffer.subarray(offset) };
}

test("a !trap reply is drained to its !done so later commands stay in sync", async () => {
  // RouterOS 6.47.9 answers an unknown menu path (`/radius/incoming/print`)
  // with two !trap sentences and then a !done. Throwing on the first !trap
  // used to leave the rest in the socket, so the next read returned zero
  // rows and the read after that was misreported.
  const server = createServer((socket: Socket) => {
    let buffer: Buffer = Buffer.alloc(0);
    socket.on("data", (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      const parsed = takeSentences(buffer);
      buffer = parsed.rest;
      for (const words of parsed.sentences) {
        const command = words[0] ?? "";
        const replies: string[][] = [];
        if (command === "/radius/incoming/print") {
          replies.push(["!trap", "=message=no such command prefix"]);
          replies.push(["!trap", "=message=no such command or directory"]);
          replies.push(["!done"]);
        } else if (command === "/radius/print") {
          replies.push([
            "!re",
            ".id=*1",
            "=disabled=no",
            "=address=10.0.0.2",
            "=service=ppp,hotspot",
          ]);
          replies.push(["!done"]);
        } else if (command === "/ppp/secret/add") {
          replies.push(["!done", "=ret=*A"]);
        } else {
          replies.push(["!done"]);
        }
        socket.write(Buffer.concat(replies.map((r) => encodeSentence(r))));
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;

  try {
    await withEnv(
      {
        ROUTEROS_API_ALLOW_PLAINTEXT: "true",
        ROUTEROS_API_TLS: "false",
        ROUTEROS_API_PORT: undefined,
        ROUTEROS_API_CA: undefined,
      },
      async () => {
        const client = new RouterOsClient({
          host: "127.0.0.1",
          port,
          username: "admin",
          password: "probe",
        });
        try {
          await client.login();

          await assert.rejects(
            client.command(["/radius/incoming/print"]),
            /no such command prefix/,
          );

          const radius = await client.command(["/radius/print"]);
          assert.equal(radius.length, 1);
          assert.equal(radius[0]?.["address"], "10.0.0.2");

          const secret = await client.addPppSecret({
            name: "tenvik-probe",
            password: "probe-secret",
          });
          assert.equal(secret[".id"], "*A");
        } finally {
          client.close();
        }
      },
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
