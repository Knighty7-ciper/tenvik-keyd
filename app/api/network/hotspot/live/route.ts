import { NextResponse } from "next/server";
import { json } from "@/lib/http";
import { apiPermission } from "@/lib/auth";
import { runAgentRouterOperation } from "@/lib/network/agent-write";

export const dynamic = "force-dynamic";

/**
 * Read the live hotspot state through the online LAN agent at the router's
 * site. The agent does the RouterOS read on the private network; no cloud
 * socket is opened to the router.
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
  return json({
    ok: true,
    router: { id: nasDeviceId, name: outcome.routerName },
    interfaces: data.interfaces ?? [],
    servers: data.servers ?? [],
    profiles: data.profiles ?? [],
    pools: data.pools ?? [],
    activeSessions: data.activeSessions ?? 0,
  });
}
