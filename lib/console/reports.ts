/**
 * Practical reports for office staff.
 *
 * The screen answers the questions a reception or accounts team asks:
 * how many subscribers joined, how much money came in, which bills are
 * overdue and which packages are selling. No cohorts, churn curves or
 * retention theory. Every figure is read from this tenant's live rows.
 */

import { withTenant } from "@/lib/db";
import type { StaffSession } from "@/lib/auth";

export const REPORT_WINDOW_DAYS = 30;

export interface ReportPayment {
  id: string;
  paidAt: Date;
  customerName: string;
  accountNumber: string;
  amountMinor: bigint;
  receipt: string | null;
}

export interface ReportPackageRow {
  planId: string;
  name: string;
  priceMinor: bigint;
  subscribers: number;
}

export interface ReportsData {
  generatedAt: Date;
  windowDays: number;
  newSubscribers: number;
  activeSubscribers: number;
  paymentsCount: number;
  paymentsReceivedMinor: bigint;
  overdueCount: number;
  overdueMinor: bigint;
  packages: ReportPackageRow[];
  recentPayments: ReportPayment[];
}

export type SimpleReportName = "subscribers" | "payments" | "unpaid-bills";

export const SIMPLE_REPORTS: readonly SimpleReportName[] = [
  "subscribers",
  "payments",
  "unpaid-bills",
];

function windowStart(now: Date): Date {
  return new Date(now.getTime() - REPORT_WINDOW_DAYS * 86_400_000);
}

function successfulPaymentWindow(tenantId: string, since: Date) {
  return {
    tenantId,
    status: "success",
    OR: [
      { settledAt: { gte: since } },
      { settledAt: null, createdAt: { gte: since } },
    ],
  };
}

export async function loadReports(session: StaffSession): Promise<ReportsData> {
  const now = new Date();
  const since = windowStart(now);

  const raw = await withTenant(session.tenantId, async (tx) => {
    const [
      activeSubscribers,
      newSubscribers,
      paymentTotal,
      recentPaymentRows,
      unpaidRows,
      planRows,
      activeByPlan,
    ] = await Promise.all([
      tx.subscription.count({
        where: {
          tenantId: session.tenantId,
          status: { in: ["active", "grace"] },
        },
      }),
      tx.subscription.count({
        where: { tenantId: session.tenantId, createdAt: { gte: since } },
      }),
      tx.paymentIntent.aggregate({
        where: successfulPaymentWindow(session.tenantId, since),
        _sum: { amountMinor: true },
        _count: { _all: true },
      }),
      tx.paymentIntent.findMany({
        where: successfulPaymentWindow(session.tenantId, since),
        orderBy: { createdAt: "desc" },
        take: 12,
        select: {
          id: true,
          amountMinor: true,
          settledAt: true,
          createdAt: true,
          mpesaReceiptNumber: true,
          customer: { select: { fullName: true, accountNumber: true } },
        },
      }),
      tx.invoice.findMany({
        where: {
          tenantId: session.tenantId,
          status: { in: ["open", "overdue"] },
        },
        select: {
          id: true,
          dueAt: true,
          totalMinor: true,
          amountPaidMinor: true,
        },
      }),
      tx.plan.findMany({
        where: { tenantId: session.tenantId },
        orderBy: [{ priceMinor: "asc" }, { name: "asc" }],
        select: { id: true, name: true, priceMinor: true },
      }),
      tx.subscription.groupBy({
        by: ["planId"],
        where: {
          tenantId: session.tenantId,
          status: { in: ["active", "grace"] },
        },
        _count: { _all: true },
      }),
    ]);

    return {
      activeSubscribers,
      newSubscribers,
      paymentTotal,
      recentPaymentRows,
      unpaidRows,
      planRows,
      activeByPlan,
    };
  });

  let overdueCount = 0;
  let overdueMinor = 0n;
  for (const invoice of raw.unpaidRows) {
    const owed = invoice.totalMinor - invoice.amountPaidMinor;
    if (owed <= 0n) continue;
    if (invoice.dueAt.getTime() >= now.getTime()) continue;
    overdueCount += 1;
    overdueMinor += owed;
  }

  const activeCountByPlan = new Map(
    raw.activeByPlan.map((row) => [row.planId, row._count._all]),
  );

  const packages: ReportPackageRow[] = raw.planRows.map((plan) => ({
    planId: plan.id,
    name: plan.name,
    priceMinor: plan.priceMinor,
    subscribers: activeCountByPlan.get(plan.id) ?? 0,
  }));

  const recentPayments: ReportPayment[] = raw.recentPaymentRows.map((row) => ({
    id: row.id,
    paidAt: row.settledAt ?? row.createdAt,
    customerName: row.customer.fullName,
    accountNumber: row.customer.accountNumber,
    amountMinor: row.amountMinor,
    receipt: row.mpesaReceiptNumber,
  }));

  return {
    generatedAt: now,
    windowDays: REPORT_WINDOW_DAYS,
    newSubscribers: raw.newSubscribers,
    activeSubscribers: raw.activeSubscribers,
    paymentsCount: raw.paymentTotal._count._all,
    paymentsReceivedMinor: raw.paymentTotal._sum.amountMinor ?? 0n,
    overdueCount,
    overdueMinor,
    packages,
    recentPayments,
  };
}

/**
 * Headers and rows for the simple spreadsheet downloads. Money stays in
 * minor units so a spreadsheet can sum the column; dates are ISO strings.
 */
export async function buildSimpleReport(
  session: StaffSession,
  report: SimpleReportName,
): Promise<{ headers: string[]; rows: Array<Record<string, unknown>> }> {
  const now = new Date();
  const since = windowStart(now);

  return withTenant(session.tenantId, async (tx) => {
    if (report === "subscribers") {
      const subscriptions = await tx.subscription.findMany({
        where: { tenantId: session.tenantId },
        orderBy: { createdAt: "desc" },
        select: {
          status: true,
          currentPeriodEnd: true,
          createdAt: true,
          customer: {
            select: { fullName: true, accountNumber: true, phone: true },
          },
          plan: { select: { name: true, priceMinor: true } },
          site: { select: { name: true } },
        },
      });
      return {
        headers: [
          "account_number",
          "name",
          "phone",
          "package",
          "site",
          "status",
          "price_minor",
          "period_end",
          "created_at",
        ],
        rows: subscriptions.map((row) => ({
          account_number: row.customer.accountNumber,
          name: row.customer.fullName,
          phone: row.customer.phone,
          package: row.plan.name,
          site: row.site?.name ?? "",
          status: row.status,
          price_minor: row.plan.priceMinor,
          period_end: row.currentPeriodEnd,
          created_at: row.createdAt,
        })),
      };
    }

    if (report === "payments") {
      const payments = await tx.paymentIntent.findMany({
        where: successfulPaymentWindow(session.tenantId, since),
        orderBy: { createdAt: "desc" },
        select: {
          amountMinor: true,
          settledAt: true,
          createdAt: true,
          mpesaReceiptNumber: true,
          customer: {
            select: { fullName: true, accountNumber: true, phone: true },
          },
        },
      });
      return {
        headers: [
          "paid_at",
          "customer",
          "account_number",
          "phone",
          "amount_minor",
          "receipt",
        ],
        rows: payments.map((row) => ({
          paid_at: row.settledAt ?? row.createdAt,
          customer: row.customer.fullName,
          account_number: row.customer.accountNumber,
          phone: row.customer.phone,
          amount_minor: row.amountMinor,
          receipt: row.mpesaReceiptNumber ?? "",
        })),
      };
    }

    const invoices = await tx.invoice.findMany({
      where: {
        tenantId: session.tenantId,
        status: { in: ["open", "overdue"] },
      },
      orderBy: { dueAt: "asc" },
      select: {
        number: true,
        dueAt: true,
        totalMinor: true,
        amountPaidMinor: true,
        customer: {
          select: { fullName: true, accountNumber: true, phone: true },
        },
      },
    });
    const rows: Array<Record<string, unknown>> = [];
    for (const invoice of invoices) {
      const outstanding = invoice.totalMinor - invoice.amountPaidMinor;
      if (outstanding <= 0n) continue;
      const daysOverdue = Math.max(
        0,
        Math.floor((now.getTime() - invoice.dueAt.getTime()) / 86_400_000),
      );
      rows.push({
        invoice_number: invoice.number,
        customer: invoice.customer.fullName,
        account_number: invoice.customer.accountNumber,
        phone: invoice.customer.phone,
        due_at: invoice.dueAt,
        days_overdue: daysOverdue,
        total_minor: invoice.totalMinor,
        paid_minor: invoice.amountPaidMinor,
        outstanding_minor: outstanding,
      });
    }
    return {
      headers: [
        "invoice_number",
        "customer",
        "account_number",
        "phone",
        "due_at",
        "days_overdue",
        "total_minor",
        "paid_minor",
        "outstanding_minor",
      ],
      rows,
    };
  });
}
