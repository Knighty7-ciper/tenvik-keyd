"use client";

import { useEffect } from "react";

/**
 * THE ERROR BOUNDARY FOR EVERY PAGE.
 *
 * Without this file a thrown error in a page renders Next.js's default
 * screen — "Application error: a server-side exception has occurred" — with
 * no hint of what failed and no way back. An operator cannot report that,
 * and we cannot fix it.
 *
 * So this catches it, shows the reference number Next.js prints in the
 * server log, and offers one button that retries the page.
 *
 * A redirect is not an error. The router signals a redirect by throwing,
 * and this boundary must let that pass through, or every sign-in redirect
 * would stop on this screen instead of moving the operator on.
 */
export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("A Tenvik page failed:", error);
  }, [error]);

  if (error.digest?.startsWith("NEXT_REDIRECT")) throw error;

  return (
    <div className="flex min-h-[70vh] items-center justify-center bg-zinc-950 px-6 py-16 text-zinc-200">
      <div className="w-full max-w-xl rounded-panel border border-zinc-800 bg-zinc-900 p-7">
        <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-zinc-500">
          Page error
        </p>
        <h1 className="mt-3 text-[24px] font-semibold leading-tight tracking-[-0.01em] text-zinc-50">
          This page could not be built.
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-zinc-400">
          The server refused this page. Nothing you entered was saved. Try
          again, and if it happens every time, send us the reference below.
        </p>
        {error.digest ? (
          <p className="mt-4 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-[12px] text-zinc-400">
            Reference: {error.digest}
          </p>
        ) : null}
        <div className="mt-6 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={reset}
            className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-zinc-950 transition-colors hover:bg-emerald-400"
          >
            Try again
          </button>
          <a
            href="/dashboard"
            className="rounded-lg border border-zinc-700 px-4 py-2 text-sm font-semibold text-zinc-200 transition-colors hover:bg-zinc-800"
          >
            Back to the dashboard
          </a>
        </div>
      </div>
    </div>
  );
}
