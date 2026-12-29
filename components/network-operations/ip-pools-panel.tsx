import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { can } from "@/lib/routes";
import { poolsWithState, allocationsFor } from "@/lib/ipam";
import {
  DataTable,
  EmptyState,
  FormError,
  Panel,
  StatusPill,
  type DataTableColumn,
} from "@/components/platform/ui";
import { platformFocusRing, shellTokens } from "@/lib/platform/tokens";

const FIELD =
  "w-full rounded-xl border border-platform-line bg-platform-panel px-3 py-2 text-[13.5px] text-platform-ink placeholder:text-platform-faint outline-none transition focus:border-platform-accent focus:ring-2 focus:ring-platform-accent/15";

type PoolRow = Awaited<ReturnType<typeof poolsWithState>>[number];
type AllocationRow = Awaited<ReturnType<typeof allocationsFor>>[number];

function Metric({ label, value, hint }: { label: string; value: string | number; hint: string }) {
  return (
    <div className="rounded-2xl border border-platform-line bg-platform-panel px-4 py-3.5 shadow-console">
      <div className="text-[12.5px] font-medium text-platform-muted">{label}</div>
      <div className="metric-number mt-2 text-[26px] font-semibold leading-none tracking-[-0.02em] tabular-nums text-platform-ink">
        {value}
      </div>
      <div className="mt-2 text-[12px] text-platform-faint">{hint}</div>
    </div>
  );
}

/**
 * IP pools and their addresses.
 *
 * Pools are created and changed with plain server forms, so the screen still
 * works on a weak connection in a server room. Selection is a query string,
 * which keeps the selected pool bookmarkable.
 */
export async function IpPoolsPanel({
  searchParams,
}: {
  searchParams: Promise<{
    pool?: string;
    error?: string;
    added?: string;
    allocated?: string;
  }>;
}) {
  const session = await requireStaff("/dashboard/network-operations");
  const params = await searchParams;
  const canManage = can(session.role, "manageNetwork");

  const pools = await poolsWithState(session.tenantId);
  const selectedPoolId = params.pool ?? pools[0]?.id ?? null;
  const allocations = selectedPoolId
    ? await allocationsFor(session.tenantId, selectedPoolId, true)
    : [];
  const selectedPool = pools.find((pool) => pool.id === selectedPoolId);

  const totalCapacity = pools.reduce((sum, pool) => sum + pool.capacity, 0);
  const totalAllocated = pools.reduce((sum, pool) => sum + pool.allocated, 0);

  const poolColumns: Array<DataTableColumn<PoolRow>> = [
    {
      key: "pool",
      header: "Pool",
      render: (pool) => {
        const selected = pool.id === selectedPoolId;
        return (
          <div className="min-w-0">
            <Link
              href={`/dashboard/network-operations?view=addressing&pool=${pool.id}`}
              aria-current={selected ? "true" : undefined}
              className={`text-[13.5px] font-semibold hover:text-platform-accent ${
                selected ? "text-platform-accent" : "text-platform-ink"
              } ${platformFocusRing} rounded`}
            >
              {pool.name}
            </Link>
            <div className="mt-0.5 text-[12px] capitalize text-platform-faint">
              {pool.purpose}
            </div>
          </div>
        );
      },
    },
    {
      key: "cidr",
      header: "Range",
      render: (pool) => (
        <div className="min-w-0 font-mono text-[12px] text-platform-muted">
          <div>{pool.cidr}</div>
          <div className="mt-0.5 text-platform-faint">
            {pool.gateway ? `Gateway ${pool.gateway}` : "No gateway"}
          </div>
        </div>
      ),
    },
    {
      key: "free",
      header: "Free",
      align: "right",
      render: (pool) => {
        const tone =
          pool.available === 0
            ? "danger"
            : pool.available < pool.capacity * 0.1
              ? "warn"
              : "ok";
        return (
          <div className="whitespace-nowrap text-right">
            <StatusPill tone={tone}>{pool.available} free</StatusPill>
            <div className="mt-1 text-[11.5px] tabular-nums text-platform-faint">
              {pool.allocated} of {pool.capacity} in use
            </div>
          </div>
        );
      },
    },
    {
      key: "status",
      header: "Status",
      render: (pool) => (
        <StatusPill tone={pool.isActive ? "ok" : "neutral"}>
          {pool.isActive ? "Active" : "Switched off"}
        </StatusPill>
      ),
    },
  ];

  const allocationColumns: Array<DataTableColumn<AllocationRow>> = [
    {
      key: "address",
      header: "Address",
      render: (allocation) => (
        <div className="font-mono text-[12.5px] text-platform-ink">{allocation.address}</div>
      ),
    },
    {
      key: "who",
      header: "Assigned to",
      render: (allocation) => (
        <div className="min-w-0">
          <div className="truncate text-[13px] text-platform-ink">
            {allocation.customerName ?? allocation.description ?? "—"}
          </div>
          <div className="mt-0.5 text-[11.5px] capitalize text-platform-faint">
            {allocation.purpose}
          </div>
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (allocation) => (
        <StatusPill tone={allocation.releasedAt ? "neutral" : "ok"}>
          {allocation.releasedAt ? "Released" : "In use"}
        </StatusPill>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      {params.error ? <FormError message={params.error} /> : null}
      {params.added ? (
        <p role="status" className="rounded-xl border border-platform-ok/35 bg-platform-ok/10 px-3 py-2 text-[12.5px] text-platform-ok">
          The pool was saved.
        </p>
      ) : null}
      {params.allocated ? (
        <p role="status" className="rounded-xl border border-platform-ok/35 bg-platform-ok/10 px-3 py-2 text-[12.5px] text-platform-ok">
          {params.allocated} was allocated.
        </p>
      ) : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric label="Pools" value={pools.length} hint="Address ranges on record" />
        <Metric label="Addresses" value={totalCapacity} hint="Capacity across all pools" />
        <Metric label="In use" value={totalAllocated} hint="Allocated to subscribers or statics" />
        <Metric
          label="Free"
          value={Math.max(0, totalCapacity - totalAllocated)}
          hint="Ready to allocate"
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.2fr_1fr]">
        <div className="space-y-4">
          <Panel
            title="Pools"
            description="Select a pool to see its addresses. A pool that is almost full is marked."
            actions={
              <StatusPill tone={pools.length > 0 ? "info" : "neutral"}>
                {pools.length} {pools.length === 1 ? "pool" : "pools"}
              </StatusPill>
            }
          >
            <DataTable
              columns={poolColumns}
              rows={pools}
              rowKey={(pool) => pool.id}
              caption="IP pools"
              empty={
                <EmptyState
                  title="No IP pools yet"
                  message="Add a pool below to start handing out addresses from the platform."
                />
              }
            />
          </Panel>

          {canManage ? (
            <Panel
              title="Add or update a pool"
              description="Saving an existing pool name updates that pool."
            >
              <form
                method="post"
                action="/api/network/resources?resource=pools"
                className="grid gap-3 sm:grid-cols-2"
              >
                <label className="block">
                  <span className="mb-1.5 block text-[13px] font-medium text-platform-ink">Name</span>
                  <input name="name" required placeholder="pppoe-core" className={FIELD} />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-[13px] font-medium text-platform-ink">CIDR</span>
                  <input name="cidr" required placeholder="10.10.0.0/24" className={`${FIELD} font-mono`} />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-[13px] font-medium text-platform-ink">Gateway</span>
                  <input name="gateway" placeholder="10.10.0.1" className={`${FIELD} font-mono`} />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-[13px] font-medium text-platform-ink">DNS</span>
                  <input name="dns" placeholder="1.1.1.1, 8.8.8.8" className={`${FIELD} font-mono`} />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-[13px] font-medium text-platform-ink">Purpose</span>
                  <select name="purpose" defaultValue="pppoe" className={FIELD}>
                    {["pppoe", "hotspot", "static", "management"].map((purpose) => (
                      <option key={purpose} value={purpose}>
                        {purpose}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="flex items-end">
                  <button type="submit" className={`${shellTokens.buttonPrimary} ${platformFocusRing}`}>
                    Save the pool
                  </button>
                </div>
              </form>
              <p className="mt-3 text-[12px] leading-relaxed text-platform-muted">
                Overlapping pools are allowed, but the platform warns you because
                one address could be handed out twice. Fix the overlap before you
                push the plan to a router.
              </p>
            </Panel>
          ) : null}
        </div>

        <div className="space-y-4">
          <Panel
            title={selectedPool ? `Addresses — ${selectedPool.name}` : "Addresses"}
            description={
              selectedPool
                ? `${selectedPool.range ?? selectedPool.cidr} · ${selectedPool.allocated} of ${selectedPool.capacity} in use`
                : "Select a pool to see its addresses."
            }
          >
            {!selectedPool ? (
              <EmptyState message="No pool selected." />
            ) : (
              <>
                <DataTable
                  columns={allocationColumns}
                  rows={allocations}
                  rowKey={(allocation) => allocation.id}
                  caption={`Addresses in ${selectedPool.name}`}
                  dense
                  empty={
                    <EmptyState
                      title="No addresses allocated"
                      message="Allocate the next free address, or assign one to a subscriber."
                    />
                  }
                />

                {canManage && selectedPool.isActive ? (
                  <form
                    method="post"
                    action="/api/network/resources?resource=allocations"
                    className="mt-4 flex flex-wrap items-end gap-3 border-t border-platform-line pt-4"
                  >
                    <input type="hidden" name="poolId" value={selectedPool.id} />
                    <label className="block min-w-[160px] flex-1">
                      <span className="mb-1.5 block text-[13px] font-medium text-platform-ink">
                        Note for this address
                      </span>
                      <input
                        name="description"
                        placeholder="Static assignment"
                        className={FIELD}
                      />
                    </label>
                    <button
                      type="submit"
                      disabled={selectedPool.available === 0}
                      className={`${shellTokens.buttonPrimary} ${platformFocusRing} disabled:cursor-not-allowed disabled:opacity-50`}
                    >
                      Allocate next address
                    </button>
                  </form>
                ) : null}

                <p className="mt-3 text-[12px] leading-relaxed text-platform-muted">
                  {selectedPool.available} address
                  {selectedPool.available === 1 ? "" : "es"} free. A released
                  address stays on record so it does not return to use while a
                  router is still configured with it.
                </p>
              </>
            )}
          </Panel>

          <Panel title="Push pools to a router">
            <p className="text-[13px] leading-relaxed text-platform-muted">
              The pools here are the plan. Push them to a router from the
              Routers page; the platform writes them to{" "}
              <span className="font-mono text-platform-ink">/ip pool</span>,{" "}
              <span className="font-mono text-platform-ink">/ip dhcp-server</span>{" "}
              and <span className="font-mono text-platform-ink">/ip dns</span>.
            </p>
            <div className="mt-3">
              <Link
                href="/dashboard/network"
                className={`${shellTokens.buttonSecondary} ${platformFocusRing}`}
              >
                Open routers
              </Link>
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}
