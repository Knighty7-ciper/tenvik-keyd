import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { load } from "@/lib/safe-load";
import { loadHome } from "@/lib/console/home";
import { readSubscriberAllowance } from "@/lib/platform/allowance";
import { Home } from "@/components/console/home";
import { EmptyState, Panel } from "@/components/platform/ui";
import { platformFocusRing } from "@/lib/platform/tokens";

export const dynamic = "force-dynamic";

/**
 * The operator home page.
 *
 * Answers what a reception or office team asks first: what can I do now,
 * how many customers are on service, are the routers working, and what is
 * waiting for someone. Every number comes from one tenant-scoped read of
 * live data; an empty area is shown as empty, and a failed read says so.
 */
export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ denied?: string }>;
}) {
  const { denied } = await searchParams;
  const session = await requireStaff("/dashboard");

  const [homeSrc, allowanceSrc] = await Promise.all([
    load(loadHome(session)),
    load(readSubscriberAllowance(session.tenantId)),
  ] as const);

  return (
    <div className="space-y-5">
      {denied && (
        <div
          role="status"
          className="rounded-xl border border-platform-warn/35 bg-platform-warn/10 px-4 py-2.5 text-[13px] text-platform-warn"
        >
          Your role cannot open that page.
        </div>
      )}

      {allowanceSrc.ok && allowanceSrc.value.state !== "within" && (
        <div
          role="status"
          className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-[13px] ${
            allowanceSrc.value.state === "over"
              ? "border-platform-danger/35 bg-platform-danger/10 text-platform-danger"
              : "border-platform-warn/35 bg-platform-warn/10 text-platform-warn"
          }`}
        >
          <span>
            {allowanceSrc.value.state === "over"
              ? `Your plan is full (${allowanceSrc.value.used} of ${allowanceSrc.value.limit} subscribers). New subscribers are on hold until you remove some or change plan.`
              : `You are over your plan by ${allowanceSrc.value.used - allowanceSrc.value.limit} subscribers. Change plan by ${allowanceSrc.value.graceEndsAt?.toISOString().slice(0, 10)}.`}
          </span>
          <Link
            href="/pricing"
            className={`shrink-0 rounded-md px-1.5 py-0.5 font-semibold underline underline-offset-2 hover:no-underline ${platformFocusRing}`}
          >
            See plans
          </Link>
        </div>
      )}

      {homeSrc.ok ? (
        <Home data={homeSrc.value} />
      ) : (
        <>
          <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.02em] text-platform-ink sm:text-[30px]">
            Home
          </h1>
          <Panel title="Could not load this page">
            <EmptyState
              title="Live data is unavailable"
              message="No numbers are shown because the read failed. Reload the page to try again."
              action={
                <a
                  href="/dashboard"
                  className={`rounded-lg border border-platform-line px-3 py-1.5 text-[12.5px] font-medium text-platform-ink hover:border-platform-accent/60 ${platformFocusRing}`}
                >
                  Reload
                </a>
              }
            />
          </Panel>
        </>
      )}
    </div>
  );
}
