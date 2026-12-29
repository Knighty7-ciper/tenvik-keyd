import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import {
  availableMoves,
  listAssignableStaff,
  listWorkOrderTargets,
  listWorkOrders,
  workOrderCounts,
} from "@/lib/work-orders";
import { formatDateTime } from "@/lib/console/format";
import { loadTogether } from "@/lib/safe-load";
import {
  DataTable,
  EmptyState,
  PageHeader,
  Panel,
  StatusPill,
} from "@/components/platform/ui";
import { WorkOrderActions } from "@/components/work-order-actions";
import { WorkOrderCreate } from "@/components/work-order-create";
import {
  platformFocusRing,
  shellTokens,
  type StatusTone,
} from "@/lib/platform/tokens";

export const dynamic = "force-dynamic";

const FIELD =
  "rounded-xl border border-platform-line bg-platform-panel px-3 py-2 text-[13px] text-platform-ink outline-none transition focus:border-platform-accent focus:ring-2 focus:ring-platform-accent/15";

const KIND_LABELS: Record<string, string> = {
  install: "Installation",
  repair: "Repair",
  upgrade: "Upgrade",
  return: "Equipment return",
};

function statusInfo(status: string): { label: string; tone: StatusTone } {
  switch (status) {
    case "scheduled":
      return { label: "Scheduled", tone: "info" };
    case "dispatched":
      return { label: "On the way", tone: "info" };
    case "in_progress":
      return { label: "In progress", tone: "warn" };
    case "completed":
      return { label: "Completed", tone: "ok" };
    case "cancelled":
      return { label: "Cancelled", tone: "neutral" };
    default:
      return { label: status.replace(/_/g, " "), tone: "neutral" };
  }
}

function priorityInfo(priority: string): { label: string; tone: StatusTone } {
  switch (priority) {
    case "urgent":
      return { label: "Urgent", tone: "danger" };
    case "high":
      return { label: "High", tone: "warn" };
    case "low":
      return { label: "Low", tone: "neutral" };
    default:
      return { label: "Normal", tone: "neutral" };
  }
}

function kindLabel(kind: string): string {
  return KIND_LABELS[kind] ?? kind.replace(/_/g, " ");
}

const SUMMARY_CARDS: Array<{
  key: string;
  label: string;
  hint: string;
  tone: "ok" | "info" | "warn";
}> = [
  { key: "open", label: "Open jobs", hint: "Still to finish", tone: "info" },
  { key: "scheduled", label: "Scheduled", hint: "Not sent yet", tone: "info" },
  { key: "on_the_road", label: "On the road", hint: "Sent or working", tone: "warn" },
  { key: "completed", label: "Completed", hint: "Finished visits", tone: "ok" },
];

const SUMMARY_DOT: Record<string, string> = {
  ok: "bg-platform-ok",
  info: "bg-platform-accent",
  warn: "bg-platform-warn",
};

type WorkOrderRow = Awaited<ReturnType<typeof listWorkOrders>>[number];

/**
 * Installations and repairs for technicians.
 *
 * The screen answers what is booked, who is going, and what is finished.
 * Each row offers only the moves the platform accepts from its real state.
 */
export default async function WorkOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; mine?: string }>;
}) {
  const { status, mine } = await searchParams;
  const session = await requireStaff("/dashboard/work-orders");
  const allowedStatuses = [
    "open",
    "on_the_road",
    "scheduled",
    "dispatched",
    "in_progress",
    "completed",
    "cancelled",
  ];
  const activeStatus =
    status && allowedStatuses.includes(status) ? status : "all";
  const mineOnly = mine === "1";

  const loaded = await loadTogether([
    listWorkOrders(session, {
      status: activeStatus,
      mine: mineOnly,
    }),
    listAssignableStaff(session),
    listWorkOrderTargets(session),
    workOrderCounts(session, { mine: mineOnly }),
  ] as const);

  const header = (
    <PageHeader
      title="Installations"
      description="Installations, repairs and visits for technicians."
      actions={
        <Link
          href="/dashboard/tickets"
          className={`${shellTokens.buttonSecondary} ${platformFocusRing}`}
        >
          Tickets
        </Link>
      }
    />
  );

  if (!loaded.ok) {
    return (
      <div className="space-y-5">
        {header}
        <Panel title="Could not load installations">
          <EmptyState
            title="Live data is unavailable"
            message="No visits are shown because the read failed. Reload the page to try again."
            action={
              <a
                href="/dashboard/work-orders"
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

  const [orders, staff, targets, counts] = loaded.value;
  const openCount =
    (counts.scheduled ?? 0) + (counts.dispatched ?? 0) + (counts.in_progress ?? 0);
  const cardCounts: Record<string, number> = {
    open: openCount,
    scheduled: counts.scheduled ?? 0,
    on_the_road: (counts.dispatched ?? 0) + (counts.in_progress ?? 0),
    completed: counts.completed ?? 0,
  };
  const hasFilters = activeStatus !== "all" || mineOnly;

  return (
    <div className="space-y-5">
      {header}

      <section
        aria-label="Installation totals"
        className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4"
      >
        {SUMMARY_CARDS.map((card) => {
          const active = activeStatus === card.key;
          const href = active
            ? mineOnly
              ? "/dashboard/work-orders?mine=1"
              : "/dashboard/work-orders"
            : `/dashboard/work-orders?status=${card.key}${mineOnly ? "&mine=1" : ""}`;
          return (
            <Link
              key={card.key}
              href={href}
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
                {cardCounts[card.key]?.toLocaleString("en-GB") ?? "0"}
              </span>
              <span className="mt-2 block text-[12px] text-platform-faint">{card.hint}</span>
            </Link>
          );
        })}
      </section>

      <div id="raise-work-order" className="scroll-mt-20">
        <Panel
          title="Book a visit"
          description="Pick the subscriber, the kind of visit and the technician."
        >
          <WorkOrderCreate
            targets={targets.map((target) => ({
              customerId: target.customerId,
              customerName: target.customerName,
              accountNumber: target.accountNumber,
              subscriptionId: target.subscriptionId,
              planName: target.planName,
              siteName: target.siteName,
            }))}
            staff={staff}
          />
        </Panel>
      </div>

      <Panel
        title="Visits"
        description={`${orders.length} shown${orders.length >= 200 ? " (first 200)" : ""}`}
      >
        <form method="get" className="mb-4 flex flex-wrap items-end gap-2.5">
          <label>
            <span className="sr-only">Status</span>
            <select
              name="status"
              defaultValue={activeStatus}
              className={FIELD}
              aria-label="Status"
            >
              <option value="all">All states</option>
              <option value="open">Open jobs</option>
              <option value="scheduled">Scheduled</option>
              <option value="dispatched">On the way</option>
              <option value="on_the_road">On the road</option>
              <option value="in_progress">In progress</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </label>

          <label className="flex h-9 items-center gap-2 text-[12.5px] text-platform-muted">
            <input
              type="checkbox"
              name="mine"
              value="1"
              defaultChecked={mineOnly}
              className="h-4 w-4 rounded border border-platform-rule accent-platform-accent"
            />
            Only my visits
          </label>

          <button
            type="submit"
            className={`${shellTokens.buttonSecondary} ${platformFocusRing}`}
          >
            Filter
          </button>

          {hasFilters ? (
            <Link
              href="/dashboard/work-orders"
              className={`inline-flex h-9 items-center px-2 text-[12.5px] font-medium text-platform-accent hover:underline ${platformFocusRing}`}
            >
              Clear filters
            </Link>
          ) : null}
        </form>

        {orders.length === 0 ? (
          <EmptyState
            title={hasFilters ? "No visits match" : "No visits booked yet"}
            message={
              hasFilters
                ? "Change the filter or clear it to see more visits."
                : "Book an installation above when a customer needs a visit."
            }
            action={
              hasFilters ? (
                <Link
                  href="/dashboard/work-orders"
                  className={`${shellTokens.buttonSecondary} ${platformFocusRing}`}
                >
                  Clear filters
                </Link>
              ) : undefined
            }
          />
        ) : (
          <>
            <ul className="divide-y divide-platform-line md:hidden">
              {orders.map((order) => (
                <WorkOrderCard
                  key={order.id}
                  order={order}
                  staff={staff}
                />
              ))}
            </ul>

            <div className="hidden md:block">
              <DataTable
                dense
                caption="Installations and visits"
                rowKey={(row) => row.id}
                rows={orders}
                columns={[
                  {
                    key: "reference",
                    header: "Ref",
                    render: (row) => (
                      <span className="whitespace-nowrap font-mono text-[12px] text-platform-muted">
                        {row.reference}
                      </span>
                    ),
                  },
                  {
                    key: "subscriber",
                    header: "Subscriber and visit",
                    render: (row) => (
                      <div className="min-w-0">
                        {row.subscriptionId ? (
                          <Link
                            href={`/dashboard/subscribers/${row.subscriptionId}`}
                            className={`font-medium text-platform-ink hover:text-platform-accent ${platformFocusRing}`}
                          >
                            {row.customerName ?? "Unknown customer"}
                          </Link>
                        ) : row.customerId ? (
                          <Link
                            href={`/dashboard/customers?customer=${row.customerId}`}
                            className={`font-medium text-platform-ink hover:text-platform-accent ${platformFocusRing}`}
                          >
                            {row.customerName ?? "Unknown customer"}
                          </Link>
                        ) : (
                          <span className="text-platform-muted">No subscriber</span>
                        )}
                        <div className="mt-0.5 text-[11.5px] text-platform-faint">
                          {kindLabel(row.kind)}
                          {row.customerAccount ? ` · ${row.customerAccount}` : ""}
                          {row.planName ? ` · ${row.planName}` : ""}
                        </div>
                      </div>
                    ),
                  },
                  {
                    key: "site",
                    header: "Site",
                    hideBelow: "lg",
                    render: (row) => (
                      <span className="text-platform-muted">{row.siteName ?? "Not set"}</span>
                    ),
                  },
                  {
                    key: "technician",
                    header: "Technician",
                    hideBelow: "xl",
                    render: (row) => (
                      <span className="text-platform-muted">
                        {row.assignedToName ?? "Not assigned"}
                      </span>
                    ),
                  },
                  {
                    key: "priority",
                    header: "Priority",
                    hideBelow: "xl",
                    render: (row) => {
                      const info = priorityInfo(row.priority);
                      return <StatusPill tone={info.tone}>{info.label}</StatusPill>;
                    },
                  },
                  {
                    key: "status",
                    header: "State",
                    render: (row) => {
                      const info = statusInfo(row.status);
                      return <StatusPill tone={info.tone}>{info.label}</StatusPill>;
                    },
                  },
                  {
                    key: "scheduled",
                    header: "Scheduled",
                    hideBelow: "lg",
                    render: (row) => (
                      <span className="whitespace-nowrap text-[12px] text-platform-muted">
                        {row.scheduledFor ? formatDateTime(row.scheduledFor) : "Not set"}
                      </span>
                    ),
                  },
                  {
                    key: "actions",
                    header: <span className="sr-only">Actions</span>,
                    align: "right",
                    render: (row) => (
                      <WorkOrderActions
                        workOrderId={row.id}
                        moves={availableMoves(row.status)}
                        canAssign={
                          row.status !== "completed" && row.status !== "cancelled"
                        }
                        staff={staff}
                        currentAssignee={row.assignedToId}
                      />
                    ),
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

function WorkOrderCard({
  order,
  staff,
}: {
  order: WorkOrderRow;
  staff: Array<{ id: string; fullName: string; role: string }>;
}) {
  const status = statusInfo(order.status);
  const priority = priorityInfo(order.priority);

  return (
    <li className="py-4 first:pt-0 last:pb-0">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[12px] text-platform-faint">
              {order.reference}
            </span>
            <StatusPill tone={status.tone}>{status.label}</StatusPill>
            <StatusPill tone={priority.tone}>{priority.label}</StatusPill>
          </div>
          <h3 className="mt-2 text-[14px] font-semibold text-platform-ink">
            {kindLabel(order.kind)}
          </h3>
          <div className="mt-0.5 text-[12.5px] text-platform-muted">
            {order.subscriptionId ? (
              <Link
                href={`/dashboard/subscribers/${order.subscriptionId}`}
                className={`font-medium text-platform-accent hover:underline ${platformFocusRing}`}
              >
                {order.customerName ?? "Unknown customer"}
              </Link>
            ) : order.customerId ? (
              <Link
                href={`/dashboard/customers?customer=${order.customerId}`}
                className={`font-medium text-platform-accent hover:underline ${platformFocusRing}`}
              >
                {order.customerName ?? "Unknown customer"}
              </Link>
            ) : (
              <span className="text-platform-muted">No subscriber</span>
            )}
          </div>
        </div>
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-[12.5px]">
        <div className="min-w-0">
          <dt className="text-platform-faint">Site</dt>
          <dd className="mt-0.5 truncate text-platform-ink">
            {order.siteName ?? "Not set"}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-platform-faint">Technician</dt>
          <dd className="mt-0.5 truncate text-platform-ink">
            {order.assignedToName ?? "Not assigned"}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-platform-faint">Scheduled</dt>
          <dd className="mt-0.5 text-platform-ink">
            {order.scheduledFor ? formatDateTime(order.scheduledFor) : "Not set"}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-platform-faint">Package</dt>
          <dd className="mt-0.5 truncate text-platform-ink">
            {order.planName ?? "Not set"}
          </dd>
        </div>
      </dl>

      {order.notes ? (
        <p className="mt-3 whitespace-pre-line text-[12.5px] leading-relaxed text-platform-muted">
          {order.notes}
        </p>
      ) : null}

      <div className="mt-3 border-t border-platform-line pt-3">
        <WorkOrderActions
          workOrderId={order.id}
          moves={availableMoves(order.status)}
          canAssign={order.status !== "completed" && order.status !== "cancelled"}
          staff={staff}
          currentAssignee={order.assignedToId}
        />
      </div>
    </li>
  );
}
