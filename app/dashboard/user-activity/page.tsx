import { requireStaff } from "@/lib/auth";
import { PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "User activity — Tenvik",
};

export default async function UserActivityPage() {
  await requireStaff("/dashboard/user-activity");

  return (
    <>
      <PageHeader
        title="User activity"
        description="A log of actions taken on subscriber accounts."
      />
      <p className="text-[13px] leading-relaxed text-zinc-500">
        Track who did what on which subscriber account and when: plan changes,
        suspensions, payments, notes and login events. Filter by user, date
        range or action type. Status: planned.
      </p>
    </>
  );
}
