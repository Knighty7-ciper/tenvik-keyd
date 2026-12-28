import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { withTenant } from "@/lib/db";
import { Prisma } from "@prisma/client";
import { MessagePoll } from "@/components/message-poll";
import { ClearStatusParams } from "@/components/clear-status-params";
import {
  EmptyState,
  PageHeader,
  Panel,
  StatusPill,
} from "@/components/platform/ui";
import { formatDateTime, formatDay } from "@/lib/console/format";
import { platformFocusRing, shellTokens } from "@/lib/platform/tokens";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 20;

interface ThreadSummaryRow {
  customerId: string;
  lastAt: Date;
  unreadCount: bigint;
  lastBody: string | null;
  lastSender: string | null;
}

interface MessageRow {
  id: string;
  sender: string;
  body: string;
  createdAt: Date;
  readAt: Date | null;
}

const FIELD =
  "w-full rounded-xl border border-platform-line bg-platform-panel px-3 py-2 text-[13.5px] text-platform-ink placeholder:text-platform-faint outline-none transition focus:border-platform-accent focus:ring-2 focus:ring-platform-accent/15";

/**
 * Messages.
 *
 * Left: conversations, newest first, with unread counts. Right: the chosen
 * conversation and a reply box. Opening the page does not mark messages as
 * read; the operator marks a thread read or replies on purpose.
 */
export default async function MessagesPage({
  searchParams,
}: {
  searchParams: Promise<{
    sent?: string;
    error?: string;
    read?: string;
    page?: string;
    customer?: string;
  }>;
}) {
  const session = await requireStaff("/dashboard/messages");
  const params = await searchParams;

  const parsedPage = Number.parseInt(params.page ?? "1", 10);
  const page =
    Number.isFinite(parsedPage) && parsedPage > 0
      ? Math.min(parsedPage, 100000)
      : 1;
  const skip = (page - 1) * PAGE_SIZE;

  const data = await withTenant(session.tenantId, async (tx) => {
    const summaries = await tx.$queryRaw<ThreadSummaryRow[]>(Prisma.sql`
      WITH latest AS (
        SELECT
          customer_id,
          MAX(created_at) AS last_at,
          COUNT(*) FILTER (WHERE sender = 'customer' AND read_at IS NULL) AS unread_count
        FROM portal_messages
        WHERE tenant_id = ${session.tenantId}::uuid
        GROUP BY customer_id
      ),
      preview AS (
        SELECT DISTINCT ON (customer_id)
          customer_id, body, sender, created_at
        FROM portal_messages
        WHERE tenant_id = ${session.tenantId}::uuid
        ORDER BY customer_id, created_at DESC
      )
      SELECT
        l.customer_id AS "customerId",
        l.last_at AS "lastAt",
        l.unread_count AS "unreadCount",
        p.body AS "lastBody",
        p.sender AS "lastSender"
      FROM latest l
      JOIN preview p ON p.customer_id = l.customer_id
      ORDER BY l.last_at DESC
      LIMIT ${PAGE_SIZE} OFFSET ${skip}
    `);

    const countResult = await tx.$queryRaw<[{ count: bigint }]>(Prisma.sql`
      SELECT COUNT(DISTINCT customer_id) AS count
      FROM portal_messages
      WHERE tenant_id = ${session.tenantId}::uuid
    `);
    const total = Number(countResult[0]?.count ?? 0);

    if (summaries.length === 0) {
      return { threads: [], messages: [], selectedId: null, total };
    }

    const customerIds = summaries.map((summary) => summary.customerId);
    const customers = await tx.customer.findMany({
      where: { tenantId: session.tenantId, id: { in: customerIds } },
      select: { id: true, fullName: true, accountNumber: true },
    });
    const customerMap = new Map(customers.map((customer) => [customer.id, customer]));

    const threads = summaries.map((summary) => {
      const customer = customerMap.get(summary.customerId);
      return {
        customerId: summary.customerId,
        customerName: customer?.fullName ?? "Unknown customer",
        accountNumber: customer?.accountNumber ?? "",
        lastAt: summary.lastAt,
        unread: Number(summary.unreadCount),
        lastBody: summary.lastBody,
        lastSender: summary.lastSender,
      };
    });

    const selected =
      threads.find((thread) => thread.customerId === params.customer) ?? threads[0]!;

    // Only the chosen thread is loaded with its full messages.
    const rawMessages = await tx.$queryRaw<MessageRow[]>(Prisma.sql`
      SELECT
        id, sender, body,
        created_at AS "createdAt",
        read_at AS "readAt"
      FROM portal_messages
      WHERE tenant_id = ${session.tenantId}::uuid
        AND customer_id = ${selected.customerId}::uuid
      ORDER BY created_at DESC
      LIMIT 50
    `);

    return {
      threads,
      messages: rawMessages.reverse(),
      selectedId: selected.customerId,
      total,
    };
  });

  const { threads, messages, selectedId, total } = data;
  const selected = threads.find((thread) => thread.customerId === selectedId) ?? null;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <>
      <MessagePoll />
      <ClearStatusParams />

      <div className="space-y-5">
        <PageHeader
          title="Messages"
          description="Customer messages from the portal and your replies."
        />

        {params.error ? (
          <p
            role="alert"
            className="rounded-xl border border-platform-danger/35 bg-platform-danger/10 px-3.5 py-2.5 text-[13px] text-platform-danger"
          >
            {params.error}
          </p>
        ) : null}

        {params.sent ? (
          <p
            role="status"
            className="rounded-xl border border-platform-ok/35 bg-platform-ok/10 px-3.5 py-2.5 text-[13px] text-platform-ok"
          >
            Reply sent.
          </p>
        ) : null}

        {params.read ? (
          <p
            role="status"
            className="rounded-xl border border-platform-ok/35 bg-platform-ok/10 px-3.5 py-2.5 text-[13px] text-platform-ok"
          >
            Marked as read.
          </p>
        ) : null}

        {threads.length === 0 ? (
          <Panel title="Messages">
            <EmptyState
              title={page > 1 ? "No conversations on this page" : "No messages yet"}
              message={
                page > 1
                  ? "Go back to the first page of conversations."
                  : "When a customer sends a message from the portal, it will show here."
              }
              action={
                page > 1 ? (
                  <Link
                    href="/dashboard/messages"
                    className={`${shellTokens.buttonSecondary} ${platformFocusRing}`}
                  >
                    First page
                  </Link>
                ) : undefined
              }
            />
          </Panel>
        ) : (
          <div className="grid items-start gap-4 lg:grid-cols-[340px_minmax(0,1fr)]">
            <Panel
              title="Conversations"
              description={`${total} ${total === 1 ? "conversation" : "conversations"}`}
            >
              <ul className="space-y-1">
                {threads.map((thread) => {
                  const active = thread.customerId === selectedId;
                  const linkParams = new URLSearchParams({ customer: thread.customerId });
                  if (page > 1) linkParams.set("page", String(page));
                  const preview = thread.lastBody?.replace(/\s+/g, " ").trim() ?? "";
                  return (
                    <li key={thread.customerId}>
                      <Link
                        href={`/dashboard/messages?${linkParams.toString()}`}
                        aria-current={active ? "true" : undefined}
                        scroll={false}
                        className={`block rounded-xl border px-3 py-2.5 transition-colors ${platformFocusRing} ${
                          active
                            ? "border-platform-accent/45 bg-platform-accent/[0.07]"
                            : "border-transparent hover:border-platform-line hover:bg-platform-elevated/70"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span
                            className={`min-w-0 truncate text-[13.5px] font-medium ${
                              active ? "text-platform-accent" : "text-platform-ink"
                            }`}
                          >
                            {thread.customerName}
                          </span>
                          {thread.unread > 0 ? (
                            <StatusPill tone="info" className="shrink-0 px-2 py-0.5 text-[10.5px]">
                              {thread.unread} new
                            </StatusPill>
                          ) : null}
                        </div>
                        <div className="mt-1 flex items-center justify-between gap-2 text-[11.5px] text-platform-faint">
                          <span className="truncate font-mono">{thread.accountNumber}</span>
                          <span className="shrink-0">{formatDay(thread.lastAt)}</span>
                        </div>
                        {preview ? (
                          <p className="mt-1 truncate text-[12px] text-platform-muted">
                            {thread.lastSender === "operator" ? "You: " : ""}
                            {preview}
                          </p>
                        ) : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>

              {totalPages > 1 ? (
                <div className="mt-3 flex items-center justify-between border-t border-platform-line pt-3 text-[12px] text-platform-muted">
                  <span>
                    Page {page} of {totalPages}
                  </span>
                  <div className="flex gap-3">
                    {page > 1 ? (
                      <Link
                        href={`/dashboard/messages?page=${page - 1}`}
                        className={`font-medium text-platform-accent hover:underline ${platformFocusRing}`}
                      >
                        Previous
                      </Link>
                    ) : null}
                    {page < totalPages ? (
                      <Link
                        href={`/dashboard/messages?page=${page + 1}`}
                        className={`font-medium text-platform-accent hover:underline ${platformFocusRing}`}
                      >
                        Next
                      </Link>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </Panel>

            {selected ? (
              <Panel
                title={
                  <span className="flex flex-wrap items-center gap-2">
                    {selected.customerName}
                    {selected.unread > 0 ? (
                      <StatusPill tone="info">{selected.unread} new</StatusPill>
                    ) : null}
                  </span>
                }
                description={
                  <span className="font-mono">{selected.accountNumber}</span>
                }
                actions={
                  <>
                    <Link
                      href={`/dashboard/customers?customer=${selected.customerId}`}
                      className={`${shellTokens.buttonSecondary} ${platformFocusRing}`}
                    >
                      Open customer
                    </Link>
                    {selected.unread > 0 ? (
                      <form action="/api/dashboard/messages" method="post">
                        <input type="hidden" name="customerId" value={selected.customerId} />
                        <input type="hidden" name="intent" value="read" />
                        {page > 1 ? (
                          <input type="hidden" name="page" value={page} />
                        ) : null}
                        <button
                          type="submit"
                          className={`${shellTokens.buttonSecondary} ${platformFocusRing}`}
                        >
                          Mark as read
                        </button>
                      </form>
                    ) : null}
                  </>
                }
              >
                {messages.length === 0 ? (
                  <EmptyState message="There are no messages in this conversation yet." />
                ) : (
                  <div className="flex max-h-[480px] flex-col gap-2.5 overflow-y-auto pr-1">
                    {messages.map((message) => {
                      const mine = message.sender === "operator";
                      return (
                        <div
                          key={message.id}
                          className={`flex ${mine ? "justify-end" : "justify-start"}`}
                        >
                          <div
                            className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed sm:max-w-[75%] ${
                              mine
                                ? "bg-platform-accent text-platform-accent-contrast"
                                : "border border-platform-line bg-platform-elevated text-platform-ink"
                            }`}
                          >
                            <p className="whitespace-pre-wrap break-words">{message.body}</p>
                            <p
                              className={`mt-1 text-[11px] ${
                                mine ? "opacity-75" : "text-platform-faint"
                              }`}
                            >
                              {mine ? "You" : selected.customerName} ·{" "}
                              {formatDateTime(message.createdAt)}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <form
                  action="/api/dashboard/messages"
                  method="post"
                  className="mt-4 border-t border-platform-line pt-4"
                >
                  <input type="hidden" name="customerId" value={selected.customerId} />
                  <input type="hidden" name="intent" value="reply" />
                  {page > 1 ? (
                    <input type="hidden" name="page" value={page} />
                  ) : null}
                  <label className="block">
                    <span className="mb-1.5 block text-[13px] font-medium text-platform-ink">
                      Reply to {selected.customerName}
                    </span>
                    <textarea
                      name="body"
                      required
                      rows={3}
                      maxLength={4000}
                      placeholder="Write a reply…"
                      className={`${FIELD} resize-y leading-relaxed`}
                    />
                  </label>
                  <div className="mt-2.5 flex flex-wrap items-center gap-3">
                    <button
                      type="submit"
                      className={`${shellTokens.buttonPrimary} ${platformFocusRing}`}
                    >
                      Send reply
                    </button>
                    <span className="text-[12px] text-platform-muted">
                      The customer sees this in the portal.
                    </span>
                  </div>
                </form>
              </Panel>
            ) : (
              <Panel>
                <EmptyState
                  title="Choose a conversation"
                  message="Pick a customer from the list to read and reply."
                />
              </Panel>
            )}
          </div>
        )}
      </div>
    </>
  );
}
