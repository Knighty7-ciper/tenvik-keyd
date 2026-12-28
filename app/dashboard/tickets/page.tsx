import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { can } from "@/lib/routes";
import { listTickets } from "@/lib/data";
import { listCrmCustomers } from "@/lib/crm-timeline";
import { withTenant } from "@/lib/db";
import { loadTogether } from "@/lib/safe-load";
import {
  EmptyState,
  PageHeader,
  Panel,
} from "@/components/platform/ui";
import { TicketCreate } from "@/components/ticket-create";
import { TicketQueue, type TicketRow } from "@/components/ticket-queue";
import { platformFocusRing, shellTokens } from "@/lib/platform/tokens";

export const dynamic = "force-dynamic";

const FIELD =
  "rounded-xl border border-platform-line bg-platform-panel px-3 py-2 text-[13px] text-platform-ink placeholder:text-platform-faint outline-none transition focus:border-platform-accent focus:ring-2 focus:ring-platform-accent/15";

const SUMMARY_CARDS: Array<{
  key: string;
  label: string;
  hint: string;
  tone: "ok" | "info" | "warn";
}> = [
  { key: "open", label: "Open", hint: "Not started yet", tone: "warn" },
  { key: "in_progress", label: "In progress", hint: "Being handled", tone: "info" },
  { key: "waiting_customer", label: "Waiting on customer", hint: "Customer must reply", tone: "warn" },
  { key: "done", label: "Done", hint: "Resolved or closed", tone: "ok" },
];

const SUMMARY_DOT: Record<string, string> = {
  ok: "bg-platform-ok",
  info: "bg-platform-accent",
  warn: "bg-platform-warn",
};

/**
 * Tickets.
 *
 * Customer problems and requests. Staff can open a ticket from a call,
 * then change its status, priority or owner as it moves.
 */
export default async function TicketsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string }>;
}) {
  const { status, q } = await searchParams;
  const session = await requireStaff("/dashboard/tickets");
  const canManage = can(session.role, "manageTickets");

  const loaded = await loadTogether([
    listTickets(session),
    withTenant(session.tenantId, (tx) =>
      tx.staffUser.findMany({
        where: { tenantId: session.tenantId, status: "active" },
        orderBy: { fullName: "asc" },
        select: { id: true, fullName: true, email: true },
      }),
    ),
    listCrmCustomers(session, null, 200),
  ] as const);

  const header = (
    <PageHeader
      title="Tickets"
      description="Customer problems and requests."
      actions={
        <Link
          href="/dashboard/work-orders"
          className={`${shellTokens.buttonSecondary} ${platformFocusRing}`}
        >
          Installations
        </Link>
      }
    />
  );

  if (!loaded.ok) {
    return (
      <div className="space-y-5">
        {header}
        <Panel title="Could not load tickets">
          <EmptyState
            title="Live data is unavailable"
            message="No tickets are shown because the read failed. Reload the page to try again."
            action={
              <a
                href="/dashboard/tickets"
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

  const [tickets, agents, customers] = loaded.value;
  const rows: TicketRow[] = tickets.map((ticket) => ({
    id: ticket.id,
    reference: ticket.reference,
    subject: ticket.subject,
    description: ticket.description,
    customerId: ticket.customer?.id ?? null,
    customerName: ticket.customer?.fullName ?? null,
    customerAccount: ticket.customer?.accountNumber ?? null,
    category: ticket.category ?? "general",
    priority: ticket.priority,
    status: ticket.status,
    assignedToId: ticket.assignedToId,
    createdAt: ticket.createdAt.toISOString(),
  }));

  const activeStatus = ["open", "in_progress", "waiting_customer", "resolved", "closed", "done"].includes(
    status ?? "",
  )
    ? (status as string)
    : "all";
  const needle = q?.trim().toLowerCase() ?? "";

  const countFor = (key: string): number => {
    if (key === "done") {
      return rows.filter((row) => row.status === "resolved" || row.status === "closed").length;
    }
    return rows.filter((row) => row.status === key).length;
  };

  const matchesStatus = (row: TicketRow): boolean => {
    if (activeStatus === "all") return true;
    if (activeStatus === "done") {
      return row.status === "resolved" || row.status === "closed";
    }
    return row.status === activeStatus;
  };

  const filtered = rows.filter((row) => {
    if (!matchesStatus(row)) return false;
    if (!needle) return true;
    return [
      row.reference,
      row.subject,
      row.description ?? "",
      row.customerName ?? "",
      row.customerAccount ?? "",
      row.category,
    ].some((value) => value.toLowerCase().includes(needle));
  });

  const hasFilters = activeStatus !== "all" || Boolean(needle);
  const activeCardKey =
    activeStatus === "resolved" || activeStatus === "closed"
      ? "done"
      : activeStatus;

  return (
    <div className="space-y-5">
      {header}

      <section
        aria-label="Ticket totals"
        className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4"
      >
        {SUMMARY_CARDS.map((card) => {
          const active = activeCardKey === card.key;
          const cardParams = new URLSearchParams();
          if (!active) cardParams.set("status", card.key);
          if (q?.trim()) cardParams.set("q", q.trim());
          const cardQuery = cardParams.toString();
          return (
            <Link
              key={card.key}
              href={cardQuery ? `/dashboard/tickets?${cardQuery}` : "/dashboard/tickets"}
              scroll={false}
              aria-current={active ? "true" : undefined}
              className={`rounded-2xl border bg-platform-panel p-4 shadow-console transition-colors ${platformFocusRing} ${
                active
                  ? "border-platform-accent ring-1 ring-platform-accent/25"
                  : "border-platform-line hover:border-platform-accent/45"
              }`}
            >
              <span className="flex items-center gap-2 text-[12.5px] font-medium text-platform-muted">
                <span aria-hidden className={`h-2 w-2 rounded-full ${SUMMARY_DOT[card.tone]}`} />
                {card.label}
              </span>
              <span className="mt-2 block text-[26px] font-semibold leading-none tracking-[-0.02em] tabular-nums text-platform-ink">
                {countFor(card.key).toLocaleString("en-GB")}
              </span>
              <span className="mt-2 block text-[12px] text-platform-faint">{card.hint}</span>
            </Link>
          );
        })}
      </section>

      {canManage ? (
        <div id="new-ticket" className="scroll-mt-20">
          <Panel
            title="Open a ticket"
            description="For a call, a walk-in or a message from a customer."
          >
            <TicketCreate
              customers={customers.map((customer) => ({
                id: customer.id,
                fullName: customer.fullName,
                accountNumber: customer.accountNumber,
              }))}
            />
          </Panel>
        </div>
      ) : null}

      <Panel
        title="Ticket list"
        description={`${filtered.length} shown of ${rows.length}`}
      >
        <form method="get" className="mb-4 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-end">
          <label className="min-w-0 flex-1">
            <span className="sr-only">Search tickets</span>
            <input
              name="q"
              defaultValue={q ?? ""}
              placeholder="Search reference, subject, customer or account"
              className={`${FIELD} w-full`}
            />
          </label>
          <label>
            <span className="sr-only">Status</span>
            <select
              name="status"
              defaultValue={activeStatus}
              className={FIELD}
              aria-label="Status"
            >
              <option value="all">All states</option>
              <option value="open">Open</option>
              <option value="in_progress">In progress</option>
              <option value="waiting_customer">Waiting on customer</option>
              <option value="done">Done (resolved or closed)</option>
              <option value="resolved">Resolved</option>
              <option value="closed">Closed</option>
            </select>
          </label>
          <button
            type="submit"
            className={`${shellTokens.buttonSecondary} shrink-0 ${platformFocusRing}`}
          >
            Filter
          </button>
          {hasFilters ? (
            <Link
              href="/dashboard/tickets"
              className={`inline-flex h-9 items-center px-2 text-[12.5px] font-medium text-platform-accent hover:underline ${platformFocusRing}`}
            >
              Clear filters
            </Link>
          ) : null}
        </form>

        {filtered.length === 0 ? (
          <EmptyState
            title={
              rows.length === 0
                ? "No tickets yet"
                : "No tickets match these filters"
            }
            message={
              rows.length === 0
                ? "Open a ticket above when a customer calls or visits."
                : "Change the search or clear the filters to see more."
            }
            action={
              hasFilters ? (
                <Link
                  href="/dashboard/tickets"
                  className={`${shellTokens.buttonSecondary} ${platformFocusRing}`}
                >
                  Clear filters
                </Link>
              ) : undefined
            }
          />
        ) : (
          <TicketQueue tickets={filtered} agents={agents} canManage={canManage} />
        )}
      </Panel>
    </div>
  );
}
