import { NextResponse } from "next/server";
import {
  apiIdentity,
  createSession,
  requestContext,
  sessionCookieOptions,
  SESSION_COOKIE_NAME,
} from "@/lib/auth";
import { landingFor } from "@/lib/landing";
import { getPrisma } from "@/lib/db";
import {
  chooseOrganisation,
  organisationsFor,
  recordOrganisationUse,
  staffFor,
} from "@/lib/identity";
import { ensurePersonalWorkspace } from "@/lib/organisations";

export const dynamic = "force-dynamic";

/**
 * Put a signed-in person straight into a workspace.
 *
 * A session with no workspace is an older signup or a removed membership.
 * Instead of showing a chooser, this makes sure the person has a workspace
 * (creating one with the 14-day premium trial when they have none), pins the
 * session to it, and sends them to the platform.
 */
export async function GET(request: Request) {
  const session = await apiIdentity();
  if (!session) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const organisations = await organisationsFor(session.identityId);
  let chosen = chooseOrganisation(organisations, null);

  if (!chosen) {
    const identity = await getPrisma().identity.findUnique({
      where: { id: session.identityId },
      select: { email: true, fullName: true, phone: true },
    });
    if (!identity) {
      return NextResponse.redirect(new URL("/login", request.url));
    }

    const workspace = await ensurePersonalWorkspace({
      identityId: session.identityId,
      email: identity.email,
      fullName: identity.fullName,
      phone: identity.phone,
    });
    if (!workspace || "error" in workspace) {
      const url = new URL("/login", request.url);
      url.searchParams.set(
        "error",
        workspace && "error" in workspace
          ? workspace.error
          : "We could not set up your workspace. Try again in a moment.",
      );
      return NextResponse.redirect(url);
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
  }

  const staff = await staffFor(session.identityId, chosen.tenantId);
  if (!staff || staff.status !== "active") {
    const url = new URL("/login", request.url);
    url.searchParams.set("error", "Your access to that workspace is not active.");
    return NextResponse.redirect(url);
  }

  const ctx = await requestContext();
  const { token, expiresAt } = await createSession({
    identityId: session.identityId,
    staffUserId: staff.id,
    tenantId: chosen.tenantId,
    ...ctx,
  });
  await recordOrganisationUse(session.identityId, chosen.tenantId);

  const res = NextResponse.redirect(
    new URL(await landingFor(chosen.tenantId), request.url),
  );
  res.cookies.set(SESSION_COOKIE_NAME, token, sessionCookieOptions(expiresAt));
  return res;
}
