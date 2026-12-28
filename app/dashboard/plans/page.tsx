import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { listPlans } from "@/lib/data";
import { formatMoney } from "@/lib/analytics";
import { priceForSalesChannel } from "@/lib/plans/pricing";
import {
  DataTable,
  EmptyState,
  PageHeader,
  Panel,
  StatusPill,
  type DataTableColumn,
} from "@/components/platform/ui";
import { shellTokens } from "@/lib/platform/tokens";

export const dynamic = "force-dynamic";

type PlanRow = Awaited<ReturnType<typeof listPlans>>[number];

const ACTION_LINK = `${shellTokens.buttonPrimary} font-medium`;

export default async function PlansPage() {
  const session = await requireStaff("/dashboard/plans");
  const plans = await listPlans(session);

  const columns: Array<DataTableColumn<PlanRow>> = [
    {
      key: "package",
      header: "Package",
      render: (plan) => (
        <div className="min-w-0">
          <Link
            href={`/dashboard/plans/${plan.id}`}
            className="block truncate text-[14px] font-semibold text-platform-ink hover:text-platform-accent"
          >
            {plan.name}
          </Link>
          <div className="mt-0.5 truncate font-mono text-[11px] text-platform-faint">
            {plan.slug}
          </div>
        </div>
      ),
    },
    {
      key: "price",
      header: "Price",
      render: (plan) => {
        const displayedPriceMinor = plan.recurringEnabled
          ? plan.priceMinor
          : priceForSalesChannel(plan, "prepaid");
        return (
          <div className="whitespace-nowrap">
            <div className="text-[13px] font-medium tabular-nums text-platform-ink">
              {displayedPriceMinor === 0n
                ? "Free"
                : formatMoney(displayedPriceMinor)}
            </div>
            <div className="mt-0.5 text-[11px] text-platform-faint">
              {plan.recurringEnabled ? "per month" : "prepaid"}
            </div>
          </div>
        );
      },
    },
    {
      key: "speed",
      header: "Speed",
      hideBelow: "md",
      render: (plan) => {
        const down = plan.downloadKbps
          ? `${(plan.downloadKbps / 1000).toFixed(0)} Mbps`
          : "—";
        const up = plan.uploadKbps
          ? `${(plan.uploadKbps / 1000).toFixed(0)} Mbps`
          : "—";
        return (
          <div className="whitespace-nowrap text-[13px] text-platform-muted">
            <div>↓ {down}</div>
            <div className="text-platform-faint">↑ {up}</div>
          </div>
        );
      },
    },
    {
      key: "allowance",
      header: "Allowance",
      hideBelow: "lg",
      render: (plan) => (
        <span className="whitespace-nowrap text-[13px] text-platform-muted">
          {plan.dataCapBytes
            ? `${Number(plan.dataCapBytes / (1024n * 1024n * 1024n))} GB`
            : "Unlimited"}
        </span>
      ),
    },
    {
      key: "sales",
      header: "Sales",
      hideBelow: "lg",
      render: (plan) => {
        const sales = [
          ...(plan.recurringEnabled ? ["Recurring"] : []),
          ...(plan.prepaidEnabled ? ["Prepaid"] : []),
        ].join(" · ");
        return (
          <span className="whitespace-nowrap text-[13px] text-platform-muted">
            {sales || "—"}
          </span>
        );
      },
    },
    {
      key: "access",
      header: "Access",
      hideBelow: "xl",
      render: (plan) => {
        const access = [
          ...(plan.supportsPppoe ? ["PPPoE"] : []),
          ...(plan.supportsHotspot ? ["HotSpot"] : []),
        ].join(" · ");
        return (
          <span className="whitespace-nowrap text-[13px] text-platform-muted">
            {access || "—"}
          </span>
        );
      },
    },
    {
      key: "users",
      header: "Users",
      align: "right",
      render: (plan) => (
        <div className="whitespace-nowrap">
          <div className="text-[13px] font-medium tabular-nums text-platform-ink">
            {plan._count.subscriptions}
          </div>
          <div className="mt-0.5 text-[11px] text-platform-faint">
            {plan._count.vouchers} voucher
            {plan._count.vouchers === 1 ? "" : "s"}
          </div>
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (plan) => (
        <StatusPill tone={plan.isActive ? "ok" : "neutral"}>
          {plan.isActive ? "On sale" : "Withdrawn"}
        </StatusPill>
      ),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (plan) => (
        <Link
          href={`/dashboard/plans/${plan.id}`}
          className="inline-flex items-center rounded-lg border border-platform-line bg-platform-panel px-2.5 py-1 text-[12.5px] font-medium text-platform-ink transition-colors hover:border-platform-accent/50 hover:bg-platform-accent/[0.04]"
        >
          Edit
        </Link>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Packages"
        description="The data packages you sell, their prices and speeds."
        actions={
          <Link href="/dashboard/plans/new" className={ACTION_LINK}>
            <span aria-hidden className="text-base leading-none">
              +
            </span>
            New package
          </Link>
        }
      />

      {plans.length === 0 ? (
        <Panel>
          <EmptyState
            title="No packages yet"
            message="Create one to start selling."
            action={
              <Link href="/dashboard/plans/new" className={ACTION_LINK}>
                Create the first package
              </Link>
            }
          />
        </Panel>
      ) : (
        <Panel
          title={`All packages (${plans.length})`}
          description="Open a package to edit it, push it to routers or withdraw it from sale."
          bodyClassName="px-0 pb-2 sm:px-0 sm:pb-2"
        >
          <DataTable
            columns={columns}
            rows={plans}
            rowKey={(plan) => plan.id}
            caption="Packages"
          />
        </Panel>
      )}
    </>
  );
}
