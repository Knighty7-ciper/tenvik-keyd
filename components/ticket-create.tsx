"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FormError } from "@/components/platform/ui";
import { platformFocusRing, shellTokens } from "@/lib/platform/tokens";

/**
 * Open a ticket from the front desk.
 *
 * A call or a walk-in becomes a ticket with a reference the customer can
 * quote. The customer link is optional; a ticket can be created before the
 * customer is matched.
 */

const FIELD =
  "w-full rounded-xl border border-platform-line bg-platform-panel px-3 py-2 text-[13.5px] text-platform-ink placeholder:text-platform-faint outline-none transition focus:border-platform-accent focus:ring-2 focus:ring-platform-accent/15";

export function TicketCreate({
  customers,
}: {
  customers: Array<{
    id: string;
    fullName: string;
    accountNumber: string;
  }>;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);

    setBusy(true);
    setMessage(null);
    setError(null);

    try {
      const response = await fetch("/api/network/resources?resource=tickets", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          resource: "tickets",
          action: "create",
          subject: String(form.get("subject") ?? "").trim(),
          description: String(form.get("description") ?? "").trim(),
          category: String(form.get("category") ?? "general"),
          priority: String(form.get("priority") ?? "normal"),
          customerId: String(form.get("customerId") ?? "") || null,
        }),
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setError(data.message || data.error || "The ticket could not be opened.");
        return;
      }

      const reference = data.ticket?.reference;
      setMessage(
        typeof reference === "string"
          ? `Ticket ${reference} is open.`
          : "The ticket is open.",
      );
      element.reset();
      router.refresh();
    } catch {
      setError("Could not reach the platform. Check the connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      <label className="block sm:col-span-2">
        <span className="mb-1.5 block text-[13px] font-medium text-platform-ink">
          Subject
        </span>
        <input
          name="subject"
          required
          minLength={3}
          maxLength={160}
          placeholder="What is the problem or request?"
          className={FIELD}
        />
      </label>

      <label className="block">
        <span className="mb-1.5 block text-[13px] font-medium text-platform-ink">
          Customer
        </span>
        <select name="customerId" defaultValue="" className={FIELD}>
          <option value="">Not linked yet</option>
          {customers.map((customer) => (
            <option key={customer.id} value={customer.id}>
              {customer.fullName} · {customer.accountNumber}
            </option>
          ))}
        </select>
      </label>

      <label className="block">
        <span className="mb-1.5 block text-[13px] font-medium text-platform-ink">
          Category
        </span>
        <select name="category" defaultValue="general" className={FIELD}>
          <option value="general">General</option>
          <option value="technical">Internet problem</option>
          <option value="billing">Billing</option>
          <option value="installation">Installation</option>
          <option value="other">Other</option>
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

      <label className="block sm:col-span-2">
        <span className="mb-1.5 block text-[13px] font-medium text-platform-ink">
          Details
        </span>
        <textarea
          name="description"
          rows={3}
          maxLength={4000}
          placeholder="What the customer said, and what they need."
          className={`${FIELD} resize-y leading-relaxed`}
        />
      </label>

      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <button
          type="submit"
          disabled={busy}
          className={`${shellTokens.buttonPrimary} ${platformFocusRing}`}
        >
          {busy ? "Opening…" : "Open ticket"}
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
