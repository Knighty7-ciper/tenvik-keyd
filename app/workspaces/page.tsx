import { redirect } from "next/navigation";
import { requireIdentity } from "@/lib/auth";
import { landingFor } from "@/lib/landing";

export const dynamic = "force-dynamic";

/**
 * There is no workspace chooser any more.
 *
 * Signing up creates a workspace and opens the platform, and switching
 * workspaces happens from the workspace menu inside the platform. Anything
 * that still points here is sent straight into the platform.
 */
export default async function WorkspacesPage() {
  const session = await requireIdentity();
  if (session.tenantId) {
    redirect(await landingFor(session.tenantId));
  }
  redirect("/api/auth/ensure-workspace");
}
