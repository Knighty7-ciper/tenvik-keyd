import { requireStaff } from "@/lib/auth";
import { PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Revenue report — Tenvik",
};

export default async function RevenueReportPage() {
  await requireStaff("/dashboard/reports/revenue");

  return (
    <>
      <PageHeader
        title="Revenue report"
        description="Revenue breakdown by plan, site and billing period."
      />
      <p className="text-[13px] leading-relaxed text-zinc-500">
        Detailed revenue figures: MRR, collected, outstanding and forecast by
        plan and site. The reports dashboard already shows headline figures;
        this page will provide the full breakdown and export. Status: planned.
      </p>
    </>
  );
}
