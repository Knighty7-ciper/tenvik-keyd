/**
 * Client for the LAN-side Go router gateway.
 *
 * The hosted Next.js runtime cannot open a socket to a private MikroTik
 * address. When TENVIK_ROUTER_GATEWAY_URL and its bearer token are set, the
 * platform calls the Go gateway instead. The gateway runs on the operator's
 * network and is published only through a VPN or private tunnel.
 */

export interface RouterGatewayConfig {
  url: string;
  token: string;
  timeoutMs: number;
}

export interface GatewayDiscoveredRouter {
  host: string;
  macAddress?: string | null;
  port: number;
  model: string | null;
  version: string | null;
  identity: string | null;
  fingerprint: "routeros-api" | "mikrotik-web" | "mndp";
  openPorts: number[];
}

export interface GatewayDiscoveryResult {
  range: string;
  hostsChecked: number;
  openHosts: number;
  reachableHosts: string[];
  routers: GatewayDiscoveredRouter[];
  durationMs: number;
}

export interface GatewaySystemData {
  resource: Record<string, string | undefined>;
  identity: string;
}

export interface GatewayHotspotLiveData {
  interfaces: Array<{ name: string; type: string; running: boolean }>;
  servers: Array<{ name: string | null; interface: string | null; profile: string | null }>;
  profiles: string[];
  pools: string[];
  activeSessions: number;
}

export interface GatewayLiveData {
  resource: Record<string, string | undefined> | null;
  identityName: string;
  leases: Array<Record<string, string | undefined>>;
  pppSessions: Array<Record<string, string | undefined>>;
  hotspotUsers: Array<Record<string, string | undefined>>;
  rxBytes: string;
  txBytes: string;
}

export interface GatewayDiscoveryTables {
  neighbors: Array<Record<string, string | undefined>>;
  leases: Array<Record<string, string | undefined>>;
  arp: Array<Record<string, string | undefined>>;
  addresses: Array<Record<string, string | undefined>>;
  interfaces: Array<Record<string, string | undefined>>;
}

function parseTimeout(): number {
  const parsed = Number.parseInt(process.env.TENVIK_ROUTER_GATEWAY_TIMEOUT_MS ?? "", 10);
  return Number.isFinite(parsed) && parsed >= 1000 ? parsed : 30_000;
}

export function routerGatewayConfig(): RouterGatewayConfig | null {
  const url = process.env.TENVIK_ROUTER_GATEWAY_URL?.trim();
  const token = process.env.TENVIK_ROUTER_GATEWAY_TOKEN?.trim();
  if (!url || !token) return null;
  return { url: url.replace(/\/+$/, ""), token, timeoutMs: parseTimeout() };
}

export function routerGatewayConfigured(): boolean {
  return routerGatewayConfig() !== null;
}

async function postGateway<T>(
  path: string,
  payload: unknown,
  timeoutMs?: number,
): Promise<T> {
  const config = routerGatewayConfig();
  if (!config) {
    throw new Error("The local router gateway is not configured.");
  }

  let response: Response;
  try {
    response = await fetch(`${config.url}${path}`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${config.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(payload),
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs ?? config.timeoutMs),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`The local router gateway could not be reached: ${message}`);
  }

  const text = await response.text().catch(() => "");
  let body: Record<string, unknown> = {};
  try {
    body = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    body = {};
  }

  if (!response.ok) {
    const message =
      (typeof body.message === "string" && body.message) ||
      (typeof body.error === "string" && body.error) ||
      `The local router gateway returned HTTP ${response.status}.`;
    throw new Error(message);
  }
  return body as T;
}

export async function gatewayDiscover(range: string): Promise<GatewayDiscoveryResult> {
  const body = await postGateway<GatewayDiscoveryResult>("/v1/discover", { range });
  if (!Array.isArray(body.routers)) {
    throw new Error("The local router gateway returned an invalid discovery result.");
  }
  return body;
}

export async function gatewayRouterRead<T>(args: {
  host: string;
  port: number;
  username: string;
  password: string;
  operation: "system" | "hotspot_live" | "live" | "discovery_tables";
}): Promise<T> {
  const body = await postGateway<{ ok?: boolean; data?: T }>("/v1/router/read", args);
  if (!body.ok || body.data === undefined) {
    throw new Error("The local router gateway returned an invalid router result.");
  }
  return body.data;
}
