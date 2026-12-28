"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FormError } from "@/components/platform/ui";
import { platformFocusRing, shellTokens } from "@/lib/platform/tokens";

/**
 * Book a visit for a technician.
 *
 * The subscriber is chosen first and everything else follows: the package
 * and the site belong to the subscription, so the office does not pick them
 * separately. The technician can be named now or left for later.
 */

const FIELD =
  "w-full rounded-xl border border-platform-line bg-platform-panel px-3 py-2 text-[13.5px] text-platform-ink placeholder:text-platform-faint outline-none transition focus:border-platform-accent focus:ring-2 focus:ring-platform-accent/15";

export function WorkOrderCreate({
  targets,
  staff,
}: {
  targets: Array<{
    customerId: string;
    customerName: string;
    accountNumber: string;
    subscriptionId: string;
    planName: string;
    siteName: string | null;
  }>;
  staff: Array<{ id: string; fullName: string; role: string }>;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);

    const subscriptionId = String(form.get("subscriptionId") ?? "");
    const target = targets.find((entry) => entry.subscriptionId === subscriptionId);
    if (!target) {
      setError("Choose the subscriber the visit is for.");
      return;
    }

    const scheduledRaw = String(form.get("scheduledFor") ?? "").trim();
    const assignedToId = String(form.get("assignedToId") ?? "").trim();
    let scheduledFor = "";
    if (scheduledRaw) {
      const parsed = new Date(scheduledRaw);
      if (Number.isNaN(parsed.getTime())) {
        setError("Choose a valid day and time.");
        return;
      }
      // datetime-local has no time zone. Convert it in the browser so the
      // server stores the instant the office actually picked.
      scheduledFor = parsed.toISOString();
    }

    setBusy(true);
    setMessage(null);
    setError(null);

    try {
      const response = await fetch("/api/work-orders", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          customerId: target.customerId,
          subscriptionId: target.subscriptionId,
          kind: String(form.get("kind") ?? "install"),
          priority: String(form.get("priority") ?? "normal"),
          scheduledFor,
          notes: String(form.get("notes") ?? ""),
          // The API expects a UUID when present. "Not assigned yet" must
          // leave the field out rather than send an empty string.
          ...(assignedToId ? { assignedToId } : {}),
        }),
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setError(data.error ?? "The visit could not be booked.");
        return;
      }

      setMessage(
        typeof data.reference === "string"
          ? `Visit ${data.reference} is booked.`
          : data.detail ?? "The visit is booked.",
      );
      element.reset();
      router.refresh();
    } catch {
      setError("Could not reach the platform. Check the connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (targets.length === 0) {
    return (
      <p className="text-[13px] leading-relaxed text-platform-muted">
        There is no subscriber to book yet. Add a subscriber first, then come
        back here to book the visit.
      </p>
    );
  }

  return (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      <label className="block sm:col-span-2">
        <span className="mb-1.5 block text-[13px] font-medium text-platform-ink">
          Subscriber
        </span>
        <select name="subscriptionId" required defaultValue="" className={FIELD}>
          <option value="" disabled>
            Choose a subscriber
          </option>
          {targets.map((target) => (
            <option key={target.subscriptionId} value={target.subscriptionId}>
              {target.customerName} — {target.accountNumber}
              {target.siteName ? ` · ${target.siteName}` : ""} · {target.planName}
            </option>
          ))}
        </select>
      </label>

      <label className="block">
        <span className="mb-1.5 block text-[13px] font-medium text-platform-ink">
          Kind of visit
        </span>
        <select name="kind" defaultValue="install" className={FIELD}>
          <option value="install">Installation</option>
          <option value="repair">Repair</option>
          <option value="upgrade">Upgrade</option>
          <option value="return">Equipment return</option>
        </select>
      </label>

      <label className="block">
        <span className="mb-1.5 block text-[13px] font-medium text-platform-ink">
          Priority
        </span>
        <select name="priority" defaultValue="normal" className={FIELD}>
          <option value="low">Low</option>
          <option value="normal">Normal</option>
          <option value="high">High</option>
          <option value="urgent">Urgent</option>
        </select>
      </label>

      <label className="block">
        <span className="mb-1.5 block text-[13px] font-medium text-platform-ink">
          Day and time
        </span>
        <input
          name="scheduledFor"
          type="datetime-local"
          className={`${FIELD} font-mono`}
        />
        <span className="mt-1.5 block text-[12px] leading-snug text-platform-muted">
          Leave it empty if the date is not set yet.
        </span>
      </label>

      <label className="block">
        <span className="mb-1.5 block text-[13px] font-medium text-platform-ink">
          Technician
        </span>
        <select name="assignedToId" defaultValue="" className={FIELD}>
          <option value="">Not assigned yet</option>
          {staff.map((person) => (
            <option key={person.id} value={person.id}>
              {person.fullName} · {person.role}
            </option>
          ))}
        </select>
      </label>

      <label className="block sm:col-span-2">
        <span className="mb-1.5 block text-[13px] font-medium text-platform-ink">
          Notes for the technician
        </span>
        <textarea
          name="notes"
          rows={2}
          maxLength={2000}
          placeholder="Fault, access instructions, or equipment needed"
          className={`${FIELD} resize-y leading-relaxed`}
        />
      </label>

      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <button
          type="submit"
          disabled={busy}
          className={`${shellTokens.buttonPrimary} ${platformFocusRing}`}
        >
          {busy ? "Booking…" : "Book visit"}
        </button>
        {message ? (
          <span role="status" className="text-[12.5px] text-platform-ok">
            {message}
          </span>
        ) : null}
      </div>
      {error ? <FormError message={error} className="sm:col-span-2" /> : null}
    </form>
  );
}
