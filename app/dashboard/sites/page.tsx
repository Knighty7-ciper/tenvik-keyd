import { requireStaff } from "@/lib/auth";
import { withTenant } from "@/lib/db";
import { can } from "@/lib/routes";
import { PageHeader, Panel } from "@/components/platform/ui";
import { SiteManagementTable } from "@/components/site-management-table";

export const dynamic = "force-dynamic";

export default async function SitesPage({
  searchParams,
}: {
  searchParams?: Promise<{ saved?: string; error?: string }>;
}) {
  const session = await requireStaff("/dashboard/sites");
  const params = searchParams ? await searchParams : {};

  const sites = await withTenant(session.tenantId, (tx) =>
    tx.site.findMany({
      where: { tenantId: session.tenantId },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        code: true,
        region: true,
        address: true,
        timezone: true,
        isActive: true,
        routers: {
          orderBy: { name: "asc" },
          select: {
            id: true,
            name: true,
            ipAddress: true,
            nasName: true,
            healthStatus: true,
            isActive: true,
          },
        },
        _count: {
          select: { subscriptions: true },
        },
      },
    }),
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Sites"
        description="Places you serve, the routers at each place and the subscribers connected there."
      />
      <Panel bodyClassName="p-0 sm:p-0">
        <SiteManagementTable
          sites={sites}
          canManage={can(session.role, "manageNetwork")}
          initialError={params.error ?? null}
          initialNotice={params.saved ? "Site saved." : null}
        />
      </Panel>
    </div>
  );
}
