import { NextResponse } from "next/server";
import { BUDGETS, clientAddress, limit } from "@/lib/rate-limit";
import { claimNativePolledHandoff } from "@/lib/native-auth";
import { landingFor } from "@/lib/landing";

export const dynamic = "force-dynamic";

/**
 * Lets the desktop app collect the session a browser sign-in produced.
 *
 * The browser cannot reliably hand the sign-in back through `tenvik://`,
 * so the desktop process polls here while its PKCE attempt is pending.
 * Only the device holding the verifier can claim the session.
 */
export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin) {
    return NextResponse.json({ error: "invalid_origin" }, { status: 403 });
  }

  const limited = await limit(req, BUDGETS.general);
  if (limited) return limited;

  let body: { state?: unknown; verifier?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  }

  if (typeof body.state !== "string" || typeof body.verifier !== "string") {
    return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  }

  const outcome = await claimNativePolledHandoff({
    state: body.state,
    verifier: body.verifier,
    userAgent: req.headers.get("user-agent"),
    ipAddress: clientAddress(req),
  });

  if (outcome.status === "invalid") {
    return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  }

  if (outcome.status === "pending") {
    return NextResponse.json({ status: "pending" }, { status: 202 });
  }

  const redirectTo = outcome.tenantId
    ? await landingFor(outcome.tenantId)
    : "/workspaces";

  return NextResponse.json({
    status: "ready",
    token: outcome.token,
    expiresAt: outcome.expiresAt.toISOString(),
    redirectTo,
  });
}
