import { requireStaff } from "@/lib/auth";
import { withTenant } from "@/lib/db";
import { formatMoney } from "@/lib/analytics";
import { Card, Table, Badge, SectionHeading, EmptyState, StatStrip } from "@/components/ui";

export async function InvoicesSection() {
  const session = await requireStaff("/dashboard/invoices");
  const invoices = await withTenant(session.tenantId, (tx) =>
    tx.invoice.findMany({
      orderBy: { issuedAt: "desc" },
      take: 100,
      include: { customer: true },
    }),
  );

  // Outstanding is the unpaid remainder, not the original invoice total.
  // Part-paid invoices must not be presented as if the customer paid nothing.
  const outstandingFor = (invoice: (typeof invoices)[number]) => {
    const remaining = invoice.totalMinor - invoice.amountPaidMinor;
    return remaining > 0n ? remaining : 0n;
  };
  const openInvoices = invoices.filter((invoice) =>
    invoice.status !== "paid" && invoice.status !== "void",
  );
  const overdueInvoices = openInvoices.filter((invoice) => invoice.dueAt < new Date());
  const outstanding = openInvoices.reduce((sum, invoice) => sum + outstandingFor(invoice), 0n);
  const overdue = overdueInvoices.reduce((sum, invoice) => sum + outstandingFor(invoice), 0n);
  const paid = invoices
    .filter((invoice) => invoice.status === "paid")
    .reduce((sum, invoice) => sum + invoice.totalMinor, 0n);

  return (
    <>
      <SectionHeading className="mb-1">Invoices</SectionHeading>
      <p className="mb-4 text-[13px] text-platform-muted">
        Bills raised, payments applied and balances still due.
      </p>

      <StatStrip
        className="mb-7"
        stats={[
          { label: "Outstanding balance", value: formatMoney(outstanding), hint: `${openInvoices.length} open`, tone: outstanding > 0n ? "warn" : "good" },
          { label: "Past due", value: formatMoney(overdue), hint: `${overdueInvoices.length} overdue invoices`, tone: overdue > 0n ? "bad" : "good" },
          { label: "Collected · listed", value: formatMoney(paid), hint: "paid in this view", tone: "good" },
          { label: "Invoices listed", value: invoices.length, hint: "latest 100", tone: "neutral" },
        ]}
      />

      <Card
        title="Invoice register"
      >
        {invoices.length === 0 ? (
          <EmptyState message="No invoices yet." />
        ) : (
          <Table headers={["Invoice", "Customer", "Issued", "Due", "Status", "Original", "Remaining"]}>
            {invoices.map((invoice) => {
              const isOpen = invoice.status !== "paid" && invoice.status !== "void";
              const isOverdue = isOpen && invoice.dueAt < new Date();
              const remaining = outstandingFor(invoice);
              return (
                <tr key={invoice.id}>
                  <td className="px-3 py-2.5 font-mono text-xs text-platform-ink">
                    {invoice.number}
                  </td>
                  <td className="px-3 py-2.5 text-platform-muted">
                    <div className="font-medium">{invoice.customer.fullName}</div>
                    <div className="mt-1 font-mono text-[11px] text-platform-faint">
                      {invoice.customer.accountNumber}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-xs text-platform-faint">
                    {invoice.issuedAt.toISOString().slice(0, 10)}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-xs text-platform-faint">
                    {invoice.dueAt.toISOString().slice(0, 10)}
                  </td>
                  <td className="px-3 py-2.5">
                    <Badge value={isOverdue ? "overdue" : invoice.status}>
                      {isOverdue ? "Overdue" : invoice.status}
                    </Badge>
                    {invoice.amountPaidMinor > 0n && remaining > 0n && (
                      <div className="mt-1 text-[11px] text-platform-ok">Part-paid</div>
                    )}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-xs text-platform-muted">
                    {formatMoney(invoice.totalMinor)}
                  </td>
                  <td className={`px-3 py-2.5 font-mono text-xs ${remaining > 0n ? "text-platform-warn" : "text-platform-faint"}`}>
                    {formatMoney(remaining)}
                  </td>
                </tr>
              );
            })}
          </Table>
        )}
      </Card>
    </>
  );
}
