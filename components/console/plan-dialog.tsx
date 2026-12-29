"use client";

/**
 * Changing the plan.
 *
 * A plan change is a rare action with an arithmetic consequence, so it is a
 * dialog rather than a permanent card on the page: opened from the plan row,
 * closed by Escape or by clicking away.
 *
 * The dialog posts with `fetch` and refreshes the page, the same way every
 * other action in the console does. It used to be a native form post, which
 * navigated the browser to the endpoint's JSON body — the operator pressed
 * "Apply change" and left the console for a page of JSON.
 */

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

type Outcome =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "error"; message: string }
  | { kind: "saved"; message: string };

export function PlanDialog({
  subscriptionId,
  plans,
  currentPlanId,
}: {
  subscriptionId: string;
  plans: Array<{ id: string; name: string; priceMinor: bigint }>;
  currentPlanId: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>({ kind: "idle" });
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const onPointerDown = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [open]);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;

    setOutcome({ kind: "saving" });

    try {
      const response = await fetch(`/api/subscriptions/${subscriptionId}/plan`, {
        method: "POST",
        body: new FormData(form),
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        scheduled?: boolean;
        plan?: string;
      };

      if (!response.ok) {
        setOutcome({
          kind: "error",
          message: data.error ?? "The plan could not be changed.",
        });
        return;
      }

      setOutcome({
        kind: "saved",
        message: data.scheduled
          ? `Scheduled: ${data.plan} at period end.`
          : `On ${data.plan} now.`,
      });
      setOpen(false);
      router.refresh();
    } catch {
      setOutcome({
        kind: "error",
        message: "The console could not reach the platform.",
      });
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="rounded-xl border border-platform-ok/35 px-2.5 py-1 text-[13px] font-medium text-platform-ok transition-colors hover:border-platform-accent/50/70 hover:bg-platform-accent-strong/10"
        >
          Change
        </button>
        {outcome.kind === "saved" ? (
          <span role="status" className="text-[12px] text-platform-faint">
            {outcome.message}
          </span>
        ) : null}
      </div>

      {open ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="Close"
            onClick={() => setOpen(false)}
            className="absolute inset-0 bg-platform-surface/70"
          />
          <div
            ref={ref}
            role="dialog"
            aria-modal="true"
            aria-labelledby="plan-dialog-title"
            className="relative w-full max-w-[420px] rounded-xl border border-platform-line bg-platform-panel p-5"
          >
            <h2
              id="plan-dialog-title"
              className="text-[16px] font-semibold text-platform-ink"
            >
              Change the plan
            </h2>
            <p className="mt-1 text-[13px] text-platform-faint">
              Period-end changes are not prorated.
            </p>

            <form onSubmit={onSubmit} className="mt-4 space-y-4">
              <label className="block">
                <span className="mb-1.5 block text-[13px] text-platform-faint">
                  New plan
                </span>
                <select
                  name="planId"
                  defaultValue={currentPlanId}
                  className="w-full rounded-xl border border-platform-line bg-platform-surface px-3 py-2 text-sm text-platform-ink focus-ring-console"
                >
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} — KES{" "}
                      {Number(p.priceMinor / 100n).toLocaleString("en-KE")}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="mb-1.5 block text-[13px] text-platform-faint">
                  When
                </span>
                <select
                  name="strategy"
                  defaultValue="period_end"
                  className="w-full rounded-xl border border-platform-line bg-platform-surface px-3 py-2 text-sm text-platform-ink focus-ring-console"
                >
                  <option value="period_end">
                    At period end (no proration)
                  </option>
                  <option value="immediate">Immediately (prorated)</option>
                </select>
              </label>

              {outcome.kind === "error" ? (
                <p
                  role="alert"
                  className="rounded-xl border border-platform-danger/35 bg-platform-danger/10 px-3 py-2 text-[12.5px] text-platform-danger"
                >
                  {outcome.message}
                </p>
              ) : null}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="rounded-xl border border-platform-line bg-platform-panel px-3.5 py-2 text-sm font-medium text-platform-ink hover:border-platform-rule"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={outcome.kind === "saving"}
                  className="rounded-xl bg-platform-accent px-3.5 py-2 text-sm font-medium text-platform-accent-contrast transition-colors hover:bg-platform-accent-strong disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {outcome.kind === "saving" ? "Applying…" : "Apply change"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </>
  );
}
