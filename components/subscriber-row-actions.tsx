"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { platformFocusRing } from "@/lib/platform/tokens";

/**
 * Pause and resume, straight from the list or the subscriber header.
 *
 * A pause is the operator's decision and survives a payment. A line the
 * platform suspended for non-payment comes back when the customer pays, so
 * this button does not offer to undo that.
 */
export function SubscriberRowActions({
  subscriptionId,
  status,
  suspendReason,
}: {
  subscriptionId: string;
  status: string;
  suspendReason: string | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  const isPaused = status === "suspended" && suspendReason === "operator_pause";
  const canResume = isPaused;
  const canPause =
    !isPaused &&
    (status === "active" || status === "grace" || status === "suspended");

  async function act(action: "pause" | "resume") {
    setBusy(true);
    setMessage(null);

    const form = new FormData();
    form.set("action", action);

    try {
      const response = await fetch(`/api/subscribers/${subscriptionId}`, {
        method: "POST",
        body: form,
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setMessage({ text: data.error ?? "That did not work.", error: true });
        return;
      }

      setMessage({
        text: action === "pause" ? "Paused" : "Re-enabled",
        error: false,
      });
      router.refresh();
    } catch {
      setMessage({ text: "Could not reach the platform.", error: true });
    } finally {
      setBusy(false);
    }
  }

  if (status === "cancelled") {
    return <span className="text-[12px] text-platform-faint">Cancelled</span>;
  }

  if (!canPause && !canResume) {
    return null;
  }

  const buttonClass = `inline-flex h-8 shrink-0 items-center justify-center rounded-lg border border-platform-line bg-platform-panel px-3 text-[12px] font-medium transition-colors disabled:opacity-50 ${platformFocusRing}`;

  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {message ? (
        <span
          role={message.error ? "alert" : "status"}
          className={`text-[11.5px] ${
            message.error ? "text-platform-danger" : "text-platform-muted"
          }`}
        >
          {message.text}
        </span>
      ) : null}

      {canPause ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => void act("pause")}
          aria-label="Pause this subscriber"
          className={`${buttonClass} text-platform-muted hover:border-platform-warn/50 hover:text-platform-warn`}
        >
          {busy ? "Pausing…" : "Pause"}
        </button>
      ) : null}

      {canResume ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => void act("resume")}
          aria-label="Re-enable this subscriber"
          className={`${buttonClass} text-platform-ink hover:border-platform-ok/60 hover:text-platform-ok`}
        >
          {busy ? "Resuming…" : "Resume"}
        </button>
      ) : null}
    </div>
  );
}
