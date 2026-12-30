import { json } from "@/lib/http";
import { apiPermission } from "@/lib/auth";
import { audit, auditContext } from "@/lib/audit";
import { withTenant } from "@/lib/db";

export const dynamic = "force-dynamic";

function prismaCode(error: unknown): string | null {
  if (!error || typeof error !== "object" || !("code" in error)) return null;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? code : null;
}

/**
 * Delete a router without deleting its subscribers or voucher batches.
 * Subscription and voucher-batch links are restrict foreign keys, so they
 * must be detached before the router row can be removed.
 */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await apiPermission("manageNetwork");
  if (!auth.ok) return json({ error: auth.error }, { status: auth.status });
  const { session } = auth;
  const { id } = await params;

  try {
    const device = await withTenant(session.tenantId, async (tx) => {
      const existing = await tx.nasDevice.findFirst({
        where: { id, tenantId: session.tenantId },
        select: {
          id: true,
          name: true,
          _count: { select: { subscriptions: true, voucherBatches: true } },
        },
      });

      if (!existing) return null;

      await tx.subscription.updateMany({
        where: { tenantId: session.tenantId, nasDeviceId: existing.id },
        data: { nasDeviceId: null },
      });
      await tx.voucherBatch.updateMany({
        where: { tenantId: session.tenantId, nasDeviceId: existing.id },
        data: { nasDeviceId: null },
      });
      await tx.nasDevice.delete({ where: { id: existing.id } });

      return existing;
    });

    if (!device) {
      return json({ error: "that router is not registered" }, { status: 404 });
    }

    await audit(
      auditContext(session, request),
      "router.deleted",
      "nas_device",
      id,
      {
        before: {
          name: device.name,
          detachedSubscriptions: device._count.subscriptions,
          detachedVoucherBatches: device._count.voucherBatches,
        },
      },
    );

    return json({ ok: true, id });
  } catch (error) {
    const code = prismaCode(error);
    if (code === "P2003") {
      return json(
        {
          error:
            "This router is still linked to another record. Remove that link, then try again.",
        },
        { status: 409 },
      );
    }
    if (code === "P2025") {
      return json({ error: "that router is not registered" }, { status: 404 });
    }
    throw error;
  }
}
