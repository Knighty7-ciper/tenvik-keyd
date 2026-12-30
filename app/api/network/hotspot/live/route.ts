import { NextResponse } from "next/server";
import { json } from "@/lib/http";
import { apiPermission } from "@/lib/auth";
import { withTenant } from "@/lib/db";
import { runAgentRouterOperation } from "@/lib/network/agent-write";

export const dynamic = "force-dynamic";

/**
 * Read the live hotspot state through the online LAN agent at the router's
 * site. The agent does the RouterOS read on the private network; no cloud
 * socket is opened to the router.
 *
 * What the router reports is written back to the router record, because it
 * is the only honest source for "is this router set up". The flag used to be
 * set only by Tenvik's own setup run, so a Hotspot that was already running
 * on RouterOS — or configured before writes moved to the site LAN agent —
 * left the console claiming the router had never been set up.
 */
export async function GET(req: Request) {
  const auth = await apiPermission("manageNetwork");
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const nasDeviceId = new URL(req.url).searchParams.get("nasDeviceId")?.trim();
  if (!nasDeviceId) {
    return json({ error: "which router?" }, { status: 400 });
  }

  const outcome = await runAgentRouterOperation({
    tenantId: auth.session.tenantId,
    routerId: nasDeviceId,
    operation: "hotspot_live",
    waitMs: 20_000,
  });

  if (!outcome.ok) {
    return json(
      {
        ok: false,
        error: outcome.detail,
        router: { id: nasDeviceId, name: outcome.routerName },
      },
      { status: 502 },
    );
  }

  const data = (outcome.result.data ?? {}) as Record<string, unknown>;
  const servers = Array.isArray(data.servers) ? data.servers : [];
  const portal = (data.portal ?? null) as { portalLoginPagePresent?: boolean } | null;
  const portalLoginPagePresent = portal?.portalLoginPagePresent === true;

  await withTenant(auth.session.tenantId, (tx) =>
    tx.nasDevice.updateMany({
      where: { id: nasDeviceId, tenantId: auth.session.tenantId },
      data: {
        hotspotPortal: servers.length > 0 && portalLoginPagePresent,
        lastVerifiedAt: new Date(),
      },
    }),
  );

  return json({
    ok: true,
    router: { id: nasDeviceId, name: outcome.routerName },
    interfaces: data.interfaces ?? [],
    servers,
    profiles: data.profiles ?? [],
    pools: data.pools ?? [],
    activeSessions: data.activeSessions ?? 0,
    portalLoginPagePresent,
  });
}
