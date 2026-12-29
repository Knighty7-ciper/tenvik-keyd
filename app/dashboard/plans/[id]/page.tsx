import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { withTenant } from "@/lib/db";
import { PageHeader, Panel } from "@/components/platform/ui";
import { PlanRowActions } from "@/components/plan-forms";

export const dynamic = "force-dynamic";

export default async function EditPlanPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await requireStaff(`/dashboard/plans/${id}`);

  const plan = await withTenant(session.tenantId, (tx) =>
    tx.plan.findFirst({
      where: { id, tenantId: session.tenantId },
      include: { _count: { select: { subscriptions: true, vouchers: true } } },
    }),
  );

  if (!plan) notFound();

  return (
    <>
      <div className="mb-3">
        <Link
          href="/dashboard/plans"
          className="text-[12.5px] font-medium text-platform-faint transition-colors hover:text-platform-ink"
        >
          ← Back to packages
        </Link>
      </div>
      <PageHeader
        title={plan.name}
        description="Edit the package, push it to the routers, or withdraw it from sale."
      />

      <div className="max-w-3xl">
        <Panel>
          <div className="pt-2">
            <PlanRowActions
              plan={{
                id: plan.id,
                name: plan.name,
                description: plan.description ?? "",
                price: String(Number(plan.priceMinor) / 100),
                prepaidPrice:
                  plan.prepaidPriceMinor === null
                    ? ""
                    : String(Number(plan.prepaidPriceMinor) / 100),
                downloadKbps: plan.downloadKbps,
                uploadKbps: plan.uploadKbps ?? 0,
                dataCapGb: Number(
                  plan.dataCapBytes / (1024n * 1024n * 1024n),
                ),
                validityDays: plan.validityDays,
                maxDevices: plan.maxDevices,
                recurringEnabled: plan.recurringEnabled,
                prepaidEnabled: plan.prepaidEnabled,
                supportsPppoe: plan.supportsPppoe,
                supportsHotspot: plan.supportsHotspot,
                isHotspot: plan.isHotspot,
                isActive: plan.isActive,
              }}
            />
          </div>
        </Panel>
      </div>
    </>
  );
}
