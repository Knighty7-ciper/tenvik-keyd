import { requireStaff } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { SectionLabel } from "@/components/analytics-panels";
import Link from "next/link";

export const dynamic = "force-dynamic";

export default async function SystemUsersPage() {
  await requireStaff("/dashboard/system-users");

  return (
    <>
      <PageHeader
        title="User management"
        description="The staff who can sign in to this workspace, and what each of them can do."
        action={
          <Link
            href="/dashboard/system-users/new"
            className="text-xs font-medium text-emerald-400 hover:text-emerald-300"
          >
            Create system user
          </Link>
        }
      />

      <SectionLabel>What this page will do</SectionLabel>
      <p className="text-[13px] leading-relaxed text-zinc-500">
        List every staff account in the workspace, show its role and last
        sign-in, and let an admin change a role or revoke access. Staff are
        managed today inside Settings; this page will give them their own home.
      </p>

      <SectionLabel>Status</SectionLabel>
      <p className="text-[13px] leading-relaxed text-zinc-500">
        Partial. Staff and roles exist and are editable in Settings; this is the
        dedicated view, still to be built.
      </p>
    </>
  );
}
