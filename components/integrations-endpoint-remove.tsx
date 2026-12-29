"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/**
 * Remove a webhook endpoint. It stops receiving events and keeps its delivery
 * history.
 */
export function IntegrationsEndpointRemove({ endpointId }: { endpointId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    if (!window.confirm("Remove this endpoint? It stops receiving events; past deliveries stay on record.")) {
      return;
    }
    setBusy(true);
    setMessage(null);
    setError(null);

    try {
      const response = await fetch(`/api/integrations/webhooks?id=${endpointId}`, {
        method: "DELETE",
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setError(data.error ?? "The endpoint was not removed.");
        return;
      }

      setMessage(data.detail ?? "Removed.");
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
        onClick={() => void remove()}
        className="rounded-lg border border-platform-danger/35 bg-platform-panel px-2.5 py-1 text-[12px] font-medium text-platform-danger transition-colors hover:bg-platform-danger/10 disabled:opacity-50"
      >
        {busy ? "…" : "Remove"}
      </button>
      {message ? (
        <span className="text-[11.5px] text-platform-ok">{message}</span>
      ) : null}
      {error ? (
        <span className="text-[11.5px] text-platform-danger">{error}</span>
      ) : null}
    </div>
  );
}
