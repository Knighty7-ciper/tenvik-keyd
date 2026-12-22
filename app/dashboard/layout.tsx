import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { AppShell } from "@/components/app-shell";
import { SetupDock } from "@/components/console/setup-dock";
import { getPrisma, withTenant } from "@/lib/db";
import { resolvePlatformSubscription } from "@/lib/platform/subscription";

/**
 * Every dashboard page renders inside this layout, so the auth check and the
 * tenant-scoped shell are applied in exactly one place. A new page under
 * /dashboard inherits protection automatically — there is no way to forget it.
 */
export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // requireStaff() redirects when there is no valid session.
  const session = await requireStaff();

  // A Tenvik platform subscription that has run out locks the console:
  // everything the operator can do lives behind a current subscription,
  // and the only way back in is to pay at the billing screen.
  const platform = await resolvePlatformSubscription(session.tenantId);
  if (
    platform.state === "expired" ||
    platform.state === "past_due" ||
    platform.state === "canceled"
  ) {
    const tenant = await getPrisma().tenant.findUnique({
      where: { id: session.tenantId },
      select: { slug: true },
    });
    if (tenant?.slug) {
      redirect(`/workspaces/${tenant.slug}/subscription`);
    }
  }

  const unreadMessages = await withTenant(session.tenantId, (tx) =>
    tx.portalMessage.count({
      where: {
        tenantId: session.tenantId,
        sender: "customer",
        readAt: null,
      },
    }),
  );

  return (
    <AppShell
      role={session.role}
      tenantName={session.tenantName}
      fullName={session.fullName}
      unreadMessages={unreadMessages}
    >
      {children}
      <SetupDock />
    </AppShell>
  );
}
