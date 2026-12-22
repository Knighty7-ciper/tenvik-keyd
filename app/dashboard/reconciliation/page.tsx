import { requireStaff } from "@/lib/auth";
import { PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Reconciliation — Tenvik",
};

export default async function ReconciliationPage() {
  await requireStaff("/dashboard/reconciliation");

  return (
    <>
      <PageHeader
        title="Reconciliation"
        description="Match collected payments against bank statements."
      />
      <p className="text-[13px] leading-relaxed text-zinc-500">
        Upload a bank statement and match each line to a recorded payment.
        Unmatched lines are flagged for review. The reconciliation report
        shows matched, unmatched and disputed amounts. Status: planned.
      </p>
    </>
  );
}
