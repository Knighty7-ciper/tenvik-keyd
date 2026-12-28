"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatDateTime } from "@/lib/console/format";
import { platformFocusRing, type StatusTone } from "@/lib/platform/tokens";
import { StatusPill } from "@/components/platform/ui";

export type TicketRow = {
  id: string;
  reference: string;
  subject: string;
  description: string | null;
  customerId: string | null;
  customerName: string | null;
  customerAccount: string | null;
  category: string;
  priority: string;
  status: string;
  assignedToId: string | null;
  createdAt: string;
};

type Agent = { id: string; fullName: string; email: string };

const STATUS_OPTIONS = [
  ["open", "Open"],
  ["in_progress", "In progress"],
  ["waiting_customer", "Waiting on customer"],
  ["resolved", "Resolved"],
  ["closed", "Closed"],
] as const;

const PRIORITY_OPTIONS = [
  ["low", "Low"],
  ["normal", "Normal"],
  ["high", "High"],
  ["urgent", "Urgent"],
] as const;

const FIELD =
  "mt-1 block w-full rounded-xl border border-platform-line bg-platform-panel px-3 py-2 text-[13px] text-platform-ink outline-none transition focus:border-platform-accent focus:ring-2 focus:ring-platform-accent/15 disabled:opacity-50";

function statusInfo(status: string): { label: string; tone: StatusTone } {
  switch (status) {
    case "open":
      return { label: "Open", tone: "warn" };
    case "in_progress":
      return { label: "In progress", tone: "info" };
    case "waiting_customer":
      return { label: "Waiting on customer", tone: "warn" };
    case "resolved":
      return { label: "Resolved", tone: "ok" };
    case "closed":
      return { label: "Closed", tone: "neutral" };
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

function categoryLabel(category: string): string {
  switch (category) {
    case "technical":
      return "Internet problem";
    case "billing":
      return "Billing";
    case "installation":
      return "Installation";
    case "other":
      return "Other";
    default:
      return "";
  }
}

/**
 * The ticket queue.
 *
 * Each ticket shows the problem, the customer, and three controls that save
 * as soon as they change: status, priority and who is handling it.
 */
export function TicketQueue({
  tickets,
  agents,
  canManage,
}: {
  tickets: TicketRow[];
  agents: Agent[];
  canManage: boolean;
}) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function updateTicket(id: string, patch: Record<string, string | null>) {
    setBusyId(id);
    setSavedId(null);
    setError("");
    try {
      const response = await fetch("/api/network/resources?resource=tickets", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ resource: "tickets", action: "update", ticketId: id, ...patch }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(payload.message || payload.error || "The ticket could not be saved.");
        return;
      }
      setSavedId(id);
      router.refresh();
    } catch {
      setError("Could not reach the ticket service. Try again.");
    } finally {
      setBusyId(null);
    }
  }

  if (tickets.length === 0) return null;

  return (
    <div className="space-y-3">
      {error ? (
        <p
          role="alert"
          className="rounded-xl border border-platform-danger/35 bg-platform-danger/10 px-3 py-2 text-[12.5px] text-platform-danger"
        >
          {error}
        </p>
      ) : null}

      <ul className="space-y-3">
        {tickets.map((ticket) => {
          const status = statusInfo(ticket.status);
          const priority = priorityInfo(ticket.priority);
          const category = categoryLabel(ticket.category);
          const busy = busyId === ticket.id;
          const knownAgent =
            !ticket.assignedToId ||
            agents.some((agent) => agent.id === ticket.assignedToId);
          return (
            <li
              key={ticket.id}
              className="rounded-2xl border border-platform-line bg-platform-panel p-4 shadow-console"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] text-platform-faint">
                    <span className="font-mono text-[12px] text-platform-muted">
                      {ticket.reference}
                    </span>
                    {ticket.customerId ? (
                      <Link
                        href={`/dashboard/customers?customer=${ticket.customerId}`}
                        className={`font-medium text-platform-ink hover:text-platform-accent ${platformFocusRing}`}
                      >
                        {ticket.customerName ?? "Unknown customer"}
                      </Link>
                    ) : (
                      <span>{ticket.customerName ?? "No linked customer"}</span>
                    )}
                    {ticket.customerAccount ? (
                      <span className="font-mono">{ticket.customerAccount}</span>
                    ) : null}
                    <span>·</span>
                    <time dateTime={ticket.createdAt}>
                      {formatDateTime(new Date(ticket.createdAt))}
                    </time>
                    {busy ? (
                      <span role="status" className="text-platform-warn">
                        Saving…
                      </span>
                    ) : savedId === ticket.id ? (
                      <span role="status" className="text-platform-ok">
                        Saved
                      </span>
                    ) : null}
                  </div>
                  <h3 className="mt-1.5 text-[14.5px] font-semibold leading-snug text-platform-ink">
                    {ticket.subject}
                  </h3>
                  {ticket.description ? (
                    <p className="mt-1.5 max-w-3xl whitespace-pre-wrap text-[13px] leading-relaxed text-platform-muted">
                      {ticket.description}
                    </p>
                  ) : null}
                  {category ? (
                    <p className="mt-1.5 text-[12px] text-platform-faint">
                      {category}
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  <StatusPill tone={priority.tone}>{priority.label}</StatusPill>
                  <StatusPill tone={status.tone}>{status.label}</StatusPill>
                </div>
              </div>

              {canManage ? (
                <div className="mt-4 grid gap-3 border-t border-platform-line pt-3 sm:grid-cols-3">
                  <label className="text-[12px] font-medium text-platform-faint">
                    Status
                    <select
                      aria-label={`Status for ${ticket.reference}`}
                      value={ticket.status}
                      disabled={busy}
                      onChange={(event) =>
                        void updateTicket(ticket.id, { status: event.target.value })
                      }
                      className={FIELD}
                    >
                      {STATUS_OPTIONS.map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-[12px] font-medium text-platform-faint">
                    Priority
                    <select
                      aria-label={`Priority for ${ticket.reference}`}
                      value={ticket.priority}
                      disabled={busy}
                      onChange={(event) =>
                        void updateTicket(ticket.id, { priority: event.target.value })
                      }
                      className={FIELD}
                    >
                      {PRIORITY_OPTIONS.map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-[12px] font-medium text-platform-faint">
                    Assigned to
                    <select
                      aria-label={`Assignee for ${ticket.reference}`}
                      value={ticket.assignedToId ?? ""}
                      disabled={busy}
                      onChange={(event) =>
                        void updateTicket(ticket.id, {
                          assignedToId: event.target.value || null,
                        })
                      }
                      className={FIELD}
                    >
                      <option value="">Not assigned</option>
                      {!knownAgent ? (
                        <option value={ticket.assignedToId ?? ""}>
                          Current assignee
                        </option>
                      ) : null}
                      {agents.map((agent) => (
                        <option key={agent.id} value={agent.id}>
                          {agent.fullName || agent.email}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
