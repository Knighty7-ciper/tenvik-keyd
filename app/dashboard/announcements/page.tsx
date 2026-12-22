import { requireStaff } from "@/lib/auth";
import { PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Announcements — Tenvik",
};

export default async function AnnouncementsPage() {
  await requireStaff("/dashboard/announcements");

  return (
    <>
      <PageHeader
        title="Announcements"
        description="Messages broadcast to subscribers by site, plan or status."
      />
      <p className="text-[13px] leading-relaxed text-zinc-500">
        Create and schedule announcements sent via SMS, email or the customer
        portal. Target by site, plan or subscriber status. Today no broadcast
        tool exists; this page will be the management surface. Status: planned.
      </p>
    </>
  );
}
