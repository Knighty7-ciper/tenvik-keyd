import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { listPlans } from "@/lib/data";
import { formatMoney } from "@/lib/analytics";
import { priceForSalesChannel } from "@/lib/plans/pricing";
import {
  Badge,
  EmptyState,
  PageHeader,
  Table,
} from "@/components/ui";

export const dynamic = "force-dynamic";

const ACTION_LINK =
  "inline-flex items-center gap-1.5 rounded-panel bg-emerald-500 px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-600";

export default async function PlansPage() {
  const session = await requireStaff("/dashboard/plans");
  const plans = await listPlans(session);

  return (
    <>
      <PageHeader
        title="Service catalogue"
        description="The packages you sell, what they cost, and how customers connect."
        action={
          <Link href="/dashboard/plans/new" className={ACTION_LINK}>
            <span aria-hidden className="text-base leading-none">
              +
            </span>
            New package
          </Link>
        }
      />

      {plans.length === 0 ? (
        <section className="border-t border-zinc-800">
          <EmptyState
            message="No packages yet. Create one to start selling."
            action={
              <Link href="/dashboard/plans/new" className={ACTION_LINK}>
                Create the first package
              </Link>
            }
          />
        </section>
      ) : (
        <section className="border-t border-zinc-800">
          <Table
            headers={[
              "Package",
              "Price",
              "Speed",
              "Allowance",
              "Sales",
              "Access",
              "Users",
              "Status",
              "",
            ]}
            columns={[
              {},
              {},
              { hideBelow: "md" },
              { hideBelow: "lg" },
              { hideBelow: "lg" },
              { hideBelow: "xl" },
              { align: "right" },
              {},
              { align: "right" },
            ]}
          >
            {plans.map((p) => {
              const down = p.downloadKbps
                ? `${(p.downloadKbps / 1000).toFixed(0)} Mbps`
                : "—";
              const up = p.uploadKbps
                ? `${(p.uploadKbps / 1000).toFixed(0)} Mbps`
                : "—";
              const sales = [
                ...(p.recurringEnabled ? ["Recurring"] : []),
                ...(p.prepaidEnabled ? ["Prepaid"] : []),
              ].join(" · ");
              const access = [
                ...(p.supportsPppoe ? ["PPPoE"] : []),
                ...(p.supportsHotspot ? ["HotSpot"] : []),
              ].join(" · ");
              const displayedPriceMinor = p.recurringEnabled
                ? p.priceMinor
                : priceForSalesChannel(p, "prepaid");

              return (
                <tr key={p.id} className="align-top">
                  <td className="px-3 py-3">
                    <Link
                      href={`/dashboard/plans/${p.id}`}
                      className="block truncate text-[14px] font-semibold text-zinc-100 hover:text-emerald-400"
                    >
                      {p.name}
                    </Link>
                    <div className="mt-0.5 truncate font-mono text-[11px] text-zinc-500">
                      {p.slug}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-3">
                    <div className="text-[13px] font-medium text-zinc-100 tabular">
                      {displayedPriceMinor === 0n
                        ? "Free"
                        : formatMoney(displayedPriceMinor)}
                    </div>
                    <div className="mt-0.5 text-[11px] text-zinc-500">
                      {p.recurringEnabled ? "per month" : "prepaid"}
                    </div>
                  </td>
                  <td className="hidden whitespace-nowrap px-3 py-3 text-[13px] text-zinc-300 md:table-cell">
                    <div>↓ {down}</div>
                    <div className="text-zinc-500">↑ {up}</div>
                  </td>
                  <td className="hidden whitespace-nowrap px-3 py-3 text-[13px] text-zinc-300 lg:table-cell">
                    {p.dataCapBytes
                      ? `${Number(p.dataCapBytes / (1024n * 1024n * 1024n))} GB`
                      : "Unlimited"}
                  </td>
                  <td className="hidden whitespace-nowrap px-3 py-3 text-[13px] text-zinc-300 lg:table-cell">
                    {sales || "—"}
                  </td>
                  <td className="hidden whitespace-nowrap px-3 py-3 text-[13px] text-zinc-300 xl:table-cell">
                    {access || "—"}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-right">
                    <div className="text-[13px] font-medium text-zinc-100 tabular">
                      {p._count.subscriptions}
                    </div>
                    <div className="mt-0.5 text-[11px] text-zinc-500">
                      {p._count.vouchers} voucher
                      {p._count.vouchers === 1 ? "" : "s"}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-3">
                    <Badge value={p.isActive ? "active" : "cancelled"}>
                      {p.isActive ? "On sale" : "Withdrawn"}
                    </Badge>
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-right">
                    <Link
                      href={`/dashboard/plans/${p.id}`}
                      className="inline-flex items-center rounded-panel border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-[12.5px] font-medium text-zinc-200 transition-colors hover:border-zinc-700 hover:text-zinc-50"
                    >
                      Edit
                    </Link>
                  </td>
                </tr>
              );
            })}
          </Table>
        </section>
      )}
    </>
  );
}
