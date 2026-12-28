import assert from "node:assert/strict";
import { createServer, type AddressInfo, type Socket } from "node:net";
import test from "node:test";

import { encryptSecret, secretContext } from "../crypto";
import { readRouterPassword } from "./router-credentials";
import {
  decodeLength,
  encodeSentence,
  RouterOsClient,
} from "./routeros";

if (!process.env.APP_ENCRYPTION_KEY?.trim()) {
  process.env.APP_ENCRYPTION_KEY = "a".repeat(64);
}

function withEnv(
  values: Record<string, string | undefined>,
  run: () => Promise<void>,
) {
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

test("an encrypted blank password logs in to a local fake RouterOS and reads it", async () => {
  const tenantId = "tenant-blank-router-test";
  const storedPassword = encryptSecret("", {
    context: secretContext(tenantId, "router_password"),
  });
  const password = readRouterPassword(tenantId, storedPassword, "admin");
  assert.equal(password, "");

  const loginSentences: string[][] = [];
  const server = createServer((socket: Socket) => {
    let buffer: Buffer = Buffer.alloc(0);
    socket.on("data", (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      const parsed = takeSentences(buffer);
      buffer = parsed.rest;
      for (const words of parsed.sentences) {
        const command = words[0] ?? "";
        const replies: string[][] = [];
        if (command === "/login") {
          loginSentences.push(words);
          replies.push(["!done"]);
        } else if (command === "/system/resource/print") {
          replies.push([
            "!re",
            "=version=7.16.1",
            "=board-name=RB941-2nD",
            "=uptime=1d2h3m4s",
          ]);
          replies.push(["!done"]);
        } else if (command === "/system/identity/print") {
          replies.push(["!re", "=name=test-router"]);
          replies.push(["!done"]);
        } else {
          replies.push(["!done"]);
        }
        socket.write(Buffer.concat(replies.map((reply) => encodeSentence(reply))));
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
        assert.ok(password !== null);
        const client = new RouterOsClient({
          host: "127.0.0.1",
          port,
          username: "admin",
          password,
        });
        try {
          await client.login();
          const resource = await client.systemResource();
          const identity = await client.systemIdentity();
          assert.equal(resource["board-name"], "RB941-2nD");
          assert.equal(resource["version"], "7.16.1");
          assert.equal(identity, "test-router");
        } finally {
          client.close();
        }
      },
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  assert.deepEqual(loginSentences, [
    ["/login", "=name=admin", "=password="],
  ]);
});
