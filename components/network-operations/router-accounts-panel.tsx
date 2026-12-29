import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { withTenant } from "@/lib/db";
import { EmptyState, Panel } from "@/components/platform/ui";
import { AccessConsole } from "@/components/access-console";
import { platformFocusRing, shellTokens } from "@/lib/platform/tokens";

/**
 * Router access accounts.
 *
 * Reads each active router and compares its hotspot and PPPoE accounts with
 * the subscriptions the platform expects. Nothing is written to a router
 * until the operator presses the button in the panel.
 */
export async function RouterAccountsPanel() {
  const session = await requireStaff("/dashboard/network-operations");

  const devices = await withTenant(session.tenantId, (tx) =>
    tx.nasDevice.findMany({
      where: { tenantId: session.tenantId, isActive: true },
      select: { id: true, name: true, nasName: true, ipAddress: true },
      orderBy: { name: "asc" },
    }),
  );

  if (devices.length === 0) {
    return (
      <Panel title="Router accounts">
        <EmptyState
          title="No routers yet"
          message="Register a MikroTik router first, then come back to compare its accounts."
          action={
            <Link
              href="/dashboard/network"
              className={`${shellTokens.buttonSecondary} ${platformFocusRing}`}
            >
              Open routers
            </Link>
          }
        />
      </Panel>
    );
  }

  return (
    <div className="space-y-4">
      <p className="max-w-[80ch] text-[13px] leading-relaxed text-platform-muted">
        Compare each router with the platform. Missing accounts are billed
        subscribers who cannot connect, disabled accounts are switched off, and
        orphaned accounts are on the router without a subscription.
      </p>
      {devices.map((device) => (
        <AccessConsole
          key={device.id}
          nasDeviceId={device.id}
          nasName={device.name}
          host={device.ipAddress ?? device.nasName}
        />
      ))}
    </div>
  );
}
