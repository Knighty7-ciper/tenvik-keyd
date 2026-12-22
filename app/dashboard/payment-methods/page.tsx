import { requireStaff } from "@/lib/auth";
import { PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Payment methods — Tenvik",
};

export default async function PaymentMethodsPage() {
  await requireStaff("/dashboard/payment-methods");

  return (
    <>
      <PageHeader
        title="Payment methods"
        description="Configure M-Pesa, bank and cash collection channels."
      />
      <p className="text-[13px] leading-relaxed text-zinc-500">
        Manage the payment channels customers can use: M-Pesa STK push, bank
        transfer, cash and manual entry. Set which channels are active and their
        display order on the portal. Status: planned.
      </p>
    </>
  );
}
