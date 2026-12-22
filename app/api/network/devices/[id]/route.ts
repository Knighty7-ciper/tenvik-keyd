import { NextResponse } from "next/server";
import { json } from "@/lib/http";
import { apiPermission } from "@/lib/auth";
import { audit, auditContext } from "@/lib/audit";
import { withTenant } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function DELETE(request: Request, { params }: { params: { id: string } }) {
  const auth = await apiPermission("manageNetwork");
  if (!auth.ok) return json({ error: auth.error }, { status: auth.status });
  const { session } = auth;

  const device = await withTenant(session.tenantId, (tx) =>
    tx.nasDevice.findFirst({
      where: { id: params.id, tenantId: session.tenantId },
      select: { id: true, name: true },
    }),
  );

  if (!device) {
    return json({ error: "that router is not registered" }, { status: 404 });
  }

  await withTenant(session.tenantId, (tx) =>
    tx.nasDevice.delete({ where: { id: params.id } }),
  );

  await audit(
    auditContext(session, request),
    "router.deleted",
    "nas_device",
    params.id,
    { before: { name: device.name } },
  );

  return json({ ok: true, id: params.id });
}