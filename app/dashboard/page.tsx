import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import {
  getSubscriberCounts,
  getNetworkStatus,
  getDashboardAnalytics,
  subscriberFacts,
  subscriberSales,
} from "@/lib/data";
import {
  SALES_WINDOWS,
  registrationsInWindow,
  salesInWindow,
  topLoginRequests,
} from "@/lib/subscriber-metrics";
import {
  provisioningHealth,
  PROVISION_LABELS,
} from "@/lib/console/insights";
import {
  capUsageDistribution,
  formatBytes,
  growthSeries,
  monthLabel,
  planMix,
  accessMix,
  readAccessMix,
  readCapUsage,
  readPlanMix,
  readStateMix,
  readSubscriberGrowth,
  readSubscriberSeries,
  readTraffic,
  readVouchers,
  stateMix,
  subscriberSeries,
  voucherSummary,
} from "@/lib/analytics";
import {
  Card,
  EmptyState,
  Table,
} from "@/components/ui";
import { QuickActions } from "@/components/quick-actions";
import { panelOf } from "@/components/panel-status";
import { load } from "@/lib/safe-load";
import { readSubscriberAllowance } from "@/lib/platform/allowance";
import {
  DivergingBars,
  Figure,
  GroupedColumns,
  MixBar,
  ProportionTiles,
  Reading,
  SectionLabel,
  SplitRows,
  TrendChart,
} from "@/components/analytics-panels";

export const dynamic = "force-dynamic";

/**
 * The operator's front door.
 *
 * THE ORDER OF THE PAGE IS THE ORDER OF THE QUESTIONS
 *
 * An operator opening this screen is asking, in this order: did the money
 * arrive, how big is the business, are the people staying, is the network
 * healthy, and is the hotspot selling. So the page answers in that order,
 * and the answer to the first question — the cash — is the one block at
 * the top that everything else is smaller than.
 *
 * EVERY PANEL ENDS IN A SENTENCE
 *
 * The reading under each panel is computed from the same rows the chart is
 * drawn from, so it cannot disagree with the chart. It is the highest
 * value thing on the page: an operator who reads one line should know
 * what happened, without reading a single bar.
 */

/**
 * The state of a subscriber's access on the network.
 *
 * The colours are the console's: the accent for working, copper for
 * waiting, the danger colour for broken. There is no purple and no blue —
 * a state the reader has to decode is a state the reader has to think
 * about.
 */
const PROVISION_TONE: Record<string, string> = {
  applied: "text-emerald-400",
  pending: "text-amber-500",
  failed: "text-rose-500",
  drifted: "text-zinc-400",
};

/**
 * Every provisioning state, always, in the order an operator reads them.
 *
 * The counts are shown even when they are zero, because "0 failed" is
 * information and a missing row is not. It also means the card does not
 * change shape as the operator's network grows.
 */
const PROVISION_STATES = ["applied", "pending", "failed", "drifted"];

/**
 * The screens that answer a question this page can only summarise.
 *
 * The dashboard is the front door, not the whole house. Each of these is
 * where the operator goes when the reading under a panel says "go and
 * look at this".
 */
const DEEPER_LINKS = [
  {
    href: "/dashboard/billing",
    title: "Billing",
    description: "Payments, invoices and balances",
  },
  {
    href: "/dashboard/reports",
    title: "Reports",
    description: "Subscriber movement and collections in full",
  },
  {
    href: "/dashboard/profitability",
    title: "Plan economics",
    description: "What each package is worth, and what it is not collecting",
  },
  {
    href: "/dashboard/arrears",
    title: "Arrears",
    description: "The invoices behind the money that has not landed",
  },
  {
    href: "/dashboard/usage",
    title: "Usage and FUP",
    description: "Every metered subscriber and how much they used",
  },
];

/**
 * The colour of a band of data use.
 *
 * The bands have an order: a quarter of the cap is fine, the cap itself is
 * a phone call. So the colour walks from the brand green to the danger
 * red, and the reader finds the important band without reading a label.
 */
function bandColour(label: string): string {
  if (label === "Under 25%") return "bg-emerald-300";
  if (label === "25-50%") return "bg-emerald-400";
  if (label === "50-75%") return "bg-emerald-500";
  if (label === "75-100%") return "bg-amber-500";
  return "bg-rose-500";
}

/** The colour of a connection, from the console's own badge palette. */
function accessColour(label: string): string {
  if (label === "PPPoE") return "bg-emerald-500";
  if (label === "Hotspot") return "bg-amber-500";
  return "bg-zinc-400";
}

function connectionColour(label: string): string {
  if (label === "Fibre") return "bg-emerald-500";
  if (label === "Wireless") return "bg-zinc-400";
  if (label === "Fixed wireless") return "bg-amber-500";
  return "bg-zinc-600";
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ denied?: string }>;
}) {
  const { denied } = await searchParams;
  const session = await requireStaff("/dashboard");
  const now = new Date();

  // One read of the operator's book, and every panel is computed from it.
  //
  // The panels cannot disagree with each other, because they are all
  // looking at the same rows from the same moment in time.
  // Each source loads on its own, and each panel draws only from sources
  // that answered. A failure costs one panel, not the page.
  const [
    dataSrc,
    countsSrc,
    networkSrc,
    provisioningSrc,
    factsSrc,
    salesSrc,
    allowanceSrc,
  ] = await Promise.all([
    load(getDashboardAnalytics(session)),
    load(getSubscriberCounts(session)),
    load(getNetworkStatus(session)),
    load(provisioningHealth(session.tenantId)),
    load(subscriberFacts(session)),
    load(subscriberSales(session)),
    load(readSubscriberAllowance(session.tenantId)),
  ] as const);

  return (
    <>
      {denied && (
        <div className="mb-4 rounded-panel border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-400">
          Your role does not have permission to open that page.
        </div>
      )}

      {panelOf([allowanceSrc] as const, "Plan allowance", (allowance) =>
        allowance.state === "within" ? null : (
        <div
          className={`mb-4 flex flex-wrap items-center justify-between gap-3 rounded-panel border px-4 py-2.5 text-[12.5px] ${
            allowance.state === "over"
              ? "border-rose-500/30 bg-rose-500/10 text-rose-200"
              : "border-amber-500/30 bg-amber-500/10 text-amber-200"
          }`}
        >
          <span>
            {allowance.state === "over"
              ? `The ${allowance.tier.name} allowance of ${allowance.limit} subscribers is full (${allowance.used} on the book). New subscribers are held until you remove some or move up a plan.`
              : `Over the ${allowance.tier.name} allowance by ${allowance.used - allowance.limit}. Grace ends ${allowance.graceEndsAt?.toISOString().slice(0, 10)}.`}
          </span>
          <Link
            href="/pricing"
            className="font-medium underline underline-offset-2 hover:no-underline"
          >
            See the plans
          </Link>
        </div>
        ),
      )}

      <QuickActions />

      {/* OPERATIONS.
          Money is the first question a dashboard answers. The second is
          whether the network is up, and it used to be five screens down
          under the charts. Four counts, one row, each one a link to the
          screen that can fix it. */}
      {panelOf(
        [networkSrc, provisioningSrc, countsSrc, dataSrc] as const,
        "Operations",
        (network, provisioning, counts, data) => {
          const usage = capUsageDistribution(data.usage);
          const wiredRouters = network.routers.filter(
            (router) => router.wiringStatus === "wired",
          ).length;
          const provisionedOk =
            provisioning.find((entry) => entry.state === "applied")?.itemCount ??
            0;
          const provisionedBad =
            provisioning.find((entry) => entry.state === "failed")?.itemCount ?? 0;

          return (
      <section className="mb-6 grid gap-x-4 gap-y-4 rounded-2xl bg-gradient-to-br from-emerald-500/[0.06] via-transparent to-amber-500/[0.04] p-4 sm:grid-cols-2 lg:grid-cols-4">
          <OpsCell
            href="/dashboard/network"
            label="Routers"
            value={String(network.routers.length)}
            hint={
              wiredRouters === network.routers.length
                ? "All wired"
                : `${wiredRouters} of ${network.routers.length} wired`
            }
            tone={wiredRouters === network.routers.length ? "good" : "warn"}
          />
          <OpsCell
            href="/dashboard/provisioning"
            label="Provisioned"
            value={String(provisionedOk)}
            hint={
              provisionedBad > 0
                ? `${provisionedBad} offline`
                : "Nothing offline"
            }
            tone={provisionedBad > 0 ? "bad" : "good"}
          />
          <OpsCell
            href="/dashboard/usage"
            label="Live sessions"
            value={String(network.liveSessions)}
            hint={`${usage.subscribers} metered`}
          />
          <OpsCell
            href="/dashboard/tickets"
            label="Open tickets"
            value={String(network.openTickets)}
            hint={
              counts.expiringSoon > 0
                ? `${counts.expiringSoon} expiring soon`
                : "Nothing expiring"
            }
            tone={counts.expiringSoon > 0 ? "warn" : "neutral"}
          />
        </section>
          );
        },
      )}

      {/* Billing is not shown here. Money belongs on the billing screen,
          not on a dashboard that many staff can open. */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/20 bg-gradient-to-r from-emerald-500/[0.08] to-transparent px-4 py-4">
        <div>
          <div className="text-ui-xs font-medium text-emerald-500">Billing</div>
          <p className="mt-1 text-ui-sm text-zinc-400">
            Payments, invoices and balances live on the billing screen.
          </p>
        </div>
        <Link
          href="/dashboard/billing"
          className="rounded-panel border border-emerald-500/30 bg-gradient-to-r from-emerald-500/20 to-transparent px-4 py-2 text-ui-sm font-medium text-zinc-100 transition hover:border-emerald-500/60 hover:text-emerald-300"
        >
          Open billing →
        </Link>
      </div>

      {/* ----------------------------------------------------------------
          SOLD, AND WHO IS ASKING

          Three cards, one per product, each repeating the same four time
          windows: three panels for four numbers. It is one table now —
          windows down the side, products across — with the sign-in
          leaderboard beside it instead of on a row of its own.
          ---------------------------------------------------------------- */}
      {panelOf(
        [factsSrc, salesSrc] as const,
        "Sold, and who is asking",
        (facts, sales) => (
        <>
      <SectionLabel>Sold</SectionLabel>

      <div className="mb-6 grid gap-3 lg:grid-cols-3">
        <Card
          title="By window"
          description="Registrations, package sales and prepaid vouchers"
          className="lg:col-span-2"
        >
          <Table
            headers={["Window", "Registered", "Packages", "Prepaid vouchers"]}
            columns={[
              {},
              { align: "right", numeric: true },
              { align: "right", numeric: true },
              { align: "right", numeric: true },
            ]}
          >
            {SALES_WINDOWS.map((window) => {
              const packages = salesInWindow(sales.packages, window.key, now);
              const hotspot = salesInWindow(sales.hotspot, window.key, now);
              return (
                <tr key={window.key}>
                  <td className="px-3 py-2 text-zinc-400">{window.label}</td>
                  <td className="px-3 py-2 text-right text-zinc-100 tabular">
                    {registrationsInWindow(facts, window.key, now).toLocaleString(
                      "en-KE",
                    )}
                  </td>
                  <td className="px-3 py-2 text-right text-zinc-300 tabular">
                    {packages.count.toLocaleString("en-KE")}
                  </td>
                  <td className="px-3 py-2 text-right text-zinc-300 tabular">
                    {hotspot.count.toLocaleString("en-KE")}
                  </td>
                </tr>
              );
            })}
          </Table>
        </Card>

        <Card
          title="Sign-in attempts"
          description="Accounts asked to prove themselves most often"
        >
          {topLoginRequests(facts, 5).length === 0 ? (
            <EmptyState message="No sign-in attempts recorded yet." />
          ) : (
            <ol className="divide-y divide-zinc-800">
              {topLoginRequests(facts, 5).map(
                ({ facts: subscriber, requests }) => (
                  <li
                    key={subscriber.id}
                    className="flex items-center justify-between gap-3 py-2"
                  >
                    <span className="min-w-0 truncate text-[13px] text-zinc-200">
                      {subscriber.name}
                      <span className="ml-2 font-mono text-[12px] text-zinc-500">
                        {subscriber.accountNumber}
                      </span>
                    </span>
                    <span className="text-[15px] font-medium text-zinc-100 tabular">
                      {requests.toLocaleString("en-KE")}
                    </span>
                  </li>
                ),
              )}
            </ol>
          )}
        </Card>
      </div>
        </>
        ),
      )}


      {/* ----------------------------------------------------------------
          PEOPLE
          ---------------------------------------------------------------- */}
      {panelOf([dataSrc] as const, "People", (data) => {
        const book = subscriberSeries(data.subscriptions, 6, now);
        const states = stateMix(data.subscriptions);
        const growth = growthSeries(data.subscriptions, 6, now);
        const plans = planMix(data.subscriptions);
        const totalSubs = plans.reduce((s, p) => s + p.subscribers, 0);
        const stateSegments = [
          { label: "Paying", value: states.active, className: "bg-emerald-500" },
          { label: "On trial", value: states.trial, className: "bg-zinc-400" },
          { label: "Suspended", value: states.suspended, className: "bg-amber-500" },
          { label: "Expired", value: states.expired, className: "bg-rose-500" },
          { label: "Cancelled", value: states.cancelled, className: "bg-zinc-600" },
          { label: "Other", value: states.other, className: "bg-zinc-700" },
        ];

        return (
        <>
      <SectionLabel>People</SectionLabel>

      <div className="mb-4 grid gap-3 lg:grid-cols-3">
        <Card
          title="Subscribers over time"
          description="The book, and the paying part of it"
          className="lg:col-span-2"
        >
          <TrendChart
            data={book.map((point) => ({
              label: monthLabel(point.month),
              total: point.total,
              paying: point.paying,
            }))}
            series={[
              {
                key: "total",
                label: "Subscriptions",
                stroke: "stroke-zinc-400",
                dot: "bg-zinc-400",
              },
              {
                key: "paying",
                label: "Paying",
                stroke: "stroke-emerald-500",
                fill: "fill-emerald-500/10",
                dot: "bg-emerald-500",
              },
            ]}
            formatValue={(v) => String(v)}
          />
          <Reading>{readSubscriberSeries(book)}</Reading>
        </Card>

        <Card title="State of the book" description="Where every subscription stands">
          <MixBar segments={stateSegments} />
          <Reading>{readStateMix(states)}</Reading>
        </Card>
      </div>

      <div className="mb-6 grid gap-3 lg:grid-cols-3">
        <Card
          title="Added against churned"
          description="Who joined, and who left"
          className="lg:col-span-2"
        >
          <DivergingBars
            data={growth.map((month) => ({
              label: monthLabel(month.month),
              added: month.added,
              churned: month.churned,
            }))}
          />
          <Reading>{readSubscriberGrowth(growth)}</Reading>
        </Card>

        <Card title="Plan mix" description="Who is on which package">
          {plans.length === 0 ? (
            <EmptyState message="No paying subscriptions yet." />
          ) : (
            <>
              <ProportionTiles
                tiles={plans.map((plan) => ({
                  label: plan.plan,
                  value: plan.subscribers,
                  detail: `${plan.subscribers} subscriber${plan.subscribers === 1 ? "" : "s"}`,
                  share:
                    totalSubs === 0
                      ? 0
                      : Number((plan.subscribers * 100) / totalSubs),
                  className: "bg-emerald-500",
                }))}
              />
              <Reading>{readPlanMix(plans)}</Reading>
            </>
          )}
        </Card>
      </div>
        </>
        );
      })}


      {/* ----------------------------------------------------------------
          NETWORK AND USAGE
          ---------------------------------------------------------------- */}
      {panelOf([dataSrc] as const, "Network and usage", (data) => {
        const usage = capUsageDistribution(data.usage);
        const access = accessMix(data.subscriptions);

        return (
        <>
      <SectionLabel>Network and usage</SectionLabel>

      <div className="mb-4 grid gap-3 lg:grid-cols-3">
        <Card
          title="Data used per subscriber"
          description="How much of their cap each subscriber has used"
          className="lg:col-span-2"
          action={
            <Link
              href="/dashboard/usage"
              className="text-xs text-zinc-400 transition hover:text-emerald-400"
            >
              Usage →
            </Link>
          }
        >
          <GroupedColumns
            columns={usage.buckets.map((bucket) => ({
              label: bucket.label,
              values: [
                { value: bucket.count, className: bandColour(bucket.label) },
              ],
            }))}
            formatValue={(v) => String(v)}
            height={150}
          />
          <Reading>{readCapUsage(usage)}</Reading>
        </Card>

        <Card
          title="Traffic this period"
          description="What the network carried, and who is near their cap"
        >
          <Figure
            label="Total traffic"
            value={formatBytes(usage.totalBytes)}
            size="md"
          />
          <dl className="mt-4 space-y-3 border-t border-zinc-800 pt-4">
            <Row
              label="Per metered subscriber"
              value={formatBytes(usage.averageBytes)}
            />
            <Row
              label="Over their cap"
              value={String(usage.overCap)}
              tone={usage.overCap > 0 ? "text-amber-500" : "text-emerald-400"}
            />
            <Row
              label="Within a quarter of the cap"
              value={String(usage.nearCap)}
            />
            <Row label="Subscribers metered" value={String(usage.subscribers)} />
          </dl>
          <Reading>{readTraffic(usage)}</Reading>
        </Card>
      </div>

      <Card
        title="How subscribers connect"
        description="How they get on the network, and what they are plugged into"
        className="mb-6"
      >
        <div className="grid gap-6 sm:grid-cols-2">
          <div>
            <div className="text-[12px] font-medium uppercase tracking-[0.1em] text-zinc-500">
              How they get on
            </div>
            <div className="mt-3">
              <SplitRows
                rows={access.accessTypes.map((row) => ({
                  label: row.label,
                  value: row.count,
                  className: accessColour(row.label),
                }))}
                total={access.live}
              />
            </div>
          </div>
          <div>
            <div className="text-[12px] font-medium uppercase tracking-[0.1em] text-zinc-500">
              What they are on
            </div>
            <div className="mt-3">
              <SplitRows
                rows={access.connectionTypes.map((row) => ({
                  label: row.label,
                  value: row.count,
                  className: connectionColour(row.label),
                }))}
                total={access.live}
              />
            </div>
          </div>
        </div>
        <Reading>{readAccessMix(access)}</Reading>
      </Card>
        </>
        );
      })}


      {/* ----------------------------------------------------------------
          HOTSPOT
          ---------------------------------------------------------------- */}
      {panelOf([dataSrc] as const, "Hotspot", (data) => {
        const vouchers = voucherSummary(data.vouchers, now);

        return (
        <>
      <SectionLabel>Hotspot</SectionLabel>

      <div className="mb-6 grid gap-3 lg:grid-cols-3">
        <Card
          title="Voucher shelf"
          description="Codes made, sold and expired"
          className="lg:col-span-2"
          action={
            <Link
              href="/dashboard/vouchers"
              className="text-xs text-zinc-400 transition hover:text-emerald-400"
            >
              Vouchers →
            </Link>
          }
        >
          {vouchers.total === 0 ? (
            <EmptyState message="No vouchers generated yet." />
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-4">
                <Figure
                  label="On the shelf"
                  value={vouchers.onShelfCount}
                  size="md"
                />
                <Figure
                  label="Redeemed"
                  value={vouchers.redeemedCount}
                  size="md"
                  tone="good"
                />
                <Figure
                  label="Expired"
                  value={vouchers.expiredCount}
                  size="md"
                  tone={vouchers.expiredCount > 0 ? "warn" : "neutral"}
                />
                <Figure
                  label="Disabled"
                  value={vouchers.disabledCount}
                  size="md"
                />
              </div>
              <Reading>{readVouchers(vouchers)}</Reading>
            </>
          )}
        </Card>
      </div>
        </>
        );
      })}


      {/* ----------------------------------------------------------------
          THE NETWORK, AND THE REST OF THE CONSOLE
          ---------------------------------------------------------------- */}
      <div className="grid gap-3 lg:grid-cols-3">
        {panelOf(
          [networkSrc, provisioningSrc] as const,
          "Network & access",
          (network, provisioning) => (
        <Card
          title="Network & access"
          description="The routers, and whether subscribers can actually connect"
          className="lg:col-span-2"
          action={
            <Link
              href="/dashboard/network"
              className="text-xs text-zinc-400 transition hover:text-emerald-400"
            >
              Open
            </Link>
          }
        >
          {network.routers.length === 0 ? (
            <EmptyState message="No router registered yet. The platform can bill subscribers before it can put them on the network." />
          ) : (
            <ul className="space-y-2.5">
              {network.routers.map((r) => (
                <li key={r.id} className="text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <span className="truncate text-zinc-200">{r.nasName}</span>
                    <span
                      className={
                        r.wiringStatus === "wired"
                          ? "text-emerald-400"
                          : "text-amber-500"
                      }
                    >
                      {r.wiringStatus === "wired" ? "wired" : "not wired"}
                    </span>
                  </div>
                  <div className="mt-0.5 font-mono text-[11.5px] text-zinc-500">
                    {[r.ipAddress, r.lastVerifiedAt
                      ? `checked ${r.lastVerifiedAt
                          .toISOString()
                          .slice(0, 16)
                          .replace("T", " ")}`
                      : "never checked"].join(" · ")}
                  </div>
                </li>
              ))}
            </ul>
          )}

          <div className="mt-4 border-t border-zinc-800 pt-3">
            <div className="text-[12px] font-medium uppercase tracking-[0.1em] text-zinc-500">
              Subscriber access
            </div>
            <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5">
              {PROVISION_STATES.map((state) => (
                <li key={state} className="text-sm">
                  <span className={PROVISION_TONE[state] ?? "text-zinc-300"}>
                    {provisioning.find((p) => p.state === state)?.itemCount ?? 0}
                  </span>{" "}
                  <span className="text-zinc-400">{PROVISION_LABELS[state]}</span>
                </li>
              ))}
            </ul>
          </div>
        </Card>
          ),
        )}

        {/* There used to be a second, five-step "Getting started" card
            here that disagreed with the setup page. The floating guide and
            /dashboard/setup own that job now. */}
        {panelOf(
          [dataSrc, countsSrc, networkSrc] as const,
          "Trials and tickets",
          (data, counts, network) => {
            const states = stateMix(data.subscriptions);

            return (
        <Card
          title="Trials and tickets"
          description="What is still running on the platform"
          action={
            <Link
              href="/dashboard/subscribers?status=trial"
              className="text-xs text-zinc-400 transition hover:text-emerald-400"
            >
              Open
            </Link>
          }
        >
          <dl className="space-y-2.5 text-sm">
            <Row label="In trial" value={String(states.trial)} />
            <Row label="Usage records" value={String(network.liveSessions)} />
            <Row label="Open tickets" value={String(network.openTickets)} />
            <Row
              label="Expiring within 7 days"
              value={String(counts.expiringSoon)}
            />
          </dl>
        </Card>
            );
          },
        )}
      </div>


      {/* The screens that answer a question this page can only summarise. */}
      <SectionLabel>Go deeper</SectionLabel>
      <div className="mb-6 grid gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
        {DEEPER_LINKS.map((link) => (
          <Link
            key={link.href}
            href={link.href}
            className="group border-t border-zinc-800 py-3 transition-colors hover:border-emerald-500/50 hover:bg-gradient-to-r hover:from-emerald-500/[0.06] hover:to-transparent"
          >
            <div className="text-ui-sm font-medium text-zinc-200">
              {link.title}
            </div>
            <div className="mt-1 text-ui-xs leading-snug text-zinc-500">
              {link.description}
            </div>
          </Link>
        ))}
      </div>
    </>
  );
}

/**
 * One count in the operations row.
 *
 * It is a link because every one of these numbers has a screen that can
 * change it, and a number an operator cannot act on is decoration.
 */
function OpsCell({
  href,
  label,
  value,
  hint,
  tone = "neutral",
}: {
  href: string;
  label: string;
  value: string;
  hint: string;
  tone?: "neutral" | "good" | "warn" | "bad";
}) {
  const toneClass =
    tone === "good"
      ? "text-emerald-400"
      : tone === "warn"
        ? "text-amber-500"
        : tone === "bad"
          ? "text-rose-400"
          : "text-zinc-500";

  return (
    <Link
      href={href}
      className="border-t border-zinc-800 px-1 py-2.5 transition-colors hover:bg-white/[0.02]"
    >
      <span className="block text-ui-sm text-zinc-500">{label}</span>
      <span className="metric-number mt-1 block bg-gradient-to-br from-zinc-100 to-zinc-400 bg-clip-text text-metric-lg font-medium leading-none text-transparent">
        {value}
      </span>
      <span className={`mt-1.5 block text-ui-xs ${toneClass}`}>{hint}</span>
    </Link>
  );
}

function Row({
  label,
  value,
  tone = "text-zinc-200",
}: {
  label: string;
  value: React.ReactNode;
  tone?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-ui-sm text-zinc-500">{label}</dt>
      <dd className={`metric-number text-ui-sm ${tone}`}>{value}</dd>
    </div>
  );
}
