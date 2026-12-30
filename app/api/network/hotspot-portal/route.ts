import { NextResponse } from "next/server";
import { json } from "@/lib/http";
import { apiPermission } from "@/lib/auth";
import { withTenant } from "@/lib/db";
import { resolveRouter } from "@/lib/network/router-target";
import { runAgentRouterOperation } from "@/lib/network/agent-write";
import { walledGardenHosts } from "@/lib/network/walled-garden";
import { portalHttpServer } from "@/lib/hotspot/portal";
import { requestOriginOrNull } from "@/lib/request-origin";

export const dynamic = "force-dynamic";

/**
 * Point the router's hotspot at the operator's portal through the LAN agent.
 *
 * The operation installs the router-local redirect page, updates each active
 * hotspot profile, adds the portal and payment hosts to the walled garden,
 * and also wires RADIUS/firewall/NAT when the router has a RADIUS server.
 */
export async function POST(req: Request) {
  const auth = await apiPermission("manageNetwork");
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const tenantId = auth.session.tenantId;

  const contentType = req.headers.get("content-type") ?? "";
  let nasDeviceId = "";
  if (contentType.includes("application/json")) {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    nasDeviceId = String(body.nasDeviceId ?? "").trim();
  } else {
    const form = await req.formData();
    nasDeviceId = String(form.get("nasDeviceId") ?? "").trim();
  }
  if (!nasDeviceId) {
    return json({ error: "which router?" }, { status: 400 });
  }

  const resolved = await resolveRouter(tenantId, nasDeviceId);
  if (!resolved.ok) {
    return json(
      { error: resolved.error, detail: resolved.detail },
      { status: resolved.status },
    );
  }
  const router = resolved.router;

  const tenant = await withTenant(tenantId, (tx) =>
    tx.tenant.findUnique({
      where: { id: tenantId },
      select: { slug: true, name: true },
    }),
  );
  if (!tenant?.slug) {
    return json({ error: "this operator is not set up" }, { status: 404 });
  }

  const requestOrigin = await requestOriginOrNull();
  const portalUrl = portalHttpServer(tenant.slug, requestOrigin);
  const hosts = walledGardenHosts({
    appUrl: requestOrigin ?? process.env.APP_URL,
  });

  const radiusServerIp = router.radiusServerIp?.trim() ?? "";
  const radius =
    radiusServerIp && router.secret
      ? {
          serverIp: radiusServerIp,
          secret: router.secret,
          // Portal binding only wires the Hotspot service, not PPPoE.
          services: ["hotspot"],
          coaPort: router.coaPort,
        }
      : undefined;

  const outcome = await runAgentRouterOperation({
    tenantId,
    routerId: router.id,
    operation: "hotspot_portal",
    waitMs: 40_000,
    options: {
      portal: {
        portalUrl,
        routerId: router.id,
        walledGardenHosts: hosts,
      },
      ...(radius ? { radius } : {}),
    },
  });

  const ok = outcome.ok;
  const readBack = (outcome.result.readBack ?? null) as {
    portal?: {
      profiles?: Array<{ name: string; htmlDirectoryOverride: string | null }>;
    };
  } | null;

  if (ok) {
    await withTenant(tenantId, (tx) =>
      tx.nasDevice.update({
        where: { id: router.id },
        data: { hotspotPortal: true },
      }),
    );
  }

  return json({
    ok,
    router: { id: router.id, name: router.name },
    portalUrl,
    changes: outcome.result.changes ?? [],
    checks: outcome.result.checks ?? [],
    readBack,
    error: ok ? null : outcome.result.error ?? outcome.detail,
    commands: [
      "# The local login.html redirect page is generated and written by the Tenvik LAN agent.",
      ...hosts.map((host) => `/ip hotspot walled-garden add dst-host=${host}`),
      ...((readBack?.portal?.profiles ?? []).map(
        (profile) =>
          `/ip hotspot profile set [find name=${profile.name}] html-directory-override=${profile.htmlDirectoryOverride} login-by=http-chap,cookie,mac-cookie http-cookie-lifetime=72h`,
      )),
    ],
    notes: [
      "RouterOS serves a local login.html page that forwards link-login, link-orig, chap-id, chap-challenge and the registered router ID to Tenvik.",
      "Tenvik calculates the HTTP-CHAP response and submits it to the validated router /login endpoint.",
      "The Tenvik portal hostname and payment-provider hosts must be present in the walled garden.",
    ],
  });
}
