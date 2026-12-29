import Link from "next/link";
import { PageHeader } from "@/components/platform/ui";
import { IpPoolsPanel } from "@/components/network-operations/ip-pools-panel";
import { RouterAccountsPanel } from "@/components/network-operations/router-accounts-panel";
import { ProvisioningPanel } from "@/components/network-operations/provisioning-panel";

export const dynamic = "force-dynamic";

const VIEWS = [
  { id: "addressing", label: "IP pools" },
  { id: "router-accounts", label: "Router accounts" },
  { id: "provisioning", label: "Provisioning" },
] as const;

type View = (typeof VIEWS)[number]["id"];

export default async function NetworkOperationsPage({
  searchParams,
}: {
  searchParams: Promise<{
    view?: string;
    pool?: string;
    error?: string;
    added?: string;
    allocated?: string;
  }>;
}) {
  const params = await searchParams;
  const requested = params.view;
  const view: View = VIEWS.some((item) => item.id === requested)
    ? (requested as View)
    : "addressing";

  return (
    <>
      <PageHeader
        title="Addressing"
        description="IP pools, router accounts and what the platform has projected to each router."
      />

      <nav
        aria-label="Addressing sections"
        className="mb-5 flex flex-wrap gap-1.5"
      >
        {VIEWS.map((item) => {
          const active = item.id === view;
          return (
            <Link
              key={item.id}
              href={`/dashboard/network-operations?view=${item.id}`}
              aria-current={active ? "page" : undefined}
              className={`inline-flex min-h-9 items-center rounded-xl border px-3.5 text-[13px] font-medium transition-colors ${
                active
                  ? "border-platform-accent bg-platform-accent/10 text-platform-accent"
                  : "border-platform-line bg-platform-panel text-platform-muted hover:border-platform-rule hover:text-platform-ink"
              }`}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>

      <div className="min-w-0">
        {view === "addressing" ? (
          <IpPoolsPanel
            searchParams={Promise.resolve({
              pool: params.pool,
              error: params.error,
              added: params.added,
              allocated: params.allocated,
            })}
          />
        ) : view === "router-accounts" ? (
          <RouterAccountsPanel />
        ) : (
          <ProvisioningPanel />
        )}
      </div>
    </>
  );
}
