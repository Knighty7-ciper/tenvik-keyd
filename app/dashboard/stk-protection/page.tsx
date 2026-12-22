import { requireStaff } from "@/lib/auth";
import { PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "STK protection — Tenvik",
};

export default async function StkProtectionPage() {
  await requireStaff("/dashboard/stk-protection");

  return (
    <>
      <PageHeader
        title="STK protection"
        description="Guard the M-Pesa STK push path against duplicate and fraudulent requests."
      />
      <p className="text-[13px] leading-relaxed text-zinc-500">
        Set the rules that stop a customer being charged twice: idempotency
        keys on every initiate call, a cooldown between pushes to the same
        number, and a cap on outstanding pending payments. Idempotency and
        pending-payment guards exist in the initiate route; thresholds are
        hard-coded. Status: partial.
      </p>
    </>
  );
}
