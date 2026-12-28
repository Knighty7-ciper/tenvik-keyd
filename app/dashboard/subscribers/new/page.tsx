import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { listPlans, listNasDevices, listSites } from "@/lib/data";
import { withTenant } from "@/lib/db";
import { SubscriberForm } from "@/components/subscriber-form";
import { load, loadTogether } from "@/lib/safe-load";
import { TRIAL_DAYS } from "@/lib/billing/trial";
import {
  EmptyState,
  PageHeader,
  Panel,
} from "@/components/platform/ui";
import { platformFocusRing, shellTokens } from "@/lib/platform/tokens";

export const dynamic = "force-dynamic";

export default async function NewSubscriberPage({
  searchParams,
}: {
  searchParams: Promise<{ accessType?: string }>;
}) {
  const { accessType } = await searchParams;
  const fixedAccessType =
    accessType === "pppoe" || accessType === "hotspot" ? accessType : undefined;
  const session = await requireStaff("/dashboard/subscribers/new");

  const loaded = await loadTogether([
    listPlans(session),
    listSites(session),
    listNasDevices(session),
  ] as const);

  const header = (
    <PageHeader
      title="Add subscriber"
      description="Create the customer account and their internet login."
      actions={
        <Link
          href="/dashboard/subscribers"
          className={`${shellTokens.buttonSecondary} ${platformFocusRing}`}
        >
          Back to subscribers
        </Link>
      }
    />
  );

  if (!loaded.ok) {
    return (
      <div className="space-y-5">
        {header}
        <Panel title="Could not load the form">
          <EmptyState
            title="Form data is unavailable"
            message="Packages or sites could not be read. Reload the page to try again."
            action={
              <Link
                href="/dashboard/subscribers/new"
                className={`${shellTokens.buttonSecondary} ${platformFocusRing}`}
              >
                Reload
              </Link>
            }
          />
        </Panel>
      </div>
    );
  }

  const [plans, sites, devices] = loaded.value;

  // Fill in the next number in the operator's series. If this small read
  // fails, leave the field blank and let the operator type one.
  const lastRead = await load(
    withTenant(session.tenantId, (tx) =>
      tx.customer.findFirst({
        where: {
          tenantId: session.tenantId,
          accountNumber: { startsWith: "ACC-" },
        },
        orderBy: { accountNumber: "desc" },
        select: { accountNumber: true },
      }),
    ),
  );
  const lastNumber = lastRead.ok
    ? Number.parseInt(
        (lastRead.value?.accountNumber ?? "ACC-0000").replace("ACC-", ""),
        10,
      )
    : Number.NaN;
  const nextAccountNumber = lastRead.ok
    ? `ACC-${String((Number.isFinite(lastNumber) ? lastNumber : 0) + 1).padStart(4, "0")}`
    : "";

  return (
    <div className="space-y-5">
      {header}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <SubscriberForm
          trialDays={TRIAL_DAYS}
          fixedAccessType={fixedAccessType}
          nextAccountNumber={nextAccountNumber}
          plans={plans.map((plan) => ({
            id: plan.id,
            name: plan.name,
            priceMinor: Number(plan.priceMinor),
          }))}
          sites={sites.map((site) => ({
            id: site.id,
            name: site.name,
            region: site.region,
          }))}
          routers={devices.map((device) => ({
            id: device.id,
            name: device.name,
          }))}
        />

        <aside className="space-y-4">
          <Panel title="What happens next">
            <ol className="space-y-3 text-[13px] text-platform-muted">
              <li className="flex gap-3">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-platform-accent/10 text-[11.5px] font-semibold text-platform-accent">
                  1
                </span>
                <span>The customer account and internet login are saved.</span>
              </li>
              <li className="flex gap-3">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-platform-accent/10 text-[11.5px] font-semibold text-platform-accent">
                  2
                </span>
                <span>The system tries to set up the login on the router.</span>
              </li>
              <li className="flex gap-3">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-platform-accent/10 text-[11.5px] font-semibold text-platform-accent">
                  3
                </span>
                <span>Book an installation if the customer needs a visit.</span>
              </li>
            </ol>
          </Panel>

          <div className="rounded-2xl border border-platform-warn/35 bg-platform-warn/[0.07] px-4 py-3 text-[12.5px] leading-relaxed text-platform-ink">
            <span className="font-semibold">Copy the internet login after saving.</span>{" "}
            <span className="text-platform-muted">
              The password is shown on the success panel. Give both details to
              the customer.
            </span>
          </div>
        </aside>
      </div>
    </div>
  );
}
