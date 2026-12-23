"use client";

import { useEffect, useState } from "react";
import { RouterIcon, ArrowUpIcon, ArrowDownIcon, RefreshIcon } from "@/components/icons";

type RouterHealth = {
  deviceId: string;
  name: string;
  nasName: string | null;
  healthStatus: string | null;
  uptimeSeconds: number | null;
  rxBytes: string | null;
  txBytes: string | null;
  ok: boolean | null;
  error: string | null;
  checkedAt: string | null;
  siteName: string | null;
};

function formatUptime(seconds: number | null): string {
  if (seconds === null || seconds <= 0) return "—";
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

function formatGb(value: string | null): string {
  if (!value) return "0.00";
  const gb = Number(value) / 1e9;
  if (!Number.isFinite(gb)) return "0.00";
  return gb.toFixed(2);
}

export function RouterHealthCard() {
  const [routers, setRouters] = useState<RouterHealth[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/network/health", { cache: "no-store" });
      if (!res.ok) throw new Error("health check failed");
      const data = (await res.json()) as { routers?: RouterHealth[] };
      setRouters(data.routers ?? []);
    } catch {
      setError("Could not read router health.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  return (
    <section className="mb-6 border-t border-zinc-800 pt-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-zinc-100">Router health</h2>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="inline-flex items-center gap-1 text-xs text-emerald-400 hover:text-emerald-300 disabled:opacity-50"
        >
          <RefreshIcon className={loading ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
          Refresh
        </button>
      </div>
      {error ? <p className="text-xs text-rose-400">{error}</p> : null}
      {loading && routers.length === 0 ? (
        <p className="text-xs text-zinc-500">Reading routers…</p>
      ) : null}
      <div className="space-y-2">
        {routers.map((router) => {
          const online =
            router.healthStatus === "online" || router.ok === true;
          return (
            <div
              key={router.deviceId}
              className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2"
            >
              <div className="flex items-center gap-2">
                <RouterIcon className="h-4 w-4 text-zinc-400" />
                <span className="text-sm font-medium text-zinc-100">
                  {router.name}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                    online
                      ? "bg-emerald-500/15 text-emerald-400"
                      : "bg-rose-500/15 text-rose-400"
                  }`}
                >
                  {online ? "Online" : "Offline"}
                </span>
              </div>
              <div className="flex items-center gap-1 text-xs text-zinc-400">
                <span className="text-zinc-500">Uptime</span>
                <span className="font-medium text-zinc-200">
                  {formatUptime(router.uptimeSeconds)}
                </span>
              </div>
              <div className="flex items-center gap-3 text-xs text-zinc-400">
                <span className="inline-flex items-center gap-1">
                  <ArrowDownIcon className="h-3.5 w-3.5 text-emerald-400" />
                  <span className="font-medium text-zinc-200">
                    {formatGb(router.rxBytes)} GB
                  </span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <ArrowUpIcon className="h-3.5 w-3.5 text-amber-400" />
                  <span className="font-medium text-zinc-200">
                    {formatGb(router.txBytes)} GB
                  </span>
                </span>
              </div>
              {router.siteName ? (
                <span className="ml-auto text-[11px] text-zinc-500">
                  {router.siteName}
                </span>
              ) : null}
            </div>
          );
        })}
        {!loading && routers.length === 0 ? (
          <p className="text-xs text-zinc-500">No routers registered yet.</p>
        ) : null}
      </div>
    </section>
  );
}
