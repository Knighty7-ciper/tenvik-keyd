import { cookies } from "next/headers";
import { auth0 } from "@/lib/auth0";
import { createNativeHandoff, createNativePollHandoff } from "@/lib/native-auth";
import { parseNativeIntentCookie } from "@/lib/native-auth-intent";
import {
  createSession,
  requestContext,
  requestedOrganisationSlug,
  sessionCookieOptions,
  SESSION_COOKIE_NAME,
} from "@/lib/auth";
import { recordLoginAttempt } from "@/lib/audit";
import { getPrisma } from "@/lib/db";
import { landingFor } from "@/lib/landing";
import { ensurePersonalWorkspace } from "@/lib/organisations";
import { PLATFORM_TIERS } from "@/lib/platform/plans";
import { seeOther } from "@/lib/http";
import { clientAddress } from "@/lib/rate-limit";
import { safeReturnTo } from "@/lib/return-to";
import {
  chooseOrganisation,
  Auth0IdentityConflict,
  ensureAuth0Identity,
  normaliseEmail,
  organisationsFor,
  recordOrganisationUse,
  staffFor,
} from "@/lib/identity";

export const dynamic = "force-dynamic";

const NATIVE_INTENT_COOKIE = "tenvik_native_login";

async function nativeIntent(req: Request) {
  const cookieStore = await cookies();
  const raw = cookieStore.get(NATIVE_INTENT_COOKIE)?.value;
  const callbackNonce = new URL(req.url).searchParams.get("native_intent");
  return parseNativeIntentCookie(raw, callbackNonce);
}

/**
 * Sends the browser to an HTTPS page after a native sign-in.
 *
 * Browsers ignore a server redirect to a custom scheme unless the operator
 * clicks it, so the bridge must never rely on one. The completion page
 * offers an "Open Tenvik" app-link button the operator can click, and the
 * desktop app also collects the session on its own by polling.
 */
function nativeHandoffRedirect(
  req: Request,
  code: string,
  state: string,
) {
  const completion = new URL("/sign-in-complete", req.url);
  completion.searchParams.set("code", code);
  completion.searchParams.set("state", state);
  const response = seeOther(completion);
  response.cookies.set(NATIVE_INTENT_COOKIE, "", {
    httpOnly: true,
    secure: new URL(req.url).protocol === "https:",
    sameSite: "lax",
    path: "/api/auth/bridge",
    maxAge: 0,
  });
  return response;
}

function signInFailure(req: Request, message: string, next: string | null) {
  const url = new URL("/login", req.url);
  url.searchParams.set("error", message);
  if (next) url.searchParams.set("next", next);
  return seeOther(url);
}

/**
 * The plan picked on the pricing page, carried through signup.
 *
 * Only a real published tier is accepted: the value arrives in a query
 * string, and the page that created the workspace still checks the plan
 * against the database.
 */
function requestedTrialPlan(
  next: string | null,
): { planCode: "starter" | "growth"; planVersion: number } | null {
  if (!next) return null;
  try {
    const url = new URL(next, "https://tenvik.invalid");
    if (url.pathname !== "/workspaces") return null;
    const code = url.searchParams.get("plan");
    const version = Number(url.searchParams.get("version"));
    const tier = PLATFORM_TIERS.find(
      (item) => item.code === code && item.version === version,
    );
    return tier ? { planCode: tier.code, planVersion: tier.version } : null;
  } catch {
    return null;
  }
}

function phoneOnboardingUrl(
  req: Request,
  next: string | null,
  nativeNonce: string | null,
): URL {
  const url = new URL("/onboarding/phone", req.url);
  if (next) url.searchParams.set("next", next);
  if (nativeNonce) url.searchParams.set("native_intent", nativeNonce);
  return url;
}

/**
 * Turns a verified Auth0 sign-in into the platform session.
 *
 * Auth0 has already checked the password. This route refuses anything
 * Auth0 has not verified, links the person to the identity by their
 * verified email, and then applies the platform's organisation rules.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const next = safeReturnTo(url.searchParams.get("next"));
  // A phone number is account detail, not a condition of entry. The
  // onboarding page offers a skip, and this is where that skip is
  // honoured before the session is created.
  const skipPhone = url.searchParams.get("skip_phone") === "1";
  const auth = await auth0.getSession();
  const user = auth?.user;

  if (!user?.email || !user.sub) {
    // The Auth0 session could not be read. Clear the stale SSO session on
    // the way out, otherwise the next sign-in silently reuses it and loops
    // back here without showing a credential prompt.
    console.error("auth bridge: no Auth0 user on callback");
    const logoutUrl = new URL("/auth/logout", req.url);
    logoutUrl.searchParams.set(
      "returnTo",
      "/login?error=" +
        encodeURIComponent("Sign-in did not complete. Enter your credentials again."),
    );
    return seeOther(logoutUrl);
  }

  if (!user.email_verified) {
    return signInFailure(
      req,
      "Verify your email address first. Check your inbox for the link, then sign in again.",
      next,
    );
  }

  const email = normaliseEmail(user.email);
  const ip = clientAddress(req);
  const userAgent = req.headers.get("user-agent");
  let identityId: string;
  try {
    identityId = await ensureAuth0Identity({
      auth0UserId: user.sub,
      email,
      fullName: user.name ?? email,
    });
  } catch (error) {
    if (error instanceof Auth0IdentityConflict) {
      return signInFailure(req, error.message, next);
    }
    throw error;
  }

  const native = await nativeIntent(req);
  const identity = await getPrisma().identity.findUnique({
    where: { id: identityId },
    select: { phone: true },
  });
  if (!identity?.phone && !skipPhone) {
    return seeOther(phoneOnboardingUrl(req, next, native?.nonce ?? null));
  }

  const ctx = await requestContext();

  const organisations = await organisationsFor(identityId);
  let chosen: ReturnType<typeof chooseOrganisation> = chooseOrganisation(
    organisations,
    await requestedOrganisationSlug(),
  );
  let nextTarget = next;

  if (!chosen) {
    // First sign-in: set up the workspace straight away, so the operator
    // lands inside the platform on a 14-day premium trial. There is no
    // workspace chooser and no account screen in the way.
    const plan = requestedTrialPlan(next);
    const workspace = await ensurePersonalWorkspace({
      identityId,
      email,
      fullName: user.name ?? email,
      phone: identity?.phone ?? null,
      ...(plan ?? {}),
    });
    if (!workspace || "error" in workspace) {
      return signInFailure(
        req,
        workspace && "error" in workspace
          ? workspace.error
          : "We could not set up your workspace. Try again in a moment.",
        next,
      );
    }
    chosen = {
      tenantId: workspace.tenantId,
      tenantName: workspace.slug,
      tenantSlug: workspace.slug,
      role: "admin",
      status: "active",
      lastUsedAt: null,
      tenantStatus: "active",
    };
    if (nextTarget && nextTarget.startsWith("/workspaces")) nextTarget = null;
  }

  const staff = await staffFor(identityId, chosen.tenantId);
  if (!staff || staff.status !== "active") {
    await recordLoginAttempt({
      tenantId: chosen.tenantId,
      email,
      ip,
      userAgent,
      ok: false,
      reason: "disabled",
    });
    return signInFailure(
      req,
      "Your access to that workspace is not active.",
      next,
    );
  }

  if (native) {
    const code = await createNativeHandoff({
      identityId,
      challenge: native.challenge,
      state: native.state,
      platform: native.platform,
      tenantId: chosen.tenantId,
      staffUserId: staff.id,
    });

    if (native.platform === "desktop") {
      await createNativePollHandoff({
        identityId,
        code,
        challenge: native.challenge,
        state: native.state,
      });
    }

    await getPrisma().staffUser.update({
      where: { id: staff.id },
      data: { lastLoginAt: new Date() },
    });
    await recordOrganisationUse(identityId, chosen.tenantId);
    await recordLoginAttempt({
      tenantId: chosen.tenantId,
      email,
      ip,
      userAgent,
      ok: true,
    });

    return nativeHandoffRedirect(req, code, native.state);
  }

  const { token, expiresAt } = await createSession({
    identityId,
    staffUserId: staff.id,
    tenantId: chosen.tenantId,
    ...ctx,
  });

  await getPrisma().staffUser.update({
    where: { id: staff.id },
    data: { lastLoginAt: new Date() },
  });
  await recordOrganisationUse(identityId, chosen.tenantId);
  await recordLoginAttempt({
    tenantId: chosen.tenantId,
    email,
    ip,
    userAgent,
    ok: true,
  });

  const res = seeOther(
    new URL(nextTarget ?? (await landingFor(chosen.tenantId)), req.url),
  );
  res.cookies.set(SESSION_COOKIE_NAME, token, sessionCookieOptions(expiresAt));
  return res;
}
