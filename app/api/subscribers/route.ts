import { NextResponse } from "next/server";
import { json } from "@/lib/http";
import { z } from "zod";
import { apiPermission, apiStaff } from "@/lib/auth";
import { can } from "@/lib/routes";
import { audit, auditContext } from "@/lib/audit";
import { withTenant } from "@/lib/db";
import { advancePeriod } from "@/lib/billing/proration";
import { encryptCredential } from "@/lib/credentials";
import {
  isAcceptableRadiusPassword,
} from "@/lib/radius/password";
import { trialEndDate, TRIAL_DAYS } from "@/lib/billing/trial";
import { emitEventInTx } from "@/lib/webhooks";
import { normaliseAccessUsername } from "@/lib/access-accounts";
import { syncSubscriptionToRadius } from "@/lib/radius/sync";

import { resolveSubscriptionProvisioningTarget } from "@/lib/radius/target";
import { enforceSubscriberAllowance } from "@/lib/platform/allowance";
import { normalisePhone } from "@/lib/phone";
import { canCreateRecurringSubscription } from "@/lib/plans/availability";

const Body = z.object({
  fullName: z.string().min(1),
  firstName: z.string().trim().max(120).optional(),
  lastName: z.string().trim().max(120).optional(),
  accountNumber: z.string().optional(),
  phone: z.preprocess(
    (value) =>
      typeof value === "string" && value.trim()
        ? normalisePhone(value)
        : value,
    z
      .string()
      .regex(
        /^254\d{9}$/,
        "Enter a phone number like 0712 345 678, 254712345678 or +254712345678",
      )
      .optional()
      .or(z.literal("")),
  ),
  email: z.string().email().optional().or(z.literal("")),
  planId: z.string().uuid(),
  location: z.string().optional(),
  latitude: z.coerce.number().min(-90).max(90).optional(),
  longitude: z.coerce.number().min(-180).max(180).optional(),
  isStaff: z.boolean().optional(),
  startTrial: z.boolean().optional(),
  trialAutoConvert: z.boolean().optional(),
  radiusUsername: z.string().trim().min(3).max(64),
  radiusPassword: z.string().min(8),
  siteId: z.string().uuid().optional(),
  connectionType: z
    .enum(["fiber", "wireless", "fixed_wireless", "hotspot"])
    .optional(),
  accessType: z.enum(["pppoe", "hotspot"]).optional(),
  authAuthority: z.enum(["automatic", "freeradius", "router_local"]).default("router_local"),
  nasDeviceId: z.string().uuid().optional(),
});

export async function GET(req: Request) {
  const session = await apiStaff();
  if (!session) {
    return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  }
  if (!can(session.role, "manageSubscribers") && !can(session.role, "viewBilling")) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const url = new URL(req.url);
  const requested = Number(url.searchParams.get("limit") ?? 100);
  const limit = Number.isFinite(requested)
    ? Math.min(Math.max(requested, 1), 200)
    : 100;

  const subs = await withTenant(session.tenantId, (tx) =>
    tx.subscription.findMany({
      take: limit,
      orderBy: { updatedAt: "desc" },
      include: { customer: true, plan: true },
    }),
  );

  return json(subs);
}

export async function POST(req: Request) {
  const auth = await apiPermission("manageSubscribers");
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  const session = auth.session;

  const allowance = await enforceSubscriberAllowance(session.tenantId);
  if (allowance.state === "over") {
    return json(
      {
        error: `This workspace is over its ${allowance.tier.name} allowance of ${allowance.limit} subscribers (${allowance.used} on the book), and the grace period has ended. Remove a subscriber or move up a plan to add another. Existing subscribers are not affected.`,
      },
      { status: 402 },
    );
  }

  const form = await req.formData();
  const parsed = Body.safeParse({
    fullName: form.get("fullName"),
    firstName: (form.get("firstName") as string) || undefined,
    lastName: (form.get("lastName") as string) || undefined,
    accountNumber: (form.get("accountNumber") as string) || undefined,
    phone: (form.get("phone") as string) || undefined,
    email: form.get("email") || undefined,
    planId: form.get("planId"),
    location: form.get("location") || undefined,
    latitude: (form.get("latitude") as string) || undefined,
    longitude: (form.get("longitude") as string) || undefined,
    isStaff: form.get("isStaff") === "1",
    startTrial: form.get("startTrial") === "1",
    trialAutoConvert: form.get("trialAutoConvert") === "1",
    radiusUsername: (form.get("radiusUsername") as string) || undefined,
    radiusPassword: (form.get("radiusPassword") as string) || undefined,
    siteId: (form.get("siteId") as string) || undefined,
    connectionType: (form.get("connectionType") as string) || undefined,
    accessType: (form.get("accessType") as string) || undefined,
    authAuthority: (form.get("authAuthority") as string) || "router_local",
    nasDeviceId: (form.get("nasDeviceId") as string) || undefined,
  });

  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return NextResponse.json(
      { error: `${issue.path.join(".")}: ${issue.message}` },
      { status: 400 },
    );
  }

  const input = parsed.data;
  const now = new Date();
  const startedAt = Date.now();

  const planPolicy = await withTenant(session.tenantId, (tx) =>
    tx.plan.findFirst({
      where: { id: input.planId, tenantId: session.tenantId },
      select: { onlineTimeLimitSeconds: true },
    }),
  );

  if (planPolicy) {
    await resolveSubscriptionProvisioningTarget(session.tenantId, {
      accessType: (input.accessType ?? "pppoe") === "hotspot" ? "hotspot" : "pppoe",
      authAuthority: input.authAuthority,
      onlineTimeLimitSeconds: planPolicy.onlineTimeLimitSeconds,
      siteId: input.siteId ?? null,
      nasDeviceId: input.nasDeviceId ?? null,
    });


  }

  let accountNumber = input.accountNumber?.trim() ?? "";
  if (!accountNumber) {
    const last = await withTenant(session.tenantId, (tx) =>
      tx.customer.findFirst({
        where: { tenantId: session.tenantId, accountNumber: { startsWith: "ACC-" } },
        orderBy: { accountNumber: "desc" },
        select: { accountNumber: true },
      }),
    );
    const lastNumber = Number.parseInt(
      (last?.accountNumber ?? "ACC-0000").replace("ACC-", ""),
      10,
    );
    const next = Number.isFinite(lastNumber) ? lastNumber + 1 : 1;
    accountNumber = `ACC-${String(next).padStart(4, "0")}`;
  }

  if (!input.radiusPassword) {
    return NextResponse.json(
      { error: "A PPPoE password is required. The platform does not generate one." },
      { status: 400 },
    );
  }
  if (!isAcceptableRadiusPassword(input.radiusPassword)) {
    return NextResponse.json(
      {
        error:
          "That PPPoE password is too short, or is a single character " +
          "repeated. Use at least 8 characters.",
      },
      { status: 400 },
    );
  }
  const password = input.radiusPassword;

  const result = await withTenant(session.tenantId, async (tx) => {
    const plan = await tx.plan.findFirst({
      where: { id: input.planId, tenantId: session.tenantId },
    });
    if (!plan) return { error: "Plan not found" };
    const accessType = input.accessType ?? "pppoe";
    if (!canCreateRecurringSubscription(plan, accessType)) {
      return { error: "This package is not available for recurring sales over the selected access method." };
    }

    const existing = await tx.customer.findFirst({
      where: {
        tenantId: session.tenantId,
        accountNumber,
      },
    });
    if (existing) return { error: "Account number already in use" };

    const isTrial = Boolean(input.startTrial);

    if (!input.radiusUsername) {
      return {
        error: "A PPPoE username is required. The platform does not derive one.",
      };
    }
    const radiusUsername = normaliseAccessUsername(input.radiusUsername);

    if (radiusUsername.length < 3) {
      return {
        error:
          "That PPPoE username is too short. Use at least three letters or digits.",
      };
    }

    const usernameClash = await tx.subscription.findFirst({
      where: { tenantId: session.tenantId, radiusUsername },
      select: { id: true },
    });
    if (usernameClash) {
      return { error: "That PPPoE username is already in use." };
    }

    const parts = input.fullName.trim().split(/\s+/).filter(Boolean);
    const derivedFirst = parts[0] ?? null;
    const derivedLast = parts.length > 1 ? parts.slice(1).join(" ") : null;

    const customer = await tx.customer.create({
      data: {
        tenantId: session.tenantId,
        accountNumber,
        fullName: input.fullName,
        firstName: input.firstName ?? derivedFirst,
        lastName: input.lastName ?? derivedLast,
        phone: input.phone || null,
        email: input.email || null,
        location: input.location || null,
        latitude: input.latitude ?? null,
        longitude: input.longitude ?? null,
        isStaff: Boolean(input.isStaff),
        status: "active",
      },
    });

    const { start, end } = advancePeriod(now, "month");

    const subscription = await tx.subscription.create({
      data: {
        tenantId: session.tenantId,
        customerId: customer.id,
        planId: plan.id,
        nasDeviceId: input.nasDeviceId ?? null,
        status: "active",
        cycleAnchor: now,
        currentPeriodStart: start,
        currentPeriodEnd: end,
        radiusUsername,
        accessType,
        authAuthority: input.authAuthority,
        connectionType: input.connectionType ?? null,
        siteId: input.siteId ?? null,
        radiusPassword: encryptCredential(
          session.tenantId,
          "radius_password",
          password,
        ),
        isTrial,
        trialEndsAt: isTrial ? trialEndDate(now, TRIAL_DAYS) : null,
        trialAutoConvert: isTrial ? Boolean(input.trialAutoConvert) : false,
        autoRenew: true,
      },
    });

    await tx.jobQueue.create({
      data: {
        id: crypto.randomUUID(),
        kind: "provision_subscription",
        payload: { subscriptionId: subscription.id },
        idempotencyKey: `provision:${subscription.id}`,
        tenantId: session.tenantId,
      },
    });

    await emitEventInTx(tx, session.tenantId, "subscriber.created", {
      customerId: customer.id,
      subscriptionId: subscription.id,
      accountNumber,
      fullName: customer.fullName,
      planName: plan.name,
      isTrial,
      status: subscription.status,
    });

    return { subscription, customer, plan };
  });

  if ("error" in result && result.error) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }

  let router: { ok: boolean; error?: string } | null = null;
  try {
    const provisioned = await syncSubscriptionToRadius(
      session.tenantId,
      result.subscription!.id,
      input.nasDeviceId ?? null,
    );
    router = {
      ok: provisioned.ok,
      ...(provisioned.reason ? { error: provisioned.reason } : {}),
    };
  } catch (error) {
    router = {
      ok: false,
      error: error instanceof Error ? error.message : "Network provisioning failed.",
    };
  }

  await audit(
    auditContext(session, req),
    "subscriber.created",
    "subscription",
    result.subscription!.id,
    {
      after: {
        accountNumber,
        planId: result.plan!.id,
        siteId: result.subscription!.siteId ?? null,
        connectionType: result.subscription!.connectionType ?? null,
        accessType: result.subscription!.accessType,
        routerWritten: router?.ok ?? false,
        durationMs: Date.now() - startedAt,
      },
    },
  );

  return NextResponse.json(
    {
      id: result.subscription!.id,
      accountNumber,
      radiusUsername: result.subscription!.radiusUsername,
      radiusPassword: password,
      router,
      authAuthority: input.authAuthority,
      durationMs: Date.now() - startedAt,
    },
    { status: 201 },
  );
}
