import { requireStaff } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { SectionLabel } from "@/components/analytics-panels";

export const dynamic = "force-dynamic";

export default async function StkProtectionPage() {
  await requireStaff("/dashboard/stk-protection");

  return (
    <>
      <PageHeader
        title="STK protection"
        description="Guard the M-Pesa STK push path against duplicate and fraudulent requests."
      />

      <SectionLabel>What this page will do</SectionLabel>
      <p className="text-[13px] leading-relaxed text-zinc-500">
        Set the rules that stop a customer being charged twice: idempotency
        keys on every initiate call, a cooldown between pushes to the same
        number, and a cap on outstanding pending payments. Today these are
        enforced in code; this page will expose them as settings.
      </p>

      <SectionLabel>Status</SectionLabel>
      <p className="text-[13px] leading-relaxed text-zinc-500">
        Partial. Idempotency and pending-payment guards exist in the initiate
        route; the thresholds are still hard-coded.
      </p>
    </>
  );
}
