import { requireStaff } from "@/lib/auth";
import { PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Permission groups — Tenvik",
};

export default async function PermissionGroupsPage() {
  await requireStaff("/dashboard/permission-groups");

  return (
    <>
      <PageHeader
        title="Permission groups"
        description="Named sets of capabilities that decide what a staff member can do in the console."
      />
      <p className="text-[13px] leading-relaxed text-zinc-500">
        Define reusable permission groups, assign capabilities to each, and link
        them to staff accounts. The role matrix is currently hard-coded in{" "}
        <code className="font-mono text-zinc-300">lib/routes.ts</code>. Status:
        planned.
      </p>
    </>
  );
}
