"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/** Revoke one API key. The row stays in the list, marked revoked. */
export function IntegrationsKeyRevoke({ keyId }: { keyId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function revoke() {
    if (!window.confirm("Revoke this API key? Systems using it will stop working.")) return;
    setBusy(true);
    setMessage(null);
    setError(null);

    try {
      const response = await fetch(`/api/integrations/api-keys?id=${keyId}`, {
        method: "DELETE",
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setError(data.error ?? "The key was not revoked.");
        return;
      }

      setMessage(data.detail ?? "Revoked.");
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
        onClick={() => void revoke()}
        className="rounded-lg border border-platform-danger/35 bg-platform-panel px-2.5 py-1 text-[12px] font-medium text-platform-danger transition-colors hover:bg-platform-danger/10 disabled:opacity-50"
      >
        {busy ? "…" : "Revoke"}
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
