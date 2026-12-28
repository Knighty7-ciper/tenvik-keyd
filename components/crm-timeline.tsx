import { StatusPill } from "@/components/platform/ui";
import { formatMoney } from "@/lib/analytics";
import { formatDay } from "@/lib/console/format";
import type { CrmEvent, CrmEventKind } from "@/lib/crm-timeline";
import type { StatusTone } from "@/lib/platform/tokens";

/**
 * A customer's history as one list, newest first. Each line says what
 * happened, who did it, when it happened and any money involved.
 */
export function CrmTimeline({ events }: { events: CrmEvent[] }) {
  return (
    <ol className="relative space-y-4 border-l border-platform-line pl-5">
      {events.map((event) => {
        const pill = pillFor(event);
        return (
          <li key={event.id} className="relative">
            <span
              aria-hidden
              className="absolute -left-[25.5px] top-[6px] h-2 w-2 rounded-full border border-platform-rule bg-platform-panel"
            />

            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <span className="text-[13.5px] font-medium text-platform-ink">
                {event.title}
              </span>
              <span className="whitespace-nowrap text-[11.5px] text-platform-faint">
                {stamp(event.at)}
              </span>
            </div>

            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <StatusPill tone={pill.tone}>{pill.label}</StatusPill>

              {event.amountMinor !== null ? (
                <span className="text-[12.5px] font-medium tabular-nums text-platform-ink">
                  {formatMoney(event.amountMinor)}
                </span>
              ) : null}

              {event.actor ? (
                <span className="text-[12px] text-platform-muted">by {event.actor}</span>
              ) : null}

              {event.status ? (
                <span className="text-[12px] text-platform-muted">
                  {event.status.replace(/_/g, " ")}
                </span>
              ) : null}
            </div>

            {event.detail ? (
              <p className="mt-1.5 max-w-[70ch] whitespace-pre-line text-[12.5px] leading-relaxed text-platform-muted">
                {event.detail}
              </p>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

function pillFor(event: CrmEvent): { label: string; tone: StatusTone } {
  switch (event.kind) {
    case "note":
      return { label: "Note", tone: "info" };
    case "account":
      return { label: "Account", tone: "neutral" };
    case "service":
      return { label: "Service", tone: "info" };
    case "ticket":
      return { label: "Ticket", tone: event.status === "resolved" || event.status === "closed" ? "ok" : "warn" };
    case "payment":
      if (event.status === "failed" || event.status === "reversed") {
        return { label: "Payment", tone: "danger" };
      }
      if (event.status === "success") return { label: "Payment", tone: "ok" };
      return { label: "Payment", tone: "warn" };
    case "network":
      return { label: "Connection", tone: event.status === "live" ? "ok" : "neutral" };
    case "message":
      return { label: "Message", tone: "neutral" };
    default:
      return { label: labelFor(event.kind), tone: "neutral" };
  }
}

function labelFor(kind: CrmEventKind): string {
  return kind.charAt(0).toUpperCase() + kind.slice(1);
}

function stamp(at: Date): string {
  return `${formatDay(at)} ${at.toISOString().slice(11, 16)}`;
}
