import Link from "next/link";
import { notFound } from "next/navigation";
import { requireIdentity } from "@/lib/auth";
import { membershipForSlug } from "@/lib/organisations";
import { getPrisma, withTenant } from "@/lib/db";
import { can, type StaffRole } from "@/lib/routes";
import { PlatformMpesaCheckout } from "./mpesa-checkout";
import { derivePlatformSubscriptionState } from "@/lib/platform/subscription";
import { trialDaysLeft } from "@/lib/platform/trial";

export const dynamic = "force-dynamic";

function money(amountMinor: bigint, currency: string): string {
  return new Intl.NumberFormat("en-KE", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(Number(amountMinor) / 100);
}

function date(value: Date | null): string {
  return value
    ? value.toLocaleDateString("en-KE", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      })
    : "—";
}

export default async function WorkspaceSubscriptionPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const session = await requireIdentity();
  const { slug } = await params;
  const membership = await membershipForSlug(session.identityId, slug);
  if (!membership) notFound();
  // Every role can open this page — it is where the platform sends staff
  // when the trial ends and the console locks. Only roles that may manage
  // billing see the M-Pesa checkout; the others get a notice telling them
  // who to ask.
  const canPay = can(membership.role as StaffRole, "manageBilling");

  const [details, identity] = await Promise.all([
    withTenant(membership.tenantId, async (tx) => {
      const subscription = await tx.platformSubscription.findFirst({
        where: { tenantId: membership.tenantId },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        include: { planVersion: true },
      });
      const trial = await tx.platformTrial.findUnique({
        where: { tenantId: membership.tenantId },
      });
      const latestPayment = await tx.platformPayment.findFirst({
        where: { tenantId: membership.tenantId },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: {
          id: true,
          status: true,
          amountMinor: true,
          currency: true,
          checkoutRequestId: true,
          mpesaReceiptNumber: true,
          failureReason: true,
          createdAt: true,
          settledAt: true,
        },
      });
      return { subscription, trial, latestPayment };
    }),
    getPrisma().identity.findUnique({
      where: { id: session.identityId },
      select: { phone: true },
    }),
  ]);

  const subscription = details.subscription;
  const plan = subscription?.planVersion;
  const state = subscription
    ? derivePlatformSubscriptionState({
        status: subscription.status,
        trialEndsAt: details.trial?.endsAt ?? null,
        trialConvertedAt: details.trial?.convertedAt ?? null,
        currentPeriodEnd: subscription.currentPeriodEnd,
      })
    : "unassigned";
  const latestPayment = details.latestPayment
    ? {
        ...details.latestPayment,
        amountMinor: details.latestPayment.amountMinor.toString(),
        createdAt: details.latestPayment.createdAt.toISOString(),
        settledAt: details.latestPayment.settledAt?.toISOString() ?? null,
      }
    : null;

  return (
    <div className="mx-auto max-w-3xl">
      <p className="text-[12px] text-site-faint">
        <Link href={`/workspaces/${slug}`} className="hover:text-site-accent">
          ← {membership.tenantName}
        </Link>
      </p>
      <h1 className="mt-2 bg-gradient-to-r from-site-accent to-site-ink bg-clip-text text-[28px] font-semibold tracking-[-0.015em] text-transparent">
        Tenvik subscription
      </h1>
      <p className="mt-2 text-[13px] leading-6 text-site-muted">
        Your subscription to the Tenvik platform. This is separate from the internet packages and customer payments your ISP manages.
      </p>

      {!subscription || !plan ? (
        <>
          <h2 className="mb-3 mt-6 border-t border-site-hair pt-4 text-base font-semibold tracking-tight text-transparent bg-clip-text bg-gradient-to-r from-site-accent to-site-ink first:mt-0 first:border-0 first:pt-0">
            No Tenvik plan assigned
          </h2>
          <p className="text-[13px] leading-6 text-site-muted">Choose a published plan from the pricing page before continuing.</p>
          <Link href="/pricing" className="mt-4 inline-flex rounded-xl bg-site-accent px-4 py-2.5 text-[12px] font-semibold text-site-ground">
            View Tenvik plans
          </Link>
        </>
      ) : (
        <>
          <h2 className="mb-3 mt-6 border-t border-site-hair pt-4 text-base font-semibold tracking-tight text-transparent bg-clip-text bg-gradient-to-r from-site-accent to-site-ink first:mt-0 first:border-0 first:pt-0">
            Current plan
          </h2>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-site-faint">Current plan</p>
              <h3 className="mt-2 text-[22px] font-semibold text-site-ink">{plan.name}</h3>
              <p className="mt-1 text-[12px] text-site-muted">Up to {plan.includedSubscribers.toLocaleString("en-KE")} subscribers</p>
            </div>
            <div className="text-right">
              <p className="text-[20px] font-semibold tabular-nums text-site-ink">{money(plan.basePriceMinor, plan.currency)}</p>
              <p className="mt-1 text-[11px] text-site-faint">per month</p>
            </div>
          </div>
          <dl className="mt-5 grid gap-4 border-t border-site-hair pt-4 sm:grid-cols-3">
            <div><dt className="text-[11px] text-site-faint">Subscription status</dt><dd className="mt-1 text-[13px] font-medium capitalize text-site-ink">{subscription.status.replace(/_/g, " ")}</dd></div>
            <div><dt className="text-[11px] text-site-faint">Trial ends</dt><dd className="mt-1 text-[13px] font-medium text-site-ink">{date(details.trial?.endsAt ?? null)}</dd></div>
            <div><dt className="text-[11px] text-site-faint">Paid period ends</dt><dd className="mt-1 text-[13px] font-medium text-site-ink">{date(subscription.currentPeriodEnd)}</dd></div>
          </dl>

          {state === "trialing" ? (
            (() => {
              const endsAt =
                details.trial?.endsAt ?? subscription.currentPeriodEnd;
              const daysLeft = endsAt ? trialDaysLeft(endsAt) : 0;
              return (
                <>
                  <h2 className="mb-3 mt-6 border-t border-site-hair pt-4 text-base font-semibold tracking-tight text-transparent bg-clip-text bg-gradient-to-r from-site-accent to-site-ink first:mt-0 first:border-0 first:pt-0">
                    {plan.name} premium trial
                  </h2>
                  <p className="text-[13px] leading-6 text-site-muted">
                    Your 14-day premium trial is active.{" "}
                    {daysLeft > 0
                      ? `${daysLeft} day${daysLeft === 1 ? "" : "s"} left`
                      : "It ends today"}
                    {endsAt ? ` · ends ${date(endsAt)}.` : "."} When the trial
                    ends, payment opens here and you pay to keep using the
                    platform.
                  </p>
                </>
              );
            })()
          ) : state === "expired" || state === "past_due" ? (
            <div className="mt-5">
              <h2 className="mb-3 mt-6 border-t border-site-hair pt-4 text-base font-semibold tracking-tight text-transparent bg-clip-text bg-gradient-to-r from-site-accent to-site-ink first:mt-0 first:border-0 first:pt-0">
                Your trial has ended — pay to continue
              </h2>
              <p className="mb-4 text-[13px] leading-6 text-site-muted">
                The platform is locked until the subscription is paid. Pay with
                M-Pesa below and access reopens as soon as the payment settles.
              </p>
              {canPay ? (
                <PlatformMpesaCheckout
                  slug={slug}
                  initialPhone={identity?.phone ?? ""}
                  amountLabel={money(plan.basePriceMinor, plan.currency)}
                  initialPayment={latestPayment}
                />
              ) : (
                <p className="rounded-xl border border-site-hair bg-site-ground/70 p-4 text-[13px] leading-6 text-site-muted">
                  Your account cannot take this payment. Ask an admin or manager
                  in this workspace to open this page and complete the M-Pesa
                  payment. Access reopens for everyone once it settles.
                </p>
              )}
            </div>
          ) : state === "active" ? (
            <>
              <h2 className="mb-3 mt-6 border-t border-site-hair pt-4 text-base font-semibold tracking-tight text-transparent bg-clip-text bg-gradient-to-r from-site-accent to-site-ink first:mt-0 first:border-0 first:pt-0">
                Subscription active
              </h2>
              <p className="text-[13px] leading-6 text-site-muted">Your Tenvik platform subscription is active through {date(subscription.currentPeriodEnd)}.</p>
            </>
          ) : (
            <>
              <h2 className="mb-3 mt-6 border-t border-site-hair pt-4 text-base font-semibold tracking-tight text-transparent bg-clip-text bg-gradient-to-r from-site-accent to-site-ink first:mt-0 first:border-0 first:pt-0">
                {state.replace(/_/g, " ")}
              </h2>
              <p className="text-[13px] leading-6 text-site-muted">Online payment for this subscription state is not available yet. Contact Tenvik support if you need help.</p>
            </>
          )}
        </>
      )}
    </div>
  );
}