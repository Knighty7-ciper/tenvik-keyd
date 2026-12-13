import { requireStaff } from "@/lib/auth";
import { listTickets } from "@/lib/data";
import { withTenant } from "@/lib/db";
import { PageHeader, Card } from "@/components/ui";
import { TicketQueue } from "@/components/ticket-queue";
import { PanelProblem } from "@/components/panel-status";
import { loadTogether } from "@/lib/safe-load";

export const dynamic = "force-dynamic";

export default async function TicketsPage() {
  const session = await requireStaff("/dashboard/tickets");
  const loaded = await loadTogether([
    listTickets(session),
    withTenant(session.tenantId, (tx) =>
      tx.staffUser.findMany({
        where: { tenantId: session.tenantId, status: "active" },
        orderBy: { fullName: "asc" },
        select: { id: true, fullName: true, email: true },
      }),
    ),
  ] as const);

  const header = (
    <PageHeader
      title="Tickets"
      description="Triage subscriber issues, assign an agent and track resolution"
    />
  );

  if (!loaded.ok) {
    return (
      <>
        {header}
        <PanelProblem label="Tickets" />
      </>
    );
  }

  const [tickets, agents] = loaded.value;

  return (
    <>
      {header}
      <Card>
        <TicketQueue
          tickets={tickets.map((ticket) => ({
            id: ticket.id,
            reference: ticket.reference,
            subject: ticket.subject,
            description: ticket.description,
            customerName: ticket.customer?.fullName ?? null,
            priority: ticket.priority,
            status: ticket.status,
            assignedToId: ticket.assignedToId,
            createdAt: ticket.createdAt.toISOString(),
          }))}
          agents={agents}
        />
      </Card>
    </>
  );
}
