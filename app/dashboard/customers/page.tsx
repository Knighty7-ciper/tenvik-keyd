import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { can } from "@/lib/routes";
import { formatMoney } from "@/lib/analytics";
import { getCrmCustomerFacts, listCrmCustomers } from "@/lib/crm-timeline";
import { loadTogether } from "@/lib/safe-load";
import { CrmNoteForm } from "@/components/crm-note-form";
import { CrmTimeline } from "@/components/crm-timeline";
import {
  EmptyState,
  PageHeader,
  Panel,
  StatusPill,
} from "@/components/platform/ui";
import {
  describeSubscriberStatus,
  formatDay,
} from "@/lib/console/format";
import {
  platformFocusRing,
  shellTokens,
  type StatusTone,
} from "@/lib/platform/tokens";

export const dynamic = "force-dynamic";

const FIRST_EVENTS = 20;

const FIELD =
  "w-full rounded-xl border border-platform-line bg-platform-panel px-3 py-2 text-[13px] text-platform-ink placeholder:text-platform-faint outline-none transition focus:border-platform-accent focus:ring-2 focus:ring-platform-accent/15";

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

function customerStatus(status: string): { label: string; tone: StatusTone } {
  switch (status) {
    case "active":
      return { label: "Active", tone: "ok" };
    case "suspended":
      return { label: "Suspended", tone: "warn" };
    case "churned":
      return { label: "Former customer", tone: "neutral" };
    default:
      return {
        label: status.replace(/_/g, " ") || "Unknown",
        tone: "neutral",
      };
  }
}

/**
 * Customers.
 *
 * Left: search customers by name, account number, phone or email.
 * Right: the selected customer's contact details, services, money at a
 * glance, notes and recent history. The search runs in the database, not
 * over a loaded list.
 */
export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; customer?: string }>;
}) {
  const { q, customer: requestedCustomer } = await searchParams;
  const selectedId =
    requestedCustomer &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestedCustomer)
      ? requestedCustomer
      : null;
  const session = await requireStaff("/dashboard/customers");
  const canManage = can(session.role, "manageSubscribers");
  const canViewBilling = can(session.role, "viewBilling");

  const loaded = await loadTogether([
    listCrmCustomers(session, q ?? null),
    selectedId
      ? getCrmCustomerFacts(session, selectedId, {
          includeBilling: canViewBilling,
        })
      : Promise.resolve(null),
  ] as const);

  const header = (
    <PageHeader
      title="Customers"
      description="Contact details, services and history for every customer."
      actions={
        canManage ? (
          <Link
            href="/dashboard/subscribers/new"
            className={`${shellTokens.buttonPrimary} ${platformFocusRing}`}
          >
            Add subscriber
          </Link>
        ) : undefined
      }
    />
  );

  if (!loaded.ok) {
    return (
      <div className="space-y-5">
        {header}
        <Panel title="Could not load customers">
          <EmptyState
            title="Live data is unavailable"
            message="Reload the page to try again."
            action={
              <a
                href="/dashboard/customers"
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

  const [customers, facts] = loaded.value;
  const mayWriteNote = canManage;
  const needle = q?.trim() ?? "";

  return (
    <div className="space-y-5">
      {header}

      <div className="grid items-start gap-4 lg:grid-cols-[340px_minmax(0,1fr)]">
        {/* Customer search and list */}
        <Panel
          title="Find a customer"
          description={
            customers.length >= 50
              ? "First 50 shown — search to narrow"
              : `${customers.length} shown`
          }
        >
          <form method="get" className="flex gap-2">
            <label className="min-w-0 flex-1">
              <span className="sr-only">Search customers</span>
              <input
                name="q"
                defaultValue={q ?? ""}
                placeholder="Name, account, phone or email"
                className={FIELD}
              />
            </label>
            <button
              type="submit"
              className={`${shellTokens.buttonSecondary} shrink-0 ${platformFocusRing}`}
            >
              Find
            </button>
          </form>

          {needle ? (
            <Link
              href="/dashboard/customers"
              className={`mt-2 inline-flex text-[12.5px] font-medium text-platform-accent hover:underline ${platformFocusRing}`}
            >
              Clear search
            </Link>
          ) : null}

          {customers.length === 0 ? (
            <EmptyState
              title={needle ? "No match" : "No customers yet"}
              message={
                needle
                  ? "No customer matches that search."
                  : "A customer is created when you add the first subscriber."
              }
              action={
                needle ? (
                  <Link
                    href="/dashboard/customers"
                    className={`${shellTokens.buttonSecondary} ${platformFocusRing}`}
                  >
                    Clear search
                  </Link>
                ) : canManage ? (
                  <Link
                    href="/dashboard/subscribers/new"
                    className={`${shellTokens.buttonPrimary} ${platformFocusRing}`}
                  >
                    Add subscriber
                  </Link>
                ) : undefined
              }
            />
          ) : (
            <ul className="mt-3 max-h-[34rem] space-y-1 overflow-y-auto pr-0.5">
              {customers.map((customer) => {
                const active = customer.id === selectedId;
                const params = new URLSearchParams({ customer: customer.id });
                if (needle) params.set("q", needle);
                return (
                  <li key={customer.id}>
                    <Link
                      href={`/dashboard/customers?${params.toString()}`}
                      aria-current={active ? "true" : undefined}
                      className={`block rounded-xl border px-3 py-2.5 transition-colors ${platformFocusRing} ${
                        active
                          ? "border-platform-accent/45 bg-platform-accent/[0.07]"
                          : "border-transparent hover:border-platform-line hover:bg-platform-elevated/70"
                      }`}
                    >
                      <div className="flex items-baseline justify-between gap-3">
                        <span
                          className={`truncate text-[13.5px] font-medium ${
                            active ? "text-platform-accent" : "text-platform-ink"
                          }`}
                        >
                          {customer.fullName}
                        </span>
                        <span className="shrink-0 font-mono text-[11.5px] text-platform-faint">
                          {customer.accountNumber}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-platform-muted">
                        <span className="truncate">{customer.phone ?? "No phone"}</span>
                        <span className="text-platform-faint">
                          {customer.subscriptions === 0
                            ? "No service"
                            : `${customer.subscriptions} ${
                                customer.subscriptions === 1 ? "service" : "services"
                              }`}
                        </span>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        {/* Selected customer */}
        {facts ? (
          <CustomerDetail
            facts={facts}
            mayWriteNote={mayWriteNote}
            canViewBilling={canViewBilling}
          />
        ) : (
          <Panel>
            <EmptyState
              title={requestedCustomer ? "Customer not found" : "Choose a customer"}
              message={
                requestedCustomer
                  ? "This customer could not be found. Pick another customer from the list."
                  : "Pick a customer from the list to see their details, services and history."
              }
            />
          </Panel>
        )}
      </div>
    </div>
  );
}

function CustomerDetail({
  facts,
  mayWriteNote,
  canViewBilling,
}: {
  facts: NonNullable<Awaited<ReturnType<typeof getCrmCustomerFacts>>>;
  mayWriteNote: boolean;
  canViewBilling: boolean;
}) {
  const { customer, services, events, stats } = facts;
  const status = customerStatus(customer.status);
  const visibleEvents = events.slice(0, FIRST_EVENTS);
  const olderEvents = events.slice(FIRST_EVENTS);

  const statCards: Array<{
    label: string;
    value: string;
    hint: string;
    tone?: string;
  }> = [];

  if (canViewBilling && stats.outstandingMinor !== null) {
    statCards.push({
      label: "Owes",
      value: formatMoney(stats.outstandingMinor),
      hint: stats.outstandingMinor > 0n ? "On unpaid bills" : "No unpaid bills",
      tone: stats.outstandingMinor > 0n ? "text-platform-warn" : "text-platform-ink",
    });
  }
  if (canViewBilling && stats.paidMinor !== null) {
    statCards.push({
      label: "Paid so far",
      value: formatMoney(stats.paidMinor),
      hint: "Settled payments",
    });
  }
  statCards.push(
    {
      label: "Active services",
      value: stats.activeSubscriptions.toLocaleString("en-GB"),
      hint: `Of ${stats.subscriptions} ${stats.subscriptions === 1 ? "service" : "services"}`,
    },
    {
      label: "Open tickets",
      value: stats.openTickets.toLocaleString("en-GB"),
      hint: stats.openTickets > 0 ? "Need an answer" : "Nothing open",
      tone: stats.openTickets > 0 ? "text-platform-warn" : "text-platform-ink",
    },
  );

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Panel>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <span
              aria-hidden
              className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-platform-accent/10 text-[14px] font-semibold text-platform-accent"
            >
              {initialsOf(customer.fullName)}
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-[19px] font-semibold leading-tight tracking-[-0.01em] text-platform-ink">
                {customer.fullName}
              </h2>
              <p className="mt-1 font-mono text-[12px] text-platform-faint">
                {customer.accountNumber}
              </p>
            </div>
          </div>
          <StatusPill tone={status.tone}>{status.label}</StatusPill>
        </div>

        <dl className="mt-4 grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
          <Fact label="Phone" value={customer.phone ?? "Not on file"} />
          <Fact label="Email" value={customer.email ?? "Not on file"} />
          <Fact label="Location" value={customer.location ?? "Not on file"} />
          <Fact label="Customer since" value={formatDay(customer.createdAt)} />
        </dl>
      </Panel>

      <section
        aria-label="Customer totals"
        className={`grid grid-cols-2 gap-3 sm:gap-4 ${statCards.length >= 4 ? "lg:grid-cols-4" : ""}`}
      >
        {statCards.map((card) => (
          <div
            key={card.label}
            className="min-w-0 rounded-2xl border border-platform-line bg-platform-panel p-4 shadow-console"
          >
            <div className="text-[12.5px] font-medium text-platform-muted">{card.label}</div>
            <div
              className={`mt-2 truncate text-[22px] font-semibold leading-none tracking-[-0.02em] tabular-nums ${
                card.tone ?? "text-platform-ink"
              }`}
              title={card.value}
            >
              {card.value}
            </div>
            <div className="mt-2 truncate text-[12px] text-platform-faint">{card.hint}</div>
          </div>
        ))}
      </section>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
        <Panel title="Internet services">
          {services.length === 0 ? (
            <EmptyState
              title="No service yet"
              message="This customer has no internet service on record."
            />
          ) : (
            <ul className="space-y-2.5">
              {services.map((service) => {
                const state = describeSubscriberStatus({
                  status: service.status,
                  isTrial: service.isTrial,
                  suspendReason: service.suspendReason,
                });
                return (
                  <li
                    key={service.id}
                    className="rounded-xl border border-platform-line bg-platform-elevated/40 p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="min-w-0 truncate text-[13.5px] font-semibold text-platform-ink">
                        {service.planName}
                      </span>
                      <StatusPill tone={state.tone}>{state.label}</StatusPill>
                    </div>
                    <p className="mt-1.5 text-[12px] text-platform-muted">
                      {canViewBilling && service.priceMinor !== null
                        ? `${service.priceMinor === 0n ? "Free" : `${formatMoney(service.priceMinor)} a month`} · `
                        : ""}
                      Paid until {formatDay(service.currentPeriodEnd)}
                    </p>
                    {service.siteName ? (
                      <p className="mt-0.5 text-[12px] text-platform-muted">
                        Site: {service.siteName}
                      </p>
                    ) : null}
                    <Link
                      href={`/dashboard/subscribers/${service.id}`}
                      className={`mt-2 inline-flex items-center gap-1 text-[12.5px] font-medium text-platform-accent hover:underline ${platformFocusRing}`}
                    >
                      Open account <span aria-hidden>→</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <Panel title="History">
          {mayWriteNote ? (
            <div className="mb-4 border-b border-platform-line pb-4">
              <CrmNoteForm customerId={customer.id} />
            </div>
          ) : null}

          {events.length === 0 ? (
            <EmptyState
              title="No history yet"
              message={
                canViewBilling
                  ? "Payments, tickets, service changes and notes will show here."
                  : "Tickets, service changes and notes will show here."
              }
            />
          ) : (
            <>
              <CrmTimeline events={visibleEvents} />
              {olderEvents.length > 0 ? (
                <details className="group mt-4">
                  <summary className="cursor-pointer list-none text-[12.5px] font-medium text-platform-accent hover:underline">
                    Show older history ({olderEvents.length})
                  </summary>
                  <div className="mt-4">
                    <CrmTimeline events={olderEvents} />
                  </div>
                </details>
              ) : null}
            </>
          )}
        </Panel>
      </div>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[12px] text-platform-faint">{label}</dt>
      <dd className="mt-0.5 truncate text-[13px] text-platform-ink">{value}</dd>
    </div>
  );
}
