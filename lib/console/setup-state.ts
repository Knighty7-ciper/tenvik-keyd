/**
 * One answer to "how far has this organisation got".
 *
 * The setup page, the floating guide and the API all read this, so they
 * cannot disagree. Before this there were three evaluators — the setup
 * page, a five-step card on the dashboard, and the dock — each counting
 * things slightly differently.
 *
 * A step is done when the platform OBSERVED the thing, not when the
 * operator submitted a form:
 *
 *   router    a router is registered and ready for the platform
 *   customer  a package exists and somebody is on it
 *   money     live M-Pesa credentials, or the operator said they will
 *             record payments by hand
 */

import { withTenant } from "@/lib/db";
import { readMpesaSettings } from "@/lib/mpesa-settings";
import { readSettings, saveSettings } from "@/lib/settings";

export const SETUP_SECTION = "setup" as const;

export type SetupAct = "router" | "pppoe" | "hotspot" | "money" | "done";

export interface SetupEvidence {
  organisationName: string | null;
  sites: number;
  routers: number;
  provisioned: number;
  failed: number;
  plans: number;
  customers: number;
  activeSubscriptions: number;
  pppoeSubscriptions: number;
  hotspotSubscriptions: number;
  hotspotRouters: number;
  hotspotPlans: number;
  mpesaLive: boolean;
  mpesaSandbox: boolean;
}

export interface SetupStep {
  key: SetupAct;
  title: string;
  detail: string;
  href: string;
  done: boolean;
  optional?: boolean;
}

export interface SetupState {
  act: SetupAct;
  steps: SetupStep[];
  done: number;
  total: number;
  evidence: SetupEvidence;
  completedAt: string | null;
}

export async function readSetupState(tenantId: string): Promise<SetupState> {
  const [tenant, counts, mpesa, section] = await Promise.all([
    withTenant(tenantId, (tx) =>
      tx.tenant.findUnique({
        where: { id: tenantId },
        select: { name: true },
      }),
    ),
    withTenant(tenantId, async (tx) => {
      const [
        sites,
        routers,
        provisioned,
        failed,
        plans,
        hotspotPlans,
        hotspotRouters,
        customers,
        activeSubscriptions,
        pppoeSubscriptions,
        hotspotSubscriptions,
      ] = await Promise.all([
        tx.site.count({ where: { isActive: true } }),
        tx.nasDevice.count({ where: { isActive: true } }),
        tx.radiusProvision.count({ where: { state: "applied" } }),
        tx.radiusProvision.count({ where: { state: "failed" } }),
        tx.plan.count({ where: { isActive: true } }),
        tx.plan.count({ where: { isActive: true, isHotspot: true } }),
        tx.nasDevice.count({ where: { isActive: true, hotspotPortal: true } }),
        tx.customer.count(),
        tx.subscription.count({ where: { status: "active" } }),
        tx.subscription.count({
          where: { status: "active", accessType: "pppoe" },
        }),
        tx.subscription.count({
          where: { status: "active", accessType: "hotspot" },
        }),
      ]);

      return {
        sites,
        routers,
        provisioned,
        failed,
        plans,
        hotspotPlans,
        hotspotRouters,
        customers,
        activeSubscriptions,
        pppoeSubscriptions,
        hotspotSubscriptions,
      };
    }),
    readMpesaSettings(tenantId),
    readSettings(tenantId, SETUP_SECTION),
  ]);

  const stored = section as {
    completedAt?: string | null;
    mpesaSkipped?: boolean;
    pppoeSkipped?: boolean;
    hotspotSkipped?: boolean;
  };

  const mpesaLive = Boolean(
    mpesa.environment === "production" &&
      mpesa.paybill.trim() &&
      mpesa.consumerKey.trim() &&
      mpesa.hasConsumerSecret &&
      mpesa.hasPasskey,
  );

  const routerDone = counts.routers > 0;
  const pppoeDone =
    counts.pppoeSubscriptions > 0 || stored.pppoeSkipped === true;
  // The hotspot is set up when a router points at the portal and a package
  // is on sale. Waiting for a paying hotspot customer made an operator with
  // a working portal read "Not configured" until somebody happened to buy.
  const hotspotReady = counts.hotspotRouters > 0 && counts.hotspotPlans > 0;
  const hotspotDone =
    counts.hotspotSubscriptions > 0 ||
    hotspotReady ||
    stored.hotspotSkipped === true;
  const moneyDone = mpesaLive || stored.mpesaSkipped === true;

  const evidence: SetupEvidence = {
    organisationName: tenant?.name ?? null,
    sites: counts.sites,
    routers: counts.routers,
    provisioned: counts.provisioned,
    failed: counts.failed,
    plans: counts.plans,
    customers: counts.customers,
    activeSubscriptions: counts.activeSubscriptions,
    pppoeSubscriptions: counts.pppoeSubscriptions,
    hotspotSubscriptions: counts.hotspotSubscriptions,
    hotspotRouters: counts.hotspotRouters,
    hotspotPlans: counts.hotspotPlans,
    mpesaLive,
    mpesaSandbox: mpesa.environment === "sandbox",
  };

  const steps: SetupStep[] = [
    {
      key: "router",
      title: "Connect your router",
      detail: routerDone
        ? "Router registered"
        : "No router yet",
      href: "/dashboard/network",
      done: routerDone,
    },
    {
      key: "pppoe",
      title: "PPPoE accounts",
      detail: pppoeDone
        ? `${counts.pppoeSubscriptions} active`
        : counts.plans > 0
          ? "Package ready, nobody on it"
          : "No package yet",
      href: "/dashboard/subscribers/new",
      done: pppoeDone,
      optional: true,
    },
    {
      key: "hotspot",
      title: "Hotspot portal",
      detail: hotspotDone
        ? counts.hotspotSubscriptions > 0
          ? `${counts.hotspotSubscriptions} active`
          : stored.hotspotSkipped === true
            ? "Skipped"
            : "Router ready, no customer yet"
        : counts.hotspotRouters > 0
          ? "Router ready, no package on sale"
          : counts.hotspotPlans > 0
            ? "Package on sale, router not pointed here"
            : "Not configured",
      href: "/dashboard/hotspot",
      done: hotspotDone,
      optional: true,
    },
    {
      key: "money",
      title: "Take M-Pesa",
      detail: moneyDone
        ? mpesaLive
          ? "Live credentials saved"
          : "Recording payments by hand"
        : "Not configured",
      href: "/dashboard/settings",
      done: moneyDone,
      optional: true,
    },
  ];

  const next = steps.find((step) => !step.done);

  return {
    act: next ? (next.key as SetupAct) : "done",
    steps,
    // The dock and the guide list every step, so the count covers every
    // step. Counting only the required one showed "1 of 1 done" while the
    // guide still asked for the rest.
    done: steps.filter((step) => step.done).length,
    total: steps.length,
    evidence,
    completedAt: stored.completedAt ?? null,
  };
}

/** The operator said they will record payments by hand. */
export async function skipMpesaInSetup(tenantId: string): Promise<void> {
  await saveSettings(tenantId, SETUP_SECTION, { mpesaSkipped: true });
}

/** The operator said they will not use PPPoE. */
export async function skipPppoeInSetup(tenantId: string): Promise<void> {
  await saveSettings(tenantId, SETUP_SECTION, { pppoeSkipped: true });
}

/** The operator said they will not use the hotspot portal. */
export async function skipHotspotInSetup(tenantId: string): Promise<void> {
  await saveSettings(tenantId, SETUP_SECTION, { hotspotSkipped: true });
}

/** The run is over: record when, so the dock stops asking. */
export async function completeSetup(tenantId: string): Promise<void> {
  await saveSettings(tenantId, SETUP_SECTION, {
    completedAt: new Date().toISOString(),
  });
}
