"use client";

import { useEffect, useState } from "react";
import { TenvikMark } from "@/components/site";

/**
 * The desktop app has no browser of its own that can host Auth0, so sign-in
 * opens the user's installed browser. Auth0 runs there, and a short-lived
 * handoff brings the session back into the app through the tenvik:// callback.
 */
export function DesktopWelcome() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"login" | "signup" | null>(null);
  const [isDesktopApp, setIsDesktopApp] = useState(false);

  useEffect(() => {
    setIsDesktopApp(Boolean(window.tenvikDesktop?.startNativeLogin));
  }, []);

  function start(mode: "login" | "signup") {
    setError(null);
    if (!isDesktopApp) {
      // In a plain browser, fall back to Auth0's own page in this window.
      const url = new URL("/auth/login", window.location.origin);
      url.searchParams.set("returnTo", "/desktop");
      if (mode === "signup") url.searchParams.set("screen_hint", "signup");
      window.location.assign(url.toString());
      return;
    }
    setBusy(mode);
    try {
      window.tenvikDesktop?.startNativeLogin?.(mode);
    } catch {
      setError("Tenvik could not open the browser. Try again.");
    } finally {
      window.setTimeout(() => setBusy(null), 1500);
    }
  }

  return (
    <main className="min-h-screen bg-site-ground text-site-ink">
      <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
        <section className="rounded-3xl border border-site-hair bg-site-panel p-8 shadow-[0_24px_80px_rgba(0,0,0,0.18)]">
          <div className="flex items-center gap-3">
            <TenvikMark className="h-10 w-10" />
            <div>
              <p className="eyebrow">Tenvik desktop</p>
              <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight">
                Welcome to Tenvik
              </h1>
            </div>
          </div>

          <p className="mt-5 text-sm leading-relaxed text-site-muted">
            {isDesktopApp
              ? "Sign in or create your account. Your browser opens for the secure sign-in page, then returns you here."
              : "Sign in or create your account."}
          </p>

          <div className="mt-8 space-y-3">
            <button
              type="button"
              onClick={() => start("signup")}
              disabled={busy !== null}
              className="focus-ring flex min-h-12 w-full items-center justify-center rounded-xl bg-site-accent px-5 text-sm font-semibold text-site-ground transition-colors hover:bg-site-accentLight disabled:opacity-60"
            >
              {busy === "signup" ? "Opening your browser…" : "Get started — create an account"}
            </button>
            <button
              type="button"
              onClick={() => start("login")}
              disabled={busy !== null}
              className="focus-ring flex min-h-12 w-full items-center justify-center rounded-xl border border-site-hair bg-transparent px-5 text-sm font-semibold text-site-ink transition-colors hover:bg-site-raised disabled:opacity-60"
            >
              {busy === "login" ? "Opening your browser…" : "Sign in"}
            </button>
          </div>

          {error ? (
            <p role="alert" className="mt-4 text-center text-xs text-site-copper">
              {error}
            </p>
          ) : null}

          <p className="mt-6 border-t border-site-hair pt-5 text-xs leading-relaxed text-site-faint">
            Your account belongs to you. Your organisation controls what each
            team member can access.
          </p>
        </section>

        <footer className="flex flex-col gap-2 border-t border-site-hair pt-5 text-xs text-site-faint sm:flex-row sm:items-center sm:justify-between">
          <span>© {new Date().getFullYear()} Tenvik</span>
          <span>One platform for your ISP operations.</span>
        </footer>
      </div>
    </main>
  );
}