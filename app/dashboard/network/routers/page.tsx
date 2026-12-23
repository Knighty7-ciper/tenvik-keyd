"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/ui";
import { RefreshIcon } from "@/components/icons";
import { ActionMenu } from "@/components/action-menu";

type RouterRow = {
  id: string;
  name: string;
  nasName: string | null;
  ipAddress: string | null;
  routerUsername: string | null;
  apiPort: number;
  healthStatus: string | null;
  osVersion: string | null;
  vendor: string | null;
};

function statusBadge(status: string | null) {
  const s = status ?? "unknown";
  if (s === "online") return "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/30";
  if (s === "offline") return "bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/30";
  if (s === "degraded") return "bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/30";
  return "bg-zinc-500/20 text-zinc-300 ring-1 ring-zinc-500/30";
}

export default function ManageRoutersPage() {
  const [rows, setRows] = useState<RouterRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/network/devices", { cache: "no-store" });
      if (!res.ok) throw new Error("failed");
      const data = (await res.json()) as { devices?: RouterRow[] };
      setRows(data.devices ?? []);
    } catch {
      setError("Could not load routers.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function check(id: string) {
    setChecking(id);
    try {
      await fetch(`/api/network/routers/${id}/check`, { method: "POST" });
      await load();
    } finally {
      setChecking(null);
    }
  }

  return (
    <>
      <PageHeader
        title="Manage routers"
        description="Your routers, at a glance."
        action={
          <div className="flex items-center gap-3">
                          <button
              type="button"
              onClick={() => void load()}
              disabled={loading}
              className="inline-flex items-center gap-1 rounded-md border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-sm font-medium text-sky-300 hover:bg-sky-500/20 disabled:opacity-50"
            >
              <RefreshIcon className={loading ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
              Refresh
            </button>
            <Link
              href="/dashboard/network"
              className="rounded-md bg-gradient-to-r from-emerald-500 to-teal-500 px-3 py-1.5 text-sm font-medium text-white shadow-lg shadow-emerald-900/40 hover:from-emerald-400 hover:to-teal-400"
            >
              Add router
            </Link>
          </div>
        }
      />

      {error ? <p className="mb-3 text-sm text-rose-400">{error}</p> : null}

      <div className="overflow-x-auto rounded-2xl border border-indigo-500/30 bg-gradient-to-br from-zinc-900 via-zinc-900 to-indigo-950/40 shadow-xl shadow-indigo-900/20">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-indigo-500/20 text-left text-[12px] uppercase tracking-wide text-indigo-300">
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Host</th>
              <th className="px-4 py-3">Username</th>
              <th className="px-4 py-3">API port</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">RouterOS</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading && rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-center text-zinc-500">
                  Loading routers…
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-center text-zinc-500">
                  No routers yet. Add one to get started.
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.id} className="border-b border-zinc-800/60 last:border-0">
                  <td className="px-4 py-3 font-medium text-zinc-100">{row.name}</td>
                  <td className="px-4 py-3 font-mono text-zinc-300">
                    {row.ipAddress ?? row.nasName ?? "—"}
                  </td>
                  <td className="px-4 py-3 text-zinc-300">{row.routerUsername ?? "—"}</td>
                  <td className="px-4 py-3 font-mono font-semibold text-sky-300">{row.apiPort}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${statusBadge(
                        row.healthStatus,
                      )}`}
                    >
                      {row.healthStatus ?? "unknown"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-zinc-300">{row.osVersion ?? "—"}</td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void check(row.id)}
                        disabled={checking === row.id}
                        className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50"
                      >
                        {checking === row.id ? "Checking…" : "Check"}
                      </button>
                      <Link
                        href="/dashboard/network"
                        className="rounded-md border border-indigo-500/40 bg-indigo-500/10 px-2.5 py-1 text-xs font-medium text-indigo-300 hover:bg-indigo-500/20"
                      >
                        Manage
                      </Link>
                      <ActionMenu
                        items={[
                          {
                            label: "Open on network page",
                            onClick: () => window.open("/dashboard/network", "_blank"),
                          },
                          {
                            label: "Copy host",
                            onClick: () =>
                              navigator.clipboard.writeText(
                                row.ipAddress ?? row.nasName ?? "",
                              ),
                          },
                        ]}
                      />
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}