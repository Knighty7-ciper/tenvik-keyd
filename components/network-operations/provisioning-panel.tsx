import { requireStaff } from "@/lib/auth";
import {
  provisioningHealth,
  provisioningIssues,
  PROVISION_LABELS,
} from "@/lib/console/insights";
import {
  DataTable,
  EmptyState,
  Panel,
  StatusPill,
  type DataTableColumn,
} from "@/components/platform/ui";
import type { StatusTone } from "@/lib/platform/tokens";
import { PanelProblem } from "@/components/panel-status";
import { loadTogether } from "@/lib/safe-load";

type Issue = Awaited<ReturnType<typeof provisioningIssues>>[number];

const STATE_TONE: Record<string, StatusTone> = {
  applied: "ok",
  pending: "warn",
  failed: "danger",
  drifted: "warn",
};

const STATE_BAR: Record<string, string> = {
  applied: "bg-platform-ok",
  pending: "bg-platform-warn",
  failed: "bg-platform-danger",
  drifted: "bg-platform-rule",
};

function Metric({
  label,
  value,
  hint,
  tone = "ink",
}: {
  label: string;
  value: number;
  hint: string;
  tone?: "ink" | "ok" | "danger" | "warn";
}) {
  const colour =
    tone === "ok"
      ? "text-platform-ok"
      : tone === "danger"
        ? "text-platform-danger"
        : tone === "warn"
          ? "text-platform-warn"
          : "text-platform-ink";
  return (
    <div className="rounded-2xl border border-platform-line bg-platform-panel px-4 py-3.5 shadow-console">
      <div className="text-[12.5px] font-medium text-platform-muted">{label}</div>
      <div className={`metric-number mt-2 text-[26px] font-semibold leading-none tracking-[-0.02em] tabular-nums ${colour}`}>
        {value}
      </div>
      <div className="mt-2 text-[12px] text-platform-faint">{hint}</div>
    </div>
  );
}

/** What the platform has projected to each router. */
export async function ProvisioningPanel() {
  const session = await requireStaff("/dashboard/network-operations");
  const loaded = await loadTogether([
    provisioningHealth(session.tenantId),
    provisioningIssues(session.tenantId),
  ] as const);

  if (!loaded.ok) {
    return (
      <Panel title="Provisioning">
        <PanelProblem label="Provisioning health" />
      </Panel>
    );
  }

  const [states, issues] = loaded.value;

  const byState = (state: string) =>
    states.find((entry) => entry.state === state)?.itemCount ?? 0;

  const applied = byState("applied");
  const failed = byState("failed");
  const pending = byState("pending");
  const drifted = byState("drifted");
  const total = states.reduce((sum, entry) => sum + entry.itemCount, 0);

  const columns: Array<DataTableColumn<Issue>> = [
    {
      key: "customer",
      header: "Customer",
      render: (issue) => (
        <div className="min-w-0">
          <div className="truncate text-[13px] font-medium text-platform-ink">
            {issue.customerName}
          </div>
          <div className="mt-0.5 font-mono text-[11px] text-platform-faint">
            {issue.accountNumber}
          </div>
        </div>
      ),
    },
    {
      key: "plan",
      header: "Package",
      hideBelow: "sm",
      render: (issue) => (
        <span className="text-[13px] text-platform-muted">{issue.planName}</span>
      ),
    },
    {
      key: "state",
      header: "State",
      render: (issue) => (
        <StatusPill tone={STATE_TONE[issue.state] ?? "neutral"}>
          {PROVISION_LABELS[issue.state] ?? issue.state}
        </StatusPill>
      ),
    },
    {
      key: "attempts",
      header: "Attempts",
      align: "right",
      hideBelow: "md",
      render: (issue) => (
        <span className="font-mono text-[12px] tabular-nums text-platform-muted">
          {issue.attempts}
        </span>
      ),
    },
    {
      key: "error",
      header: "Last error",
      hideBelow: "lg",
      render: (issue) => (
        <span className="line-clamp-2 text-[12px] text-platform-muted">
          {issue.lastError ?? "—"}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric label="Working" value={applied} hint="Set up on the network" tone="ok" />
        <Metric
          label="Failed"
          value={failed}
          hint="A subscriber cannot connect"
          tone={failed > 0 ? "danger" : "ink"}
        />
        <Metric
          label="Waiting"
          value={pending}
          hint="Not yet pushed to the router"
          tone={pending > 0 ? "warn" : "ink"}
        />
        <Metric
          label="Out of step"
          value={drifted}
          hint="Router and platform disagree"
          tone={drifted > 0 ? "warn" : "ink"}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-[0.8fr_1.6fr]">
        <Panel title="Distribution" description="Every provisioned subscriber">
          {total === 0 ? (
            <EmptyState message="No subscriptions have been provisioned yet." />
          ) : (
            <ul className="space-y-3">
              {states.map((entry) => {
                const percent = total > 0 ? Math.round((entry.itemCount / total) * 100) : 0;
                return (
                  <li key={entry.state}>
                    <div className="flex items-center justify-between gap-2 text-[13px]">
                      <span className="font-medium text-platform-ink">
                        {PROVISION_LABELS[entry.state] ?? entry.state}
                      </span>
                      <span className="tabular-nums text-platform-muted">
                        {entry.itemCount} · {percent}%
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-platform-elevated">
                      <div
                        className={`h-full rounded-full ${STATE_BAR[entry.state] ?? "bg-platform-accent"}`}
                        style={{ width: `${percent}%` }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <Panel
          title="Needs attention"
          description="Setups that failed or have not landed on the router."
        >
          <DataTable
            columns={columns}
            rows={issues}
            rowKey={(issue) => issue.id}
            caption="Provisioning issues"
            dense
            empty={
              <EmptyState
                title="Nothing out of step"
                message="Every provisioned subscriber matches the platform."
              />
            }
          />
        </Panel>
      </div>
    </div>
  );
}
