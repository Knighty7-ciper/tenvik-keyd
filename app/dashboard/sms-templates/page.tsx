import { requireStaff } from "@/lib/auth";
import { PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "SMS templates — Tenvik",
};

export default async function SmsTemplatesPage() {
  await requireStaff("/dashboard/sms-templates");

  return (
    <>
      <PageHeader
        title="SMS templates"
        description="Reusable SMS messages for alerts, reminders and voucher delivery."
      />
      <p className="text-[13px] leading-relaxed text-zinc-500">
        Manage SMS templates for payment reminders, expiry alerts, voucher
        delivery and support updates. Templates support variables for customer
        name, amount and code. Status: planned.
      </p>
    </>
  );
}
