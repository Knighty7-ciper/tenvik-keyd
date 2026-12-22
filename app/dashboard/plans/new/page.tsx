import { requireStaff } from "@/lib/auth";
import { PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "New plan — Tenvik",
};

export default async function NewPlanPage() {
  await requireStaff("/dashboard/plans/new");

  return (
    <>
      <PageHeader
        title="New plan"
        description="Create a new service plan with pricing, speed and data allowance."
      />
      <p className="text-[13px] leading-relaxed text-zinc-500">
        Define the plan name, speed, data cap and pricing. The plan becomes
        available for sale once saved. Status: planned.
      </p>
    </>
  );
}
