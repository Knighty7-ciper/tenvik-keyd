import { requireStaff } from "@/lib/auth";
import { PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Email templates — Tenvik",
};

export default async function EmailTemplatesPage() {
  await requireStaff("/dashboard/email-templates");

  return (
    <>
      <PageHeader
        title="Email templates"
        description="Reusable email messages for invoices, receipts and notifications."
      />
      <p className="text-[13px] leading-relaxed text-zinc-500">
        Manage the email templates used for invoices, payment receipts, trial
        expiry notices and support replies. Templates support variables for
        customer name, plan and amounts. Status: planned.
      </p>
    </>
  );
}
