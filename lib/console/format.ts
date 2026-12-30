/**
 * The wording the console uses for a period that is running out.
 *
 * The old console wrote "7d" in amber next to a date and nothing else, so
 * the reader had to work out whether the seven days were behind them or
 * ahead of them. "in 2d" and "overdue 2d" say which.
 *
 * Pure on purpose: this is the kind of rule that is easy to get wrong in
 * three different pages, so it lives in one place and it is tested.
 */

import type { StatusTone } from "@/lib/platform/tokens";

export type ExpiryTone = "neutral" | "warn" | "bad";

const DAY_FORMATTER = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/** A calendar date in the short form staff read: "3 Mar 2026". */
export function formatDay(value: Date): string {
  return DAY_FORMATTER.format(value);
}

const DATE_TIME_FORMATTER = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "Africa/Nairobi",
});

/**
 * A date and time in the operator's working day: "28 Dec, 09:00 EAT".
 *
 * Work-order visits and message timestamps are read against the Kenyan
 * clock, not the server clock. Keeping the zone in one place stops a job
 * booked for 09:00 from showing as 06:00 in the office.
 */
export function formatDateTime(value: Date): string {
  return `${DATE_TIME_FORMATTER.format(value)} EAT`;
}

/** A plain label and pill tone for one subscriber's service state. */
export function describeSubscriberStatus(input: {
  status: string;
  isTrial: boolean;
  suspendReason: string | null;
  trialDays?: number | null;
}): { label: string; tone: StatusTone } {
  if (input.isTrial) {
    return input.trialDays !== null && input.trialDays !== undefined && input.trialDays < 0
      ? { label: "Trial ended", tone: "warn" }
      : { label: "Trial", tone: "info" };
  }
  if (input.status === "suspended" && input.suspendReason === "operator_pause") {
    return { label: "Paused", tone: "warn" };
  }
  switch (input.status) {
    case "active":
      return { label: "Active", tone: "ok" };
    case "grace":
      return { label: "Grace period", tone: "warn" };
    case "pending":
      return { label: "Pending", tone: "info" };
    case "suspended":
      return { label: "Suspended", tone: "danger" };
    case "expired":
      return { label: "Expired", tone: "danger" };
    case "cancelled":
      return { label: "Cancelled", tone: "neutral" };
    case "deleted":
      return { label: "Deleted", tone: "neutral" };
    default:
      return {
        label: input.status.replace(/_/g, " ") || "Unknown",
        tone: "neutral",
      };
  }
}

/** How the customer's internet login reaches the network, in plain words. */
export function accessTypeLabel(accessType: string): string {
  return accessType === "hotspot" ? "Hotspot" : "Home (PPPoE)";
}

/** Days in the window where a period is close enough to warn about. */
const WARNING_DAYS = 7;

const DAY_MS = 86_400_000;

/**
 * The start of a date's UTC day, in milliseconds.
 *
 * The comparison has to be between CALENDAR days, not between instants.
 * A period that ends at 18:00 today has six hours left, and rounding that
 * up to "1 day" says the period ends tomorrow — which is a different
 * statement, and the one an operator would act on.
 */
function startOfUtcDay(date: Date): number {
  return Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate(),
  );
}

export function formatDayCount(days: number): string {
  if (days === 0) return "today";
  return `${Math.abs(Math.round(days))}d`;
}

/**
 * The label and tone for a period end.
 *
 * `now` is a parameter so the rule can be tested against a fixed clock
 * instead of whatever time the test happens to run.
 */
export function formatExpiry(
  periodEnd: Date,
  now: Date = new Date(),
): { label: string; tone: ExpiryTone } {
  const days = Math.round(
    (startOfUtcDay(periodEnd) - startOfUtcDay(now)) / DAY_MS,
  );

  if (days < 0) return { label: `overdue ${Math.abs(days)}d`, tone: "bad" };
  if (days === 0) return { label: "ends today", tone: "warn" };
  if (days <= WARNING_DAYS) return { label: `in ${days}d`, tone: "warn" };

  return { label: periodEnd.toISOString().slice(0, 10), tone: "neutral" };
}
