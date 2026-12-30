import type { Metadata } from "next";
import Link from "next/link";
import { TenvikMark } from "@/components/site";
import { validNativeState } from "@/lib/native-auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Return to Tenvik",
  description: "Finish signing in to the Tenvik app.",
  robots: { index: false, follow: false },
};

function deepLinkFor(code: string, state: string): string | null {
  if (!validNativeState(state) || !/^[A-Za-z0-9_-]{43,128}$/.test(code)) {
    return null;
  }
  const link = new URL("tenvik://auth/callback");
  link.searchParams.set("code", code);
  link.searchParams.set("state", state);
  return link.toString();
}

/**
 * The browser lands here after signing in for a native app.
 *
 * It is a real page on purpose: browsers block a server redirect to a
 * custom scheme, so the app-link button below is a click the operator
 * makes, not an automatic navigation. The desktop app also collects the
 * session on its own by polling, so most operators can simply close the
 * tab once the app comes forward.
 */
export default async function SignInCompletePage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string; state?: string }>;
}) {
  const params = await searchParams;
  const deepLink = deepLinkFor(params.code ?? "", params.state ?? "");

  return (
    <main className="flex min-h-svh items-center justify-center bg-site-raised p-6">
      <section
        aria-labelledby="sign-in-complete-title"
        className="w-full max-w-sm rounded-xl border border-site-hair bg-site-panel p-6 shadow-site sm:p-8"
      >
        <Link href="/" className="mb-8 flex items-center gap-2.5">
          <TenvikMark />
          <span className="text-[15px] font-semibold tracking-tight text-site-ink">
            Tenvik
          </span>
        </Link>

        {deepLink ? (
          <>
            <p className="site-label">Sign-in complete</p>
            <h1
              id="sign-in-complete-title"
              className="display mt-3 text-[28px] leading-tight text-site-ink"
            >
              You&apos;re signed in.
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-site-muted">
              Go back to the Tenvik app to continue. If the app is open, it
              finishes signing in on its own within a few seconds and comes
              forward — you can then close this tab.
            </p>
            <a
              href={deepLink}
              className="focus-ring mt-6 flex min-h-12 w-full items-center justify-center rounded-xl bg-site-accent px-5 text-sm font-semibold text-site-ground transition-colors hover:bg-site-accentLight"
            >
              Open Tenvik
            </a>
            <p className="mt-4 text-center text-xs leading-relaxed text-site-faint">
              If nothing happens, open the Tenvik app from your desktop.
            </p>
          </>
        ) : (
          <>
            <p className="site-label">Sign-in link</p>
            <h1
              id="sign-in-complete-title"
              className="display mt-3 text-[28px] leading-tight text-site-ink"
            >
              This sign-in link has expired.
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-site-muted">
              Open the Tenvik app and start signing in again. The link only
              works for a couple of minutes after you finish signing in.
            </p>
            <Link
              href="/desktop"
              className="focus-ring mt-6 flex min-h-12 w-full items-center justify-center rounded-xl border border-site-hair bg-transparent px-5 text-sm font-semibold text-site-ink transition-colors hover:bg-site-raised"
            >
              Back to Tenvik
            </Link>
          </>
        )}
      </section>
    </main>
  );
}
