import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { withTenant } from "@/lib/db";
import { can } from "@/lib/routes";
import { PageHeader, Panel } from "@/components/platform/ui";
import { RouterManagement } from "@/components/router-management";
import { platformFocusRing, shellTokens } from "@/lib/platform/tokens";

export const dynamic = "force-dynamic";

/** Routers, their site assignment and their last check result. */
export default async function NetworkPage({
  searchParams,
}: {
  searchParams?: Promise<{ site?: string }>;
}) {
  const session = await requireStaff("/dashboard/network");
  const params = searchParams ? await searchParams : {};

  const sites = await withTenant(session.tenantId, (tx) =>
    tx.site.findMany({
      where: { tenantId: session.tenantId, isActive: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  );

  const initialSiteFilter = sites.some((site) => site.id === params.site)
    ? (params.site ?? null)
    : null;
  const canManage = can(session.role, "manageNetwork");

  return (
    <div className="space-y-5">
      <PageHeader
        title="Routers"
        description="Add MikroTik routers, assign each one to a site and check whether it is working."
        actions={
          <Link
            href="/dashboard/sites"
            className={`${shellTokens.buttonSecondary} ${platformFocusRing}`}
          >
            Sites
          </Link>
        }
      />
      {sites.length === 0 ? (
        <Panel title="Start with a site" description="Every router belongs to a site.">
          <p className="text-[13px] leading-relaxed text-platform-muted">
            Create a site first. Then come back here to add the router at that
            site and check its RouterOS connection.
          </p>
          <div className="mt-3">
            <Link
              href="/dashboard/sites"
              className={`${shellTokens.buttonPrimary} ${platformFocusRing}`}
            >
              Open sites
            </Link>
          </div>
        </Panel>
      ) : null}
      <RouterManagement
        sites={sites}
        canManage={canManage}
        initialSiteFilter={initialSiteFilter}
      />
    </div>
  );
}
