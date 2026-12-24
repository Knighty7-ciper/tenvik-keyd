import { json } from "@/lib/http";
import { apiPermission } from "@/lib/auth";

export const dynamic = "force-dynamic";

/**
 * New connector enrollment is frozen while Tenvik moves to direct RouterOS
 * access over a site VPN. Existing connectors keep working on their own
 * tokens through the heartbeat, poll, operations and bindings routes.
 */
export async function POST() {
  const auth = await apiPermission("manageNetwork");
  if (!auth.ok) return json({ error: auth.error }, { status: auth.status });

  return json({
    error: "connector_enrollment_frozen",
    message:
      "New Windows connector enrollment is closed. Use the Tenvik desktop app's direct RouterOS setup over the site VPN instead.",
  }, { status: 410 });
}
