"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  DataTable,
  FormError,
  Panel,
  StatusPill,
  type DataTableColumn,
} from "@/components/platform/ui";
import { Button } from "@/components/ui";
import type { StatusTone } from "@/lib/platform/tokens";

export interface StaffMember {
  identityId: string;
  email: string;
  fullName: string;
  role: string;
  status: string;
  lastUsedAt: string | null;
  joinedAt: string;
}

export interface StaffInvitation {
  id: string;
  email: string;
  role: string;
  status: string;
  expiresAt: string;
  createdAt: string;
}

const ROLES = ["viewer", "technician", "accountant", "manager", "admin"] as const;

const ROLE_LABELS: Record<string, string> = {
  viewer: "Viewer",
  technician: "Technician",
  accountant: "Accountant",
  manager: "Manager",
  admin: "Administrator",
};

function roleLabel(role: string): string {
  return ROLE_LABELS[role] ?? role.replace(/_/g, " ");
}

function statusTone(status: string): StatusTone {
  if (status === "active" || status === "accepted") return "ok";
  if (status === "pending" || status === "invited") return "warn";
  if (status === "disabled" || status === "suspended") return "danger";
  return "neutral";
}

function formatDate(value: string | null): string {
  if (!value) return "Never";
  return new Date(value).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

const FIELD =
  "rounded-xl border border-platform-line bg-platform-panel px-2.5 py-1.5 text-[12.5px] text-platform-ink outline-none transition focus:border-platform-accent focus:ring-2 focus:ring-platform-accent/15";

export function StaffManager({
  slug,
  canManage,
  yourIdentityId,
  members,
  invitations,
}: {
  slug: string;
  canManage: boolean;
  yourIdentityId: string;
  members: StaffMember[];
  invitations: StaffInvitation[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<string>("viewer");
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteResult, setInviteResult] = useState<{
    acceptUrl: string;
    emailSent: boolean;
    email: string;
  } | null>(null);

  const activeAdministrators = members.filter(
    (member) => member.role === "admin" && member.status === "active",
  ).length;

  async function act(
    identityId: string,
    method: "PATCH" | "DELETE",
    body?: Record<string, unknown>,
  ) {
    setBusy(identityId);
    setError(null);

    try {
      const response = await fetch(
        `/api/organisations/${slug}/members/${identityId}`,
        {
          method,
          credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: body ? JSON.stringify(body) : undefined,
        },
      );

      const data = (await response.json().catch(() => ({}))) as {
        message?: string;
      };

      if (!response.ok) {
        setError(data.message ?? "That change could not be made.");
        setBusy(null);
        return;
      }

      setBusy(null);
      router.refresh();
    } catch {
      setError("We could not reach the server. Please try again.");
      setBusy(null);
    }
  }

  async function revokeInvitation(invitationId: string) {
    setBusy(invitationId);
    setError(null);

    try {
      const response = await fetch(
        `/api/organisations/${slug}/invites/${invitationId}`,
        {
          method: "DELETE",
          credentials: "same-origin",
        },
      );

      const data = (await response.json().catch(() => ({}))) as {
        message?: string;
      };

      if (!response.ok) {
        setError(data.message ?? "That invitation could not be revoked.");
        setBusy(null);
        return;
      }

      setBusy(null);
      router.refresh();
    } catch {
      setError("We could not reach the server. Please try again.");
      setBusy(null);
    }
  }

  async function invite(event: React.FormEvent) {
    event.preventDefault();
    setInviteBusy(true);
    setInviteError(null);
    setInviteResult(null);

    try {
      const response = await fetch(`/api/organisations/${slug}/invites`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, role: inviteRole }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        acceptUrl?: string;
        emailSent?: boolean;
        email?: string;
        message?: string;
      };

      if (!response.ok || !data.acceptUrl) {
        setInviteError(data.message ?? "We could not create that invitation.");
        setInviteBusy(false);
        return;
      }

      setInviteResult({
        acceptUrl: data.acceptUrl,
        emailSent: Boolean(data.emailSent),
        email: data.email ?? email,
      });
      setEmail("");
      setInviteBusy(false);
      router.refresh();
    } catch {
      setInviteError("We could not reach the server. Please try again.");
      setInviteBusy(false);
    }
  }

  const memberColumns: Array<DataTableColumn<StaffMember>> = [
    {
      key: "person",
      header: "Person",
      render: (member) => (
        <div>
          <div className="font-medium text-platform-ink">
            {member.fullName}
            {member.identityId === yourIdentityId ? (
              <span className="ml-2 text-[11.5px] font-normal text-platform-faint">
                (you)
              </span>
            ) : null}
          </div>
          <div className="mt-0.5 text-[12px] text-platform-faint">
            {member.email}
          </div>
        </div>
      ),
    },
    {
      key: "role",
      header: "Role",
      render: (member) => {
        const soleAdministrator =
          member.role === "admin" && activeAdministrators <= 1;
        if (!canManage) {
          return (
            <span className="text-platform-muted">{roleLabel(member.role)}</span>
          );
        }
        return (
          <select
            value={member.role}
            disabled={busy === member.identityId || soleAdministrator}
            onChange={(event) =>
              void act(member.identityId, "PATCH", {
                role: event.target.value,
              })
            }
            aria-label={`Role for ${member.fullName}`}
            title={
              soleAdministrator
                ? "They are the only administrator. Promote another administrator first."
                : undefined
            }
            className={FIELD}
          >
            {ROLES.map((role) => (
              <option key={role} value={role}>
                {roleLabel(role)}
              </option>
            ))}
          </select>
        );
      },
    },
    {
      key: "status",
      header: "Status",
      render: (member) => (
        <StatusPill tone={statusTone(member.status)}>
          {member.status === "active" ? "Active" : member.status}
        </StatusPill>
      ),
    },
    {
      key: "lastUsed",
      header: "Last used",
      hideBelow: "md",
      render: (member) => (
        <span className="text-platform-muted">
          {formatDate(member.lastUsedAt)}
        </span>
      ),
    },
    {
      key: "joined",
      header: "Joined",
      hideBelow: "lg",
      render: (member) => (
        <span className="text-platform-muted">
          {formatDate(member.joinedAt)}
        </span>
      ),
    },
  ];

  if (canManage) {
    memberColumns.push({
      key: "actions",
      header: "",
      align: "right",
      render: (member) => {
        const soleAdministrator =
          member.role === "admin" && activeAdministrators <= 1;
        return (
          <Button
            type="button"
            variant="danger"
            disabled={busy === member.identityId || soleAdministrator}
            onClick={() => void act(member.identityId, "DELETE")}
            title={
              soleAdministrator
                ? "They are the only administrator"
                : "Remove from this workspace"
            }
          >
            Remove
          </Button>
        );
      },
    });
  }

  const invitationColumns: Array<DataTableColumn<StaffInvitation>> = [
    {
      key: "email",
      header: "Invited",
      render: (invitation) => (
        <span className="font-medium text-platform-ink">{invitation.email}</span>
      ),
    },
    {
      key: "role",
      header: "Role",
      render: (invitation) => (
        <span className="text-platform-muted">{roleLabel(invitation.role)}</span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (invitation) => {
        const expired = new Date(invitation.expiresAt).getTime() <= Date.now();
        return (
          <StatusPill tone={expired ? "danger" : statusTone(invitation.status)}>
            {expired ? "expired" : invitation.status}
          </StatusPill>
        );
      },
    },
    {
      key: "expires",
      header: "Expires",
      hideBelow: "md",
      render: (invitation) => (
        <span className="text-platform-muted">
          {formatDate(invitation.expiresAt)}
        </span>
      ),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (invitation) => (
        <Button
          type="button"
          variant="danger"
          disabled={busy === invitation.id}
          onClick={() => void revokeInvitation(invitation.id)}
          title="Stop this invitation link from working"
        >
          Revoke
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <FormError message={error} />

      {canManage ? (
        <Panel
          title="Invite a colleague"
          description="They get a one-time link to join this organisation with the role you choose."
          tone="accent"
        >
          <form
            onSubmit={invite}
            className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_180px_auto] sm:items-end"
          >
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-medium text-platform-ink">
                Email address
              </span>
              <input
                type="email"
                name="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="colleague@example.co.ke"
                required
                className="w-full rounded-xl border border-platform-line bg-platform-panel px-3 py-2 text-[13.5px] text-platform-ink placeholder:text-platform-faint outline-none transition focus:border-platform-accent focus:ring-2 focus:ring-platform-accent/15"
              />
            </label>

            <label className="block">
              <span className="mb-1.5 block text-[13px] font-medium text-platform-ink">
                Role
              </span>
              <select
                name="role"
                value={inviteRole}
                onChange={(event) => setInviteRole(event.target.value)}
                className="w-full rounded-xl border border-platform-line bg-platform-panel px-3 py-2 text-[13.5px] text-platform-ink outline-none transition focus:border-platform-accent focus:ring-2 focus:ring-platform-accent/15"
              >
                {ROLES.map((role) => (
                  <option key={role} value={role}>
                    {roleLabel(role)}
                  </option>
                ))}
              </select>
            </label>

            <Button
              type="submit"
              disabled={inviteBusy || email.trim().length < 3}
            >
              {inviteBusy ? "Inviting…" : "Send invitation"}
            </Button>
          </form>

          <FormError message={inviteError} className="mt-3" />

          {inviteResult ? (
            <div className="mt-3 rounded-xl border border-platform-ok/35 bg-platform-ok/10 px-4 py-3.5">
              <p className="text-[13px] leading-relaxed text-platform-ink">
                Invitation created for {inviteResult.email}.{" "}
                {inviteResult.emailSent
                  ? "We emailed it."
                  : "The email could not be sent, so copy the link below."}
              </p>
              <div className="mt-2.5 flex items-center gap-2">
                <input
                  readOnly
                  value={inviteResult.acceptUrl}
                  aria-label="The invitation link"
                  className="min-w-0 flex-1 rounded-xl border border-platform-line bg-platform-panel px-3 py-2 font-mono text-[12px] text-platform-muted"
                  onFocus={(event) => event.currentTarget.select()}
                />
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    void navigator.clipboard?.writeText(inviteResult.acceptUrl);
                  }}
                >
                  Copy
                </Button>
              </div>
            </div>
          ) : null}

          <p className="mt-3 text-[12px] leading-relaxed text-platform-muted">
            The link is the secret. It works once, it expires, and anybody who
            is signed in may accept it. Send it to the person you mean.
          </p>
        </Panel>
      ) : (
        <Panel title="Invitations" description="Only administrators can invite or remove staff.">
          <p className="text-[13px] leading-relaxed text-platform-muted">
            You can see who has access to this organisation. Ask an
            administrator to change roles, invite somebody or remove a member.
          </p>
        </Panel>
      )}

      <Panel
        title={`Members (${members.length})`}
        description="People with access to this organisation and their roles."
        bodyClassName="px-0 pb-0 sm:px-0 sm:pb-0"
      >
        <DataTable
          columns={memberColumns}
          rows={members}
          rowKey={(member) => member.identityId}
          caption="Workspace members"
          empty="No staff accounts yet."
        />
      </Panel>

      {canManage ? (
        <Panel
          title={`Invitations (${invitations.length})`}
          description="Invitation links that are still pending. Revoke a link to stop it working."
          bodyClassName="px-0 pb-0 sm:px-0 sm:pb-0"
        >
          <DataTable
            columns={invitationColumns}
            rows={invitations}
            rowKey={(invitation) => invitation.id}
            caption="Staff invitations"
            empty="No invitations yet."
          />
        </Panel>
      ) : null}

      <Panel
        title="What each role can do"
        description="Roles decide what a staff member can open and change in the console."
      >
        <dl className="grid gap-3 text-[13px] sm:grid-cols-2">
          <div>
            <dt className="font-medium text-platform-ink">Administrator</dt>
            <dd className="mt-0.5 text-platform-muted">
              Everything, including staff, settings and integrations.
            </dd>
          </div>
          <div>
            <dt className="font-medium text-platform-ink">Manager</dt>
            <dd className="mt-0.5 text-platform-muted">
              Everything except staff management.
            </dd>
          </div>
          <div>
            <dt className="font-medium text-platform-ink">Accountant</dt>
            <dd className="mt-0.5 text-platform-muted">
              Bills, payments, reports and tickets, without network changes.
            </dd>
          </div>
          <div>
            <dt className="font-medium text-platform-ink">Technician</dt>
            <dd className="mt-0.5 text-platform-muted">
              Subscribers, installations, routers and tickets, without billing.
            </dd>
          </div>
          <div>
            <dt className="font-medium text-platform-ink">Viewer</dt>
            <dd className="mt-0.5 text-platform-muted">
              Read-only access to the dashboard.
            </dd>
          </div>
        </dl>
      </Panel>
    </div>
  );
}
