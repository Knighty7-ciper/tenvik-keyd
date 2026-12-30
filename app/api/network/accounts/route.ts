import { NextResponse } from "next/server";
import { json } from "@/lib/http";
import { apiPermission } from "@/lib/auth";
import { withTenant } from "@/lib/db";
import { resolveRouter } from "@/lib/network/router-target";
import { profileNameFor } from "@/lib/network/mikrotik-profiles";
import { RouterOsClient, RouterOsError } from "@/lib/network/routeros";
import { runAgentRouterOperation } from "@/lib/network/agent-write";
import {
  readAccessAccounts,
  reconcileAccounts,
  type ExpectedAccount,
} from "@/lib/network/accounts";

/**
 * The access accounts on a router.
 *
 * Two things happen here and they are deliberately separate:
 *
 *   GET   reads the router and compares it against what the platform
 *         expects. It writes nothing. It is the answer to "is the router in
 *         step with the database", which is a question nobody could ask
 *         before.
 *
 *   POST  changes the router. Every write is one explicit act with one
 *         account named in it, and every one of them is reported back with
 *         what the router actually said.
 *
 * The passwords are write-only. They go to the router and are not stored,
 * not echoed, and not returned.
 */

async function expectedAccounts(
  tenantId: string,
): Promise<ExpectedAccount[]> {
  return withTenant(tenantId, (tx) =>
    tx.subscription.findMany({
      where: {
        tenantId,
        status: { in: ["active", "trial", "grace", "pending"] },
      },
      select: {
        id: true,
        radiusUsername: true,
        accessType: true,
        status: true,
        customer: { select: { fullName: true } },
        plan: { select: { name: true, slug: true, radiusGroup: true, downloadKbps: true, uploadKbps: true } },
      },
      orderBy: { createdAt: "asc" },
    }),
  ).then((rows) =>
    rows.map((row) => ({
      name: row.radiusUsername,
      kind: row.accessType === "hotspot" ? "hotspot" : "pppoe",
      subscriptionId: row.id,
      customerName: row.customer.fullName,
      planName: row.plan.name,
      profile: profileNameFor(row.plan),
      downloadKbps: row.plan.downloadKbps,
      uploadKbps: row.plan.uploadKbps,
      status: row.status,
    })),
  );
}

export async function GET(req: Request) {
  const auth = await apiPermission("manageNetwork");
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const url = new URL(req.url);
  const nasDeviceId = url.searchParams.get("nasDeviceId") ?? "";
  if (!nasDeviceId) {
    return json({ error: "which router?" }, { status: 400 });
  }

  const resolved = await resolveRouter(auth.session.tenantId, nasDeviceId);
  if (!resolved.ok) {
    return json(
      { error: resolved.error, detail: resolved.detail },
      { status: resolved.status },
    );
  }

  const router = resolved.router;
  const client = new RouterOsClient({
    host: router.host,
    port: router.apiPort,
    username: router.username,
    password: router.password,
    timeoutMs: 10000,
  });

  try {
    await client.login();
    const { accounts, errors } = await readAccessAccounts(client);
    const expected = await expectedAccounts(auth.session.tenantId);

    return json({
      router: { id: router.id, name: router.name, host: router.host },
      accounts,
      expected,
      reconciliation: reconcileAccounts(expected, accounts),
      errors,
    });
  } catch (err) {
    return json(
      {
        error:
          err instanceof RouterOsError
            ? err.message
            : `could not read the router: ${err instanceof Error ? err.message : String(err)}`,
        detail: err instanceof RouterOsError ? (err.detail ?? null) : null,
      },
      { status: 502 },
    );
  } finally {
    client.close();
  }
}

export async function POST(req: Request) {
  const auth = await apiPermission("manageNetwork");
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const form = await req.formData();
  const action = String(form.get("action") ?? "");
  const nasDeviceId = String(form.get("nasDeviceId") ?? "");
  const name = String(form.get("name") ?? "").trim();

  if (!nasDeviceId) {
    return json({ error: "which router?" }, { status: 400 });
  }

  const resolved = await resolveRouter(auth.session.tenantId, nasDeviceId);
  if (!resolved.ok) {
    return json(
      { error: resolved.error, detail: resolved.detail },
      { status: resolved.status },
    );
  }

  const router = resolved.router;
  const tenantId = auth.session.tenantId;

  const fail = (outcome: Awaited<ReturnType<typeof runAgentRouterOperation>>) =>
    json(
      { error: outcome.detail ?? "the router refused", detail: outcome.result.error ?? null },
      { status: outcome.executed ? 502 : 503 },
    );

  switch (action) {
    case "create-hotspot": {
      const password = String(form.get("password") ?? "");
      if (!name || !password) {
        return json(
          { error: "a hotspot account needs a name and a password" },
          { status: 400 },
        );
      }
      const profile = String(form.get("profile") ?? "") || undefined;
      const outcome = await runAgentRouterOperation({
        tenantId,
        routerId: router.id,
        operation: "access_account_manage",
        options: { action: "create-hotspot", name, password, profile: profile ?? "" },
      });
      if (!outcome.ok) return fail(outcome);
      const payload = outcome.result.payload as { account?: unknown } | undefined;
      return json({ ok: true, action, created: payload?.account ?? payload ?? null });
    }

    case "create-pppoe": {
      const password = String(form.get("password") ?? "");
      if (!name || !password) {
        return json(
          { error: "a PPPoE account needs a name and a password" },
          { status: 400 },
        );
      }
      const profile = String(form.get("profile") ?? "") || undefined;
      const remoteAddress = String(form.get("remoteAddress") ?? "") || undefined;
      const outcome = await runAgentRouterOperation({
        tenantId,
        routerId: router.id,
        operation: "access_account_manage",
        options: {
          action: "create-pppoe",
          name,
          password,
          profile: profile ?? "",
          remoteAddress: remoteAddress ?? "",
        },
      });
      if (!outcome.ok) return fail(outcome);
      const payload = outcome.result.payload as { account?: unknown } | undefined;
      return json({ ok: true, action, created: payload?.account ?? payload ?? null });
    }

    case "remove": {
      const kind = String(form.get("kind") ?? "") === "pppoe" ? "pppoe" : "hotspot";
      if (!name) {
        return json({ error: "which account?" }, { status: 400 });
      }
      const outcome = await runAgentRouterOperation({
        tenantId,
        routerId: router.id,
        operation: "access_account_manage",
        options: { action: "remove", name, kind },
      });
      if (!outcome.ok) return fail(outcome);
      return json({ ok: true, action, name, kind });
    }

    case "set-disabled": {
      const kind = String(form.get("kind") ?? "") === "pppoe" ? "pppoe" : "hotspot";
      const disabled = String(form.get("disabled") ?? "yes") === "yes";
      if (!name) {
        return json({ error: "which account?" }, { status: 400 });
      }
      const outcome = await runAgentRouterOperation({
        tenantId,
        routerId: router.id,
        operation: "access_account_manage",
        options: { action: "set-disabled", name, kind, disabled },
      });
      if (!outcome.ok) return fail(outcome);
      const payload = outcome.result.payload as { account?: { existing?: boolean } } | undefined;
      if (payload?.account?.existing === false) {
        return json(
          { error: `no ${kind === "pppoe" ? "PPPoE secret" : "hotspot user"} named ${name}` },
          { status: 404 },
        );
      }
      return json({ ok: true, action, name, kind, disabled });
    }

    default:
      return json({ error: "that is not something this does" }, { status: 400 });
  }
}
