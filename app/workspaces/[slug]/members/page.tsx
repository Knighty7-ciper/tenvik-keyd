import Link from "next/link";
import { notFound } from "next/navigation";
import { requireIdentity } from "@/lib/auth";
import { membershipForSlug } from "@/lib/organisations";
import { listMembers } from "@/lib/identity";
import { pendingInvitations } from "@/lib/invitations";
import { can } from "@/lib/routes";
import type { StaffRole } from "@/lib/routes";
import { PageHeader } from "@/components/ui";
import { SectionLabel } from "@/components/analytics-panels";
import { InviteForm } from "./invite-form";
import { MemberList } from "./member-list";

export const dynamic = "force-dynamic";

/**
 * The members of a workspace.
 *
 * Reading the list needs a membership. CHANGING it needs the
 * manageStaff permission, which the route registry has declared for
 * years and nothing used until now.
 *
 * The last administrator cannot be demoted or removed, and the check
 * lives in the API rather than here — a check that lives in one caller
 * is a check the next caller forgets.
 */
export default async function MembersPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const session = await requireIdentity();
  const { slug } = await params;

  const membership = await membershipForSlug(session.identityId, slug);
  if (!membership) notFound();

  const mayManage = can(membership.role as StaffRole, "manageStaff");

  const members = await listMembers(membership.tenantId);
  const invitations = mayManage
    ? await pendingInvitations(membership.tenantId)
    : [];

  return (
    <>
      <PageHeader
        eyebrow={
          <Link href={`/workspaces/${slug}`} className="hover:text-emerald-400">
            ← {membership.tenantName}
          </Link>
        }
        title="Invite users"
        description={
          mayManage
            ? "Manage who can access this workspace and invite new people."
            : "People with access to this workspace."
        }
      />

      {mayManage ? (
        <section className="mb-6">
          <SectionLabel>Invite somebody</SectionLabel>
          <p className="mb-3 text-[13px] leading-relaxed text-zinc-500">
            An invitation is a link, and the link is the secret. It works
            once, it expires, and anybody who is signed in may accept it —
            so send it to the person you mean.
          </p>
          <InviteForm slug={slug} />
        </section>
      ) : null}

      <MemberList
        slug={slug}
        canManage={mayManage}
        yourIdentityId={session.identityId}
        members={members.map((member) => ({
          identityId: member.identityId,
          email: member.email,
          fullName: member.fullName,
          role: member.role,
          status: member.status,
          // Serialised for the client: a Date cannot cross the
          // server/client boundary as a Date.
          lastUsedAt: member.lastUsedAt?.toISOString() ?? null,
          joinedAt: member.joinedAt.toISOString(),
        }))}
        invitations={invitations.map((invitation) => ({
          id: invitation.id,
          email: invitation.email,
          role: invitation.role,
          status: invitation.status,
          expiresAt: invitation.expiresAt.toISOString(),
          createdAt: invitation.createdAt.toISOString(),
        }))}
      />
    </>
  );
}
