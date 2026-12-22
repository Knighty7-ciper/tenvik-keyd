import { requireStaff } from "@/lib/auth";
import { PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "User groups — Tenvik",
};

export default async function UserGroupsPage() {
  await requireStaff("/dashboard/user-groups");

  return (
    <>
      <PageHeader
        title="User groups"
        description="Organise subscribers into groups for targeting and reporting."
      />
      <p className="text-[13px] leading-relaxed text-zinc-500">
        Create groups (e.g. by site, plan or custom tag) and assign subscribers
        to them. Groups can be used for announcements, reports and bulk
        actions. Status: planned.
      </p>
    </>
  );
}
