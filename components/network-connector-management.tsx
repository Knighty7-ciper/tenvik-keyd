"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";
import { LocalSiteRuntimeStatus } from "@/components/local-site-runtime-status";

interface SiteOption {
  id: string;
  name: string;
}

interface RouterOption {
  id: string;
  name: string;
  nasName: string;
  siteId: string | null;
}

interface Connector {
  id: string;
  name: string;
  status: string;
  tokenPrefix: string;
  tokenExpiresAt: string;
  lastSeenAt: string | null;
  version: string | null;
  revokedAt: string | null;
  presence: "pending" | "online" | "offline" | "revoked";
  routers: Array<{ id: string; name: string; nasName: string }>;
}

export function NetworkConnectorManagement({
  canManage,
}: {
  sites: SiteOption[];
  routers: RouterOption[];
  canManage: boolean;
}) {
  const [connectors, setConnectors] = useState<Connector[]>([]);
  const appRouter = useRouter();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/network/connectors", { cache: "no-store" });
      const payload = (await response.json().catch(() => ({}))) as {
        connectors?: Connector[];
        error?: string;
      };
      if (!response.ok) throw new Error(payload.error ?? "Could not load connector status.");
      setConnectors(payload.connectors ?? []);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load connector status.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function revoke(connector: Connector) {
    if (!window.confirm(`Revoke "${connector.name}"? Its cloud identity will stop working immediately.`)) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/network/connectors/${connector.id}`, { method: "DELETE" });
      const payload = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(payload.error ?? "Could not revoke the connector.");
      await load();
      appRouter.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not revoke the connector.");
    } finally {
      setBusy(false);
    }
  }

  const onlineCount = connectors.filter((connector) => connector.presence === "online").length;

  return (
    <section className="mt-6 border-t border-zinc-800 pt-5">
      <LocalSiteRuntimeStatus />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-zinc-100">Remote management connectors</h2>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-zinc-500">
            A Windows site service runs inside the router&apos;s private network and initiates outbound HTTPS to Tenvik. New connector enrollment is closed while Tenvik moves to direct RouterOS access over a site VPN. Existing connectors keep working until they are replaced.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" disabled={loading || busy} onClick={() => { void load(); appRouter.refresh(); }}>
            Refresh status
          </Button>
          <span className="rounded border border-zinc-700 px-2 py-1 text-[10px] uppercase tracking-wide text-zinc-400">
            {onlineCount} online / {connectors.length} enrolled
          </span>
        </div>
      </div>

      {error ? (
        <p role="alert" className="mt-3 rounded border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
          {error}
        </p>
      ) : null}

      <p className="mt-4 rounded border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
        New Windows setup codes are no longer issued. Existing connectors below can still be revoked.
      </p>

      <div className="mt-4 divide-y divide-zinc-800 border-y border-zinc-800">
        {loading ? (
          <p className="py-4 text-xs text-zinc-500">Loading connector status…</p>
        ) : connectors.length === 0 ? (
          <p className="py-4 text-xs text-zinc-500">No Windows site services have enrolled.</p>
        ) : connectors.map((connector) => {
          const seen = connector.lastSeenAt ? new Date(connector.lastSeenAt) : null;
          return (
            <article key={connector.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-medium text-zinc-200">{connector.name}</p>
                  <span className={`rounded px-2 py-0.5 text-[10px] uppercase ${connector.presence === "online" ? "bg-emerald-500/10 text-emerald-400" : connector.presence === "revoked" ? "bg-rose-500/10 text-rose-400" : "bg-zinc-800 text-zinc-400"}`}>
                    {connector.presence}
                  </span>
                </div>
                <p className="mt-1 text-xs text-zinc-500">
                  {connector.routers.map((router) => router.name).join(", ") || "No router bindings"}
                  {connector.version ? ` · v${connector.version}` : ""}
                </p>
                <p className="mt-1 font-mono text-[10px] text-zinc-600">
                  {connector.tokenPrefix} · expires {new Date(connector.tokenExpiresAt).toLocaleString()}
                  {seen ? ` · last seen ${seen.toLocaleString()}` : " · never checked in"}
                </p>
              </div>
              {canManage && connector.presence !== "revoked" ? (
                <Button variant="ghost" disabled={busy} onClick={() => void revoke(connector)}>
                  Revoke
                </Button>
              ) : null}
            </article>
          );
        })}
      </div>
    </section>
  );
}
