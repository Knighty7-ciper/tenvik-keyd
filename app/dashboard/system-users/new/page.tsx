import { requireStaff } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { SectionLabel } from "@/components/analytics-panels";
import Link from "next/link";

export const dynamic = "force-dynamic";

export default async function NewSystemUserPage() {
  await requireStaff("/dashboard/system-users/new");

  return (
    <>
      <PageHeader
        eyebrow={
          <Link href="/dashboard/system-users" className="hover:text-emerald-400">
            ← User management
          </Link>
        }
        title="Create system user"
        description="Add a staff account and give it a role."
      />

      <SectionLabel>What this page will do</SectionLabel>
      <p className="text-[13px] leading-relaxed text-zinc-500">
        Create a new staff account, set its email and role, and send an
        invitation to sign in. Today this is done through Settings; this page
        will be the dedicated entry point.
      </p>

      <SectionLabel>Status</SectionLabel>
      <p className="text-[13px] leading-relaxed text-zinc-500">
        Planned. Depends on the user management page above.
      </p>
    </>
  );
}
