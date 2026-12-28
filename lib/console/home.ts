/**
 * Home read model for the operator service desk.
 *
 * One tenant-scoped transaction reads the facts shown on `/dashboard`:
 * subscribers, routers, installations, tickets, money and recent activity.
 * Areas the staff role cannot open are not read and not returned, so the
 * page cannot show a number for a screen the role is not allowed to use.
 *
 * This file returns live counts only. A missing router or an empty queue is
 * returned as zero, never replaced with a sample value.
 */

import { withTenant } from "@/lib/db";
import type { StaffSession } from "@/lib/auth";
import { can, type StaffRole } from "@/lib/routes";

export interface HomeAccess {
  subscribers: boolean;
  network: boolean;
  billing: boolean;
  tickets: boolean;
  installations: boolean;
  addSubscriber: boolean;
}

export interface HomeRouter {
  id: string;
  name: string;
  siteName: string | null;
  healthStatus: string;
  healthCheckedAt: Date | null;
}

export interface HomeConnections {
  failed: number;
  drifted: number;
  pending: number;
}

export interface HomeEvent {
  id: string;
  action: string;
  actorName: string | null;
  actorRole: string | null;
  createdAt: Date;
}

export interface HomeAlert {
  key: string;
  title: string;
  detail?: string;
  count: number;
  tone: "danger" | "warn" | "info";
  href?: string;
}

export interface HomeData {
  generatedAt: Date;
  firstName: string;
  tenantName: string;
  access: HomeAccess;
  subscribersActive: number | null;
  routers: HomeRouter[] | null;
  installationsWaiting: number | null;
  openTickets: number | null;
  overdueInvoices: number | null;
  events: HomeEvent[];
  alerts: HomeAlert[];
}

function homeAccessFor(role: StaffRole): HomeAccess {
  return {
    subscribers: can(role, "manageSubscribers") || can(role, "viewBilling"),
    network: can(role, "viewNetwork"),
    billing: can(role, "viewBilling"),
    tickets: can(role, "manageTickets"),
    installations: can(role, "manageSubscribers") && can(role, "manageNetwork"),
    addSubscriber: can(role, "manageSubscribers"),
  };
}

/** Turn an audit action such as `invoice.paid` into `Invoice paid`. */
export function formatAuditAction(action: string): string {
  if (!action) return "Activity";
  const words = action.replace(/[._]+/g, " ").trim();
  if (!words) return "Activity";
  return words[0]!.toUpperCase() + words.slice(1);
}

function plural(count: number, one: string, many: string): string {
  return count === 1 ? one : many;
}

/**
 * Plain-language work list built from live counts. Nothing is added when a
 * count is zero; an empty list means there is nothing waiting.
 */
function buildHomeAlerts(input: {
  routers: HomeRouter[] | null;
  connections: HomeConnections | null;
  failedJobs: number;
  overdueInvoices: number | null;
  expiringSoon: number | null;
  openTickets: number | null;
  installationsWaiting: number | null;
  access: HomeAccess;
}): HomeAlert[] {
  const alerts: HomeAlert[] = [];

  if (input.routers) {
    const offline = input.routers.filter((router) => router.healthStatus === "offline");
    const degraded = input.routers.filter((router) => router.healthStatus === "degraded");

    if (offline.length > 0) {
      const names = offline
        .slice(0, 3)
        .map((router) => router.name)
        .join(", ");
      alerts.push({
        key: "routers-offline",
        title: `${offline.length} ${plural(offline.length, "router is", "routers are")} offline`,
        detail:
          names +
          (offline.length > 3 ? ` and ${offline.length - 3} more` : "") +
          ". Check power and internet at the site.",
        count: offline.length,
        tone: "danger",
        href: input.access.network ? "/dashboard/network" : undefined,
      });
    }

    if (degraded.length > 0) {
      alerts.push({
        key: "routers-degraded",
        title: `${degraded.length} ${plural(degraded.length, "router needs", "routers need")} a check`,
        detail: "The last check could not read the router.",
        count: degraded.length,
        tone: "warn",
        href: input.access.network ? "/dashboard/network" : undefined,
      });
    }
  }

  if (input.connections) {
    if (input.connections.failed > 0) {
      const n = input.connections.failed;
      alerts.push({
        key: "connections-failed",
        title: `${n} ${plural(n, "subscriber is", "subscribers are")} not connected`,
        detail: "The connection was not set up on the router.",
        count: n,
        tone: "danger",
        href: input.access.subscribers ? "/dashboard/subscribers" : undefined,
      });
    }
    if (input.connections.drifted > 0) {
      const n = input.connections.drifted;
      alerts.push({
        key: "connections-drifted",
        title: `${n} ${plural(n, "connection needs", "connections need")} updating`,
        detail: "The router does not match the account yet.",
        count: n,
        tone: "warn",
        href: input.access.subscribers ? "/dashboard/subscribers" : undefined,
      });
    }
  }

  if (input.failedJobs > 0) {
    const n = input.failedJobs;
    alerts.push({
      key: "tasks-failed",
      title: `${n} automatic ${plural(n, "task", "tasks")} failed`,
      detail: "The system could not finish a background task.",
      count: n,
      tone: "danger",
    });
  }

  if (input.overdueInvoices !== null && input.overdueInvoices > 0) {
    const n = input.overdueInvoices;
    alerts.push({
      key: "invoices-overdue",
      title: `${n} ${plural(n, "bill is", "bills are")} overdue`,
      detail: "Past the due date with money still owing.",
      count: n,
      tone: "warn",
      href: input.access.billing ? "/dashboard/billing" : undefined,
    });
  }

  if (input.expiringSoon !== null && input.expiringSoon > 0) {
    const n = input.expiringSoon;
    alerts.push({
      key: "subscriptions-expiring",
      title: `${n} ${plural(n, "subscription ends", "subscriptions end")} in the next 7 days`,
      detail: "Ask the customer whether they want to renew.",
      count: n,
      tone: "warn",
      href: input.access.subscribers ? "/dashboard/subscribers" : undefined,
    });
  }

  if (input.openTickets !== null && input.openTickets > 0) {
    const n = input.openTickets;
    alerts.push({
      key: "tickets-open",
      title: `${n} open ${plural(n, "ticket", "tickets")}`,
      detail: "Waiting for someone to answer.",
      count: n,
      tone: "info",
      href: input.access.tickets ? "/dashboard/tickets" : undefined,
    });
  }

  if (input.installationsWaiting !== null && input.installationsWaiting > 0) {
    const n = input.installationsWaiting;
    alerts.push({
      key: "installations-waiting",
      title: `${n} ${plural(n, "installation is", "installations are")} waiting`,
      detail: "A technician still needs to finish the job.",
      count: n,
      tone: "info",
      href: input.access.installations ? "/dashboard/work-orders" : undefined,
    });
  }

  const rank: Record<HomeAlert["tone"], number> = { danger: 0, warn: 1, info: 2 };
  return alerts.sort((a, b) => {
    if (a.tone !== b.tone) return rank[a.tone] - rank[b.tone];
    return b.count - a.count;
  });
}

export async function loadHome(session: StaffSession): Promise<HomeData> {
  const now = new Date();
  const expiringBefore = new Date(now.getTime() + 7 * 86_400_000);
  const access = homeAccessFor(session.role);
  const seesJobs = access.network || access.billing || access.installations;

  const raw = await withTenant(session.tenantId, async (tx) => {
    const [
      subscriptionRows,
      expiringSoon,
      routers,
      installationsWaiting,
      openTickets,
      overdueInvoices,
      provisionRows,
      failedJobs,
      auditRows,
    ] = await Promise.all([
      access.subscribers
        ? tx.subscription.groupBy({
            by: ["status"],
            where: { tenantId: session.tenantId },
            _count: { _all: true },
          })
        : Promise.resolve(null),
      access.subscribers
        ? tx.subscription.count({
            where: {
              tenantId: session.tenantId,
              status: { in: ["active", "grace"] },
              currentPeriodEnd: { gte: now, lte: expiringBefore },
            },
          })
        : Promise.resolve(null),
      access.network
        ? tx.nasDevice.findMany({
            where: { tenantId: session.tenantId, isActive: true },
            orderBy: { name: "asc" },
            select: {
              id: true,
              name: true,
              healthStatus: true,
              healthCheckedAt: true,
              site: { select: { name: true } },
            },
          })
        : Promise.resolve(null),
      access.installations
        ? tx.technicianJob.count({
            where: {
              tenantId: session.tenantId,
              status: { in: ["scheduled", "dispatched", "in_progress"] },
            },
          })
        : Promise.resolve(null),
      access.tickets
        ? tx.ticket.count({
            where: {
              tenantId: session.tenantId,
              status: { in: ["open", "in_progress"] },
            },
          })
        : Promise.resolve(null),
      access.billing
        ? tx.invoice.count({
            where: {
              tenantId: session.tenantId,
              status: { in: ["open", "overdue"] },
              dueAt: { lt: now },
            },
          })
        : Promise.resolve(null),
      access.subscribers
        ? tx.radiusProvision.groupBy({
            by: ["state"],
            where: {
              tenantId: session.tenantId,
              state: { in: ["failed", "drifted", "pending"] },
            },
            _count: { _all: true },
          })
        : Promise.resolve(null),
      seesJobs
        ? tx.jobQueue.count({
            where: { tenantId: session.tenantId, status: "failed" },
          })
        : Promise.resolve(0),
      tx.auditLog.findMany({
        where: { tenantId: session.tenantId },
        orderBy: { createdAt: "desc" },
        take: 6,
        select: {
          id: true,
          action: true,
          actorRole: true,
          createdAt: true,
          actorIdentity: { select: { fullName: true } },
        },
      }),
    ]);

    return {
      subscriptionRows,
      expiringSoon,
      routers,
      installationsWaiting,
      openTickets,
      overdueInvoices,
      provisionRows,
      failedJobs,
      auditRows,
    };
  });

  const subscribersActive = raw.subscriptionRows
    ? raw.subscriptionRows
        .filter((row) => row.status === "active" || row.status === "grace")
        .reduce((sum, row) => sum + row._count._all, 0)
    : null;

  const connections: HomeConnections | null = raw.provisionRows
    ? {
        failed:
          raw.provisionRows.find((row) => row.state === "failed")?._count._all ?? 0,
        drifted:
          raw.provisionRows.find((row) => row.state === "drifted")?._count._all ?? 0,
        pending:
          raw.provisionRows.find((row) => row.state === "pending")?._count._all ?? 0,
      }
    : null;

  const routers: HomeRouter[] | null = raw.routers
    ? raw.routers.map((router) => ({
        id: router.id,
        name: router.name,
        siteName: router.site?.name ?? null,
        healthStatus: router.healthStatus,
        healthCheckedAt: router.healthCheckedAt,
      }))
    : null;

  const events: HomeEvent[] = raw.auditRows.map((row) => ({
    id: row.id,
    action: row.action,
    actorName: row.actorIdentity?.fullName ?? null,
    actorRole: row.actorRole,
    createdAt: row.createdAt,
  }));

  const alerts = buildHomeAlerts({
    routers,
    connections,
    failedJobs: raw.failedJobs,
    overdueInvoices: raw.overdueInvoices,
    expiringSoon: raw.expiringSoon,
    openTickets: raw.openTickets,
    installationsWaiting: raw.installationsWaiting,
    access,
  });

  return {
    generatedAt: now,
    firstName: session.fullName.trim().split(/\s+/)[0] || "there",
    tenantName: session.tenantName,
    access,
    subscribersActive,
    routers,
    installationsWaiting: raw.installationsWaiting,
    openTickets: raw.openTickets,
    overdueInvoices: raw.overdueInvoices,
    events,
    alerts,
  };
}
