import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { can } from "@/lib/routes";
import { listNasDevices } from "@/lib/data";
import { withTenant } from "@/lib/db";
import { PageHeader } from "@/components/ui";
import { PanelProblem } from "@/components/panel-status";
import { loadTogether } from "@/lib/safe-load";


import { DeviceDiscoveryCard } from "@/components/device-discovery";

import { CheckCircleIcon } from "@/components/icons";

export const dynamic = "force-dynamic";

/**
 * The network.
 *
 * A place, three steps, and what has happened: site, router, connector.
 * The page shows where the operator is in that path and gives one control
 * that moves them forward. Everything else — the router console, the
 * connector card, the read-only checks — sits under it and stays quiet
 * until it is needed.
 */
export default async function NetworkPage() {
  const session = await requireStaff("/dashboard/network");
  const loaded = await loadTogether([
    listNasDevices(session),
    withTenant(session.tenantId, (tx) =>
      tx.site.findMany({
        where: { isActive: true },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      }),
    ),
  ] as const);

  if (!loaded.ok) {
    return (
      <>
        <PageHeader
          title="Network"
          description="Your routers, what Tenvik can write into them, and the checks that prove it."
        />
        <PanelProblem label="Network" />
      </>
    );
  }

  const [devices, sites] = loaded.value;

  const tenant = await withTenant(session.tenantId, (tx) =>
    tx.tenant.findUnique({
      where: { id: session.tenantId },
      select: { radiusServerIp: true },
    }),
  );

  const steps = [
    {
      label: "A site",
      detail:
        sites.length === 0
          ? "Where the router sits"
          : `${sites.length} ${sites.length === 1 ? "site" : "sites"}`,
      done: sites.length > 0,
    },
    {
      label: "A router",
      detail:
        devices.length === 0
          ? "Found and adopted"
          : `${devices.length} ${devices.length === 1 ? "router" : "routers"}`,
      done: devices.length > 0,
    },
  ];

  const done = steps.filter((step) => step.done).length;

  return (
    <>
      <PageHeader
        title={devices.length === 0 ? "Connect a router" : "Network"}
        description={
          devices.length === 0
            ? "Find the MikroTik, adopt it, and you are ready for subscribers."
            : "Your routers, what Tenvik can write into them, and the checks that prove it."
        }
        action={
          <div className="flex items-center gap-3">
            <Link
              href="/dashboard/sites/manage"
              className="text-xs font-medium text-emerald-400 hover:text-emerald-300"
            >
              Sites
            </Link>
            <Link
              href="/dashboard/settings"
              className="text-xs font-medium text-emerald-400 hover:text-emerald-300"
            >
              Settings
            </Link>
          </div>
        }
      />

      {/* Where you are. Three ticks, no prose. */}
      <section className="mb-4 border-t border-zinc-800">
        <div className="grid sm:grid-cols-3">
          {steps.map((step, index) => (
            <div
              key={step.label}
              className={`flex items-start gap-3 border-zinc-800 px-4 py-3.5 ${
                index > 0 ? "border-t sm:border-l sm:border-t-0" : ""
              }`}
            >
              <span
                className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full border text-[11px] font-medium ${
                  step.done
                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-400"
                    : "border-zinc-700 text-zinc-500"
                }`}
              >
                {step.done ? <CheckCircleIcon className="h-4 w-4" /> : index + 1}
              </span>
              <span className="min-w-0">
                <span className="block text-[13px] font-medium text-zinc-100">
                  {step.label}
                </span>
                <span className="mt-0.5 block truncate text-[11.5px] text-zinc-500">
                  {step.detail}
                </span>
              </span>
            </div>
          ))}
        </div>
        <div className="flex items-center gap-3 border-t border-zinc-800 px-4 py-2">
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-zinc-800">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all"
              style={{ width: `${(done / steps.length) * 100}%` }}
            />
          </div>
          <span className="text-[11px] text-zinc-500">
            {done} of {steps.length}
          </span>
        </div>
      </section>

      <div className="mb-4">
        <DeviceDiscoveryCard canManageNetwork={can(session.role, "manageNetwork")} />
      </div>


    </>
  );
}
