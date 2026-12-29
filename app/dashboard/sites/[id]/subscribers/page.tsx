import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { withTenant } from "@/lib/db";
import { formatMoney } from "@/lib/analytics";
import {
  DataTable,
  EmptyState,
  PageHeader,
  Panel,
  StatusPill,
  type DataTableColumn,
} from "@/components/platform/ui";
import { platformFocusRing, shellTokens, type StatusTone } from "@/lib/platform/tokens";

export const dynamic = "force-dynamic";

type SubscriberRow = {
  id: string;
  accessType: string;
  status: string;
  isTrial: boolean;
  currentPeriodEnd: Date;
  customer: { fullName: string; accountNumber: string; phone: string | null };
  plan: {
    name: string;
    priceMinor: bigint;
    downloadKbps: number;
    uploadKbps: number;
  };
};

function statusTone(status: string, trial: boolean): StatusTone {
  if (trial) return "info";
  switch (status) {
    case "active":
      return "ok";
    case "suspended":
    case "terminated":
      return "danger";
    case "expired":
      return "warn";
    default:
      return "neutral";
  }
}

function statusLabel(status: string, trial: boolean): string {
  if (trial) return "Trial";
  return status.charAt(0).toUpperCase() + status.slice(1).replace(/_/g, " ");
}

/** Subscribers assigned to one site. */
export default async function SiteSubscribersPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ accessType?: string; status?: string }>;
}) {
  const session = await requireStaff("/dashboard/sites");
  const { id } = await params;
  const query = await searchParams;

  const accessType =
    query.accessType === "pppoe" || query.accessType === "hotspot"
      ? query.accessType
      : null;
  const status = query.status ?? null;

  const [site, subscribers, counts] = await withTenant(session.tenantId, async (tx) => {
    const siteRow = await tx.site.findFirst({
      where: { id, tenantId: session.tenantId },
      select: { id: true, name: true, code: true, region: true, timezone: true },
    });

    if (!siteRow) return [null, [], { total: 0, pppoe: 0, hotspot: 0 }] as const;

    const [totalCount, pppoeCount, hotspotCount] = await Promise.all([
      tx.subscription.count({ where: { tenantId: session.tenantId, siteId: id } }),
      tx.subscription.count({
        where: { tenantId: session.tenantId, siteId: id, accessType: "pppoe" },
      }),
      tx.subscription.count({
        where: { tenantId: session.tenantId, siteId: id, accessType: "hotspot" },
      }),
    ]);

    const rows = await tx.subscription.findMany({
      where: {
        tenantId: session.tenantId,
        siteId: id,
        ...(accessType ? { accessType } : {}),
        ...(status ? { status } : {}),
      },
      include: {
        customer: {
          select: { fullName: true, accountNumber: true, phone: true },
        },
        plan: {
          select: {
            name: true,
            priceMinor: true,
            downloadKbps: true,
            uploadKbps: true,
          },
        },
      },
      orderBy: [{ status: "asc" }, { currentPeriodEnd: "asc" }],
      take: 500,
    });

    return [
      siteRow,
      rows,
      { total: totalCount, pppoe: pppoeCount, hotspot: hotspotCount },
    ] as const;
  });

  if (!site) {
    return (
      <div className="space-y-5">
        <PageHeader title="Site not found" />
        <Panel>
          <EmptyState
            title="Site not found"
            message="That site does not exist in this workspace."
            action={
              <Link
                href="/dashboard/sites"
                className={`${shellTokens.buttonSecondary} ${platformFocusRing}`}
              >
                Back to sites
              </Link>
            }
          />
        </Panel>
      </div>
    );
  }

  const base = `/dashboard/sites/${site.id}/subscribers`;
  const tabs = [
    { label: `All (${counts.total})`, href: base, active: !accessType },
    { label: `PPPoE (${counts.pppoe})`, href: `${base}?accessType=pppoe`, active: accessType === "pppoe" },
    { label: `Hotspot (${counts.hotspot})`, href: `${base}?accessType=hotspot`, active: accessType === "hotspot" },
  ];

  const columns: Array<DataTableColumn<SubscriberRow>> = [
    {
      key: "customer",
      header: "Customer",
      render: (row) => (
        <div className="min-w-0">
          <div className="truncate text-[13px] font-medium text-platform-ink">
            {row.customer.fullName}
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-platform-faint">
            {row.customer.accountNumber}
          </div>
        </div>
      ),
    },
    {
      key: "package",
      header: "Package",
      render: (row) => (
        <div className="min-w-0">
          <div className="truncate text-[13px] text-platform-ink">{row.plan.name}</div>
          <div className="mt-0.5 font-mono text-[11px] text-platform-faint">
            {row.plan.downloadKbps}/{row.plan.uploadKbps} Kbps
          </div>
        </div>
      ),
    },
    {
      key: "access",
      header: "Access",
      hideBelow: "sm",
      render: (row) => (
        <span className="text-[13px] text-platform-muted">
          {row.accessType === "pppoe" ? "PPPoE" : "Hotspot"}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (row) => (
        <StatusPill tone={statusTone(row.status, row.isTrial)}>
          {statusLabel(row.status, row.isTrial)}
        </StatusPill>
      ),
    },
    {
      key: "period",
      header: "Period ends",
      hideBelow: "md",
      render: (row) => {
        const days = Math.ceil(
          (row.currentPeriodEnd.getTime() - Date.now()) / 86_400_000,
        );
        return (
          <div className="whitespace-nowrap">
            <div className="font-mono text-[12px] text-platform-muted">
              {row.currentPeriodEnd.toISOString().slice(0, 10)}
            </div>
            {days < 0 ? (
              <div className="mt-0.5 text-[11px] font-medium text-platform-danger">Overdue</div>
            ) : days <= 7 ? (
              <div className="mt-0.5 text-[11px] font-medium text-platform-warn">
                {days === 0 ? "Today" : `${days} days left`}
              </div>
            ) : null}
          </div>
        );
      },
    },
    {
      key: "price",
      header: "Price",
      align: "right",
      hideBelow: "lg",
      render: (row) => (
        <span className="whitespace-nowrap font-mono text-[12px] tabular-nums text-platform-ink">
          {formatMoney(row.plan.priceMinor)}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title={`${site.name} subscribers`}
        description={`${site.code}${site.region ? ` · ${site.region}` : ""} · ${counts.pppoe} PPPoE · ${counts.hotspot} hotspot`}
        actions={
          <Link
            href="/dashboard/sites"
            className={`${shellTokens.buttonSecondary} ${platformFocusRing}`}
          >
            Back to sites
          </Link>
        }
      />

      <nav aria-label="Subscriber filter" className="flex flex-wrap gap-1.5">
        {tabs.map((tab) => (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={tab.active ? "page" : undefined}
            className={`inline-flex min-h-9 items-center rounded-xl border px-3.5 text-[13px] font-medium transition-colors ${platformFocusRing} ${
              tab.active
                ? "border-platform-accent bg-platform-accent/10 text-platform-accent"
                : "border-platform-line bg-platform-panel text-platform-muted hover:border-platform-rule hover:text-platform-ink"
            }`}
          >
            {tab.label}
          </Link>
        ))}
      </nav>

      <Panel bodyClassName="p-0 sm:p-0">
        <DataTable
          columns={columns}
          rows={subscribers}
          rowKey={(row) => row.id}
          caption={`Subscribers at ${site.name}`}
          empty={
            <EmptyState
              title="No subscribers here"
              message="No subscribers at this site match that filter."
            />
          }
        />
      </Panel>

      <p className="text-[12px] text-platform-faint">
        Showing up to 500 subscribers. For the full list with usage, open Reports.
      </p>
    </div>
  );
}
