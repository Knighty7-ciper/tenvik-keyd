"use client";

import { useState } from "react";

/**
 * The desktop app's sign-in.
 *
 * The first choice is the hosted Auth0 page, loaded in the app's own window.
 * Auth0 owns the credential, so that page carries what the account may need:
 * Google, the email address and password, email verification, password
 * recovery, extra verification and sign-up. The window never opens a browser
 * and never uses the `tenvik://` handoff, and the page it shows is the same
 * one the website shows.
 *
 * The email and password fields come second. They post to the platform over
 * HTTPS, which keeps the flow on the platform's own origin. They only work
 * when the Auth0 application allows the Password grant; when it does not, the
 * form says so and points back at the hosted page instead of leaving the
 * operator with no way in.
 *
 * Sign-up opens the same hosted page with the sign-up screen selected.
 */
export function DesktopPasswordSignIn({
  next,
  mode = "login",
}: {
  next?: string | null;
  mode?: "login" | "signup";
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showFields, setShowFields] = useState(false);
  // True when this deployment cannot check the password itself, so the hosted
  // page is the only working way in.
  const [useSecurePage, setUseSecurePage] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);

    try {
      const response = await fetch("/api/auth/desktop/password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ email, password }),
      });
      const result = (await response.json().catch(() => ({}))) as {
        redirectTo?: string;
        error?: string;
      };

      if (!response.ok) {
        if (result.error === "password_grant_disabled") {
          setUseSecurePage(true);
          setShowFields(false);
          return;
        }
        setError(messageFor(result.error));
        return;
      }

      window.location.assign(result.redirectTo ?? next ?? "/desktop");
    } catch {
      setError("Tenvik could not be reached. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const returnTo = next ?? "/desktop";

  const signInUrl = new URL("/auth/login", window.location.origin);
  signInUrl.searchParams.set("returnTo", returnTo);

  const signUpUrl = new URL("/auth/login", window.location.origin);
  signUpUrl.searchParams.set("returnTo", returnTo);
  signUpUrl.searchParams.set("screen_hint", "signup");

  // Creating an account is always Auth0's hosted page: it owns the password
  // rules, the email check and Google sign-up.
  if (mode === "signup") {
    return (
      <div className="space-y-4">
        <a
          href={signUpUrl.toString()}
          className="focus-ring flex w-full min-h-control items-center justify-center rounded-xl bg-site-accent px-4 text-center text-sm font-semibold text-site-ground transition-colors duration-150 hover:bg-site-accentLight"
        >
          Create your account
        </a>
        <a
          href={signInUrl.toString()}
          className="focus-ring flex w-full min-h-control items-center justify-center rounded-xl border border-site-hair bg-transparent px-4 text-center text-sm font-medium text-site-ink transition-colors duration-150 hover:bg-site-raised"
        >
          Already have an account? Sign in
        </a>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <a
        href={signInUrl.toString()}
        className="focus-ring flex w-full min-h-control items-center justify-center rounded-xl bg-site-accent px-4 text-center text-sm font-semibold text-site-ground transition-colors duration-150 hover:bg-site-accentLight"
      >
        Sign in
      </a>

      {useSecurePage ? (
        <p
          role="status"
          className="rounded-xl border border-site-hair bg-site-ground px-4 py-3 text-[13px] leading-relaxed text-site-ink"
        >
          This deployment cannot check passwords inside the app yet. Use the
          sign-in button above. The secure page opens here in this same window.
        </p>
      ) : (
        <button
          type="button"
          onClick={() => {
            setShowFields((shown) => !shown);
            setError(null);
          }}
          className="focus-ring flex w-full min-h-control items-center justify-center rounded-xl border border-site-hair bg-transparent px-4 text-center text-sm font-medium text-site-ink transition-colors duration-150 hover:bg-site-raised"
        >
          {showFields ? "Hide the email and password fields" : "Use email and password instead"}
        </button>
      )}

      {showFields && !useSecurePage ? (
        <form onSubmit={submit} className="space-y-4 border-t border-site-hair pt-4">
          <label className="block">
            <span className="eyebrow block">Email</span>
            <input
              type="email"
              name="email"
              autoComplete="username"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@yourisp.co.ke"
              className="mt-2.5 h-control w-full rounded-panel border border-site-hair bg-site-ground px-4 text-[15px] text-site-ink focus-ring transition-colors duration-150 placeholder:text-site-faint focus:border-site-accent"
            />
          </label>

          <label className="block">
            <span className="eyebrow block">Password</span>
            <input
              type="password"
              name="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="mt-2.5 h-control w-full rounded-panel border border-site-hair bg-site-ground px-4 text-[15px] text-site-ink focus-ring transition-colors duration-150 focus:border-site-accent"
            />
          </label>

          {error ? (
            <p
              role="alert"
              className="rounded-xl border border-site-copper/30 bg-site-copper/[0.07] px-4 py-3 text-[13px] leading-relaxed text-site-ink"
            >
              {error}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={busy}
            className="focus-ring flex w-full min-h-control items-center justify-center rounded-xl bg-site-accent px-4 text-sm font-semibold text-site-ground transition-colors duration-150 hover:bg-site-accentLight disabled:opacity-60"
          >
            {busy ? "Signing in…" : "Sign in with email and password"}
          </button>
        </form>
      ) : null}

      <a
        href={signUpUrl.toString()}
        className="focus-ring flex w-full min-h-control items-center justify-center rounded-xl border border-site-hair bg-transparent px-4 text-center text-sm font-medium text-site-ink transition-colors duration-150 hover:bg-site-raised"
      >
        New to Tenvik? Create an account
      </a>
    </div>
  );
}

function messageFor(code: string | undefined): string {
  switch (code) {
    case "invalid_credentials":
      return "That email and password do not match. Check them and try again.";
    case "email_unverified":
      return "Verify your email address first. Check your inbox for the link, then sign in again.";
    case "mfa_required":
      return "This account uses extra verification. Use the sign-in button above instead.";
    case "password_grant_disabled":
      return "This deployment cannot check passwords inside the app yet. Use the sign-in button above.";
    case "organisation_inactive":
      return "Your access to that organisation is not active. Ask an administrator.";
    case "identity_conflict":
      return "This account is already linked to a different Tenvik identity. Contact support.";
    case "sign_in_unavailable":
      return "The sign-in service is not reachable right now. Try again in a moment.";
    default:
      return "Sign-in did not complete. Try again.";
  }
}
