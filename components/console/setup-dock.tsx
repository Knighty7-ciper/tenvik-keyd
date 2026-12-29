"use client";

/**
 * The setup guide, following the operator.
 *
 * A new organisation lands on a dashboard that is mostly zeros and does
 * not say what to do about them. The full guide lives at /dashboard/setup,
 * but a page nobody opens is a page that does not exist, so the same
 * four steps float in the corner until they are done or dismissed.
 *
 * It collapses to one pill, remembers being dismissed, and asks for its
 * state after the page has painted — the guide is not worth delaying a
 * page for.
 */

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { SetupState } from "@/lib/console/setup-state";

const STORAGE_KEY = "tenvik.setupDock";

export function SetupDock() {
  const pathname = usePathname();
  const [hidden, setHidden] = useState(true);
  const [open, setOpen] = useState(false);
  const [progress, setProgress] = useState<SetupState | null>(null);

  useEffect(() => {
    try {
      if (window.localStorage.getItem(STORAGE_KEY) === "dismissed") return;
    } catch {
      // Private browsing can throw on read; the dock is not worth a crash.
    }
    setHidden(false);

    let cancelled = false;
    fetch("/api/setup/state", { headers: { accept: "application/json" } })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: SetupState | null) => {
        if (cancelled || !body) return;
        setProgress(body);
        // A brand-new organisation gets the guide open, not a closed pill.
        // Once they have done anything, it collapses and waits to be asked.
        if (body.done === 0 && body.act === "router") setOpen(true);
      })
      .catch(() => {
        // No dock if the count cannot be read.
      });

    return () => {
      cancelled = true;
    };
  }, []);

  function dismiss() {
    setHidden(true);
    try {
      window.localStorage.setItem(STORAGE_KEY, "dismissed");
    } catch {
      // The dock still closes for this page.
    }
  }

  // The full guide is already on screen there.
  if (hidden || !progress || pathname === "/dashboard/setup") return null;
  if (progress.act === "done" || progress.completedAt) return null;

  const pct = Math.round((progress.done / Math.max(progress.total, 1)) * 100);

  return (
    <div className="fixed bottom-5 right-5 z-30 print:hidden">
      {open ? (
        <section
          aria-label="Setup guide"
          className="w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-platform-line bg-platform-panel shadow-console"
        >
          <header className="flex items-start justify-between gap-3 border-b border-platform-line px-4 py-3">
            <div>
              <p className="text-[13px] font-semibold text-platform-ink">
                Finish setting up
              </p>
              <p className="mt-0.5 text-[12px] text-platform-faint">
                {progress.done} of {progress.total} done
              </p>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Collapse setup guide"
                className="rounded-xl p-1.5 text-platform-faint transition-colors hover:bg-platform-elevated hover:text-platform-ink"
              >
                <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden>
                  <path
                    d="M2.5 2.5l7 7m0-7l-7 7"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                </svg>
              </button>
              <button
                type="button"
                onClick={dismiss}
                aria-label="Hide setup guide"
                className="rounded-xl border border-platform-line px-2 py-1 text-[11px] text-platform-faint transition-colors hover:border-platform-rule hover:text-platform-muted"
              >
                Hide
              </button>
            </div>
          </header>

          <ol className="divide-y divide-platform-line/70">
            {progress.steps.map((step) => (
              <li key={step.key}>
                <Link
                  href={step.href}
                  className="flex items-start gap-3 px-4 py-2.5 transition-colors hover:bg-platform-elevated/40"
                >
                  <span
                    aria-hidden
                    className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border text-[9px] ${
                      step.done
                        ? "border-platform-ok/35 bg-platform-accent/15 text-platform-ok"
                        : "border-platform-rule text-platform-faint"
                    }`}
                  >
                    {step.done ? "✓" : ""}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span
                      className={`block truncate text-[12.5px] ${
                        step.done ? "text-platform-faint" : "text-platform-ink"
                      }`}
                    >
                      {step.title}
                      {step.optional ? (
                        <span className="ml-1.5 text-[11px] text-platform-faint">
                          optional
                        </span>
                      ) : null}
                    </span>
                    <span className="mt-0.5 block truncate text-[11.5px] text-platform-faint">
                      {step.detail}
                    </span>
                  </span>
                  <span aria-hidden className="mt-0.5 text-[11px] text-platform-faint">
                    →
                  </span>
                </Link>
              </li>
            ))}
          </ol>

          <footer className="flex items-center justify-between gap-3 border-t border-platform-line px-4 py-2.5">
            <Link
              href="/dashboard/network"
              className="text-[12px] font-medium text-platform-ok transition-colors hover:text-platform-accent"
            >
              Connect the router
            </Link>
            <Link
              href="/dashboard/setup"
              className="text-[12px] text-platform-faint transition-colors hover:text-platform-muted"
            >
              Full guide
            </Link>
          </footer>
        </section>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-expanded={false}
          className="flex items-center gap-2.5 rounded-full border border-platform-line bg-platform-panel px-3 py-2 shadow-console transition-colors hover:border-platform-accent/50"
        >
          <span
            aria-hidden
            className="grid h-5 w-5 place-items-center rounded-full"
            style={{
              backgroundImage: `conic-gradient(rgb(var(--platform-accent)) ${pct}%, transparent ${pct}%)`,
            }}
          >
            <span className="h-3 w-3 rounded-full bg-platform-panel" />
          </span>
          <span className="text-[12px] text-platform-muted">Setup</span>
          <span className="font-mono text-[11px] text-platform-faint tabular">
            {progress.done}/{progress.total}
          </span>
        </button>
      )}
    </div>
  );
}
