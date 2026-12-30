import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import {
  describeProvision,
  filterAccounts,
  formatAccountDate,
  formatBytes,
  loadAccessAccounts,
  loadAccountOptions,
  parseAccountFilters,
  summariseAccounts,
  type AccountStatus,
} from "@/lib/access-accounts";
import { PanelProblem } from "@/components/panel-status";
import { loadTogether } from "@/lib/safe-load";
import {
  DataTable,
  EmptyState,
  PageHeader,
  Panel,
  StatusPill,
} from "@/components/platform/ui";
import { AccessAccountCreateForm } from "@/components/access-account-create-form";

const FIELD =
  "rounded-xl border border-platform-line bg-platform-panel px-3 py-2 text-[13px] text-platform-ink placeholder:text-platform-faint outline-none transition focus:border-platform-accent focus:ring-2 focus:ring-platform-accent/15";

export const dynamic = "force-dynamic";

/**
 * The access accounts.
 *
 * The username and the password every subscriber dials in with, and the
 * state of each one: who it belongs to, whether it can connect, when it
 * was last seen on the network, and where the password is.
 *
 * WHY THIS IS NOT THE ROUTER SCREEN
 *
 * /dashboard/access is the router's view: it reads the MikroTik and
 * compares what is on the box with what the platform expects. It answers
 * "is the router in step with the records".
 *
 * This is the operator's view. It answers "which accounts do I have, which
 * of them are switched off, and what is the password for the customer who
 * has just phoned" — and it has to answer those questions when the router
 * is down, which is exactly when they are asked. So the two screens are
 * separate, and this one reads the platform's own records.
 *
 * ONE ROW IS A LINE, NOT A TOOLBAR
 *
 * Every account used to carry five buttons and a password form in its own
 * row. A list of forty accounts was a wall of buttons, and the reader
 * could not find the account they came for. The row now says what the
 * account is and opens it; the buttons live on the account's own page,
 * one per action, where there is room to say what each one does.
 *
 * THE FILTERS ARE IN THE URL
 *
 * A filter is a GET, so the list is a link. An operator can send a
 * colleague "the accounts at Westlands that have never logged in" and the
 * colleague opens the same list. The form is a plain form: it works with
 * JavaScript switched off, on a phone in a server room, on the way to a
 * customer whose line is down.
 */
export default async function AccountsPage({
  searchParams,
}: {
  searchParams: Promise<{
    status?: string;
    site?: string;
    plan?: string;
    never?: string;
    q?: string;
    accessType?: string;
  }>;
}) {
  const session = await requireStaff("/dashboard/accounts");
  const params = await searchParams;

  const filters = parseAccountFilters(params);

  const loaded = await loadTogether([
    loadAccessAccounts(session.tenantId),
    loadAccountOptions(session.tenantId),
  ] as const);

  const header = (
    <PageHeader
      title="Access accounts"
      description="The username and password every subscriber dials in with, and what each one has been doing"
      actions={
        <Link
          href="/dashboard/network-operations?view=router-accounts"
          className="inline-flex h-9 items-center justify-center rounded-xl border border-platform-line bg-platform-panel px-3.5 text-[13px] font-medium text-platform-ink transition-colors hover:border-platform-accent/50 hover:bg-platform-accent/[0.04]"
        >
          Compare with routers
        </Link>
      }
    />
  );

  if (!loaded.ok) {
    return (
      <>
        {header}
        <PanelProblem label="Access accounts" />
      </>
    );
  }

  const [accounts, options] = loaded.value;

  const shown = filterAccounts(accounts, filters);
  const summary = summariseAccounts(accounts);

  return (
    <>
      {header}

      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {[
          { label: "Accounts", value: summary.total, hint: "Every account on this platform" },
          { label: "Active", value: summary.active, hint: "In service and projected" },
          { label: "Disabled", value: summary.disabled, hint: "Switched off, or suspended" },
          { label: "Never logged in", value: summary.neverLoggedIn, hint: "Never seen on the network" },
          { label: "New this week", value: summary.newThisWeek, hint: "Created in the last seven days" },
          { label: "Total bytes", value: formatBytes(summary.bytesIn + summary.bytesOut), hint: "In and out, over every session" },
        ].map((stat) => (
          <div
            key={stat.label}
            className="rounded-2xl border border-platform-line bg-platform-panel p-4 shadow-console"
          >
            <div className="text-[11px] font-medium uppercase tracking-wide text-platform-faint">
              {stat.label}
            </div>
            <div className="mt-1 text-[22px] font-medium leading-none tabular-nums text-platform-ink">
              {stat.value}
            </div>
            <div className="mt-1.5 text-[12px] text-platform-muted">{stat.hint}</div>
          </div>
        ))}
      </div>

      <Panel
        className="mb-6"
        title="Find an account"
        description="The list is a link: whatever is set here is in the address bar"
        bodyClassName="gap-3"
      >
        <form method="get" action="/dashboard/accounts" className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="flex flex-col gap-1.5">
              <span className="text-[12px] font-medium text-platform-muted">State</span>
              <select name="status" defaultValue={filters.status} className={FIELD}>
                <option value="all">Every account</option>
                <option value="active">Active</option>
                <option value="disabled">Disabled</option>
                <option value="expired">Expired</option>
                <option value="unknown">Unknown</option>
              </select>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-[12px] font-medium text-platform-muted">Site</span>
              <select name="site" defaultValue={filters.siteId ?? ""} className={FIELD}>
                <option value="">Every site</option>
                {options.sites.map((site) => (
                  <option key={site.id} value={site.id}>
                    {site.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-[12px] font-medium text-platform-muted">Plan</span>
              <select name="plan" defaultValue={filters.planId ?? ""} className={FIELD}>
                <option value="">Every plan</option>
                {options.plans.map((plan) => (
                  <option key={plan.id} value={plan.id}>
                    {plan.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-[12px] font-medium text-platform-muted">Access type</span>
              <select name="accessType" defaultValue={filters.accessType ?? ""} className={FIELD}>
                <option value="">Both kinds</option>
                <option value="pppoe">PPPoE secrets</option>
                <option value="hotspot">Hotspot users</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-[16rem] flex-1">
              <label className="flex flex-col gap-1.5">
                <span className="text-[12px] font-medium text-platform-muted">Search</span>
                <input
                  name="q"
                  defaultValue={filters.search}
                  placeholder="username or subscriber name"
                  className={FIELD}
                />
                <span className="text-[11px] text-platform-faint">
                  The username, the subscriber&apos;s name or their account number
                </span>
              </label>
            </div>

            <label className="flex items-center gap-3 pb-2 text-[12px] text-platform-muted">
              <input
                type="checkbox"
                name="never"
                value="1"
                defaultChecked={filters.neverLoggedIn}
                className="h-3.5 w-3.5 rounded border-platform-rule bg-platform-panel accent-platform-accent"
              />
              Only accounts that have never logged in
            </label>

            <button
              type="submit"
              className="rounded-xl bg-platform-accent px-3 py-2 text-sm font-medium text-platform-accent-contrast transition-colors hover:bg-platform-accent-strong"
            >
              Apply the filters
            </button>

            <Link
              href="/dashboard/accounts"
              className="rounded-xl border border-platform-line px-3 py-2 text-sm text-platform-muted transition-colors hover:border-platform-rule hover:text-platform-ink"
            >
              Clear
            </Link>
          </div>
        </form>
      </Panel>

      <Panel
        className="mb-6"
        title="Accounts"
        description={
          accounts.length === 0
            ? "No access accounts have been created yet."
            : shown.length === accounts.length
              ? "Every account on this platform. Open one to see it in full, or to change it."
              : `${shown.length} of ${accounts.length} accounts. Open one to see it in full, or to change it.`
        }
      >
        {shown.length === 0 ? (
          <EmptyState
            message={
              accounts.length === 0
                ? "There are no access accounts yet. Create one below, or add an account from a subscriber."
                : "No account matches those filters. Clear them and try again."
            }
          />
        ) : (
          <DataTable
            columns={[
              {
                key: "account",
                header: "Account",
                render: (account: (typeof shown)[number]) => (
                  <div>
                    <Link
                      href={`/dashboard/accounts/${account.id}`}
                      className="font-mono text-[13px] text-platform-ink underline-offset-2 hover:text-platform-accent hover:underline"
                    >
                      {account.username}
                    </Link>
                    <div className="mt-1">
                      <StatusPill tone={account.accessType === "pppoe" ? "ok" : "warn"}>
                        {account.accessType}
                      </StatusPill>
                    </div>
                  </div>
                ),
              },
              {
                key: "subscriber",
                header: "Subscriber",
                render: (account: (typeof shown)[number]) => (
                  <div>
                    <span className="text-platform-muted">
                      {account.subscriberName ?? "unassigned"}
                    </span>
                    <div className="font-mono text-[10px] text-platform-faint">
                      {account.accountNumber ?? "—"}
                    </div>
                  </div>
                ),
              },
              {
                key: "plan",
                header: "Plan",
                hideBelow: "lg",
                render: (account: (typeof shown)[number]) => (
                  <span className="text-platform-muted">{account.planName}</span>
                ),
              },
              {
                key: "state",
                header: "State",
                render: (account: (typeof shown)[number]) => (
                  <div>
                    <StatusBadge status={account.status} />
                    <ProvisionLine
                      state={account.provisionState}
                      error={account.provisionError}
                    />
                  </div>
                ),
              },
              {
                key: "password",
                header: "Password",
                hideBelow: "md",
                render: (account: (typeof shown)[number]) => (
                  <span className="text-[11px]">
                    {account.hasPassword ? (
                      <span className="text-platform-ok">set</span>
                    ) : (
                      <span className="text-platform-warn">not set</span>
                    )}
                  </span>
                ),
              },
              {
                key: "lastSeen",
                header: "Last seen",
                hideBelow: "sm",
                render: (account: (typeof shown)[number]) => (
                  <span className="text-[11px] text-platform-muted">
                    {account.lastLoginAt ? (
                      <>
                        {formatAccountDate(account.lastLoginAt)}
                        <div className="text-[10px] text-platform-faint">
                          {account.lastSeenRouter ?? "—"}
                        </div>
                      </>
                    ) : (
                      <span className="text-platform-faint">never</span>
                    )}
                  </span>
                ),
              },
              {
                key: "bytes",
                header: "Bytes in / out",
                align: "right",
                hideBelow: "lg",
                render: (account: (typeof shown)[number]) => (
                  <span className="font-mono text-[11px] text-platform-muted tabular-nums">
                    {formatBytes(account.bytesIn)} / {formatBytes(account.bytesOut)}
                  </span>
                ),
              },
              {
                key: "open",
                header: "",
                align: "right",
                render: (account: (typeof shown)[number]) => (
                  <Link
                    href={`/dashboard/accounts/${account.id}`}
                    className="whitespace-nowrap text-[11px] text-platform-muted underline-offset-2 transition-colors hover:text-platform-accent hover:underline"
                  >
                    Open
                  </Link>
                ),
              },
            ]}
            rows={shown}
            rowKey={(account: (typeof shown)[number]) => account.id}
            empty={
              accounts.length === 0
                ? "There are no access accounts yet. Create one below, or add an account from a subscriber."
                : "No account matches those filters."
            }
          />
        )}
      </Panel>

      <Panel
        title="Create an access account"
        description="A username, a password and a subscriber. The platform encrypts the password and provisions the account the way it does for any other subscriber."
      >
        {options.subscribers.length === 0 ? (
          <EmptyState message="There are no subscribers yet. Add one first, then give them an account." />
        ) : (
          <AccessAccountCreateForm
            subscribers={options.subscribers}
            routers={options.routers}
          />
        )}
      </Panel>
    </>
  );
}

/**
 * The state of an account.
 *
 * The UI kit's badge tones are fixed, so the mapping is here rather than
 * in the kit: a disabled account is a deliberate state, which is why it
 * wears the attention colour rather than the danger one, and an expired
 * account wears the danger colour because there is nothing left to do
 * about it.
 */
function StatusBadge({ status }: { status: AccountStatus }) {
  const label = {
    active: "active",
    disabled: "disabled",
    expired: "expired",
    unknown: "unknown",
  }[status];

  const pillTone =
    status === "active"
      ? "ok"
      : status === "disabled"
        ? "warn"
        : status === "expired"
          ? "danger"
          : "neutral";
  return <StatusPill tone={pillTone}>{label}</StatusPill>;
}

/**
 * A second, quieter line under the state: what the routers have.
 *
 * It is not the account's state — an active account is active whether or
 * not a router was reachable — so it does not wear a second badge. It is
 * one word, and the word for a router that was switched off is "Offline",
 * not "failed".
 */
function ProvisionLine({
  state,
  error,
}: {
  state: string | null;
  error: string | null;
}) {
  const reading = describeProvision({ provisionState: state, provisionError: error });
  if (!reading) return null;

  const tone =
    reading.tone === "warn"
      ? "text-platform-warn"
      : reading.tone === "good"
        ? "text-platform-faint"
        : "text-platform-faint";

  return <div className={`mt-1 text-[10px] ${tone}`}>{reading.label}</div>;
}
