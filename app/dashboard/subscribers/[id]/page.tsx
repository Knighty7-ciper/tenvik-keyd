import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { can } from "@/lib/routes";
import { getSubscriber, listPlans, listSites } from "@/lib/data";
import { withTenant } from "@/lib/db";
import { formatMoney } from "@/lib/analytics";
import { trialDaysRemaining } from "@/lib/billing/trial";
import { projectPlanToAttributes } from "@/lib/radius/provisioner";
import { SubscriberEditForm } from "@/components/subscriber-edit-form";
import { RadiusReadBack } from "@/components/radius-readback";
import { load, loadTogether } from "@/lib/safe-load";
import { SubscriberConnection } from "@/components/subscriber-connection";
import { AutoRefresh } from "@/components/auto-refresh";
import { SubscriberActionsMenu } from "@/components/console/subscriber-actions-menu";
import { PlanDialog } from "@/components/console/plan-dialog";
import { DangerZone } from "@/components/console/danger-zone";
import {
  accessTypeLabel,
  describeSubscriberStatus,
  formatDay,
  formatExpiry,
} from "@/lib/console/format";
import {
  loadAccessAccounts,
  loadAccountOptions,
  formatBytes,
} from "@/lib/access-accounts";
import { AccessAccountActions } from "@/components/access-account-actions";
import { AccessAccountCreateForm } from "@/components/access-account-create-form";
import {
  DataTable,
  EmptyState,
  Panel,
  StatusPill,
} from "@/components/platform/ui";
import {
  platformFocusRing,
  shellTokens,
  type StatusTone,
} from "@/lib/platform/tokens";

export const dynamic = "force-dynamic";

const INVOICE_STATUS: Record<string, { label: string; tone: StatusTone }> = {
  paid: { label: "Paid", tone: "ok" },
  open: { label: "Unpaid", tone: "info" },
  overdue: { label: "Overdue", tone: "danger" },
  draft: { label: "Draft", tone: "neutral" },
  void: { label: "Void", tone: "neutral" },
};

const PAYMENT_STATUS: Record<string, { label: string; tone: StatusTone }> = {
  success: { label: "Paid", tone: "ok" },
  pending: { label: "Pending", tone: "warn" },
  initiated: { label: "Started", tone: "warn" },
  failed: { label: "Failed", tone: "danger" },
  reversed: { label: "Reversed", tone: "danger" },
};

function titleCase(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function statusInfo(status: string, labels: Record<string, { label: string; tone: StatusTone }>) {
  return (
    labels[status] ?? {
      label: titleCase(status.replace(/_/g, " ")),
      tone: "neutral" as StatusTone,
    }
  );
}

/**
 * One subscriber's account.
 *
 * The screen an operator opens when a customer calls: who they are, what
 * they are on, what they owe, what the router knows and what can be
 * changed. Tabs keep each answer in one place. Edit and account-changing
 * actions only appear for staff who can manage subscribers.
 */
export default async function SubscriberDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ renewed?: string; message?: string }>;
}) {
  const { id } = await params;
  const { renewed, message } = await searchParams;

  const session = await requireStaff(`/dashboard/subscribers/${id}`);

  // A malformed id cannot match a row, and Prisma rejects it before the
  // query runs. Treat it as a missing subscriber instead of a broken page.
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    notFound();
  }

  const canManage = can(session.role, "manageSubscribers");
  const canViewBilling = can(session.role, "viewBilling");

  const loaded = await loadTogether([
    getSubscriber(session, id),
    listPlans(session),
    listSites(session),
    loadAccessAccounts(session.tenantId),
    loadAccountOptions(session.tenantId),
  ] as const);

  const backLink = (
    <Link
      href="/dashboard/subscribers"
      className={`inline-flex items-center gap-1 text-[13px] font-medium text-platform-muted hover:text-platform-ink ${platformFocusRing}`}
    >
      <span aria-hidden>←</span> Subscribers
    </Link>
  );

  if (!loaded.ok) {
    return (
      <div className="space-y-4">
        {backLink}
        <Panel title="Could not load this subscriber">
          <EmptyState
            title="Live data is unavailable"
            message="Reload the page to try again."
            action={
              <a
                href={`/dashboard/subscribers/${id}`}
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

  const [sub, plans, sites, accessAccounts, accountOptions] = loaded.value;

  if (!sub) notFound();
  const accessAccount =
    accessAccounts.find(
      (account) => account.id === sub.id && account.accessType === sub.accessType,
    ) ?? null;
  const canRevealAccessPassword = session.role === "admin" || session.role === "manager";

  const [siteRead, billingRead] = await Promise.all([
    load(
      withTenant(session.tenantId, (tx) =>
        sub.siteId
          ? tx.site.findFirst({
              where: { id: sub.siteId, tenantId: session.tenantId },
            })
          : Promise.resolve(null),
      ),
    ),
    canViewBilling
      ? load(
          withTenant(session.tenantId, async (tx) => {
            const [payments, invoices, allocations, outstanding, invoiceCounts] =
              await Promise.all([
                tx.paymentIntent.findMany({
                  where: { tenantId: session.tenantId, customerId: sub.customerId },
                  orderBy: { createdAt: "desc" },
                  take: 20,
                }),
                tx.invoice.findMany({
                  where: { tenantId: session.tenantId, customerId: sub.customerId },
                  orderBy: { issuedAt: "desc" },
                  take: 10,
                }),
                tx.paymentAllocation.findMany({
                  where: { tenantId: session.tenantId, customerId: sub.customerId },
                  orderBy: { createdAt: "desc" },
                  take: 50,
                  include: { invoice: { select: { number: true } } },
                }),
                tx.invoice.aggregate({
                  where: {
                    tenantId: session.tenantId,
                    customerId: sub.customerId,
                    status: { in: ["open", "overdue"] },
                  },
                  _sum: { totalMinor: true, amountPaidMinor: true },
                }),
                tx.invoice.groupBy({
                  by: ["status"],
                  where: {
                    tenantId: session.tenantId,
                    customerId: sub.customerId,
                    status: { notIn: ["draft", "void"] },
                  },
                  _count: { _all: true },
                }),
              ]);
            return {
              payments,
              invoices,
              allocations,
              outstandingMinor:
                (outstanding._sum.totalMinor ?? 0n) -
                (outstanding._sum.amountPaidMinor ?? 0n),
              invoiceCounts,
            };
          }),
        )
      : Promise.resolve({ ok: true as const, value: null }),
  ]);

  if (!siteRead.ok || !billingRead.ok) {
    return (
      <div className="space-y-4">
        {backLink}
        <Panel title="Could not load this subscriber">
          <EmptyState
            title="Live data is unavailable"
            message="Reload the page to try again."
            action={
              <a
                href={`/dashboard/subscribers/${id}`}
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

  const site = siteRead.value;
  const payments = billingRead.value?.payments ?? [];
  const invoices = billingRead.value?.invoices ?? [];
  const allocations = billingRead.value?.allocations ?? [];
  const invoiceCounts = billingRead.value?.invoiceCounts ?? [];
  const outstanding = billingRead.value?.outstandingMinor ?? 0n;
  const invoicePaidCount =
    invoiceCounts.find((group) => group.status === "paid")?._count._all ?? 0;
  const invoiceTotalCount = invoiceCounts.reduce(
    (sum, group) => sum + group._count._all,
    0,
  );

  const credit = sub.customer.creditBalanceMinor;

  const attrs = projectPlanToAttributes(
    {
      downloadKbps: sub.plan.downloadKbps,
      uploadKbps: sub.plan.uploadKbps,
      dataCapBytes: sub.plan.dataCapBytes,
    },
    sub.plan.radiusVendor as "mikrotik",
  );

  const trialDays = sub.trialEndsAt ? trialDaysRemaining(sub.trialEndsAt) : null;
  const expiry = formatExpiry(sub.currentPeriodEnd);
  const liveSessionRead = await load(
    withTenant(session.tenantId, (tx) =>
      tx.networkSessionLog.findFirst({
        where: {
          tenantId: session.tenantId,
          subscriberId: sub.id,
          endedAt: null,
          startedAt: { gte: new Date(Date.now() - 6 * 60 * 60 * 1000) },
        },
        select: { id: true },
      }),
    ),
  );
  const liveSession = liveSessionRead.ok ? liveSessionRead.value : null;
  const baseStatus = describeSubscriberStatus({
    status: sub.status,
    isTrial: sub.isTrial,
    suspendReason: sub.suspendReason,
    trialDays,
  });
  const status = sub.isTrial
    ? baseStatus
    : sub.status === "deleted" || sub.status === "cancelled"
      ? { label: "Deleted", tone: "neutral" as const }
      : sub.status === "suspended" || sub.status === "pending"
        ? baseStatus
        : sub.currentPeriodEnd.getTime() <= Date.now()
          ? { label: "Expired", tone: "danger" as const }
          : liveSession
            ? { label: "Online", tone: "ok" as const }
            : sub.status === "active" || sub.status === "grace"
              ? { label: "Offline", tone: "neutral" as const }
              : baseStatus;

  const daysSinceInstall = Math.max(
    0,
    Math.floor((Date.now() - sub.installedAt.getTime()) / 86400000),
  );

  const allocationsByPayment = new Map<string, typeof allocations>();
  for (const allocation of allocations) {
    const list = allocationsByPayment.get(allocation.paymentIntentId) ?? [];
    list.push(allocation);
    allocationsByPayment.set(allocation.paymentIntentId, list);
  }

  const paymentRows = payments.map((payment) => {
    const slices = allocationsByPayment.get(payment.id) ?? [];
    const applied = slices
      .filter((slice) => slice.kind === "invoice")
      .map((slice) =>
        slice.invoice?.number
          ? `${slice.invoice.number} (${formatMoney(slice.amountMinor)})`
          : null,
      )
      .filter((value): value is string => value !== null);
    const creditSlice = slices.find((slice) => slice.kind === "credit");
    const state = statusInfo(payment.status, PAYMENT_STATUS);
    return {
      id: payment.id,
      amountMinor: payment.amountMinor,
      appliedText:
        applied.length > 0
          ? applied.join(", ")
          : slices.length === 0
            ? "Not applied yet"
            : "—",
      creditMinor: creditSlice?.amountMinor ?? null,
      statusLabel: state.label,
      statusTone: state.tone,
      receipt: payment.mpesaReceiptNumber ?? "—",
      date: formatDay(payment.settledAt ?? payment.createdAt),
    };
  });

  const connectionType = sub.connectionType
    ? titleCase(sub.connectionType.replace(/_/g, " "))
    : "Not set";
  const paidUntil = formatDay(sub.currentPeriodEnd);

  return (
    <div className="space-y-5">
      <AutoRefresh />
      <header>
        {backLink}

        <div className="mt-2.5 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-[24px] font-semibold leading-tight tracking-[-0.02em] text-platform-ink sm:text-[28px]">
                {sub.customer.fullName}
              </h1>
              <StatusPill tone={status.tone}>{status.label}</StatusPill>
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-platform-muted">
              <span className="font-mono text-[12.5px]">{sub.customer.accountNumber}</span>
              <span>{sub.plan.name}</span>
              <span>
                Paid until {paidUntil}
                {expiry.tone !== "neutral" ? (
                  <span
                    className={
                      expiry.tone === "bad"
                        ? " font-medium text-platform-danger"
                        : " font-medium text-platform-warn"
                    }
                  >
                    {" "}
                    · {titleCase(expiry.label)}
                  </span>
                ) : null}
              </span>
              {canViewBilling ? (
                <span>
                  Owes{" "}
                  <span
                    className={
                      outstanding > 0n
                        ? "font-medium text-platform-warn"
                        : "text-platform-ink"
                    }
                  >
                    {outstanding > 0n ? formatMoney(outstanding) : "nothing"}
                  </span>
                </span>
              ) : null}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <SubscriberActionsMenu
              subscriptionId={sub.id}
              status={sub.status}
              suspendReason={sub.suspendReason}
              isStaff={sub.customer.isStaff}
              accountNumber={sub.customer.accountNumber}
              currentPeriodEnd={sub.currentPeriodEnd.toISOString()}
              canRenew={["admin", "manager", "accountant"].includes(session.role)}
              canManage={canManage}
              isTrial={sub.isTrial}
            />
          </div>
        </div>

        {sub.customer.isStaff ? (
          <p className="mt-3 inline-flex rounded-lg border border-platform-line bg-platform-elevated px-3 py-1.5 text-[12.5px] text-platform-muted">
            Staff account — on the network, not billed.
          </p>
        ) : null}

        {renewed ? (
          <p
            role="status"
            className={`mt-3 rounded-xl border px-3.5 py-2.5 text-[13px] ${
              renewed === "1"
                ? "border-platform-ok/35 bg-platform-ok/10 text-platform-ok"
                : "border-platform-danger/35 bg-platform-danger/10 text-platform-danger"
            }`}
          >
            {renewed === "1"
              ? "Subscription renewed and the new bill was issued."
              : message ?? "The subscription could not be renewed."}
          </p>
        ) : null}

      </header>

      <>
          <div
            className={`grid items-start gap-4 ${
              canViewBilling ? "lg:grid-cols-3" : "lg:grid-cols-2"
            }`}
          >
            <Panel title="Customer">
              <dl className="space-y-2.5">
                <Row label="Account number" value={sub.customer.accountNumber} mono />
                <Row label="Phone" value={sub.customer.phone ?? "—"} />
                <Row label="Email" value={sub.customer.email ?? "—"} />
                <Row label="Location" value={sub.customer.location ?? "—"} />
                <Row
                  label="Coordinates"
                  value={
                    sub.customer.latitude !== null && sub.customer.longitude !== null
                      ? `${sub.customer.latitude.toFixed(4)}, ${sub.customer.longitude.toFixed(4)}`
                      : "—"
                  }
                  mono
                />
                <Row label="Site" value={site ? site.name : "Not set"} />
                <Row label="KRA PIN" value={sub.customer.kraPin ?? "Not set"} mono />
                <Row
                  label="Billing"
                  value={sub.customer.isStaff ? "Not billed (staff)" : "Monthly bill"}
                />
              </dl>
            </Panel>

            <Panel title="Internet plan">
              <dl className="space-y-2.5">
                <Row label="Package" value={sub.plan.name} />
                <Row
                  label="Price"
                  value={
                    sub.plan.priceMinor === 0n
                      ? "Free"
                      : `${formatMoney(sub.plan.priceMinor)} a month`
                  }
                />
                <Row
                  label="Paid until"
                  value={
                    expiry.tone === "neutral"
                      ? paidUntil
                      : `${paidUntil} (${expiry.label})`
                  }
                />
                <Row
                  label="Installed"
                  value={
                    daysSinceInstall === 0
                      ? `${formatDay(sub.installedAt)} (today)`
                      : `${formatDay(sub.installedAt)} (${daysSinceInstall} days ago)`
                  }
                />
                <Row label="Auto-renew" value={sub.autoRenew ? "Yes" : "No"} />
                {trialDays !== null ? (
                  <Row
                    label="Trial ends"
                    value={`${formatDay(sub.trialEndsAt!)} (${
                      trialDays < 0 ? "ended" : `${trialDays} days left`
                    })`}
                  />
                ) : null}
                <Row label="Connection" value={`${accessTypeLabel(sub.accessType)} · ${connectionType}`} />
              </dl>
            </Panel>

            {canViewBilling ? (
              <Panel title="Money">
                <dl className="space-y-2.5">
                  <Row
                    label="Owes"
                    value={
                      outstanding > 0n ? (
                        <span className="font-medium text-platform-warn">
                          {formatMoney(outstanding)}
                        </span>
                      ) : (
                        <span className="text-platform-ok">Nothing</span>
                      )
                    }
                  />
                  <Row
                    label="Credit balance"
                    value={
                      credit > 0n ? (
                        <span className="text-platform-ok">{formatMoney(credit)}</span>
                      ) : (
                        "—"
                      )
                    }
                  />
                  {credit > 0n ? (
                    <p className="text-[12px] text-platform-muted">
                      Kept as credit and used on the next bill.
                    </p>
                  ) : null}
                  <Row
                    label="Bills"
                    value={`${invoicePaidCount} paid of ${invoiceTotalCount}`}
                  />
                </dl>
              </Panel>
            ) : null}
          </div>

          {canManage ? (
            <DangerZone
              subscriptionId={sub.id}
              accountNumber={sub.customer.accountNumber}
            />
          ) : null}
      </>

      {!canViewBilling ? (
        <Panel>
          <EmptyState
            title="Bills are not available for your role"
            message="Ask an administrator or accountant for billing details."
          />
        </Panel>
      ) : null}

      {canViewBilling ? (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <Panel title="Bills">
            <DataTable
              dense
              caption="Bills for this customer"
              rowKey={(row) => row.id}
              rows={invoices}
              empty="No bills yet."
              columns={[
                {
                  key: "number",
                  header: "Number",
                  render: (invoice) => (
                    <span className="font-mono text-[12px]">{invoice.number}</span>
                  ),
                },
                {
                  key: "total",
                  header: "Total",
                  numeric: true,
                  render: (invoice) => formatMoney(invoice.totalMinor),
                },
                {
                  key: "paid",
                  header: "Paid",
                  numeric: true,
                  render: (invoice) => (
                    <span className="text-platform-muted">
                      {formatMoney(invoice.amountPaidMinor)}
                    </span>
                  ),
                },
                {
                  key: "status",
                  header: "Status",
                  render: (invoice) => {
                    const state = statusInfo(invoice.status, INVOICE_STATUS);
                    return <StatusPill tone={state.tone}>{state.label}</StatusPill>;
                  },
                },
                {
                  key: "issued",
                  header: "Issued",
                  render: (invoice) => (
                    <span className="whitespace-nowrap text-platform-muted">
                      {formatDay(invoice.issuedAt)}
                    </span>
                  ),
                },
              ]}
            />
          </Panel>

          <Panel title="Payments">
            <DataTable
              dense
              caption="Payments from this customer"
              rowKey={(row) => row.id}
              rows={paymentRows}
              empty="No payments yet."
              columns={[
                {
                  key: "amount",
                  header: "Amount",
                  numeric: true,
                  render: (row) => formatMoney(row.amountMinor),
                },
                {
                  key: "applied",
                  header: "Used for",
                  render: (row) => (
                    <div className="min-w-0">
                      <div className={row.appliedText === "Not applied yet" ? "text-platform-faint" : "text-platform-ink"}>
                        {row.appliedText}
                      </div>
                      {row.creditMinor !== null ? (
                        <div className="mt-0.5 text-[11.5px] text-platform-muted">
                          {formatMoney(row.creditMinor)} kept as credit
                        </div>
                      ) : null}
                    </div>
                  ),
                },
                {
                  key: "status",
                  header: "Status",
                  render: (row) => (
                    <StatusPill tone={row.statusTone}>{row.statusLabel}</StatusPill>
                  ),
                },
                {
                  key: "receipt",
                  header: "Receipt",
                  render: (row) => (
                    <span className="font-mono text-[11.5px] text-platform-muted">
                      {row.receipt}
                    </span>
                  ),
                },
                {
                  key: "date",
                  header: "Date",
                  render: (row) => (
                    <span className="whitespace-nowrap text-platform-muted">{row.date}</span>
                  ),
                },
              ]}
            />
          </Panel>
        </div>
      ) : null}

      <>
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <SubscriberConnection subscriptionId={sub.id} />

          {accessAccount ? (
            <Panel
              title={sub.accessType === "hotspot" ? "Hotspot login" : "Internet login"}
              description="Username, status and actions for this customer's login."
            >
              <dl className="mb-4 grid gap-3 sm:grid-cols-3">
                <div className="min-w-0">
                  <dt className="text-[12px] text-platform-faint">Username</dt>
                  <dd className="mt-0.5 truncate font-mono text-[12.5px] text-platform-ink">
                    {accessAccount.username}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-[12px] text-platform-faint">Status</dt>
                  <dd className="mt-0.5 text-[13px] text-platform-ink">
                    {titleCase(accessAccount.status)}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-[12px] text-platform-faint">Usage</dt>
                  <dd className="mt-0.5 text-[12.5px] text-platform-ink">
                    {accessAccount.sessions} sessions · {formatBytes(accessAccount.bytesIn + accessAccount.bytesOut)}
                  </dd>
                </div>
              </dl>
              {canManage ? (
                <div className="border-t border-platform-line pt-2">
                  <AccessAccountActions
                    accountId={accessAccount.id}
                    username={accessAccount.username}
                    status={accessAccount.status}
                    hasPassword={accessAccount.hasPassword}
                    canReveal={canRevealAccessPassword}
                  />
                </div>
              ) : (
                <p className="text-[12.5px] text-platform-muted">
                  Only staff who manage subscribers can change this login.
                </p>
              )}
            </Panel>
          ) : canManage ? (
            <Panel
              title="Internet login"
              description="Give this customer a login for the network."
            >
              <AccessAccountCreateForm
                fixedAccessType={sub.accessType === "hotspot" ? "hotspot" : "pppoe"}
                subscribers={accountOptions.subscribers.filter(
                  (item) => item.id === sub.id && item.accessType === sub.accessType,
                )}
                routers={accountOptions.routers}
              />
            </Panel>
          ) : (
            <Panel title="Internet login">
              <EmptyState message="No internet login is attached to this customer yet." />
            </Panel>
          )}

          <Panel
            title="Plan settings for the router"
            description="The speed and data limits this package sends to the network."
          >
            <dl className="divide-y divide-platform-line text-[12.5px]">
              {attrs.map((attribute) => (
                <div
                  key={attribute.attribute}
                  className="flex items-start justify-between gap-3 py-2 first:pt-0 last:pb-0"
                >
                  <dt className="font-mono text-platform-muted">{attribute.attribute}</dt>
                  <dd className="text-right font-mono text-platform-ink">{attribute.value}</dd>
                </div>
              ))}
              <div className="flex items-start justify-between gap-3 py-2 last:pb-0">
                <dt className="font-mono text-platform-muted">Session-Timeout</dt>
                <dd className="text-right font-mono text-platform-muted">per package</dd>
              </div>
            </dl>
          </Panel>

          <Panel
            title="Router copy check"
            description="Read the account back and compare it with the package."
          >
            <RadiusReadBack subscriptionId={sub.id} />
          </Panel>
        </div>
      </>

      {canManage ? (
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <Panel
              title="Customer and connection details"
              description="Name, contact, site and internet username."
            >
              <SubscriberEditForm
                subscriptionId={sub.id}
                accountNumber={sub.customer.accountNumber}
                customer={{
                  firstName: sub.customer.firstName,
                  lastName: sub.customer.lastName,
                  fullName: sub.customer.fullName,
                  phone: sub.customer.phone,
                  email: sub.customer.email,
                  location: sub.customer.location,
                  latitude: sub.customer.latitude,
                  longitude: sub.customer.longitude,
                  kraPin: sub.customer.kraPin,
                }}
                subscription={{
                  radiusUsername: sub.radiusUsername,
                  authAuthority: sub.authAuthority,
                  resolvedAuthAuthority: sub.radiusProvision?.resolvedAuthAuthority ?? null,
                  accountingSource: sub.radiusProvision?.accountingSource ?? null,
                  provisionState: sub.radiusProvision?.state ?? null,
                  provisionAppliedAt: sub.radiusProvision?.appliedAt ?? null,
                  siteId: sub.siteId,
                  connectionType: sub.connectionType,
                }}
                sites={sites.map((entry) => ({
                  id: entry.id,
                  name: entry.name,
                  region: entry.region,
                }))}
              />
            </Panel>

            <Panel
              title="Package"
              description="Move to another package now or at the end of the paid period."
            >
              <p className="text-[13px] text-platform-muted">
                This account is on{" "}
                <span className="font-medium text-platform-ink">{sub.plan.name}</span> at{" "}
                <span className="tabular-nums text-platform-ink">
                  {sub.plan.priceMinor === 0n
                    ? "no charge"
                    : `${formatMoney(sub.plan.priceMinor)} a month`}
                </span>
                .
              </p>
              <div className="mt-3">
                <PlanDialog
                  subscriptionId={sub.id}
                  currentPlanId={sub.planId}
                  plans={plans.map((plan) => ({
                    id: plan.id,
                    name: plan.name,
                    priceMinor: plan.priceMinor,
                  }))}
                />
              </div>
            </Panel>
          </div>
      ) : null}
    </div>
  );
}

function Row({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: React.ReactNode;
  mono?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="shrink-0 text-[12.5px] text-platform-muted">{label}</dt>
      <dd
        className={`min-w-0 truncate text-right text-[13px] text-platform-ink ${
          mono ? "font-mono text-[12px]" : ""
        }`}
      >
        {value}
      </dd>
    </div>
  );
}
