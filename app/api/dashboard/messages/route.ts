import { z } from "zod";
import { requireStaff } from "@/lib/auth";
import { withTenant } from "@/lib/db";
import { seeOther } from "@/lib/http";

export const dynamic = "force-dynamic";

const CustomerId = z.string().uuid();
const ReplyBody = z.string().trim().min(1).max(4000);

export async function POST(req: Request) {
  const session = await requireStaff("/dashboard/messages");
  const form = await req.formData();

  const customerId = CustomerId.safeParse(form.get("customerId"));
  const intent = String(form.get("intent") ?? "reply");
  const rawPage = Number.parseInt(String(form.get("page") ?? "1"), 10);
  const page =
    Number.isFinite(rawPage) && rawPage > 1 ? Math.min(rawPage, 100000) : 1;

  const back = (params: Record<string, string>) => {
    const url = new URL("/dashboard/messages", req.url);
    if (page > 1) url.searchParams.set("page", String(page));
    for (const [key, value] of Object.entries(params)) {
      url.searchParams.set(key, value);
    }
    return seeOther(url);
  };

  if (!customerId.success) {
    return back({ error: "Customer not found." });
  }
  const targetCustomerId = customerId.data;

  // Verify the customer belongs to this tenant before reading or replying.
  const customer = await withTenant(session.tenantId, (tx) =>
    tx.customer.findFirst({
      where: { tenantId: session.tenantId, id: targetCustomerId },
      select: { id: true },
    }),
  );

  if (!customer) {
    return back({ error: "Customer not found." });
  }

  // Marking a thread as read is an explicit act. Opening the page must not
  // quietly clear the unread badge while the message is still waiting for
  // an answer.
  if (intent === "read") {
    await withTenant(session.tenantId, (tx) =>
      tx.portalMessage.updateMany({
        where: {
          tenantId: session.tenantId,
          customerId: targetCustomerId,
          sender: "customer",
          readAt: null,
        },
        data: { readAt: new Date() },
      }),
    );
    return back({ customer: targetCustomerId, read: "1" });
  }

  const parsed = ReplyBody.safeParse(form.get("body"));
  if (!parsed.success) {
    return back({ customer: targetCustomerId, error: "Please write a reply." });
  }

  await withTenant(session.tenantId, async (tx) => {
    await tx.portalMessage.create({
      data: {
        tenantId: session.tenantId,
        customerId: targetCustomerId,
        sender: "operator",
        body: parsed.data,
      },
    });

    // A reply is an answer, so the customer messages it answers are read.
    await tx.portalMessage.updateMany({
      where: {
        tenantId: session.tenantId,
        customerId: targetCustomerId,
        sender: "customer",
        readAt: null,
      },
      data: { readAt: new Date() },
    });
  });

  return back({ customer: targetCustomerId, sent: "1" });
}
