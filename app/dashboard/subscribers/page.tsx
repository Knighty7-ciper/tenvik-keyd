import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { can } from "@/lib/routes";
import {
  listSubscribers,
  subscriberFacts,
  type SubscriberListFilters,
} from "@/lib/data";
import { loadAccessAccounts, describeProvision } from "@/lib/access-accounts";
import { load, loadTogether } from "@/lib/safe-load";
import {
  METRICS,
  countMetric,
  matchesMetric,
  selectMetric,
  subscriberState,
  type SubscriberFacts,
  type SubscriberMetric,
} from "@/lib/subscriber-metrics";
import { SubscriberRowActions } from "@/components/subscriber-row-actions";
import { AutoRefresh } from "@/components/auto-refresh";
import { formatMoney } from "@/lib/analytics";
import {
  accessTypeLabel,
  describeSubscriberStatus,
  formatDay,
  formatExpiry,
} from "@/lib/console/format";
import { trialDaysRemaining } from "@/lib/billing/trial";
import {
  DataTable,
  EmptyState,
  PageHeader,
  Panel,
  StatusPill,
} from "@/components/platform/ui";
import { platformFocusRing, shellTokens } from "@/lib/platform/tokens";

export const dynamic = "force-dynamic";

/** One row of the subscriber list, as the data layer returns it. */
type SubscriberRow = Awaited<ReturnType<typeof listSubscribers>>[number];
type AccessAccountRow = Awaited<ReturnType<typeof loadAccessAccounts>>[number];

const FIELD =
  "rounded-xl border border-platform-line bg-platform-panel px-3 py-2 text-[13px] text-platform-ink placeholder:text-platform-faint outline-none transition focus:border-platform-accent focus:ring-2 focus:ring-platform-accent/15";

type SummaryKey = "total" | SubscriberMetric;

const SUMMARY_CARDS: Array<{
  key: SummaryKey;
  label: string;
  tone: "ok" | "info" | "warn" | "danger" | "neutral";
}> = [
  { key: "total", label: "Total", tone: "info" },
  { key: "online", label: "Online", tone: "ok" },
  { key: "offline", label: "Offline", tone: "neutral" },
  { key: "expired", label: "Expired", tone: "danger" },
  { key: "dormant", label: "Dormant", tone: "warn" },
  { key: "deleted", label: "Deleted", tone: "neutral" },
];

const SUMMARY_DOT: Record<string, string> = {
  ok: "bg-platform-ok",
  info: "bg-platform-accent",
  warn: "bg-platform-warn",
  danger: "bg-platform-danger",
  neutral: "bg-platform-faint",
};

const SORT_OPTIONS = [
  ["newest", "Newest first"],
  ["name", "Name (A–Z)"],
  ["account", "Account number"],
  ["package", "Package"],
  ["paid_until", "Paid until (soonest)"],
] as const;

function sentenceCase(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function displayStatus(
  fact: SubscriberFacts | undefined,
  row: SubscriberRow,
  now: Date,
) {
  if (fact) return subscriberState(fact, now);
  return describeSubscriberStatus({
    status: row.status,
    isTrial: row.isTrial,
    suspendReason: row.suspendReason,
    trialDays: row.trialEndsAt ? trialDaysRemaining(row.trialEndsAt) : null,
  });
}

function matchesStatusFact(
  fact: SubscriberFacts,
  status: string | undefined,
  now: Date,
): boolean {
  if (!status || status === "all") return true;
  if (status === "online" || status === "offline" || status === "expired" || status === "dormant" || status === "deleted") {
    return matchesMetric(fact, status, now);
  }
  if (status === "trial") return fact.isTrial;
  if (status === "suspended") return fact.status === "suspended";
  if (status === "pending") return fact.status === "pending";
  return fact.status === status;
}

export default async function SubscribersPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    status?: string;
    metric?: string;
    site?: string;
    billing?: string;
    accessType?: string;
    sort?: string;
  }>;
}) {
  const { q, status, metric, site, billing, accessType, sort } = await searchParams;
  const activeSort = SORT_OPTIONS.some(([value]) => value === sort) ? sort! : "newest";
  const session = await requireStaff("/dashboard/subscribers");
  const canManage = can(session.role, "manageSubscribers");

  const loaded = await loadTogether([
    subscriberFacts(session),
    loadAccessAccounts(session.tenantId),
  ] as const);

  const header = (
    <PageHeader
      title="Subscribers"
      description="Every subscriber on record: online, offline, expired, dormant and deleted."
      actions={
        canManage ? (
          <Link
            href="/dashboard/subscribers/new"
            className={`${shellTokens.buttonPrimary} ${platformFocusRing}`}
          >
            Add subscriber
          </Link>
        ) : undefined
      }
    />
  );

  if (!loaded.ok) {
    return (
      <div className="space-y-5">
        {header}
        <Panel title="Could not load subscribers">
          <EmptyState
            title="Live data is unavailable"
            message="No subscribers are shown because the read failed. Reload the page to try again."
            action={
              <Link
                href="/dashboard/subscribers"
                className={`${shellTokens.buttonSecondary} ${platformFocusRing}`}
              >
                Reload
              </Link>
            }
          />
        </Panel>
      </div>
    );
  }

  const [allFacts, accessAccounts] = loaded.value;
  const accountsBySubscription = new Map(
    accessAccounts.map((account) => [account.id, account]),
  );

  const now = new Date();

  const activeMetric: SummaryKey =
    metric === "total"
      ? "total"
      : METRICS.some((entry) => entry.key === metric) || metric === "all"
        ? (metric as SubscriberMetric)
        : "all";

  const summaryFacts =
    accessType && accessType !== "all"
      ? allFacts.filter((fact) => fact.accessType === accessType)
      : allFacts;
  const inMetric = new Set(
    activeMetric === "all" || activeMetric === "total"
      ? allFacts.map((fact) => fact.id)
      : selectMetric(allFacts, activeMetric, now).map((fact) => fact.id),
  );

  const sites = Array.from(
    new Map(
      allFacts
        .filter((fact) => fact.siteId && fact.siteName)
        .map((fact) => [
          fact.siteId!,
          { id: fact.siteId!, name: fact.siteName! },
        ]),
    ).values(),
  ).sort((a, b) => a.name.localeCompare(b.name));

  const needle = q?.trim().toLowerCase() ?? "";
  const matchesFilters = (fact: SubscriberFacts): boolean => {
    if (activeMetric !== "all" && activeMetric !== "total" && !inMetric.has(fact.id)) return false;
    if (!matchesStatusFact(fact, status, now)) return false;
    if (accessType && accessType !== "all" && fact.accessType !== accessType) return false;
    if (site && site !== "all" && fact.siteId !== site) return false;
    if (billing === "staff" && !fact.isStaff) return false;
    if (billing === "billable" && fact.isStaff) return false;
    if (!needle) return true;
    return [
      fact.name,
      fact.accountNumber,
      fact.phone ?? "",
      fact.location ?? "",
      fact.radiusUsername,
      fact.planName,
      fact.siteName ?? "",
    ].some((value) => value.toLowerCase().includes(needle));
  };
  const matchingFacts = allFacts.filter(matchesFilters);
  const matchingCount = matchingFacts.length;

  // The list is ordered in SQL from the same set the totals counted.
  const listFilters: SubscriberListFilters = {
    ids: matchingFacts.map((fact) => fact.id),
    sort: activeSort,
  };
  const rowsLoaded = await load(listSubscribers(session, 200, listFilters));
  if (!rowsLoaded.ok) {
    return (
      <div className="space-y-5">
        {header}
        <Panel title="Could not load subscribers">
          <EmptyState
            title="Live data is unavailable"
            message="No subscribers are shown because the read failed. Reload the page to try again."
            action={
              <Link
                href="/dashboard/subscribers"
                className={`${shellTokens.buttonSecondary} ${platformFocusRing}`}
              >
                Reload
              </Link>
            }
          />
        </Panel>
      </div>
    );
  }
  const filtered = rowsLoaded.value;
  const factsById = new Map(allFacts.map((fact) => [fact.id, fact]));

  const metricLabel =
    activeMetric === "all" || activeMetric === "total"
      ? null
      : METRICS.find((entry) => entry.key === activeMetric)?.label ?? activeMetric;
  const filterCount =
    (status && status !== "all" ? 1 : 0) +
    (site && site !== "all" ? 1 : 0) +
    (billing && billing !== "all" ? 1 : 0) +
    (accessType && accessType !== "all" ? 1 : 0);
  const hasFilters = Boolean(needle) || (activeMetric !== "all" && activeMetric !== "total") || filterCount > 0;

  return (
    <div className="space-y-5">
      <AutoRefresh />
      <PageHeader
        title="Subscribers"
        description="People with internet service on this account."
        meta={
          <span>
            Showing {filtered.length} of {matchingCount}
            {activeMetric !== "all" && metricLabel ? ` · ${metricLabel}` : ""}
          </span>
        }
        actions={
          canManage ? (
            <Link
              href="/dashboard/subscribers/new"
              className={`${shellTokens.buttonPrimary} ${platformFocusRing}`}
            >
              <svg
                aria-hidden
                viewBox="0 0 20 20"
                className="h-4 w-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
              >
                <path d="M10 4.5v11M4.5 10h11" />
              </svg>
              Add subscriber
            </Link>
          ) : undefined
        }
      />

      <section
        aria-label="Subscriber totals"
        className="grid grid-cols-2 overflow-hidden rounded-2xl border border-platform-line bg-platform-panel sm:grid-cols-3 lg:grid-cols-6"
      >
        {SUMMARY_CARDS.map((card) => {
          const active = activeMetric === card.key;
          const count = card.key === "total" ? summaryFacts.length : countMetric(summaryFacts, card.key, now);
          return (
            <Link
              key={card.key}
              href={active ? "/dashboard/subscribers" : `?metric=${card.key}`}
              scroll={false}
              aria-current={active ? "true" : undefined}
              className={`border-b border-r border-platform-line px-4 py-3.5 transition-colors last:border-r-0 ${platformFocusRing} ${
                active ? "bg-platform-accent/[0.07]" : "hover:bg-platform-elevated/60"
              }`}
            >
              <span className="flex items-center gap-2 text-[12px] font-medium text-platform-muted">
                <span aria-hidden className={`h-2 w-2 rounded-full ${SUMMARY_DOT[card.tone]}`} />
                {card.label}
              </span>
              <span className="mt-1.5 block text-[24px] font-semibold leading-none tracking-[-0.02em] tabular-nums text-platform-ink">
                {count.toLocaleString("en-GB")}
              </span>
            </Link>
          );
        })}
      </section>

      <Panel>
        <form method="get" className="mb-4 space-y-2.5">
          {activeMetric !== "all" ? (
            <input type="hidden" name="metric" value={activeMetric} />
          ) : null}

          <div className="flex flex-col gap-2 sm:flex-row">
            <label className="min-w-0 flex-1">
              <span className="sr-only">Search subscribers</span>
              <input
                name="q"
                defaultValue={q ?? ""}
                placeholder="Search name, phone, account number or site"
                className={`${FIELD} w-full`}
              />
            </label>
            <button
              type="submit"
              className={`${shellTokens.buttonSecondary} shrink-0 px-4 ${platformFocusRing}`}
            >
              Apply
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label>
              <span className="sr-only">Status</span>
              <select
                name="status"
                defaultValue={status ?? "all"}
                className={FIELD}
                aria-label="Status"
              >
                {[
                  ["all", "All statuses"],
                  ["online", "Online now"],
                  ["offline", "Offline"],
                  ["expired", "Expired"],
                  ["dormant", "Dormant"],
                  ["deleted", "Deleted"],
                  ["trial", "Trial"],
                  ["suspended", "Suspended or paused"],
                  ["pending", "Pending"],
                ].map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>

            {sites.length > 0 ? (
              <label>
                <span className="sr-only">Site</span>
                <select
                  name="site"
                  defaultValue={site ?? "all"}
                  className={FIELD}
                  aria-label="Site"
                >
                  <option value="all">All sites</option>
                  {sites.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            <label>
              <span className="sr-only">Connection type</span>
              <select
                name="accessType"
                defaultValue={accessType ?? "all"}
                className={FIELD}
                aria-label="Connection type"
              >
                <option value="all">All connections</option>
                <option value="pppoe">Home (PPPoE)</option>
                <option value="hotspot">Hotspot</option>
              </select>
            </label>

            <label>
              <span className="sr-only">Account type</span>
              <select
                name="billing"
                defaultValue={billing ?? "all"}
                className={FIELD}
                aria-label="Account type"
              >
                <option value="all">All accounts</option>
                <option value="billable">Paying customers</option>
                <option value="staff">Staff (not billed)</option>
              </select>
            </label>

            <label>
              <span className="sr-only">Sort</span>
              <select
                name="sort"
                defaultValue={activeSort}
                className={FIELD}
                aria-label="Sort"
              >
                {SORT_OPTIONS.map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>

            {hasFilters ? (
              <Link
                href="/dashboard/subscribers"
                className={`inline-flex h-9 items-center px-2 text-[12.5px] font-medium text-platform-accent hover:underline ${platformFocusRing}`}
              >
                Clear filters
              </Link>
            ) : null}
          </div>

          {metricLabel ? (
            <p className="text-[12.5px] text-platform-muted">
              Showing: <span className="font-medium text-platform-ink">{metricLabel}</span>
            </p>
          ) : null}
        </form>

        {matchingCount > filtered.length ? (
          <p className="mb-3 rounded-xl border border-platform-line bg-platform-elevated/60 px-3 py-2 text-[12.5px] text-platform-muted">
            Showing the first {filtered.length} of {matchingCount} matches. Search or
            filter to narrow the list.
          </p>
        ) : null}

        {filtered.length === 0 ? (
          <EmptyState
            title={allFacts.length === 0 ? "No subscribers yet" : "No matching subscribers"}
            message={
              allFacts.length === 0
                ? "Add the first customer to get started."
                : "Change the search or clear the filters to see more."
            }
            action={
              allFacts.length === 0 && canManage ? (
                <Link
                  href="/dashboard/subscribers/new"
                  className={`${shellTokens.buttonPrimary} ${platformFocusRing}`}
                >
                  Add subscriber
                </Link>
              ) : hasFilters ? (
                <Link
                  href="/dashboard/subscribers"
                  className={`${shellTokens.buttonSecondary} ${platformFocusRing}`}
                >
                  Clear filters
                </Link>
              ) : undefined
            }
          />
        ) : (
          <>
            {/* Phones get cards instead of a wide table. */}
            <ul className="divide-y divide-platform-line md:hidden">
              {filtered.map((subscriber) => (
                <SubscriberCard
                  key={subscriber.id}
                  subscriber={subscriber}
                  fact={factsById.get(subscriber.id) ?? null}
                  now={now}
                  accessAccount={accountsBySubscription.get(subscriber.id) ?? null}
                  canManage={canManage}
                />
              ))}
            </ul>

            <div className="hidden md:block">
              <DataTable
                dense
                caption="Subscribers"
                rowKey={(row) => row.id}
                rows={filtered}
                columns={[
                  {
                    key: "subscriber",
                    header: "Subscriber",
                    render: (row) => (
                      <div className="min-w-0">
                        <Link
                          href={`/dashboard/subscribers/${row.id}`}
                          className={`font-medium text-platform-ink hover:text-platform-accent ${platformFocusRing}`}
                        >
                          {row.customer.fullName}
                        </Link>
                        <div className="mt-0.5 text-[11.5px] text-platform-faint">
                          <span className="font-mono">{row.customer.accountNumber}</span>
                          {row.customer.isStaff ? " · Staff" : ""}
                        </div>
                      </div>
                    ),
                  },
                  {
                    key: "package",
                    header: "Package",
                    render: (row) => (
                      <div className="min-w-0">
                        <div className="text-platform-ink">{row.plan.name}</div>
                        <div className="mt-0.5 text-[11.5px] text-platform-faint">
                          {row.plan.priceMinor === 0n ? "Free" : formatMoney(row.plan.priceMinor)}
                        </div>
                      </div>
                    ),
                  },
                  {
                    key: "status",
                    header: "Status",
                    render: (row) => {
                      const statusInfo = displayStatus(factsById.get(row.id), row, now);
                      return <StatusPill tone={statusInfo.tone}>{statusInfo.label}</StatusPill>;
                    },
                  },
                  {
                    key: "site",
                    header: "Site",
                    hideBelow: "lg",
                    render: (row) => (
                      <span className="text-platform-muted">{row.site?.name ?? "Not set"}</span>
                    ),
                  },
                  {
                    key: "phone",
                    header: "Phone",
                    hideBelow: "xl",
                    render: (row) => (
                      <span className="whitespace-nowrap text-platform-muted">
                        {row.customer.phone ?? "—"}
                      </span>
                    ),
                  },
                  {
                    key: "connection",
                    header: "Connection",
                    hideBelow: "lg",
                    render: (row) => {
                      const account = accountsBySubscription.get(row.id) ?? null;
                      const provision = account ? describeProvision(account) : null;
                      return (
                        <div className="min-w-0">
                          <div className="text-platform-muted">
                            {provision?.label ?? "Not checked"}
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] text-platform-faint">
                            {account?.username ?? "No login"}
                          </div>
                        </div>
                      );
                    },
                  },
                  {
                    key: "period-end",
                    header: "Paid until",
                    render: (row) => {
                      const expiry = formatExpiry(row.currentPeriodEnd);
                      return (
                        <div className="whitespace-nowrap">
                          <div className="text-platform-ink">{formatDay(row.currentPeriodEnd)}</div>
                          {expiry.tone !== "neutral" ? (
                            <div
                              className={`mt-0.5 text-[11.5px] ${
                                expiry.tone === "bad" ? "text-platform-danger" : "text-platform-warn"
                              }`}
                            >
                              {sentenceCase(expiry.label)}
                            </div>
                          ) : null}
                        </div>
                      );
                    },
                  },
                  {
                    key: "actions",
                    header: <span className="sr-only">Actions</span>,
                    align: "right",
                    render: (row) =>
                      canManage ? (
                        <SubscriberRowActions
                          subscriptionId={row.id}
                          status={row.status}
                          suspendReason={row.suspendReason}
                        />
                      ) : null,
                  },
                ]}
              />
            </div>
          </>
        )}
      </Panel>
    </div>
  );
}

function SubscriberCard({
  subscriber: row,
  fact,
  now,
  accessAccount,
  canManage,
}: {
  subscriber: SubscriberRow;
  fact: SubscriberFacts | null;
  now: Date;
  accessAccount: AccessAccountRow | null;
  canManage: boolean;
}) {
  const expiry = formatExpiry(row.currentPeriodEnd);
  const status = displayStatus(fact ?? undefined, row, now);
  const provision = accessAccount ? describeProvision(accessAccount) : null;
  const provisionClass: Record<string, string> = {
    good: "text-platform-ok",
    warn: "text-platform-warn",
    neutral: "text-platform-muted",
  };

  return (
    <li className="py-3.5 first:pt-0 last:pb-0">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Link
            href={`/dashboard/subscribers/${row.id}`}
            className={`block truncate text-[14px] font-semibold text-platform-ink hover:text-platform-accent ${platformFocusRing}`}
          >
            {row.customer.fullName}
          </Link>
          <div className="mt-0.5 text-[12px] text-platform-faint">
            <span className="font-mono">{row.customer.accountNumber}</span>
            {row.customer.isStaff ? " · Staff" : ""}
          </div>
        </div>
        <StatusPill tone={status.tone}>{status.label}</StatusPill>
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-[12.5px]">
        <div className="min-w-0">
          <dt className="text-platform-faint">Package</dt>
          <dd className="mt-0.5 truncate text-platform-ink">
            {row.plan.name}
            <span className="text-platform-muted">
              {" · "}
              {row.plan.priceMinor === 0n ? "Free" : formatMoney(row.plan.priceMinor)}
            </span>
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-platform-faint">Paid until</dt>
          <dd className="mt-0.5 text-platform-ink">
            {formatDay(row.currentPeriodEnd)}
            {expiry.tone !== "neutral" ? (
              <span
                className={`ml-1.5 text-[11.5px] ${
                  expiry.tone === "bad" ? "text-platform-danger" : "text-platform-warn"
                }`}
              >
                {sentenceCase(expiry.label)}
              </span>
            ) : null}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-platform-faint">Connection</dt>
          <dd className="mt-0.5 truncate text-platform-ink">
            {accessTypeLabel(row.accessType)} ·{" "}
            <span className={provision ? provisionClass[provision.tone] : undefined}>
              {provision?.label ?? "Not checked"}
            </span>
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-platform-faint">Site</dt>
          <dd className="mt-0.5 truncate text-platform-ink">{row.site?.name ?? "Not set"}</dd>
        </div>
        {row.customer.phone ? (
          <div className="min-w-0">
            <dt className="text-platform-faint">Phone</dt>
            <dd className="mt-0.5 truncate text-platform-ink">{row.customer.phone}</dd>
          </div>
        ) : null}
        {accessAccount ? (
          <div className="min-w-0">
            <dt className="text-platform-faint">Login</dt>
            <dd className="mt-0.5 truncate font-mono text-[11.5px] text-platform-ink">
              {accessAccount.username}
            </dd>
          </div>
        ) : null}
      </dl>

      {canManage ? (
        <div className="mt-3 flex justify-end border-t border-platform-line pt-2.5">
          <SubscriberRowActions
            subscriptionId={row.id}
            status={row.status}
            suspendReason={row.suspendReason}
          />
        </div>
      ) : null}
    </li>
  );
}
