/**
 * Pushing the IP plan onto a router.
 *
 * The console's IP plan becomes the router's actual configuration. The
 * operator sees what would change before anything changes, and then
 * applies it.
 */

import { json } from "@/lib/http";
import { apiPermission, apiStaff } from "@/lib/auth";
import { withTenant } from "@/lib/db";
import { readRouterPassword } from "@/lib/network/router-credentials";
import { limit, BUDGETS } from "@/lib/rate-limit";
import { RouterOsClient } from "@/lib/network/routeros";
import { directRouterAccessFailure } from "@/lib/network/router-target";
import { runAgentRouterOperation } from "@/lib/network/agent-write";
import {
  cidrToRange,
  cidrsOverlap,
  dnsServersFor,
  interfaceFor,
  managedComment,
  poolCapacity,
  type DhcpApplyResult,
  type PoolPlan,
} from "@/lib/network/dhcp";
import { audit, auditContext } from "@/lib/audit";

export const dynamic = "force-dynamic";

/**
 * The pools for the tenant, checked for overlaps.
 *
 * Two pools that overlap can hand the same address out twice, and the
 * router does not care — it serves whichever answers first. So the check
 * happens on the platform's side, where the mistake is visible.
 */
async function poolsFor(tenantId: string): Promise<{
  pools: PoolPlan[];
  conflicts: Array<{ a: string; b: string }>;
}> {
  const rows = await withTenant(tenantId, (tx) =>
    tx.ipPool.findMany({
      where: { tenantId, isActive: true },
      orderBy: { name: "asc" },
    }),
  );

  const pools: PoolPlan[] = rows.map((row) => ({
    name: row.name,
    cidr: row.cidr,
    gateway: row.gateway,
    dns: row.dns,
    purpose: row.purpose,
    interfaceName: null,
  }));

  const conflicts: Array<{ a: string; b: string }> = [];
  for (let i = 0; i < pools.length; i++) {
    for (let j = i + 1; j < pools.length; j++) {
      const a = pools[i]!;
      const b = pools[j]!;
      if (cidrsOverlap(a.cidr, b.cidr)) {
        conflicts.push({ a: a.name, b: b.name });
      }
    }
  }

  return { pools, conflicts };
}

/**
 * Read the plan, and what the router currently has.
 */
export async function GET(request: Request) {
  const session = await apiStaff();
  if (!session) {
    return json({ error: "unauthorised" }, { status: 401 });
  }

  const limited = await limit(request, BUDGETS.general, {
    tenantId: session.tenantId,
  });
  if (limited) return limited;

  const url = new URL(request.url);
  const nasDeviceId = url.searchParams.get("nasDeviceId");

  const { pools, conflicts } = await poolsFor(session.tenantId);

  const withCapacity = pools.map((pool) => ({
    ...pool,
    capacity: poolCapacity(pool.cidr),
    range: (() => {
      try {
        return cidrToRange(pool.cidr);
      } catch {
        return null;
      }
    })(),
    dnsServers: dnsServersFor(pool),
    interface: interfaceFor(pool),
  }));

  // The router's current state, when a router was named.
  let current: unknown = null;

  if (nasDeviceId) {
    const device = await withTenant(session.tenantId, (tx) =>
      tx.nasDevice.findFirst({
        where: { id: nasDeviceId, tenantId: session.tenantId },
        select: {
          id: true,
          name: true,
          nasName: true,
          apiPort: true,
          routerUsername: true,
          routerPassword: true,
        },
      }),
    );

    if (device) {
      const connectorBlock = await directRouterAccessFailure(session.tenantId, device.id);
      if (connectorBlock) {
        current = { error: connectorBlock.error, detail: connectorBlock.detail };
      } else {
        const username =
          device.routerUsername ??
          (device.routerPassword ? null : process.env.ROUTEROS_USER ?? null);
        const password = readRouterPassword(
          session.tenantId,
          device.routerPassword,
          device.routerUsername,
        );

        if (username && password !== null) {
          const client = new RouterOsClient({
            host: device.nasName,
            port: device.apiPort,
            username,
            password,
            timeoutMs: 8000,
          });
          try {
            await client.login();
            current = {
              pools: await client.listIpPools(),
              dhcpServers: await client.listDhcpServers(),
              addresses: await client.listIpAddresses(),
              dns: await client.listDnsStatic(),
            };
          } catch (err) {
            current = {
              error: err instanceof Error ? err.message : String(err),
            };
          } finally {
            client.close();
          }
        } else {
          current = { error: "No RouterOS credentials are configured" };
        }
      }
    }
  }

  return json({
    pools: withCapacity,
    conflicts,
    current,
  });
}

/**
 * Apply the plan to a router.
 *
 * The apply is a read-compare-write on every item, so running it twice
 * leaves the router in the same state as running it once.
 */
export async function POST(request: Request) {
  const session = await apiStaff();
  if (!session) {
    return json({ error: "unauthorised" }, { status: 401 });
  }

  const permitted = await apiPermission("manageNetwork");
  if (!permitted.ok) {
    return json({ error: permitted.error }, { status: permitted.status });
  }

  const limited = await limit(request, BUDGETS.general, {
    tenantId: session.tenantId,
  });
  if (limited) return limited;

  let body: { nasDeviceId?: string; apply?: boolean };
  try {
    body = await request.json();
  } catch {
    return json(
      { error: "invalid_body", message: "The body must be JSON" },
      { status: 400 },
    );
  }

  if (!body.nasDeviceId) {
    return json(
      {
        error: "invalid_request",
        message: "A nasDeviceId is required",
      },
      { status: 400 },
    );
  }

  const device = await withTenant(session.tenantId, (tx) =>
    tx.nasDevice.findFirst({
      where: { id: body.nasDeviceId, tenantId: session.tenantId },
      select: {
        id: true,
        name: true,
        nasName: true,
        apiPort: true,
        routerUsername: true,
        routerPassword: true,
      },
    }),
  );

  if (!device) {
    return json(
      { error: "not_found", message: "That router does not exist" },
      { status: 404 },
    );
  }

  const connectorBlock = await directRouterAccessFailure(session.tenantId, device.id);
  if (connectorBlock) {
    return json(
      { error: "connector_managed", message: connectorBlock.error, detail: connectorBlock.detail },
      { status: 409 },
    );
  }

  const { pools, conflicts } = await poolsFor(session.tenantId);

  // An overlapping plan is refused rather than applied. Applying it would
  // hand the same address to two customers, and the symptom of that is a
  // customer who cannot get online at all.
  if (conflicts.length > 0) {
    return json(
      {
        error: "overlapping_pools",
        message:
          "Two of the IP pools overlap, so the same address could be " +
          "handed out twice. Fix the plan before applying it.",
        conflicts,
      },
      { status: 409 },
    );
  }

  const username =
    device.routerUsername ??
    (device.routerPassword ? null : process.env.ROUTEROS_USER ?? null);

  // The stored password is DECRYPTED before it is used — see the note in
  // `readRouterPassword`.
  const password = readRouterPassword(
    session.tenantId,
    device.routerPassword,
    device.routerUsername,
  );

  if (!username || password === null) {
    return json(
      {
        error: "no_credentials",
        message:
          "No RouterOS credentials are configured for this router, so the " +
          "plan cannot be pushed to it",
      },
      { status: 409 },
    );
  }

  const outcome = await runAgentRouterOperation({
    tenantId: session.tenantId,
    routerId: device.id,
    operation: "dhcp_sync",
    options: {
      apply: body.apply !== false,
      pools: pools.map((pool) => ({
        name: pool.name,
        range: cidrToRange(pool.cidr),
        comment: managedComment("pool", pool.name),
      })),
      dns: [...new Set(pools.flatMap((pool) => dnsServersFor(pool)))],
    },
  });
  if (!outcome.ok) {
    return json(
      {
        error: "router_unreachable",
        message: outcome.detail ?? "The router could not be reached",
      },
      { status: outcome.executed ? 502 : 503 },
    );
  }
  const result: DhcpApplyResult = (outcome.result.payload as DhcpApplyResult | undefined) ?? {
    created: [],
    updated: [],
    removed: [],
    unchanged: [],
    failed: [],
  };

  await audit(
    auditContext(session, request),
    "ip_pool.updated",
    "nas_device",
    device.id,
    { after: result },
  );

  return json({
    applied: body.apply !== false,
    router: device.name,
    result,
  });
}
