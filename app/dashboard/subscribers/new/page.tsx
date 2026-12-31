import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { listPlans, listNasDevices, listSites } from "@/lib/data";
import { SubscriberForm } from "@/components/subscriber-form";
import { loadTogether } from "@/lib/safe-load";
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

  return (
    <div className="space-y-5">
      {header}

      <div className="max-w-4xl">
        <SubscriberForm
          trialDays={TRIAL_DAYS}
          fixedAccessType={fixedAccessType}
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
      </div>
    </div>
  );
}
