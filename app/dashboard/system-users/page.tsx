import { requireStaff } from "@/lib/auth";
import { withTenant } from "@/lib/db";
import { listMembers } from "@/lib/identity";
import { pendingInvitations } from "@/lib/invitations";
import { can } from "@/lib/routes";
import { PageHeader } from "@/components/platform/ui";
import { PanelProblem } from "@/components/panel-status";
import { StaffManager } from "@/components/staff-manager";
import { loadTogether } from "@/lib/safe-load";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Staff — Tenvik",
};

/**
 * Staff management.
 *
 * The people in this organisation, their roles and the invitations that
 * are still outstanding. Reading the list needs a staff session; changing
 * a role, inviting somebody or removing a member needs the manageStaff
 * permission. The APIs enforce that, including the rule that the last
 * administrator cannot be demoted or removed.
 */
export default async function StaffPage() {
  const session = await requireStaff("/dashboard/system-users");
  const mayManage = can(session.role, "manageStaff");

  const loaded = await loadTogether([
    withTenant(session.tenantId, (tx) =>
      tx.tenant.findUnique({
        where: { id: session.tenantId },
        select: { slug: true },
      }),
    ),
    listMembers(session.tenantId),
    mayManage ? pendingInvitations(session.tenantId) : Promise.resolve([]),
  ] as const);

  const header = (
    <PageHeader
      title="Staff"
      description={
        mayManage
          ? "People with access to this organisation, their roles and pending invitations."
          : "People with access to this organisation and their roles."
      }
    />
  );

  if (!loaded.ok) {
    return (
      <>
        {header}
        <PanelProblem label="Staff" />
      </>
    );
  }

  const [tenant, members, invitations] = loaded.value;

  if (!tenant) {
    return (
      <>
        {header}
        <PanelProblem label="Staff" />
      </>
    );
  }

  return (
    <>
      {header}
      <StaffManager
        slug={tenant.slug}
        canManage={mayManage}
        yourIdentityId={session.identityId}
        members={members.map((member) => ({
          identityId: member.identityId,
          email: member.email,
          fullName: member.fullName,
          role: member.role,
          status: member.status,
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
