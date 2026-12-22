import { requireStaff } from "@/lib/auth";
import { PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Refunds — Tenvik",
};

export default async function RefundsPage() {
  await requireStaff("/dashboard/refunds");

  return (
    <>
      <PageHeader
        title="Refunds"
        description="Process and track refunds issued to subscribers."
      />
      <p className="text-[13px] leading-relaxed text-zinc-500">
        Issue partial or full refunds against a payment, record the reason and
        track the refund status. Refunds are posted to the ledger automatically.
        Status: planned.
      </p>
    </>
  );
}
