import { NextResponse } from "next/server";
import { json } from "@/lib/http";
import { apiPermission } from "@/lib/auth";
import { audit, auditContext } from "@/lib/audit";
import { withTenant } from "@/lib/db";
import { resolveRouter } from "@/lib/network/router-target";
import { RouterOsClient } from "@/lib/network/routeros";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const auth = await apiPermission("manageNetwork");
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const nasDeviceId =
    typeof body.nasDeviceId === "string" ? body.nasDeviceId.trim() : "";

  if (!nasDeviceId) return json({ error: "which router?" }, { status: 400 });

  const session = auth.session;
  const routerSummary = await withTenant(session.tenantId, (tx) =>
    tx.nasDevice.findFirst({
      where: { id: nasDeviceId, tenantId: session.tenantId },
      select: { id: true, name: true, nasName: true, ipAddress: true, vendor: true },
    }),
  );
  if (!routerSummary) return json({ error: "that router is not registered" }, { status: 404 });
  if (routerSummary.vendor.toLowerCase() !== "mikrotik") {
    return json(
      { error: "Tenvik currently supports MikroTik RouterOS only" },
      { status: 400 },
    );
  }

  const resolved = await resolveRouter(session.tenantId, nasDeviceId);
  if (!resolved.ok) {
    return json({ error: resolved.error, detail: resolved.detail }, { status: resolved.status });
  }
  const router = resolved.router;

  const client = new RouterOsClient({
    host: router.host,
    username: router.username,
    password: router.password,
    timeoutMs: 15000,
  });

  let disabled: string[] = [];
  let failure: string | null = null;

  try {
    await client.login();
    const rows = await client.command(["/interface/wireless/print"]);
    const ids = rows
      .map((row) => (typeof row[".id"] === "string" ? row[".id"] : null))
      .filter((id): id is string => Boolean(id));
    for (const id of ids) {
      await client.command(["/interface/wireless/disable", `=.id=${id}`]);
      disabled.push(id);
    }
  } catch (error) {
    failure =
      error instanceof Error
        ? error.message
        : "the router did not answer the RouterOS API";
  } finally {
    client.close();
  }

  const ok = failure === null;

  await withTenant(session.tenantId, (tx) =>
    tx.nasDevice.update({
      where: { id: router.id },
      data: { lastVerifiedAt: new Date() },
    }),
  );

  await audit(
    auditContext(session, req),
    ok ? "wireless.disabled" : "wireless.disable_failed",
    "nas_device",
    router.id,
    { after: { host: router.host, disabled, error: failure } },
  );

  return json({
    ok,
    router: { id: router.id, name: router.name, host: router.host },
    disabled,
    error: failure,
  });
}