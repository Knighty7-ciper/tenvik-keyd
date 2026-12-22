import { requireStaff } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { SectionLabel } from "@/components/analytics-panels";

export const dynamic = "force-dynamic";

export default async function NotificationSettingsPage() {
  await requireStaff("/dashboard/notification-settings");

  return (
    <>
      <PageHeader
        title="Notification settings"
        description="Which events tell the operator, and how."
      />

      <SectionLabel>What this page will do</SectionLabel>
      <p className="text-[13px] leading-relaxed text-zinc-500">
        Choose which events raise a notification (new ticket, payment failed,
        router offline, trial expiry), the channel (in-app, email, SMS), and
        the recipients. Today notifications are hard-wired; this page will
        make them configurable.
      </p>

      <SectionLabel>Status</SectionLabel>
      <p className="text-[13px] leading-relaxed text-zinc-500">
        Planned.
      </p>
    </>
  );
}
