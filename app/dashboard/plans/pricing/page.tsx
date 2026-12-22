import { PageHeader } from "@/components/ui";
import { SectionLabel } from "@/components/analytics-panels";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Plan pricing — Tenvik",
};

export default function PlanPricingPage() {
  return (
    <>
      <PageHeader
        title="Plan pricing"
        description="Manage recurring, prepaid and hotspot pricing for each plan."
      />
      <SectionLabel>Pricing rules</SectionLabel>
      <p className="text-[13px] leading-relaxed text-zinc-500">
        Set monthly, prepaid and hotspot prices per plan. Prices are stored
        per sales channel and currency.
      </p>
    </>
  );
}
