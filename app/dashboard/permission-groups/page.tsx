import { requireStaff } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { SectionLabel } from "@/components/analytics-panels";

export const dynamic = "force-dynamic";

export default async function PermissionGroupsPage() {
  await requireStaff("/dashboard/permission-groups");

  return (
    <>
      <PageHeader
        title="Permission groups"
        description="Named sets of capabilities that decide what a staff member can do in the console."
      />

      <SectionLabel>What this page will do</SectionLabel>
      <p className="text-[13px] leading-relaxed text-zinc-500">
        Define reusable permission groups (admin, manager, technician, accountant,
        viewer and custom ones), assign capabilities to each, and link them to
        staff accounts. Today the permission matrix lives in code; this page will
        move it into data so an operator can change it without a deploy.
      </p>

      <SectionLabel>Status</SectionLabel>
      <p className="text-[13px] leading-relaxed text-zinc-500">
        Planned. The role matrix is still hard-coded in <code className="font-mono text-zinc-300">lib/routes.ts</code>.
      </p>
    </>
  );
}
