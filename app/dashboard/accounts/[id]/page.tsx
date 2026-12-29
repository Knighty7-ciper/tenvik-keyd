import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import {
  describeProvision,
  formatAccountDate,
  formatBytes,
  loadAccessAccounts,
  type AccountStatus,
} from "@/lib/access-accounts";
import { PanelProblem } from "@/components/panel-status";
import { loadTogether } from "@/lib/safe-load";
import { Card, PageHeader, StatStrip } from "@/components/ui";
import { AccessAccountActions } from "@/components/access-account-actions";

export const dynamic = "force-dynamic";

/**
 * One access account.
 *
 * This is the screen an operator is on when a customer rings and says the
 * internet will not connect. It answers four questions in the order they
 * are asked:
 *
 *   who is this        the subscriber, their number, their site
 *   can they connect   the state, the password, the projection
 *   what have they used  sessions, bytes, when they were last seen
 *   what can I do      reset the password, switch it off, push it out again
 *
 * The list used to carry every one of those actions in every row. Forty
 * accounts meant two hundred buttons and a password form under each one.
 * The action belongs to the account, so it is on the account's page, one
 * button per line, with room to say what it does and what happened.
 *
 * THE ACTIONS STILL WORK WITHOUT THE ROUTER
 *
 * Every action here reads and writes the platform's own records first,
 * and the router is told afterwards. When the router is off, the operator
 * can still read the password, switch an account off and see what the
 * platform holds. The result says plainly which routers were not told.
 */
export default async function AccountDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await requireStaff(`/dashboard/accounts/${id}`);

  const loaded = await loadTogether([loadAccessAccounts(session.tenantId)] as const);

  if (!loaded.ok) {
    return (
      <>
        <PageHeader title="Access account" />
        <PanelProblem label="Access account" />
      </>
    );
  }

  const [accounts] = loaded.value;
  const account = accounts.find((candidate) => candidate.id === id);

  if (!account) notFound();

  const canReveal = session.role === "admin" || session.role === "manager";
  const provision = describeProvision(account);

  return (
    <>
      <PageHeader
        eyebrow={
          <>
            <Link
              href="/dashboard/accounts"
              className="text-platform-ok underline-offset-2 hover:underline"
            >
              Access accounts
            </Link>
            <span className="ml-2 text-platform-faint">/</span>
            <span className="ml-2 text-platform-faint">{account.accessType}</span>
          </>
        }
        title={account.username}
        description={`${account.subscriberName ?? "Unassigned"} · ${
          account.accountNumber ?? "no account number"
        } · ${account.planName}`}
        action={
          <Link
            href="/dashboard/accounts"
            className="rounded-xl border border-platform-line px-3 py-2 text-sm text-platform-muted transition-colors hover:border-platform-rule hover:text-platform-ink"
          >
            Back to the list
          </Link>
        }
      />

      <StatStrip
        className="mb-6"
        stats={[
          {
            label: "State",
            value: STATE_LABEL[account.status],
            tone:
              account.status === "active"
                ? "good"
                : account.status === "disabled"
                  ? "warn"
                  : account.status === "expired"
                    ? "bad"
                    : "neutral",
            hint: `Subscription is ${account.subscriptionStatus}`,
          },
          {
            label: "Last login",
            value: account.lastLoginAt ? formatAccountDate(account.lastLoginAt) : "never",
            hint: account.lastSeenRouter ?? "Never seen on a router",
          },
          {
            label: "Sessions",
            value: account.sessions,
            hint: "How many times it has connected",
          },
          {
            label: "Data in / out",
            value: `${formatBytes(account.bytesIn)} / ${formatBytes(account.bytesOut)}`,
            hint: "Over every session",
          },
        ]}
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
        <Card
          title="The account"
          description="What the platform holds, whether or not a router is reachable"
          bodyClassName="gap-0"
        >
          <dl className="divide-y divide-platform-line/70">
            <Fact label="Username" mono value={account.username} />
            <Fact
              label="Password"
              value={
                account.hasPassword
                  ? "Stored and encrypted"
                  : "Not set — the subscriber cannot connect"
              }
              tone={account.hasPassword ? "good" : "warn"}
            />
            <Fact
              label="Password changed"
              value={
                account.passwordChangedAt
                  ? formatAccountDate(account.passwordChangedAt)
                  : "Never, since the platform started recording it"
              }
            />
            <Fact
              label="Access type"
              value={
                account.accessType === "hotspot" ? "Hotspot user" : "PPPoE secret"
              }
            />
            <Fact label="Plan" value={account.planName} />
            <Fact
              label="Subscriber"
              value={account.subscriberName ?? "Unassigned"}
              detail={account.accountNumber ?? undefined}
            />
            <Fact label="Site" value={account.siteName ?? "No site set"} />
            <Fact
              label="On the network"
              value={provision?.label ?? "Not sent yet"}
              detail={provision?.detail ?? undefined}
              tone={
                provision?.tone === "warn"
                  ? "warn"
                  : provision?.tone === "good"
                    ? "good"
                    : "plain"
              }
            />
            <Fact
              label="Last seen on"
              value={account.lastSeenRouter ?? "Never on a router"}
              detail={
                account.lastSeenAt
                  ? `${account.lastSeenSite ?? account.siteName ?? "—"} · ${formatAccountDate(
                      account.lastSeenAt,
                    )}`
                  : "No session has been logged for this account"
              }
            />
            <Fact
              label="Created"
              value={formatAccountDate(account.createdAt)}
            />
          </dl>
        </Card>

        <div className="flex flex-col gap-6">
          <Card
            title="Change this account"
            description="Each action tells you what happened, including any router that was not told"
            bodyClassName="items-start"
          >
            <AccessAccountActions
              accountId={account.id}
              username={account.username}
              status={account.status}
              hasPassword={account.hasPassword}
              canReveal={canReveal}
            />
          </Card>

          <Card
            title="What this does to the network"
            description="The record is changed here first, then the routers are told"
          >
            <ul className="space-y-2 text-[12.5px] leading-relaxed text-platform-muted">
              <li>
                <span className="text-platform-ink">Reset password</span> makes a new
                password, promotes it to the radius projection and pushes the
                account out again. The new password is shown once.
              </li>
              <li>
                <span className="text-platform-ink">Disable</span> stops the account
                connecting. The subscriber keeps the plan and the bill.
              </li>
              <li>
                <span className="text-platform-ink">Re-provision</span> sends the
                account to the routers again, for a router that was replaced or
                reset.
              </li>
              <li>
                <span className="text-platform-ink">Delete</span> removes the
                username and password. The subscriber, the plan and the billing
                stay.
              </li>
              <li className="text-platform-faint">
                None of these needs the router to be up. An action that could
                not reach a router says so, and it is safe to run again.
              </li>
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}

const STATE_LABEL: Record<AccountStatus, string> = {
  active: "Active",
  disabled: "Disabled",
  expired: "Expired",
  unknown: "Unknown",
};

/**
 * One line of the fact list.
 *
 * The label is the narrow column and the value is the wide one, so a
 * reader scans down the values rather than across the labels. `mono` is
 * for a value the subscriber or the operator will type.
 */
function Fact({
  label,
  value,
  detail,
  tone = "plain",
  mono = false,
}: {
  label: string;
  value: string;
  detail?: string;
  tone?: "plain" | "good" | "warn";
  mono?: boolean;
}) {
  const toneClass =
    tone === "good" ? "text-platform-ok" : tone === "warn" ? "text-platform-warn" : "text-platform-ink";

  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-2.5">
      <dt className="text-[12px] text-platform-faint">{label}</dt>
      <dd className="min-w-0 text-right">
        <span
          className={`text-[13px] ${toneClass} ${
            mono ? "font-mono text-[12.5px]" : ""
          }`}
        >
          {value}
        </span>
        {detail ? (
          <div className="text-[11px] text-platform-faint">{detail}</div>
        ) : null}
      </dd>
    </div>
  );
}
