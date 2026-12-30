"use client";

/**
 * Delete a subscriber.
 *
 * Kept apart from everyday actions and behind a confirmation that names
 * the account, so nobody deletes the wrong customer. The subscriber row
 * and internet login are removed; the customer record, bills and payment
 * history stay.
 */

import { useState } from "react";
import { useRouter } from "next/navigation";
import { platformFocusRing } from "@/lib/platform/tokens";

export function DangerZone({
  subscriptionId,
  accountNumber,
}: {
  subscriptionId: string;
  accountNumber: string;
}) {
  const router = useRouter();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);

    const form = new FormData();
    form.set("action", "delete");

    try {
      const response = await fetch(`/api/subscribers/${subscriptionId}`, {
        method: "POST",
        body: form,
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setError(data.error ?? "That did not work.");
        return;
      }

      router.push("/dashboard/subscribers");
      router.refresh();
    } catch {
      setError("The console could not reach the platform.");
    } finally {
      setBusy(false);
    }
  }

  const button =
    "inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-[13px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <section className="mt-5 rounded-2xl border border-platform-danger/35 bg-platform-panel p-5 shadow-console">
      <h2 className="text-[15px] font-semibold text-platform-danger">
        Delete this subscriber
      </h2>
      <p className="mt-1 max-w-[62ch] text-[13px] text-platform-muted">
        Deletes the subscriber and removes the internet login. The customer
        record, bills and payment history stay.
      </p>

      {error ? (
        <p
          role="alert"
          className="mt-3 rounded-xl border border-platform-danger/35 bg-platform-danger/10 px-3 py-2 text-[12.5px] text-platform-danger"
        >
          {error}
        </p>
      ) : null}

      <div className="mt-4">
        {confirm ? (
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={busy}
              onClick={remove}
              className={`${button} bg-platform-danger text-platform-accent-contrast hover:opacity-90 ${platformFocusRing}`}
            >
              {busy ? "Deleting…" : `Yes, delete ${accountNumber}`}
            </button>
            <button
              type="button"
              onClick={() => setConfirm(false)}
              className={`${button} border border-platform-line bg-platform-panel text-platform-ink hover:border-platform-rule ${platformFocusRing}`}
            >
              Keep it
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirm(true)}
            className={`${button} border border-platform-danger/45 text-platform-danger hover:bg-platform-danger/10 ${platformFocusRing}`}
          >
            Delete subscriber
          </button>
        )}
      </div>
    </section>
  );
}
