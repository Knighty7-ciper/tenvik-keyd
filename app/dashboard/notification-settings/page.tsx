import { requireStaff } from "@/lib/auth";
import { PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Notification settings — Tenvik",
};

export default async function NotificationSettingsPage() {
  await requireStaff("/dashboard/notification-settings");

  return (
    <>
      <PageHeader
        title="Notification settings"
        description="Which events tell the operator, and how."
      />
      <p className="text-[13px] leading-relaxed text-zinc-500">
        Choose which events raise a notification (new ticket, payment failed,
        router offline, trial expiry), the channel (in-app, email, SMS), and
        the recipients. Notifications are hard-wired today. Status: planned.
      </p>
    </>
  );
}
