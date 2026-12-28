import assert from "node:assert/strict";
import test from "node:test";

import { encryptSecret, secretContext } from "../crypto";
import { readRouterPassword } from "./router-credentials";

if (!process.env.APP_ENCRYPTION_KEY?.trim()) {
  process.env.APP_ENCRYPTION_KEY = "a".repeat(64);
}

function withEnv(
  values: Record<string, string | undefined>,
  run: () => void,
) {
  const previous = new Map<string, string | undefined>();
  for (const [key, value] of Object.entries(values)) {
    previous.set(key, process.env[key]);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    run();
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test("a stored blank router password is a valid credential, not a missing one", () => {
  const tenantId = "tenant-blank-password";
  const stored = encryptSecret("", {
    context: secretContext(tenantId, "router_password"),
  });

  assert.equal(readRouterPassword(tenantId, stored, "admin"), "");
});

test("a missing router password does not borrow the deployment password", () => {
  withEnv({ ROUTEROS_PASSWORD: "deployment-secret" }, () => {
    assert.equal(readRouterPassword("tenant-a", null, "admin"), null);
  });
});

test("the deployment password is used only when the router stores neither field", () => {
  withEnv({ ROUTEROS_PASSWORD: "deployment-secret" }, () => {
    assert.equal(
      readRouterPassword("tenant-a", null, null),
      "deployment-secret",
    );
  });
});
