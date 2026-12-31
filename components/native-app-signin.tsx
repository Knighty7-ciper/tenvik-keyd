"use client";

import { useEffect, useState } from "react";
import { Capacitor, registerPlugin } from "@capacitor/core";
import { DesktopSignInOptions } from "@/components/desktop-signin-options";
import type { DesktopSignInMode } from "@/lib/desktop-bridge";
import { auth0BridgeReturnTo } from "@/lib/return-to";

const NativeAuth = registerPlugin<{
  startLogin: (options?: {
    mode?: "login" | "signup";
    selectAccount?: boolean;
  }) => Promise<void>;
}>("NativeAuth");

/**
 * The desktop app lets the operator finish signing in wherever they prefer:
 * the default browser, any browser tab through a copied link, or the app
 * window itself.
 *
 * The browser options use the PKCE handoff and return through
 * `tenvik://auth/callback`, where the app installs the session it receives
 * and opens the operator's workspace. The in-window option keeps the
 * ordinary Auth0 redirect inside the app's own Chromium window.
 *
 * Android keeps the system-browser flow because the WebView cannot host the
 * Auth0 page safely.
 */
export function NativeAppSignIn({
  mode = "login",
  selectAccount = false,
  next,
}: {
  mode?: "login" | "signup";
  selectAccount?: boolean;
  next?: string | null;
}) {
  const [platform, setPlatform] = useState<"desktop" | "android" | "web" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [desktopChoice, setDesktopChoice] = useState<{
    mode: DesktopSignInMode;
    selectAccount: boolean;
  } | null>(null);

  useEffect(() => {
    if (window.tenvikDesktop) {
      setPlatform("desktop");
      return;
    }

    if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android") {
      setPlatform("android");
      return;
    }

    setPlatform("web");
  }, []);

  if (!platform) return null;

  if (platform === "desktop") {
    if (desktopChoice) {
      const auth0Url = new URL("/auth/login", window.location.origin);
      auth0Url.searchParams.set("returnTo", auth0BridgeReturnTo(next ?? null));
      if (desktopChoice.mode === "signup") auth0Url.searchParams.set("screen_hint", "signup");

      const accountSwitchUrl = new URL("/api/auth/account-switch", window.location.origin);
      if (next) accountSwitchUrl.searchParams.set("next", next);

      return (
        <DesktopSignInOptions
          mode={desktopChoice.mode}
          selectAccount={desktopChoice.selectAccount}
          inWindowHref={(desktopChoice.selectAccount ? accountSwitchUrl : auth0Url).toString()}
          onBack={() => setDesktopChoice(null)}
        />
      );
    }

    return (
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => setDesktopChoice({ mode, selectAccount: false })}
          className="focus-ring flex w-full min-h-control items-center justify-center rounded-xl bg-site-accent px-4 text-center text-sm font-medium text-site-ground transition-colors duration-150 hover:bg-site-accentLight [@media(pointer:coarse)]:min-h-control-touch"
        >
          {mode === "signup" ? "Create the account" : "Sign in to the console"}
        </button>
        {selectAccount && mode === "login" ? (
          <button
            type="button"
            onClick={() => setDesktopChoice({ mode, selectAccount: true })}
            className="focus-ring flex w-full min-h-control items-center justify-center rounded-xl border border-site-hair bg-site-panel px-4 text-center text-sm font-medium text-site-ink transition-colors duration-150 hover:bg-site-panel/70 [@media(pointer:coarse)]:min-h-control-touch"
          >
            Use a different account
          </button>
        ) : null}
      </div>
    );
  }

  if (platform === "web") {
    const auth0Url = new URL("/auth/login", window.location.origin);
    auth0Url.searchParams.set("returnTo", auth0BridgeReturnTo(next ?? null));
    if (mode === "signup") auth0Url.searchParams.set("screen_hint", "signup");

    const accountSwitchUrl = new URL("/api/auth/account-switch", window.location.origin);
    if (next) accountSwitchUrl.searchParams.set("next", next);

    return (
      <div className="space-y-2">
        <a
          href={auth0Url.toString()}
          className="focus-ring flex w-full min-h-control items-center justify-center rounded-xl bg-site-accent px-4 text-center text-sm font-medium text-site-ground transition-colors duration-150 hover:bg-site-accentLight [@media(pointer:coarse)]:min-h-control-touch"
        >
          {mode === "signup" ? "Create the account" : "Sign in to the console"}
        </a>
        {selectAccount && mode === "login" ? (
          <a
            href={accountSwitchUrl.toString()}
            className="focus-ring flex w-full min-h-control items-center justify-center rounded-xl border border-site-hair bg-site-panel px-4 text-center text-sm font-medium text-site-ink transition-colors duration-150 hover:bg-site-panel/70 [@media(pointer:coarse)]:min-h-control-touch"
          >
            Use a different account
          </a>
        ) : null}
      </div>
    );
  }

  async function startAndroidLogin(forceAccountSelection = false) {
    setError(null);
    try {
      await NativeAuth.startLogin({
        mode,
        selectAccount: forceAccountSelection,
      });
    } catch {
      setError("Secure app sign-in could not be started. Please try again.");
    }
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => void startAndroidLogin()}
        className="focus-ring flex w-full min-h-control items-center justify-center rounded-xl border border-site-hair bg-site-panel px-4 text-sm font-medium text-site-ink transition-colors duration-150 hover:bg-site-panel/70 [@media(pointer:coarse)]:min-h-control-touch"
      >
        {mode === "signup"
          ? "Create account securely in Tenvik"
          : "Continue securely in Tenvik app"}
      </button>
      {selectAccount && mode === "login" ? (
        <button
          type="button"
          onClick={() => void startAndroidLogin(true)}
          className="focus-ring flex w-full min-h-control items-center justify-center rounded-xl border border-site-hair bg-transparent px-4 text-sm font-medium text-site-muted transition-colors duration-150 hover:bg-site-panel/70 hover:text-site-ink [@media(pointer:coarse)]:min-h-control-touch"
        >
          Use a different account
        </button>
      ) : null}
      {error ? (
        <p role="alert" className="text-center text-xs text-site-copper">
          {error}
        </p>
      ) : null}
    </div>
  );
}
