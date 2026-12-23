"use client";

import { useState } from "react";

export function DisableWirelessButton({ nasDeviceId, routerName }: { nasDeviceId: string; routerName: string }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function handleClick() {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/network/wireless/disable", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nasDeviceId }),
      });
      const data = (await res.json()) as { ok?: boolean; disabled?: string[]; error?: string | null };
      if (data.ok) {
        setMessage(`WiFi disabled on ${routerName} (${data.disabled?.length ?? 0} interface(s)).`);
      } else {
        setMessage(data.error ?? "Failed to disable WiFi.");
      }
    } catch {
      setMessage("Failed to reach the server.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        onClick={handleClick}
        disabled={busy}
        className="rounded-md border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-sm text-zinc-100 hover:bg-zinc-700 disabled:opacity-50"
      >
        {busy ? "Disabling..." : "Turn off WiFi"}
      </button>
      {message ? <span className="text-xs text-zinc-400">{message}</span> : null}
    </div>
  );
}