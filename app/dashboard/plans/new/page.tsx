import { PageHeader } from "@/components/ui";
import { SectionLabel } from "@/components/analytics-panels";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "New plan — Tenvik",
};

export default function NewPlanPage() {
  return (
    <>
      <PageHeader
        title="New plan"
        description="Create a new service plan with pricing, speed and data allowance."
      />
      <SectionLabel>Plan details</SectionLabel>
      <p className="text-[13px] leading-relaxed text-zinc-500">
        Define the plan name, speed, data cap and pricing. The plan becomes
        available for sale once saved.
      </p>
    </>
  );
}
