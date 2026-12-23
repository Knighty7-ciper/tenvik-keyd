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
  if (s === "online") return "bg-emerald-500/15 text-emerald-400";
  if (s === "offline") return "bg-rose-500/15 text-rose-400";
  if (s === "degraded") return "bg-amber-500/15 text-amber-400";
  return "bg-zinc-500/15 text-zinc-400";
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
              className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-sm text-zinc-100 hover:bg-zinc-700 disabled:opacity-50"
            >
              <RefreshIcon className={loading ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
              Refresh
            </button>
            <Link
              href="/dashboard/network"
              className="rounded-md bg-emerald-500 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-400"
            >
              Add router
            </Link>
          </div>
        }
      />

      {error ? <p className="mb-3 text-sm text-rose-400">{error}</p> : null}

      <div className="overflow-x-auto rounded-xl border border-zinc-800 bg-zinc-900">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-zinc-800 text-left text-[12px] uppercase tracking-wide text-zinc-400">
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
                  <td className="px-4 py-3 text-zinc-300">{row.apiPort}</td>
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
                        className="rounded-md border border-zinc-700 px-2.5 py-1 text-xs text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
                      >
                        {checking === row.id ? "Checking…" : "Check"}
                      </button>
                      <Link
                        href="/dashboard/network"
                        className="rounded-md border border-zinc-700 px-2.5 py-1 text-xs text-zinc-200 hover:bg-zinc-800"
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