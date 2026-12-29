import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import {
  hubTotals,
  listHubApiKeys,
  listHubDeliveries,
  listHubEndpoints,
  type HubApiKey,
  type HubDelivery,
  type HubEndpoint,
} from "@/lib/integrations-hub";
import { API_SCOPES } from "@/lib/api-keys";
import { WEBHOOK_EVENTS } from "@/lib/webhooks";
import {
  DataTable,
  EmptyState,
  PageHeader,
  Panel,
  StatusPill,
  type DataTableColumn,
} from "@/components/platform/ui";
import type { StatusTone } from "@/lib/platform/tokens";
import { platformFocusRing } from "@/lib/platform/tokens";
import { PanelProblem } from "@/components/panel-status";
import { loadTogether } from "@/lib/safe-load";
import { IntegrationsKeyForm } from "@/components/integrations-key-form";
import { IntegrationsKeyRevoke } from "@/components/integrations-key-revoke";
import { IntegrationsWebhookForm } from "@/components/integrations-webhook-form";
import { IntegrationsEndpointRemove } from "@/components/integrations-endpoint-remove";
import { IntegrationsDeliveryRedeliver } from "@/components/integrations-delivery-redeliver";

export const dynamic = "force-dynamic";

const CHIP =
  "inline-flex items-center rounded-md border border-platform-line bg-platform-elevated px-1.5 py-0.5 font-mono text-[11px] text-platform-muted";

function Metric({
  label,
  value,
  hint,
  tone = "ink",
}: {
  label: string;
  value: string | number;
  hint: string;
  tone?: "ink" | "ok" | "danger";
}) {
  const colour =
    tone === "ok"
      ? "text-platform-ok"
      : tone === "danger"
        ? "text-platform-danger"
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

function deliveryState(status: string): { tone: StatusTone; label: string } {
  switch (status) {
    case "delivered":
      return { tone: "ok", label: "Delivered" };
    case "failed":
      return { tone: "danger", label: "Failed" };
    case "pending":
      return { tone: "warn", label: "Pending" };
    default:
      return { tone: "neutral", label: status };
  }
}

function formatWhen(value: Date | null): string {
  if (!value) return "Never";
  return value.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "UTC",
  });
}

/**
 * API keys, webhook endpoints and delivery attempts on one screen.
 *
 * Secrets are shown once, when created. After that the platform stores a
 * hash of a key and an encrypted webhook secret.
 */
export default async function IntegrationsPage() {
  const session = await requireStaff("/dashboard/integrations");

  const loaded = await loadTogether([
    listHubApiKeys(session),
    listHubEndpoints(session),
    listHubDeliveries(session),
    hubTotals(session),
  ] as const);

  const header = (
    <PageHeader
      title="API & integrations"
      description="Create API keys for outside systems, send webhooks to your own endpoints and check every delivery."
    />
  );

  if (!loaded.ok) {
    return (
      <div className="space-y-5">
        {header}
        <Panel title="API & integrations">
          <PanelProblem label="Integrations" />
        </Panel>
      </div>
    );
  }

  const [keys, endpoints, deliveries, totals] = loaded.value;
  const activeEndpoints = endpoints.filter((endpoint) => endpoint.isActive).length;

  const keyColumns: Array<DataTableColumn<HubApiKey>> = [
    {
      key: "name",
      header: "Name",
      render: (key) => (
        <div className="min-w-0">
          <div className="truncate text-[13px] font-medium text-platform-ink">{key.name}</div>
          <div className="mt-0.5 font-mono text-[11px] text-platform-faint">
            tvk_{key.prefix}
          </div>
        </div>
      ),
    },
    {
      key: "scopes",
      header: "Scopes",
      hideBelow: "lg",
      render: (key) => (
        <div className="flex flex-wrap gap-1">
          {key.scopes.map((scope) => (
            <span key={scope} className={CHIP}>
              {scope}
            </span>
          ))}
        </div>
      ),
    },
    {
      key: "lastUsed",
      header: "Last used",
      hideBelow: "md",
      render: (key) => (
        <div className="whitespace-nowrap text-[12px] text-platform-muted">
          {key.lastUsedAt ? formatWhen(key.lastUsedAt) : "Never used"}
          <div className="mt-0.5 text-[11px] text-platform-faint">
            {key.expiresAt ? `Expires ${key.expiresAt.toISOString().slice(0, 10)}` : "No expiry"}
          </div>
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (key) => (
        <StatusPill tone={key.isActive ? "ok" : "neutral"}>
          {key.isActive ? "Active" : "Revoked"}
        </StatusPill>
      ),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (key) =>
        key.isActive ? (
          <IntegrationsKeyRevoke keyId={key.id} />
        ) : (
          <span className="text-[12px] text-platform-faint">—</span>
        ),
    },
  ];

  const endpointColumns: Array<DataTableColumn<HubEndpoint>> = [
    {
      key: "endpoint",
      header: "Endpoint",
      render: (endpoint) => (
        <div className="min-w-0 max-w-[32ch]">
          <div className="truncate font-mono text-[12px] text-platform-ink">{endpoint.url}</div>
          <div className="mt-1 flex flex-wrap gap-1">
            {endpoint.events.slice(0, 3).map((event) => (
              <span key={event} className={CHIP}>
                {event}
              </span>
            ))}
            {endpoint.events.length > 3 ? (
              <span className="text-[11px] text-platform-faint">
                +{endpoint.events.length - 3}
              </span>
            ) : null}
          </div>
        </div>
      ),
    },
    {
      key: "deliveries",
      header: "Deliveries",
      align: "right",
      render: (endpoint) => (
        <div className="whitespace-nowrap text-right text-[12.5px] tabular-nums text-platform-muted">
          <div>{endpoint.deliveries} sent</div>
          {endpoint.failedDeliveries > 0 ? (
            <div className="mt-0.5 text-platform-danger">
              {endpoint.failedDeliveries} failed
            </div>
          ) : null}
        </div>
      ),
    },
    {
      key: "signed",
      header: "Signing",
      hideBelow: "sm",
      render: (endpoint) => (
        <StatusPill tone={endpoint.signed ? "ok" : "danger"}>
          {endpoint.signed ? "HMAC signed" : "Unsigned"}
        </StatusPill>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (endpoint) => (
        <StatusPill tone={endpoint.isActive ? "ok" : "neutral"}>
          {endpoint.isActive ? "Active" : "Removed"}
        </StatusPill>
      ),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (endpoint) =>
        endpoint.isActive ? (
          <IntegrationsEndpointRemove endpointId={endpoint.id} />
        ) : (
          <span className="text-[12px] text-platform-faint">—</span>
        ),
    },
  ];

  const deliveryColumns: Array<DataTableColumn<HubDelivery>> = [
    {
      key: "when",
      header: "When",
      render: (delivery) => (
        <span className="whitespace-nowrap font-mono text-[11.5px] text-platform-muted">
          {formatWhen(delivery.createdAt)}
        </span>
      ),
    },
    {
      key: "event",
      header: "Event",
      render: (delivery) => (
        <span className="whitespace-nowrap font-mono text-[12px] text-platform-ink">
          {delivery.event}
        </span>
      ),
    },
    {
      key: "endpoint",
      header: "Endpoint",
      hideBelow: "lg",
      render: (delivery) => (
        <span className="block max-w-[24ch] truncate font-mono text-[11.5px] text-platform-faint">
          {delivery.endpointUrl}
        </span>
      ),
    },
    {
      key: "state",
      header: "State",
      render: (delivery) => {
        const state = deliveryState(delivery.status);
        return (
          <div className="whitespace-nowrap">
            <StatusPill tone={state.tone}>{state.label}</StatusPill>
            {delivery.responseCode ? (
              <div className="mt-0.5 text-[11px] text-platform-faint">
                HTTP {delivery.responseCode}
              </div>
            ) : null}
          </div>
        );
      },
    },
    {
      key: "tries",
      header: "Tries",
      align: "right",
      hideBelow: "md",
      render: (delivery) => (
        <span className="font-mono text-[12px] tabular-nums text-platform-muted">
          {delivery.attempts}
        </span>
      ),
    },
    {
      key: "error",
      header: "Error",
      hideBelow: "xl",
      render: (delivery) => (
        <span className="line-clamp-2 max-w-[28ch] text-[12px] text-platform-danger">
          {delivery.error ?? "—"}
        </span>
      ),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (delivery) =>
        delivery.status === "failed" ? (
          <IntegrationsDeliveryRedeliver deliveryId={delivery.id} />
        ) : (
          <span className="text-[12px] text-platform-faint">—</span>
        ),
    },
  ];

  return (
    <div className="space-y-5">
      {header}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric
          label="API keys"
          value={`${totals.activeKeys}/${totals.keys}`}
          hint="Active of all keys"
        />
        <Metric
          label="Webhook endpoints"
          value={`${activeEndpoints}/${totals.endpoints}`}
          hint="Active of all endpoints"
        />
        <Metric label="Deliveries" value={totals.deliveries} hint="Webhook attempts sent" />
        <Metric
          label="Failed deliveries"
          value={totals.failed}
          hint={totals.failed > 0 ? "Check the error and deliver again" : "No delivery errors"}
          tone={totals.failed > 0 ? "danger" : "ok"}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel
          title="API keys"
          description="Scoped access to the published API. A key is shown once, then only its prefix is kept."
        >
          <IntegrationsKeyForm scopes={API_SCOPES} />
          <div className="mt-4 border-t border-platform-line pt-4">
            <DataTable
              columns={keyColumns}
              rows={keys}
              rowKey={(key) => key.id}
              caption="API keys"
              dense
              empty={
                <EmptyState
                  title="No API keys yet"
                  message="Create a key above to let another system read or write your data."
                />
              }
            />
          </div>
        </Panel>

        <Panel
          title="Webhook endpoints"
          description="Where the platform sends events. Destinations must use HTTPS."
        >
          <IntegrationsWebhookForm events={WEBHOOK_EVENTS} />
          <div className="mt-4 border-t border-platform-line pt-4">
            <DataTable
              columns={endpointColumns}
              rows={endpoints}
              rowKey={(endpoint) => endpoint.id}
              caption="Webhook endpoints"
              dense
              empty={
                <EmptyState
                  title="No webhook endpoints yet"
                  message="Add an HTTPS endpoint above to receive platform events."
                />
              }
            />
          </div>
        </Panel>
      </div>

      <Panel
        title="Delivery attempts"
        description={`${deliveries.length} shown, newest first. A failed delivery can be sent again after you fix the receiver.`}
      >
        <DataTable
          columns={deliveryColumns}
          rows={deliveries}
          rowKey={(delivery) => delivery.id}
          caption="Webhook delivery attempts"
          dense
          empty={
            <EmptyState
              title="Nothing delivered yet"
              message="A delivery is recorded when the platform emits an event for an active endpoint."
            />
          }
        />
        <p className="mt-4 border-t border-platform-line pt-3 text-[12px] leading-relaxed text-platform-muted">
          Every request carries{" "}
          <span className="font-mono text-platform-ink">X-Tenvik-Signature</span>{" "}
          with the timestamp and HMAC-SHA256 digest of{" "}
          <span className="font-mono text-platform-ink">&lt;timestamp&gt;.&lt;body&gt;</span>.
          Failed deliveries retry with backoff up to five attempts. The published
          API starts at{" "}
          <Link
            href="/api/v1/me"
            className={`font-mono text-platform-accent underline underline-offset-2 ${platformFocusRing} rounded`}
          >
            /api/v1/me
          </Link>
          .
        </p>
      </Panel>
    </div>
  );
}
