"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/**
 * Deliver one failed webhook again, by hand.
 */
export function IntegrationsDeliveryRedeliver({
  deliveryId,
}: {
  deliveryId: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function redeliver() {
    setBusy(true);
    setMessage(null);
    setError(null);

    try {
      const response = await fetch(
        `/api/integrations/webhooks/deliveries/${deliveryId}`,
        { method: "POST" },
      );
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setError(data.error ?? "The delivery failed again.");
        return;
      }

      setMessage(data.detail ?? "Delivered.");
      router.refresh();
    } catch {
      setError("Could not reach the platform.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        disabled={busy}
        onClick={() => void redeliver()}
        className="rounded-lg border border-platform-line bg-platform-panel px-2.5 py-1 text-[12px] font-medium text-platform-ink transition-colors hover:border-platform-accent/50 disabled:opacity-50"
      >
        {busy ? "…" : "Deliver again"}
      </button>
      {message ? (
        <span className="max-w-[30ch] text-right text-[11.5px] text-platform-ok">
          {message}
        </span>
      ) : null}
      {error ? (
        <span className="max-w-[30ch] text-right text-[11.5px] text-platform-danger">
          {error}
        </span>
      ) : null}
    </div>
  );
}
