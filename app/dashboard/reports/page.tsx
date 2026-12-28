import { requireStaff } from "@/lib/auth";
import { load } from "@/lib/safe-load";
import { loadReports } from "@/lib/console/reports";
import { formatMoney } from "@/lib/analytics";
import {
  DataTable,
  EmptyState,
  PageHeader,
  Panel,
} from "@/components/platform/ui";
import { platformFocusRing, shellTokens } from "@/lib/platform/tokens";

export const dynamic = "force-dynamic";

const timeFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "UTC",
});

const dayFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/**
 * Practical reports for the office team: new subscribers, money received,
 * overdue bills and package sales for the last 30 days, plus three
 * spreadsheet downloads. No cohorts, churn or retention charts.
 */
export default async function ReportsPage() {
  const session = await requireStaff("/dashboard/reports");
  const loaded = await load(loadReports(session));

  if (!loaded.ok) {
    return (
      <div className="space-y-5">
        <PageHeader title="Reports" />
        <Panel title="Could not load reports">
          <EmptyState
            title="Live data is unavailable"
            message="No numbers are shown because the read failed. Reload the page to try again."
            action={
              <a
                href="/dashboard/reports"
                className={`${shellTokens.buttonSecondary} ${platformFocusRing}`}
              >
                Reload
              </a>
            }
          />
        </Panel>
      </div>
    );
  }

  const data = loaded.value;

  const stats = [
    {
      label: "New subscribers",
      value: data.newSubscribers.toLocaleString("en-GB"),
      hint: "In the last 30 days",
      tone: "text-platform-ink",
    },
    {
      label: "Payments received",
      value: formatMoney(data.paymentsReceivedMinor),
      hint: `From ${data.paymentsCount} ${data.paymentsCount === 1 ? "payment" : "payments"}`,
      tone: "text-platform-ink",
    },
    {
      label: "Overdue bills",
      value: data.overdueCount.toLocaleString("en-GB"),
      hint: `${formatMoney(data.overdueMinor)} to collect`,
      tone: data.overdueCount > 0 ? "text-platform-warn" : "text-platform-ink",
    },
    {
      label: "Active subscribers",
      value: data.activeSubscribers.toLocaleString("en-GB"),
      hint: "On service now",
      tone: "text-platform-ink",
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports"
        meta={
          <span>
            Last {data.windowDays} days · Updated {timeFormatter.format(data.generatedAt)} UTC
          </span>
        }
      />

      <section aria-label="Report totals" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {stats.map((stat) => (
          <div
            key={stat.label}
            className="rounded-2xl border border-platform-line bg-platform-panel p-4 shadow-console"
          >
            <div className="text-[12.5px] font-medium text-platform-muted">{stat.label}</div>
            <div
              className={`mt-2 truncate text-[26px] font-semibold leading-none tracking-[-0.02em] tabular-nums ${stat.tone}`}
              title={stat.value}
            >
              {stat.value}
            </div>
            <div className="mt-2 truncate text-[12px] text-platform-faint">{stat.hint}</div>
          </div>
        ))}
      </section>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <Panel title="Recent payments">
            <DataTable
              dense
              caption="Payments received in the last 30 days"
              rowKey={(row) => row.id}
              rows={data.recentPayments}
              empty="No payments recorded in the last 30 days."
              columns={[
                {
                  key: "date",
                  header: "Date",
                  render: (row) => (
                    <span className="whitespace-nowrap text-[12.5px] text-platform-muted">
                      {dayFormatter.format(row.paidAt)}
                    </span>
                  ),
                },
                {
                  key: "customer",
                  header: "Customer",
                  render: (row) => (
                    <div className="min-w-0">
                      <div className="truncate font-medium text-platform-ink">
                        {row.customerName}
                      </div>
                      <div className="mt-0.5 text-[11.5px] text-platform-faint">
                        {row.accountNumber}
                        {row.receipt ? ` · ${row.receipt}` : ""}
                      </div>
                    </div>
                  ),
                },
                {
                  key: "amount",
                  header: "Amount",
                  numeric: true,
                  render: (row) => (
                    <span className="whitespace-nowrap">
                      {formatMoney(row.amountMinor)}
                    </span>
                  ),
                },
              ]}
            />
          </Panel>
        </div>

        <div className="lg:col-span-5">
          <Panel title="Subscribers by package">
            <DataTable
              dense
              caption="Active subscribers for each package"
              rowKey={(row) => row.planId}
              rows={data.packages}
              empty="No packages yet."
              columns={[
                {
                  key: "package",
                  header: "Package",
                  render: (row) => (
                    <span className="font-medium text-platform-ink">{row.name}</span>
                  ),
                },
                {
                  key: "price",
                  header: "Price",
                  numeric: true,
                  render: (row) => (
                    <span className="whitespace-nowrap">
                      {row.priceMinor === 0n ? "Free" : formatMoney(row.priceMinor)}
                    </span>
                  ),
                },
                {
                  key: "subscribers",
                  header: "Active",
                  numeric: true,
                  render: (row) => row.subscribers.toLocaleString("en-GB"),
                },
              ]}
            />
          </Panel>
        </div>
      </div>

      <Panel title="Download a spreadsheet">
        <div className="flex flex-wrap gap-2.5">
          <a
            href="/api/reports/export?report=subscribers"
            className={`${shellTokens.buttonSecondary} ${platformFocusRing}`}
          >
            Subscribers
          </a>
          <a
            href="/api/reports/export?report=payments"
            className={`${shellTokens.buttonSecondary} ${platformFocusRing}`}
          >
            Payments (last 30 days)
          </a>
          <a
            href="/api/reports/export?report=unpaid-bills"
            className={`${shellTokens.buttonSecondary} ${platformFocusRing}`}
          >
            Unpaid bills
          </a>
        </div>
      </Panel>
    </div>
  );
}
