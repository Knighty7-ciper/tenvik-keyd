"use client";

/**
 * Destructive confirmation.
 *
 * The trigger and confirmation panel are one component so a page cannot
 * forget the second step. The confirmation is rendered in a portal and moves
 * with the keyboard: Escape cancels, focus lands on the confirm button, and
 * a failed action shows its message inside the panel instead of closing it.
 */

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FormError } from "@/components/platform/ui";
import { platformFocusRing } from "@/lib/platform/tokens";

export function ConfirmAction({
  triggerLabel,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  tone = "danger",
  onConfirm,
  disabled = false,
  triggerClassName = "",
}: {
  triggerLabel: string;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "danger" | "neutral";
  onConfirm: () => void | Promise<void>;
  disabled?: boolean;
  triggerClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    if (!open) return;
    confirmRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !pending) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, pending]);

  async function handleConfirm() {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      await onConfirm();
      setOpen(false);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "The action could not be completed.",
      );
    } finally {
      setPending(false);
    }
  }

  const triggerTone =
    tone === "danger"
      ? "border-platform-danger/40 text-platform-danger hover:bg-platform-danger/10"
      : "border-platform-line text-platform-muted hover:bg-platform-elevated hover:text-platform-ink";

  const confirmTone =
    tone === "danger"
      ? "border-platform-danger/50 bg-platform-danger/15 text-platform-danger hover:bg-platform-danger/25"
      : "border-platform-accent/50 bg-platform-accent/15 text-platform-accent hover:bg-platform-accent/25";

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
        className={`inline-flex items-center justify-center gap-1.5 rounded-md border px-3 py-1.5 text-[13px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${triggerTone} ${platformFocusRing} ${triggerClassName}`}
      >
        {triggerLabel}
      </button>

      {open
        ? createPortal(
            <div className="fixed inset-0 z-[70] grid place-items-center p-4">
              <button
                type="button"
                aria-label={cancelLabel}
                onClick={() => !pending && setOpen(false)}
                className="absolute inset-0 bg-black/60"
              />
              <div
                role="alertdialog"
                aria-modal="true"
                aria-labelledby={titleId}
                aria-describedby={description ? descriptionId : undefined}
                className="relative w-full max-w-[420px] rounded-xl border border-platform-rule bg-platform-elevated p-5 text-platform-ink shadow-console"
              >
                <h2 id={titleId} className="text-[16px] font-semibold leading-tight">
                  {title}
                </h2>
                {description ? (
                  <p
                    id={descriptionId}
                    className="mt-2 text-[13px] leading-relaxed text-platform-muted"
                  >
                    {description}
                  </p>
                ) : null}
                <FormError message={error} className="mt-3" />
                <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => setOpen(false)}
                    className={`inline-flex items-center rounded-md border border-platform-line px-3 py-1.5 text-[13px] font-medium text-platform-muted transition-colors hover:bg-platform-panel hover:text-platform-ink disabled:opacity-50 ${platformFocusRing}`}
                  >
                    {cancelLabel}
                  </button>
                  <button
                    ref={confirmRef}
                    type="button"
                    disabled={pending}
                    onClick={handleConfirm}
                    className={`inline-flex items-center rounded-md border px-3 py-1.5 text-[13px] font-medium transition-colors disabled:opacity-50 ${confirmTone} ${platformFocusRing}`}
                  >
                    {pending ? "Working..." : confirmLabel}
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
