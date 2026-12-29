import Link from "next/link";

import { requireStaff } from "@/lib/auth";
import { readSetupState } from "@/lib/console/setup-state";
import { ConnectFlow } from "@/components/console/connect-flow";
import { PageHeader } from "@/components/platform/ui";
import { platformFocusRing, shellTokens } from "@/lib/platform/tokens";

export const dynamic = "force-dynamic";

/**
 * Connect.
 *
 * This used to be six numbered steps, each with a sentence of prose and
 * two of them optional, which read as a long job and confirmed nothing.
 * It is three acts now, and every one of them is settled by something the
 * platform observed.
 */
export default async function SetupPage() {
  const session = await requireStaff("/dashboard/setup");
  const state = await readSetupState(session.tenantId);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Setup guide"
        description={
          state.act === "done"
            ? "Everything is on the network."
            : "Connect, then choose PPPoE or hotspot."
        }
        actions={
          <Link
            href="/dashboard/network"
            className={`${shellTokens.buttonSecondary} ${platformFocusRing}`}
          >
            Routers
          </Link>
        }
      />
      <ConnectFlow initial={state} />
    </div>
  );
}
