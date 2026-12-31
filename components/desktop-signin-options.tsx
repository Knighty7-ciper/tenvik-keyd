"use client";

import { useEffect, useState } from "react";
import type { DesktopSignInMode } from "@/lib/desktop-bridge";

type Delivery = "browser" | "copy";

type PanelStatus =
  | { kind: "idle" }
  | { kind: "opened"; expiresInSeconds: number }
  | { kind: "copied"; url: string; expiresInSeconds: number }
  | { kind: "error"; message: string };

function headingFor(mode: DesktopSignInMode, selectAccount: boolean): string {
  if (mode === "signup") return "Create your account";
  return selectAccount ? "Use a different account" : "Sign in to Tenvik";
}

/**
 * Sign-in choices shown by the desktop client.
 *
 * The browser options use the PKCE handoff, so whichever browser finishes
 * the sign-in returns through `tenvik://auth/callback` and the app installs
 * the session itself. The in-window option keeps the ordinary Auth0 redirect
 * inside the app window for operators without a keyring.
 */
export function DesktopSignInOptions({
  mode,
  selectAccount = false,
  inWindowHref,
  onBack,
}: {
  mode: DesktopSignInMode;
  selectAccount?: boolean;
  inWindowHref: string;
  onBack?: () => void;
}) {
  const [busy, setBusy] = useState<Delivery | null>(null);
  const [status, setStatus] = useState<PanelStatus>({ kind: "idle" });

  useEffect(() => {
    const unsubscribe = window.tenvikDesktop?.onNativeLoginError?.((message) => {
      setBusy(null);
      setStatus({ kind: "error", message });
    });
    return () => unsubscribe?.();
  }, []);

  async function deliver(delivery: Delivery) {
    const bridge = window.tenvikDesktop;
    if (!bridge) return;

    setBusy(delivery);
    setStatus({ kind: "idle" });

    try {
      if (delivery === "copy") {
        if (!bridge.copyNativeLoginLink) {
          setStatus({
            kind: "error",
            message:
              "Copying a sign-in link needs the latest version of Tenvik. Update the app or continue in this window.",
          });
          return;
        }

        const result = await bridge.copyNativeLoginLink(mode, selectAccount);
        if (!result) {
          setStatus({
            kind: "error",
            message:
              "Tenvik did not copy a sign-in link. Update the app or continue in this window.",
          });
          return;
        }
        if (!result.ok) {
          setStatus({ kind: "error", message: result.message });
          return;
        }
        setStatus({
          kind: "copied",
          url: result.url,
          expiresInSeconds: result.expiresInSeconds,
        });
        return;
      }

      if (!bridge.startNativeLogin) {
        setStatus({
          kind: "error",
          message:
            "Opening your browser is not available in this version of Tenvik. Update the app or continue in this window.",
        });
        return;
      }

      const result = await bridge.startNativeLogin(mode, selectAccount);
      if (result && !result.ok) {
        setStatus({ kind: "error", message: result.message });
        return;
      }
      setStatus({
        kind: "opened",
        expiresInSeconds: result?.expiresInSeconds ?? 600,
      });
    } catch {
      setStatus({
        kind: "error",
        message:
          delivery === "copy"
            ? "Tenvik could not copy the sign-in link. Try again."
            : "Tenvik could not open your browser. Try again.",
      });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-site-ink">
            {headingFor(mode, selectAccount)}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-site-muted">
            Choose where to finish signing in. You&apos;ll come back to Tenvik
            signed in.
          </p>
        </div>
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            className="focus-ring shrink-0 rounded-lg px-2 py-1 text-xs font-medium text-site-muted transition-colors hover:text-site-ink"
          >
            Back
          </button>
        ) : null}
      </div>

      <div className="space-y-2.5 pt-1">
        <button
          type="button"
          onClick={() => void deliver("browser")}
          disabled={busy !== null}
          className="focus-ring flex min-h-12 w-full items-center justify-center rounded-xl bg-site-accent px-5 text-sm font-semibold text-site-ground transition-colors hover:bg-site-accentLight disabled:cursor-wait disabled:opacity-70"
        >
          {busy === "browser" ? "Opening your browser…" : "Open in default browser"}
        </button>
        <a
          href={inWindowHref}
          onClick={() => void window.tenvikDesktop?.cancelNativeLogin?.()}
          className="focus-ring flex min-h-12 w-full items-center justify-center rounded-xl border border-site-hair bg-transparent px-5 text-sm font-semibold text-site-ink transition-colors hover:bg-site-raised"
        >
          Continue in this window
        </a>
        <button
          type="button"
          onClick={() => void deliver("copy")}
          disabled={busy !== null}
          className="focus-ring mx-auto block rounded-lg px-2 py-1 text-center text-xs font-medium text-site-muted underline decoration-site-hair underline-offset-4 transition-colors hover:text-site-ink disabled:cursor-wait disabled:opacity-60"
        >
          {busy === "copy" ? "Copying link…" : "Copy sign-in link"}
        </button>
      </div>

      {status.kind === "opened" ? (
        <p
          role="status"
          className="rounded-xl border border-site-hair bg-site-ground px-3 py-2.5 text-xs leading-relaxed text-site-muted"
        >
          Finish signing in in your browser. Tenvik brings you back here
          automatically when you&apos;re done.
        </p>
      ) : null}

      {status.kind === "copied" ? (
        <div
          role="status"
          className="space-y-2 rounded-xl border border-site-hair bg-site-ground px-3 py-2.5"
        >
          <p className="text-xs leading-relaxed text-site-muted">
            Sign-in link copied. Paste it into any browser on this computer to
            finish signing in — you&apos;ll be returned here. The link works for{" "}
            {Math.max(1, Math.round(status.expiresInSeconds / 60))} minutes.
          </p>
          <label className="block space-y-1">
            <span className="sr-only">Sign-in link</span>
            <input
              readOnly
              value={status.url}
              onFocus={(event) => event.currentTarget.select()}
              className="focus-ring w-full rounded-lg border border-site-hair bg-site-panel px-3 py-2 font-mono text-[11px] text-site-ink"
            />
          </label>
        </div>
      ) : null}

      {status.kind === "error" ? (
        <p
          role="alert"
          className="rounded-xl border border-site-copper/30 bg-site-copper/[0.07] px-3 py-2.5 text-xs leading-relaxed text-site-ink"
        >
          {status.message}
        </p>
      ) : null}
    </div>
  );
}
