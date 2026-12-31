import assert from "node:assert/strict";
import test from "node:test";

import {
  gatewaySupportsRouterOperations,
  parseGatewayVersion,
} from "./gateway-version";

test("gateway version parses the gateway prefix and patch level", () => {
  assert.deepEqual(parseGatewayVersion("tenvik-router-gateway/1.1"), {
    major: 1,
    minor: 1,
    patch: 0,
  });
  assert.deepEqual(parseGatewayVersion("tenvik-router-gateway/1.2.3"), {
    major: 1,
    minor: 2,
    patch: 3,
  });
  assert.equal(parseGatewayVersion("1.1.0"), null);
  assert.equal(parseGatewayVersion("tenvik-router-gateway/bad"), null);
  assert.equal(parseGatewayVersion(null), null);
});

test("router operations require gateway 1.1 or newer", () => {
  assert.equal(gatewaySupportsRouterOperations("tenvik-router-gateway/1.0"), false);
  assert.equal(gatewaySupportsRouterOperations("1.0.0"), false);
  assert.equal(gatewaySupportsRouterOperations(null), false);
  assert.equal(gatewaySupportsRouterOperations("tenvik-router-gateway/1.1"), true);
  assert.equal(gatewaySupportsRouterOperations("tenvik-router-gateway/1.1.4"), true);
  assert.equal(gatewaySupportsRouterOperations("tenvik-router-gateway/2.0"), true);
});
