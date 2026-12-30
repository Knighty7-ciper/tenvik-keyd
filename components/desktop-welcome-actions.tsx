"use client";

import { useEffect, useState } from "react";
import { DesktopSignInOptions } from "@/components/desktop-signin-options";
import type { DesktopSignInMode } from "@/lib/desktop-bridge";

const inWindowHrefFor = (mode: DesktopSignInMode) =>
  mode === "signup"
    ? "/auth/login?screen_hint=signup&returnTo=%2Fdesktop"
    : "/auth/login?returnTo=%2Fdesktop";

export function DesktopWelcomeActions() {
  const [isDesktop, setIsDesktop] = useState(false);
  const [mode, setMode] = useState<DesktopSignInMode | null>(null);

  useEffect(() => {
    setIsDesktop(Boolean(window.tenvikDesktop));
  }, []);

  if (isDesktop && mode) {
    return (
      <DesktopSignInOptions
        mode={mode}
        inWindowHref={inWindowHrefFor(mode)}
        onBack={() => setMode(null)}
      />
    );
  }

  if (isDesktop) {
    return (
      <div className="space-y-3">
        <button
          type="button"
          onClick={() => setMode("signup")}
          className="focus-ring flex min-h-12 w-full items-center justify-center rounded-xl bg-site-accent px-5 text-sm font-semibold text-site-ground transition-colors hover:bg-site-accentLight"
        >
          Get started — create an account
        </button>
        <button
          type="button"
          onClick={() => setMode("login")}
          className="focus-ring flex min-h-12 w-full items-center justify-center rounded-xl border border-site-hair bg-transparent px-5 text-sm font-semibold text-site-ink transition-colors hover:bg-site-raised"
        >
          Sign in
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <a
        href={inWindowHrefFor("signup")}
        className="focus-ring flex min-h-12 w-full items-center justify-center rounded-xl bg-site-accent px-5 text-sm font-semibold text-site-ground transition-colors hover:bg-site-accentLight"
      >
        Get started — create an account
      </a>
      <a
        href={inWindowHrefFor("login")}
        className="focus-ring flex min-h-12 w-full items-center justify-center rounded-xl border border-site-hair bg-transparent px-5 text-sm font-semibold text-site-ink transition-colors hover:bg-site-raised"
      >
        Sign in
      </a>
    </div>
  );
}
