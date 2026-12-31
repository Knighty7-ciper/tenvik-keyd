/**
 * LAN gateway versions.
 *
 * The gateway sends its version in X-Collector-Version on every poll.
 * Router operations (Hotspot setup, portal binding and RADIUS wiring) need
 * gateway 1.1 or newer. Older gateways must never claim those jobs because
 * they do not know the job shape and would leave it running with no result.
 */

export const GATEWAY_NAME = "tenvik-router-gateway";
export const ROUTER_OPERATION_MIN_VERSION = "1.1";

export interface GatewayVersion {
  major: number;
  minor: number;
  patch: number;
}

export function parseGatewayVersion(raw: string | null | undefined): GatewayVersion | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim();
  const prefix = `${GATEWAY_NAME}/`;
  if (!text.startsWith(prefix)) return null;
  const match = /^(\d+)\.(\d+)(?:\.(\d+))?(?:[-+].*)?$/.exec(text.slice(prefix.length));
  if (!match) return null;
  const major = Number.parseInt(match[1], 10);
  const minor = Number.parseInt(match[2], 10);
  const patch = match[3] ? Number.parseInt(match[3], 10) : 0;
  if (!Number.isSafeInteger(major) || !Number.isSafeInteger(minor) || !Number.isSafeInteger(patch)) {
    return null;
  }
  return { major, minor, patch };
}

export function gatewaySupportsRouterOperations(raw: string | null | undefined): boolean {
  const version = parseGatewayVersion(raw);
  if (!version) return false;
  const [minMajor, minMinor] = ROUTER_OPERATION_MIN_VERSION.split(".").map((part) => Number.parseInt(part, 10));
  if (version.major !== minMajor) return version.major > minMajor;
  return version.minor >= minMinor;
}

export function gatewayVersionText(raw: string | null | undefined): string {
  const text = typeof raw === "string" ? raw.trim() : "";
  return text.length > 0 ? text : "unknown version";
}
