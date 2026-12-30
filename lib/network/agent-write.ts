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
