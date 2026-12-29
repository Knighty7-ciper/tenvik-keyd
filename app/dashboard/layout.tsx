import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { AppShell } from "@/components/app-shell";
import { SetupDock } from "@/components/console/setup-dock";
import { getPrisma, withTenant } from "@/lib/db";
import { resolvePlatformSubscription } from "@/lib/platform/subscription";
import { trialDaysLeft } from "@/lib/platform/trial";
import { readSettings } from "@/lib/settings";
import { consoleBrandFrom } from "@/lib/branding";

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

  const [tenant, branding] = await Promise.all([
    getPrisma().tenant.findUnique({
      where: { id: session.tenantId },
      select: { slug: true },
    }),
    readSettings(session.tenantId, "branding"),
  ]);
  const billingHref = tenant?.slug
    ? `/workspaces/${tenant.slug}/subscription`
    : "/pricing";

  // A Tenvik platform subscription that has run out locks the console:
  // everything the operator can do lives behind a current subscription,
  // and the only way back in is to pay at the billing screen.
  const platform = await resolvePlatformSubscription(session.tenantId);
  if (
    platform.state === "expired" ||
    platform.state === "past_due" ||
    platform.state === "canceled"
  ) {
    if (tenant?.slug) redirect(billingHref);
  }

  // During the 14-day premium trial the platform is open, and the countdown
  // is always visible. Payment opens when the trial ends.
  const trialEndsAt =
    platform.trialEndsAt ?? platform.subscription?.currentPeriodEnd ?? null;
  const trial =
    platform.state === "trialing" && trialEndsAt
      ? {
          planName: platform.planName,
          daysLeft: trialDaysLeft(trialEndsAt),
          endsAt: trialEndsAt.toISOString(),
          billingHref,
        }
      : null;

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
      brand={consoleBrandFrom(session.tenantName, branding)}
      unreadMessages={unreadMessages}
      trial={trial}
    >
      {children}
      <SetupDock />
    </AppShell>
  );
}
