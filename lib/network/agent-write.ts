/**
 * Allowlisted account writes through the site LAN agent.
 *
 * The hosted platform cannot open a socket to a private LAN router. Writes
 * are queued as an AgentJob for the online SiteCollector at the router's
 * site. The agent claims the job over outbound HTTPS, runs one fixed RouterOS
 * operation on the LAN, and reports the result back. A router whose site has
 * no online agent is refused rather than written to directly from the cloud.
 */

import { encryptSecret, secretContext } from "@/lib/crypto";
import { withTenant } from "@/lib/db";
import {
  ROUTER_OPERATION_MIN_VERSION,
  gatewaySupportsRouterOperations,
  gatewayVersionText,
} from "@/lib/network/gateway-version";

export type AgentWriteAction =
  | "account_apply"
  | "account_disable"
  | "account_remove";

export interface AgentAccountSpec {
  username: string;
  kind: "pppoe" | "hotspot";
  profile: string;
  password?: string | null;
  rateLimit?: string | null;
  enabled?: boolean;
  limitUptimeSeconds?: number;
  limitBytesTotal?: string | null;
}

export interface AgentProfileSpec {
  name: string;
  downloadKbps: number;
  uploadKbps: number;
  sessionTimeoutMinutes: number;
  sharedUsers?: number;
  hotspot?: boolean;
  pppoe?: boolean;
}

export interface AgentRouterWriteInput {
  tenantId: string;
  routerId: string;
  action: AgentWriteAction;
  account: AgentAccountSpec;
  profile?: AgentProfileSpec;
  subscriptionId?: string | null;
  /** How long to wait for the agent to claim and finish the job. */
  waitMs?: number;
}

export interface AgentRouterWriteResult {
  ok: boolean;
  detail: string;
  routerName: string;
  /** Whether the job was accepted by the agent, not just queued. */
  executed: boolean;
}

export type AgentRouterOperation =
  | "hotspot_live"
  | "hotspot_setup"
  | "hotspot_portal"
  | "radius_wire"
  | "radius_verify"
  | "access_account_manage"
  | "dhcp_sync"
  | "simple_queue_manage"
  | "walled_garden_sync"
  | "profile_apply"
  | "hotspot_device_disconnect"
  | "disconnect_user"
  | "local_fup_sync";

export interface AgentOperationChange {
  step: string;
  action: string;
  detail?: string;
}

export interface AgentOperationCheck {
  step: string;
  ok: boolean;
  detail: string;
}

export interface AgentOperationResult {
  ok: boolean;
  operation?: string;
  changes?: AgentOperationChange[];
  checks?: AgentOperationCheck[];
  readBack?: unknown;
  data?: unknown;
  payload?: unknown;
  error?: string;
  detail?: string;
}

export interface AgentRouterOperationResult {
  ok: boolean;
  detail: string;
  routerName: string;
  executed: boolean;
  result: AgentOperationResult;
}

const ONLINE_WINDOW_MS = 120_000;
const DEFAULT_WAIT_MS = 30_000;
const POLL_MS = 300;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Queue one fixed router write and wait for the site agent to finish it.
 *
 * The job is bound to the router's site. If there is no fresh online
 * collector for that site, no job is queued and the caller gets a failure
 * that names the missing agent.
 */
export async function runAgentRouterWrite(
  input: AgentRouterWriteInput,
): Promise<AgentRouterWriteResult> {
  return runAgentRouterWriteInternal(input);
}

async function runAgentRouterWriteInternal(
  input: AgentRouterWriteInput,
): Promise<AgentRouterWriteResult> {
  const router = await withTenant(input.tenantId, (tx) =>
    tx.nasDevice.findFirst({
      where: { id: input.routerId, tenantId: input.tenantId },
      select: {
        id: true,
        name: true,
        siteId: true,
        isActive: true,
      },
    }),
  );

  if (!router) {
    return {
      ok: false,
      detail: "That router is not registered for this operator.",
      routerName: input.routerId,
      executed: false,
    };
  }
  if (!router.isActive) {
    return {
      ok: false,
      detail: `Router ${router.name} is inactive. Activate it before changing accounts.`,
      routerName: router.name,
      executed: false,
    };
  }
  if (!router.siteId) {
    return {
      ok: false,
      detail: `Router ${router.name} is not assigned to a site. Assign it to a site with a LAN agent before changing accounts.`,
      routerName: router.name,
      executed: false,
    };
  }

  const freshAfter = new Date(Date.now() - ONLINE_WINDOW_MS);
  const collector = await withTenant(input.tenantId, (tx) =>
    tx.siteCollector.findFirst({
      where: {
        tenantId: input.tenantId,
        siteId: router.siteId!,
        status: "online",
        lastSeenAt: { gte: freshAfter },
      },
      orderBy: { lastSeenAt: "desc" },
      select: { id: true, name: true },
    }),
  );

  if (!collector) {
    return {
      ok: false,
      detail: `No online LAN agent is reporting for router ${router.name}'s site. Start or reconnect the site agent before adding or changing clients. Direct cloud writes are disabled.`,
      routerName: router.name,
      executed: false,
    };
  }

  const passwordEnc =
    typeof input.account.password === "string" && input.account.password.length > 0
      ? encryptSecret(input.account.password, {
          context: secretContext(input.tenantId, "agent_account_password"),
        })
      : null;

  const request = {
    account: {
      username: input.account.username,
      kind: input.account.kind,
      profile: input.account.profile,
      rateLimit: input.account.rateLimit ?? null,
      enabled: input.account.enabled,
      limitUptimeSeconds: input.account.limitUptimeSeconds,
      limitBytesTotal: input.account.limitBytesTotal ?? null,
    },
    passwordEnc,
    profile: input.profile ?? null,
  };

  const job = await withTenant(input.tenantId, (tx) =>
    tx.agentJob.create({
      data: {
        tenantId: input.tenantId,
        siteId: router.siteId!,
        routerId: router.id,
        subscriptionId: input.subscriptionId ?? null,
        kind: input.action,
        request: request as object,
      },
      select: { id: true },
    }),
  );

  const deadline = Date.now() + (input.waitMs ?? DEFAULT_WAIT_MS);
  while (Date.now() < deadline) {
    const row = await withTenant(input.tenantId, (tx) =>
      tx.agentJob.findFirst({
        where: { id: job.id, tenantId: input.tenantId },
        select: { status: true, result: true, error: true },
      }),
    );
    if (!row) break;
    if (row.status === "succeeded") {
      const result = (row.result ?? {}) as { detail?: unknown };
      return {
        ok: true,
        detail:
          typeof result.detail === "string" && result.detail.length > 0
            ? result.detail
            : `The account change was applied and verified on ${router.name}.`,
        routerName: router.name,
        executed: true,
      };
    }
    if (row.status === "failed") {
      return {
        ok: false,
        detail:
          row.error ??
          `The LAN agent could not apply the account change on ${router.name}.`,
        routerName: router.name,
        executed: true,
      };
    }
    await sleep(POLL_MS);
  }

  await withTenant(input.tenantId, (tx) =>
    tx.agentJob.updateMany({
      where: {
        id: job.id,
        tenantId: input.tenantId,
        status: { in: ["pending", "running"] },
      },
      data: {
        status: "failed",
        error: `The LAN agent (${collector.name}) did not finish the account change in time.`,
        finishedAt: new Date(),
      },
    }),
  );

  return {
    ok: false,
    detail: `The LAN agent (${collector.name}) did not finish the account change on ${router.name} in time.`,
    routerName: router.name,
    executed: false,
  };
}

/**
 * Queue one allowlisted router operation on the online site agent and wait
 * for its verified result. RADIUS secrets are encrypted before storage and
 * decrypted only when the agent polls for the job.
 */
export async function runAgentRouterOperation(input: {
  tenantId: string;
  routerId: string;
  operation: AgentRouterOperation;
  options?: Record<string, unknown>;
  waitMs?: number;
}): Promise<AgentRouterOperationResult> {
  const empty: AgentOperationResult = { ok: false, changes: [], checks: [] };
  const router = await withTenant(input.tenantId, (tx) =>
    tx.nasDevice.findFirst({
      where: { id: input.routerId, tenantId: input.tenantId },
      select: { id: true, name: true, siteId: true, isActive: true },
    }),
  );
  if (!router) {
    return { ok: false, detail: "That router is not registered for this operator.", routerName: input.routerId, executed: false, result: empty };
  }
  if (!router.isActive) {
    return { ok: false, detail: `Router ${router.name} is inactive. Activate it before changing network settings.`, routerName: router.name, executed: false, result: empty };
  }
  if (!router.siteId) {
    return { ok: false, detail: `Router ${router.name} is not assigned to a site. Assign it to a site with a LAN agent first.`, routerName: router.name, executed: false, result: empty };
  }
  const freshAfter = new Date(Date.now() - ONLINE_WINDOW_MS);
  const onlineCollectors = await withTenant(input.tenantId, (tx) =>
    tx.siteCollector.findMany({
      where: {
        tenantId: input.tenantId,
        siteId: router.siteId!,
        status: "online",
        lastSeenAt: { gte: freshAfter },
      },
      orderBy: { lastSeenAt: "desc" },
      select: { id: true, name: true, version: true },
    }),
  );
  if (onlineCollectors.length === 0) {
    return {
      ok: false,
      detail: `No online LAN agent is reporting for router ${router.name}'s site. Start or reconnect the site agent before changing router settings. Direct cloud writes are disabled.`,
      routerName: router.name,
      executed: false,
      result: empty,
    };
  }
  const collector = onlineCollectors.find((candidate) =>
    gatewaySupportsRouterOperations(candidate.version),
  );
  if (!collector) {
    const stale = onlineCollectors[0];
    return {
      ok: false,
      detail: `The LAN agent (${stale.name}) is on ${gatewayVersionText(stale.version)}. Router operations need gateway ${ROUTER_OPERATION_MIN_VERSION} or newer. Install the new gateway on the site LAN, then try again.`,
      routerName: router.name,
      executed: false,
      result: empty,
    };
  }

  const options = JSON.parse(JSON.stringify(input.options ?? {})) as Record<string, unknown>;
  const radius = options.radius as { secret?: unknown; secretEnc?: unknown } | undefined;
  if (radius && typeof radius.secret === "string" && radius.secret.length > 0) {
    radius.secretEnc = encryptSecret(radius.secret, {
      context: secretContext(input.tenantId, "agent_radius_secret"),
    });
    delete radius.secret;
  }

  const job = await withTenant(input.tenantId, (tx) =>
    tx.agentJob.create({
      data: {
        tenantId: input.tenantId,
        siteId: router.siteId!,
        routerId: router.id,
        kind: "router_operation",
        request: { operation: input.operation, options } as object,
      },
      select: { id: true },
    }),
  );

  const deadline = Date.now() + (input.waitMs ?? DEFAULT_WAIT_MS);
  while (Date.now() < deadline) {
    const row = await withTenant(input.tenantId, (tx) =>
      tx.agentJob.findFirst({
        where: { id: job.id, tenantId: input.tenantId },
        select: { status: true, result: true, error: true },
      }),
    );
    if (!row) break;
    if (row.status === "succeeded" || row.status === "failed") {
      const result = ((row.result ?? {}) as unknown as AgentOperationResult) ?? empty;
      const detail =
        row.status === "failed"
          ? row.error ?? result.error ?? `The LAN agent could not finish the router operation on ${router.name}.`
          : typeof result.detail === "string" && result.detail.length > 0
            ? result.detail
            : `${input.operation} completed on ${router.name}.`;
      return {
        ok: row.status === "succeeded" && result.ok !== false,
        detail,
        routerName: router.name,
        executed: true,
        result: { ...result, ok: row.status === "succeeded" && result.ok !== false, error: row.status === "failed" ? row.error ?? result.error : result.error },
      };
    }
    await sleep(POLL_MS);
  }

  await withTenant(input.tenantId, (tx) =>
    tx.agentJob.updateMany({
      where: { id: job.id, tenantId: input.tenantId, status: { in: ["pending", "running"] } },
      data: {
        status: "failed",
        error: `The LAN agent (${collector.name}) did not finish the router operation in time.`,
        finishedAt: new Date(),
      },
    }),
  );
  return {
    ok: false,
    detail: `The LAN agent (${collector.name}) did not finish the router operation on ${router.name} in time.`,
    routerName: router.name,
    executed: false,
    result: empty,
  };
}
