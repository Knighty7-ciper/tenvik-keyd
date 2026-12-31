import { NextResponse } from "next/server";
import { json } from "@/lib/http";
import { apiPermission } from "@/lib/auth";
import { audit, auditContext } from "@/lib/audit";
import { withTenant } from "@/lib/db";
import { resolveRouter } from "@/lib/network/router-target";
import { runAgentRouterOperation } from "@/lib/network/agent-write";
import { portalHttpServer } from "@/lib/hotspot/portal";
import { requestOriginOrNull } from "@/lib/request-origin";
import { walledGardenHosts } from "@/lib/network/walled-garden";

export const dynamic = "force-dynamic";

const NAME = /^[A-Za-z0-9._-]{1,48}$/;
const CIDR = /^(\d{1,3}\.){3}\d{1,3}\/24$/;
const RANGE = /^(\d{1,3}\.){3}\d{1,3}-(\d{1,3}\.){3}\d{1,3}$/;

/**
 * Set up a hotspot on a live MikroTik through the online LAN agent.
 *
 * One operation writes the hotspot server, DHCP, address pool, profile,
 * captive-portal binding, firewall/NAT rules and (when configured) RADIUS
 * wiring. The agent verifies every step by reading RouterOS back.
 */
export async function POST(req: Request) {
  const auth = await apiPermission("manageNetwork");
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const text = (key: string) =>
    typeof body[key] === "string" ? (body[key] as string).trim() : "";

  const nasDeviceId = text("nasDeviceId");
  const interfaceName = text("interfaceName");
  const addressCidr = text("addressCidr");
  const poolRange = text("poolRange");
  const poolName = text("poolName") || "tenvik-hotspot-pool";
  const serverName = text("serverName") || "tenvik-hotspot";
  const profileName = text("profileName") || "tenvik-hotspot";

  if (!nasDeviceId) return json({ error: "which router?" }, { status: 400 });
  if (!NAME.test(interfaceName)) {
    return json({ error: "choose the interface that carries customer traffic" }, { status: 400 });
  }
  if (!CIDR.test(addressCidr)) {
    return json(
      { error: "the gateway must be an IPv4 address with a /24 prefix, for example 10.20.0.1/24" },
      { status: 400 },
    );
  }
  if (!RANGE.test(poolRange)) {
    return json(
      { error: "the customer range must look like 10.20.0.10-10.20.0.254" },
      { status: 400 },
    );
  }
  if (!NAME.test(poolName) || !NAME.test(serverName) || !NAME.test(profileName)) {
    return json(
      { error: "pool, server and profile names may use letters, numbers, dot, dash and underscore" },
      { status: 400 },
    );
  }

  const session = auth.session;
  const resolved = await resolveRouter(session.tenantId, nasDeviceId);
  if (!resolved.ok) {
    return json({ error: resolved.error, detail: resolved.detail }, { status: resolved.status });
  }
  const router = resolved.router;

  const tenant = await withTenant(session.tenantId, (tx) =>
    tx.tenant.findUnique({
      where: { id: session.tenantId },
      select: { slug: true, name: true },
    }),
  );
  if (!tenant?.slug) {
    return json({ error: "this operator is not set up" }, { status: 404 });
  }

  const requestOrigin = await requestOriginOrNull();
  let portalUrl = "";
  try {
    portalUrl = portalHttpServer(tenant.slug, requestOrigin);
  } catch (error) {
    return json(
      {
        error:
          error instanceof Error
            ? error.message
            : "The deployment has no public address for the hotspot portal.",
      },
      { status: 400 },
    );
  }
  const hosts = walledGardenHosts({ appUrl: requestOrigin ?? process.env.APP_URL });

  const radiusServerIp = router.radiusServerIp?.trim() ?? "";
  const configurePortal = body.configurePortal !== false;
  const wireRadius = body.wireRadius !== false;
  if (wireRadius && radiusServerIp && !router.secret) {
    return json(
      {
        error:
          "RADIUS is configured for this router but no shared secret is saved. Add the shared secret on the router, then run setup again.",
      },
      { status: 400 },
    );
  }
  const radius =
    wireRadius && radiusServerIp
      ? {
          serverIp: radiusServerIp,
          secret: router.secret,
          // Hotspot setup must not change PPPoE authentication settings.
          services: ["hotspot"],
          coaPort: router.coaPort,
        }
      : undefined;

  const outcome = await runAgentRouterOperation({
    tenantId: session.tenantId,
    routerId: router.id,
    operation: "hotspot_setup",
    waitMs: 45_000,
    options: {
      serverName,
      interfaceName,
      addressCidr,
      poolName,
      poolRange,
      profileName,
      ...(configurePortal
        ? {
            portal: {
              portalUrl,
              routerId: router.id,
              walledGardenHosts: hosts,
            },
          }
        : {}),
      ...(radius ? { radius } : {}),
    },
  });

  const ok = outcome.ok;
  if (ok) {
    await withTenant(session.tenantId, (tx) =>
      tx.nasDevice.update({
        where: { id: router.id },
        data: {
          lastVerifiedAt: new Date(),
          ...(configurePortal ? { hotspotPortal: true } : {}),
        },
      }),
    );
  }

  const changes = outcome.result.changes ?? [];
  const failedStep = changes.find((change) => change.action === "failed");
  const error = ok ? null : outcome.result.error ?? outcome.detail ?? failedStep?.detail ?? null;

  await audit(
    auditContext(session, req),
    ok ? "hotspot.configured" : "hotspot.configure_failed",
    "nas_device",
    router.id,
    {
      after: {
        host: router.host,
        interface: interfaceName,
        addressCidr,
        poolRange,
        serverName,
        profileName,
        portalUrl,
        radiusServerIp: radiusServerIp || null,
        ok,
        error,
      },
    },
  );

  return json({
    ok,
    router: { id: router.id, name: router.name, host: router.host },
    portalUrl,
    changes,
    checks: outcome.result.checks ?? [],
    readBack: outcome.result.readBack ?? null,
    error,
  });
}
