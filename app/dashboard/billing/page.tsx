import { requireStaff } from "@/lib/auth";
import { PageHeader } from "@/components/platform/ui";
import { InvoicesSection } from "@/components/billing/invoices-section";
import { PaymentsSection } from "@/components/billing/payments-section";
import { ArrearsSection } from "@/components/billing/arrears-section";

export const dynamic = "force-dynamic";

export default async function BillingPage() {
  await requireStaff("/dashboard/billing");

  return (
    <div className="space-y-8">
      <PageHeader
        title="Billing"
        description="Customer bills, payments and unpaid balances."
      />

      <section id="invoices" aria-label="Invoices" className="scroll-mt-24">
        <InvoicesSection />
      </section>

      <section
        id="payments"
        aria-label="Payments"
        className="scroll-mt-24 border-t border-platform-line pt-8"
      >
        <PaymentsSection />
      </section>

      <section
        id="arrears"
        aria-label="Arrears"
        className="scroll-mt-24 border-t border-platform-line pt-8"
      >
        <ArrearsSection />
      </section>
    </div>
  );
}
