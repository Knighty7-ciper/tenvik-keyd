import type { Metadata } from "next";
import Link from "next/link";
import { requireIdentity } from "@/lib/auth";
import { organisationSummaries } from "@/lib/organisations";
import { getPrisma } from "@/lib/db";
import { EmailForm } from "./email-form";
import { SessionList } from "./session-list";
import { LeaveOrganisation } from "./leave-organisation";
import { DeleteAccountForm } from "./delete-form";
import { SectionLabel } from "@/components/analytics-panels";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Account — Tenvik",
  description: "Your Tenvik account: your credential, your address, your sessions.",
};

/**
 * The account.
 *
 * THE ACCOUNT IS PLATFORM-LEVEL
 *
 * Sign-in belongs to Auth0, so what remains here is what belongs to the
 * person rather than to an organisation: the address, the phone, the
 * sessions, and leaving an organisation.
 *
 * IT IS NOT THE CONSOLE
 *
 * The console is scoped to one organisation. This page is about the
 * person, and it is reachable from every organisation.
 */
export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<{ delete?: string; deleteError?: string }>;
}) {
  const params = await searchParams;
  const session = await requireIdentity();

  const prisma = getPrisma();

  const identity = await prisma.identity.findUnique({
    where: { id: session.identityId },
    select: {
      id: true,
      email: true,
      fullName: true,
      phone: true,
      emailVerifiedAt: true,
      createdAt: true,
    },
  });

  const organisations = await organisationSummaries(session.identityId);

  const sessions = await prisma.session.findMany({
    where: { identityId: session.identityId, revokedAt: null },
    select: {
      id: true,
      tenantId: true,
      userAgent: true,
      ipAddress: true,
      createdAt: true,
      expiresAt: true,
    },
    orderBy: { createdAt: "desc" },
  });

  return (
    <div className="mx-auto max-w-3xl">
      <p className="text-[12px] text-zinc-500">Account</p>
      <h1 className="mt-1.5 bg-gradient-to-br from-zinc-50 to-zinc-400 bg-clip-text text-[28px] font-semibold tracking-[-0.015em] text-transparent">
        Your account.
      </h1>
      <p className="mt-1.5 text-[13px] text-zinc-500">
        One account, and every workspace you operate.
      </p>

      <SectionLabel>Details</SectionLabel>
      <dl className="grid gap-x-6 gap-y-3 text-[13px] sm:grid-cols-3">
        <div>
          <dt className="text-zinc-500">Name</dt>
          <dd className="mt-0.5 text-zinc-100">{identity?.fullName}</dd>
        </div>
        <div>
          <dt className="text-zinc-500">Email</dt>
          <dd className="mt-0.5 text-zinc-100">
            {identity?.email}
            {identity?.emailVerifiedAt ? null : (
              <span className="ml-2 text-[11.5px] text-amber-400">
                not verified
              </span>
            )}
          </dd>
        </div>
        <div>
          <dt className="text-zinc-500">Phone</dt>
          <dd className="mt-0.5 text-zinc-100">
            {identity?.phone ?? "—"}
          </dd>
        </div>
      </dl>

      <SectionLabel>Email address</SectionLabel>
      <p className="mb-3 text-[13px] leading-relaxed text-zinc-500">
        We send separate verification links to your current and new email
        addresses. Both mailboxes must confirm before the sign-in email changes.
      </p>
      <EmailForm currentEmail={identity?.email ?? ""} />

      <SectionLabel>Signed-in devices</SectionLabel>
      <p className="mb-3 text-[13px] leading-relaxed text-zinc-500">
        Every session is a row in the database, so it can be killed here, now.
      </p>
      <SessionList
        sessions={sessions.map((row) => ({
          id: row.id,
          tenantId: row.tenantId,
          userAgent: row.userAgent,
          ipAddress: row.ipAddress,
          createdAt: row.createdAt.toISOString(),
          expiresAt: row.expiresAt.toISOString(),
          current: row.id === session.sessionId,
        }))}
      />

      <SectionLabel>Your workspaces</SectionLabel>
      <p className="mb-3 text-[13px] leading-relaxed text-zinc-500">
        Leaving a workspace removes your access to it. Your other workspaces
        are unaffected.
      </p>
      {organisations.length === 0 ? (
        <p className="text-[13px] text-zinc-500">
          You are not in a workspace.{" "}
          <Link href="/workspaces" className="text-emerald-400 hover:underline">
            Create one
          </Link>
          .
        </p>
      ) : (
        <LeaveOrganisation
          organisations={organisations.map((organisation) => ({
            tenantId: organisation.tenantId,
            name: organisation.name,
            role: organisation.role,
          }))}
        />
      )}

      <SectionLabel>Delete account</SectionLabel>
      <DeleteAccountForm
        currentEmail={identity?.email ?? ""}
        confirmMode={params.delete === "confirm"}
        error={
          params.deleteError === "reauth"
            ? "The fresh Auth0 sign-in did not complete. Please try again."
            : params.deleteError === "identity"
              ? "The Auth0 account did not match this Tenvik identity."
              : params.deleteError === "expired"
                ? "The deletion confirmation expired. Start again."
                : null
        }
      />
    </div>
  );
}
