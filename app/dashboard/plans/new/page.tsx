import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { DEFAULT_PLAN_DEFAULTS } from "@/lib/settings";
import { PageHeader, Panel } from "@/components/platform/ui";
import { PlanCreateForm } from "@/components/plan-forms";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "New package — Tenvik",
};

export default async function NewPlanPage() {
  await requireStaff("/dashboard/plans/new");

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
        title="New package"
        description="Define the offer and the service. Tenvik handles network identity and ISP policy."
      />
      <div className="max-w-3xl">
        <Panel>
          <div className="pt-2">
            <PlanCreateForm
              defaultValidityDays={DEFAULT_PLAN_DEFAULTS.defaultValidityDays}
            />
          </div>
        </Panel>
      </div>
    </>
  );
}
