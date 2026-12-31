/**
 * Home view for the operator service desk.
 *
 * Plain words, live numbers and clear next steps: quick actions at the top,
 * a short status row, what needs attention, router status and recent
 * activity. Nothing on this screen is sample data, and no panel explains
 * more than a label and one short sentence.
 */

import Link from "next/link";
import type { ReactNode } from "react";
import {
  EmptyState,
  Panel,
  StatusPill,
} from "@/components/platform/ui";
import { platformFocusRing } from "@/lib/platform/tokens";
import type { StatusTone } from "@/lib/platform/tokens";
import {
  formatAuditAction,
  type HomeData,
  type HomeRouter,
} from "@/lib/console/home";

const timeFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "UTC",
});

const dateFormatter = new Intl.DateTimeFormat("en-GB", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

function formatWhen(value: Date): string {
  return timeFormatter.format(value);
}

type ActionIconName = "add" | "install" | "pay" | "ticket" | "router";

function ActionIcon({ name }: { name: ActionIconName }) {
  const paths: Record<ActionIconName, ReactNode> = {
    add: (
      <>
        <circle cx="10" cy="8" r="3.2" />
        <path d="M4 19v-1.2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4V19" />
        <path d="M18 7v6M15 10h6" />
      </>
    ),
    install: (
      <>
        <rect x="4" y="5" width="16" height="15" rx="2.5" />
        <path d="M8 3.5v3M16 3.5v3M4 10h16M9 14.5l2 2 3.5-3.5" />
      </>
    ),
    pay: (
      <>
        <rect x="3" y="5.5" width="18" height="13" rx="2.5" />
        <path d="M3 10h18M7 15h3" />
      </>
    ),
    ticket: (
      <>
        <path d="M4 7h16v3.2a1.8 1.8 0 0 0 0 3.6V17H4v-3.2a1.8 1.8 0 0 0 0-3.6z" />
        <path d="M12 8.5v2m0 3v2" />
      </>
    ),
    router: (
      <>
        <path d="M5.5 10a9.2 9.2 0 0 1 13 0M8.5 13a5 5 0 0 1 7 0" />
        <circle cx="12" cy="16.5" r="1" />
        <path d="M12 18v2" />
      </>
    ),
  };
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-5 w-5"
    >
      {paths[name]}
    </svg>
  );
}

function iconFor(path: string): ActionIconName {
  if (path.includes("/subscribers/new")) return "add";
  if (path.includes("/work-orders")) return "install";
  if (path.includes("/billing")) return "pay";
  if (path.includes("/tickets")) return "ticket";
  return "router";
}

function QuickActions({ data }: { data: HomeData }) {
  const actions: Array<{ href: string; label: string }> = [];
  if (data.access.subscribers && data.access.addSubscriber) {
    actions.push({ href: "/dashboard/subscribers/new", label: "Add subscriber" });
  }
  if (data.access.installations) {
    actions.push({ href: "/dashboard/work-orders#raise-work-order", label: "Book installation" });
  }
  if (data.access.billing) {
    actions.push({ href: "/dashboard/billing", label: "Take a payment" });
  }
  if (data.access.tickets) {
    actions.push({ href: "/dashboard/tickets#new-ticket", label: "Open a ticket" });
  }
  if (data.access.network) {
    actions.push({ href: "/dashboard/network", label: "Check routers" });
  }
  if (actions.length === 0) return null;

  const gridClass =
    actions.length === 5
      ? "xl:grid-cols-5"
      : actions.length === 4
        ? "xl:grid-cols-4"
        : actions.length === 3
          ? "xl:grid-cols-3"
          : "xl:grid-cols-2";

  return (
    <section aria-label="Quick actions">
      <div className={`grid gap-3 sm:grid-cols-2 ${gridClass}`}>
        {actions.map((action, index) => {
          const primary = index === 0;
          return (
            <Link
              key={action.href}
              href={action.href}
              className={`group flex min-h-[72px] items-center gap-3 rounded-2xl px-4 py-3.5 text-[14px] font-semibold transition-colors ${platformFocusRing} ${
                primary
                  ? "bg-platform-accent text-platform-accent-contrast hover:bg-platform-accent-strong"
                  : "border border-platform-line bg-platform-panel text-platform-ink shadow-console hover:border-platform-accent/60 hover:bg-platform-accent/[0.04]"
              }`}
            >
              <span
                className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${
                  primary
                    ? "bg-platform-accent-contrast/15"
                    : "bg-platform-accent/10 text-platform-accent"
                }`}
              >
                <ActionIcon name={iconFor(action.href)} />
              </span>
              <span className="min-w-0 flex-1">{action.label}</span>
              <svg
                aria-hidden
                viewBox="0 0 20 20"
                className={`h-4 w-4 shrink-0 transition-transform group-hover:translate-x-0.5 ${
                  primary ? "opacity-80" : "text-platform-faint"
                }`}
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M7 4.5 12.5 10 7 15.5" />
              </svg>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

function StatCards({ data }: { data: HomeData }) {
  const cards: Array<{
    key: string;
    label: string;
    value: string;
    hint: string;
    href?: string;
    valueTone?: "ok" | "warn" | "danger";
  }> = [];

  if (data.subscribersActive !== null) {
    cards.push({
      key: "subscribers",
      label: "Subscribers",
      value: data.subscribersActive.toLocaleString("en-GB"),
      hint: "Accounts on record",
      href: "/dashboard/subscribers",
    });
  }

  if (data.routers) {
    const total = data.routers.length;
    const online = data.routers.filter((r) => r.healthStatus === "online").length;
    const offline = data.routers.filter((r) => r.healthStatus === "offline").length;
    const degraded = data.routers.filter((r) => r.healthStatus === "degraded").length;
    cards.push({
      key: "routers",
      label: "Routers online",
      value: total === 0 ? "0" : `${online} of ${total}`,
      hint:
        total === 0
          ? "No routers added yet"
          : offline > 0
            ? `${offline} offline`
            : degraded > 0
              ? `${degraded} need a check`
              : online === total
                ? "All online"
                : "Not checked yet",
      href: "/dashboard/network",
      valueTone:
        total === 0 ? undefined : offline > 0 ? "danger" : degraded > 0 ? "warn" : online === total ? "ok" : undefined,
    });
  }

  if (data.installationsWaiting !== null) {
    cards.push({
      key: "installations",
      label: "Installations",
      value: data.installationsWaiting.toLocaleString("en-GB"),
      hint: "Waiting for a technician",
      href: "/dashboard/work-orders",
    });
  }

  if (data.overdueInvoices !== null) {
    cards.push({
      key: "overdue",
      label: "Overdue bills",
      value: data.overdueInvoices.toLocaleString("en-GB"),
      hint: "Past the due date",
      href: "/dashboard/billing",
      valueTone: data.overdueInvoices > 0 ? "warn" : undefined,
    });
  }

  if (data.openTickets !== null) {
    cards.push({
      key: "tickets",
      label: "Open tickets",
      value: data.openTickets.toLocaleString("en-GB"),
      hint: "Waiting for a reply",
      href: "/dashboard/tickets",
    });
  }

  if (cards.length === 0) return null;

  const gridClass =
    cards.length >= 5
      ? "lg:grid-cols-5"
      : cards.length === 4
        ? "lg:grid-cols-4"
        : cards.length === 3
          ? "lg:grid-cols-3"
          : "lg:grid-cols-2";

  return (
    <section aria-label="At a glance" className={`grid grid-cols-2 gap-3 sm:gap-4 ${gridClass}`}>
      {cards.map((card) => {
        const valueClass =
          card.valueTone === "danger"
            ? "text-platform-danger"
            : card.valueTone === "warn"
              ? "text-platform-warn"
              : card.valueTone === "ok"
                ? "text-platform-ok"
                : "text-platform-ink";
        const body = (
          <>
            <div className="text-[12.5px] font-medium text-platform-muted">{card.label}</div>
            <div
              className={`mt-2 text-[28px] font-semibold leading-none tracking-[-0.02em] tabular-nums ${valueClass}`}
            >
              {card.value}
            </div>
            <div className="mt-2 text-[12px] text-platform-faint">{card.hint}</div>
          </>
        );
        const className =
          "block rounded-2xl border border-platform-line bg-platform-panel p-4 shadow-console transition-colors";
        return card.href ? (
          <Link
            key={card.key}
            href={card.href}
            className={`${className} hover:border-platform-accent/50 ${platformFocusRing}`}
          >
            {body}
          </Link>
        ) : (
          <div key={card.key} className={className}>
            {body}
          </div>
        );
      })}
    </section>
  );
}

const ALERT_DOT: Record<"danger" | "warn" | "info", string> = {
  danger: "bg-platform-danger/10 text-platform-danger",
  warn: "bg-platform-warn/10 text-platform-warn",
  info: "bg-platform-accent/10 text-platform-accent",
};

function NeedsAttention({ data }: { data: HomeData }) {
  return (
    <Panel title="Needs attention">
      {data.alerts.length === 0 ? (
        <EmptyState title="All clear" message="Nothing is waiting right now." />
      ) : (
        <ul className="divide-y divide-platform-line/70">
          {data.alerts.map((alert) => {
            const content = (
              <>
                <span
                  className={`inline-flex h-8 min-w-8 shrink-0 items-center justify-center rounded-full px-2 text-[13px] font-semibold tabular-nums ${ALERT_DOT[alert.tone]}`}
                >
                  {alert.count}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13.5px] font-medium text-platform-ink">
                    {alert.title}
                  </span>
                  {alert.detail ? (
                    <span className="mt-0.5 block text-[12.5px] leading-snug text-platform-muted">
                      {alert.detail}
                    </span>
                  ) : null}
                </span>
                {alert.href ? (
                  <svg
                    aria-hidden
                    viewBox="0 0 20 20"
                    className="mt-1 h-4 w-4 shrink-0 text-platform-faint"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M7 4.5 12.5 10 7 15.5" />
                  </svg>
                ) : null}
              </>
            );
            return (
              <li key={alert.key}>
                {alert.href ? (
                  <Link
                    href={alert.href}
                    className={`-mx-2 flex items-center gap-3 rounded-xl px-2 py-3 transition-colors hover:bg-platform-elevated ${platformFocusRing}`}
                  >
                    {content}
                  </Link>
                ) : (
                  <div className="flex items-center gap-3 py-3">{content}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

function routerStatus(status: string): { tone: StatusTone; label: string } {
  switch (status) {
    case "online":
      return { tone: "ok", label: "Working" };
    case "offline":
      return { tone: "danger", label: "Offline" };
    case "degraded":
      return { tone: "warn", label: "Needs a check" };
    default:
      return { tone: "neutral", label: "Not checked" };
  }
}

function routerIconClass(tone: StatusTone): string {
  switch (tone) {
    case "ok":
      return "bg-platform-ok/10 text-platform-ok";
    case "danger":
      return "bg-platform-danger/10 text-platform-danger";
    case "warn":
      return "bg-platform-warn/10 text-platform-warn";
    default:
      return "bg-platform-elevated text-platform-faint";
  }
}

function routerMeta(router: HomeRouter): string {
  const site = router.siteName ? `${router.siteName} · ` : "";
  return router.healthCheckedAt
    ? `${site}Checked ${formatWhen(router.healthCheckedAt)} UTC`
    : `${site}Never checked`;
}

function RoutersPanel({ routers }: { routers: HomeRouter[] }) {
  return (
    <Panel
      title="Routers"
      actions={
        <Link
          href="/dashboard/network"
          className={`rounded-md px-1.5 py-0.5 text-[12.5px] font-medium text-platform-accent hover:underline ${platformFocusRing}`}
        >
          All routers
        </Link>
      }
    >
      {routers.length === 0 ? (
        <EmptyState
          title="No routers yet"
          message="Add your first router to see whether it is working."
          action={
            <Link
              href="/dashboard/network"
              className={`rounded-lg border border-platform-line px-3 py-1.5 text-[12.5px] font-medium text-platform-ink hover:border-platform-accent/60 ${platformFocusRing}`}
            >
              Open routers
            </Link>
          }
        />
      ) : (
        <ul className="divide-y divide-platform-line/70">
          {routers.map((router) => {
            const status = routerStatus(router.healthStatus);
            return (
              <li key={router.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${routerIconClass(status.tone)}`}
                  >
                    <ActionIcon name="router" />
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-[13.5px] font-medium text-platform-ink">
                      {router.name}
                    </div>
                    <div className="mt-0.5 truncate text-[12px] text-platform-faint">
                      {routerMeta(router)}
                    </div>
                  </div>
                </div>
                <StatusPill tone={status.tone}>{status.label}</StatusPill>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

function actorLabel(event: { actorName: string | null; actorRole: string | null }): string {
  if (event.actorName) return event.actorName;
  if (event.actorRole) {
    const role = event.actorRole.replace(/_/g, " ");
    return role[0]!.toUpperCase() + role.slice(1);
  }
  return "System";
}

function ActivityPanel({ data }: { data: HomeData }) {
  return (
    <Panel title="Recent activity">
      {data.events.length === 0 ? (
        <EmptyState message="No activity has been recorded yet." />
      ) : (
        <ul className="space-y-1">
          {data.events.map((event) => (
            <li key={event.id} className="flex items-start gap-3 rounded-xl px-1 py-2.5">
              <span
                aria-hidden
                className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-platform-accent/60"
              />
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium text-platform-ink">
                  {formatAuditAction(event.action)}
                </div>
                <div className="mt-0.5 text-[12px] text-platform-faint">
                  {actorLabel(event)} · {formatWhen(event.createdAt)} UTC
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

export function Home({ data }: { data: HomeData }) {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[12.5px] font-medium text-platform-accent">{data.tenantName}</p>
          <h1 className="mt-1 text-[26px] font-semibold leading-tight tracking-[-0.02em] text-platform-ink sm:text-[30px]">
            Hello, {data.firstName}
          </h1>
        </div>
        <p className="text-[12.5px] text-platform-faint">
          {dateFormatter.format(data.generatedAt)} · Updated {formatWhen(data.generatedAt)} UTC
        </p>
      </div>

      <QuickActions data={data} />
      <StatCards data={data} />

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-7">
          <NeedsAttention data={data} />
          {data.routers ? <RoutersPanel routers={data.routers} /> : null}
        </div>
        <div className="lg:col-span-5">
          <ActivityPanel data={data} />
        </div>
      </div>
    </div>
  );
}
