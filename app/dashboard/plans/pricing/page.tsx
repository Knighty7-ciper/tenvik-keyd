import { requireStaff } from "@/lib/auth";
import { PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Plan pricing — Tenvik",
};

export default async function PlanPricingPage() {
  await requireStaff("/dashboard/plans/pricing");

  return (
    <>
      <PageHeader
        title="Plan pricing"
        description="Manage recurring, prepaid and hotspot pricing for each plan."
      />
      <p className="text-[13px] leading-relaxed text-zinc-500">
        Set monthly, prepaid and hotspot prices per plan. Prices are stored
        per sales channel and currency. Status: planned.
      </p>
    </>
  );
}
