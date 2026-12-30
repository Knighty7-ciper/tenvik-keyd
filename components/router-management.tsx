"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  DataTable,
  EmptyState,
  FormError,
  Panel,
  StatusPill,
  type DataTableColumn,
} from "@/components/platform/ui";
import {
  platformFocusRing,
  shellTokens,
  type StatusTone,
} from "@/lib/platform/tokens";

type Site = { id: string; name: string };

type RouterRow = {
  id: string;
  name: string;
  nasName: string | null;
  ipAddress: string | null;
  routerUsername: string | null;
  apiPort: number;
  healthStatus: string | null;
  healthCheckedAt: string | null;
  osVersion: string | null;
  vendor: string | null;
  siteId: string | null;
  siteName: string | null;
  hasRouterPassword: boolean;
  isActive: boolean;
};

type RouterDraft = {
  id?: string;
  name: string;
  nasName: string;
  siteId: string;
  routerUsername: string;
  routerPassword: string;
  apiPort: string;
};

type DiscoveredRow = {
  id: string;
  ipAddress: string | null;
  macAddress: string | null;
  hostname: string | null;
  model: string | null;
  osVersion: string | null;
  apiPort: number | null;
  apiProtocol: string | null;
  openPorts: number[];
  status: string;
  adoptedNasDeviceId: string | null;
};

type DiscoveryResponse = {
  devices?: DiscoveredRow[];
  found?: number;
  status?: string;
  collectors?: Array<{ source?: string; ok?: boolean; detail?: string; error?: string | null }>;
  error?: string;
};

const EMPTY_DRAFT: RouterDraft = {
  name: "",
  nasName: "",
  siteId: "",
  routerUsername: "admin",
  routerPassword: "",
  apiPort: "8728",
};

const FIELD =
  "w-full rounded-xl border border-platform-line bg-platform-panel px-3 py-2 text-[13px] text-platform-ink placeholder:text-platform-faint outline-none transition focus:border-platform-accent focus:ring-2 focus:ring-platform-accent/15";

const LIVE_WINDOW_MS = 90_000;

function isFresh(value: string | null): boolean {
  if (!value) return false;
  const time = new Date(value).getTime();
  return Number.isFinite(time) && Date.now() - time <= LIVE_WINDOW_MS;
}

function routerState(row: RouterRow): { tone: StatusTone; label: string } {
  if (!row.isActive) return { tone: "neutral", label: "Switched off" };
  if (row.healthStatus === "online" && isFresh(row.healthCheckedAt)) {
    return { tone: "ok", label: "Online" };
  }
  return { tone: "danger", label: "Offline" };
}

function checkedAt(value: string | null): string {
  if (!value) return "Not checked";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not checked";
  return `Checked ${date.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "UTC",
  })} UTC`;
}

function SummaryCard({
  label,
  value,
  tone = "ink",
}: {
  label: string;
  value: string | number;
  tone?: "ink" | "ok" | "danger" | "muted";
}) {
  const valueTone =
    tone === "ok"
      ? "text-platform-ok"
      : tone === "danger"
        ? "text-platform-danger"
        : tone === "muted"
          ? "text-platform-faint"
          : "text-platform-ink";
  return (
    <div className="border-r border-platform-line px-4 py-3.5 last:border-r-0">
      <div className="text-[12px] font-medium text-platform-muted">{label}</div>
      <div className={`metric-number mt-2 text-[24px] font-semibold leading-none tracking-[-0.02em] tabular-nums ${valueTone}`}>
        {value}
      </div>
    </div>
  );
}

export function RouterManagement({
  sites,
  canManage,
  initialSiteFilter = null,
}: {
  sites: Site[];
  canManage: boolean;
  initialSiteFilter?: string | null;
}) {
  const router = useRouter();
  const [rows, setRows] = useState<RouterRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [siteFilter, setSiteFilter] = useState<string>(initialSiteFilter ?? "all");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [draft, setDraft] = useState<RouterDraft | null>(null);
  const [discoveryRange, setDiscoveryRange] = useState("192.168.88.0/24");
  const [discoveryBusy, setDiscoveryBusy] = useState(false);
  const [discoveryError, setDiscoveryError] = useState<string | null>(null);
  const [discoveryResult, setDiscoveryResult] = useState<DiscoveryResponse | null>(null);
  const [discoverySiteId, setDiscoverySiteId] = useState(initialSiteFilter ?? sites[0]?.id ?? "");
  const rowsRef = useRef<RouterRow[]>([]);
  const probingRef = useRef<Set<string>>(new Set());

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/network/devices", { cache: "no-store" });
      const payload = (await response.json().catch(() => ({}))) as {
        devices?: RouterRow[];
        error?: string;
      };
      if (!response.ok) throw new Error(payload.error ?? "Could not load routers.");
      setRows(payload.devices ?? []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load routers.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    rowsRef.current = rows;
  }, [rows]);

  const silentProbe = useCallback(
    async (id: string) => {
      if (probingRef.current.has(id)) return;
      probingRef.current.add(id);
      try {
        const response = await fetch(`/api/network/routers/${id}/check`, { method: "POST" });
        const payload = (await response.json().catch(() => ({}))) as {
          pending?: boolean;
          jobId?: string;
        };
        if (response.status === 202 && payload.pending && payload.jobId) {
          for (let attempt = 0; attempt < 12; attempt += 1) {
            await new Promise((resolve) => window.setTimeout(resolve, 1500));
            const statusResponse = await fetch(
              `/api/network/routers/${id}/check?jobId=${encodeURIComponent(payload.jobId)}`,
              { cache: "no-store" },
            );
            const statusPayload = (await statusResponse.json().catch(() => ({}))) as { pending?: boolean };
            if (!statusPayload.pending) break;
          }
        }
      } catch {
        // A quiet background check must not interrupt the operator.
      } finally {
        probingRef.current.delete(id);
        await load();
      }
    },
    [load],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      void load();
      const now = Date.now();
      for (const row of rowsRef.current) {
        if (!row.isActive) continue;
        const checked = row.healthCheckedAt ? new Date(row.healthCheckedAt).getTime() : 0;
        if (now - checked > 20_000 && !probingRef.current.has(row.id)) {
          void silentProbe(row.id);
        }
      }
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [load, silentProbe]);

  useEffect(() => {
    const now = Date.now();
    for (const row of rows) {
      if (!row.isActive) continue;
      const checked = row.healthCheckedAt ? new Date(row.healthCheckedAt).getTime() : 0;
      if (now - checked > 20_000 && !probingRef.current.has(row.id)) {
        void silentProbe(row.id);
      }
    }
  }, [rows, silentProbe]);

  const summary = useMemo(() => {
    const active = rows.filter((row) => row.isActive);
    return {
      total: rows.length,
      online: active.filter((row) => routerState(row).label === "Online").length,
      offline: active.filter((row) => routerState(row).label === "Offline").length,
    };
  }, [rows]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (siteFilter === "none" && row.siteId !== null) return false;
      if (siteFilter !== "all" && siteFilter !== "none" && row.siteId !== siteFilter) {
        return false;
      }
      if (!needle) return true;
      return [row.name, row.nasName, row.ipAddress, row.siteName, row.osVersion]
        .some((value) => value?.toLowerCase().includes(needle));
    });
  }, [rows, query, siteFilter]);

  function discoveredRegistered(device: DiscoveredRow) {
    if (device.adoptedNasDeviceId) return true;
    if (!device.ipAddress) return false;
    return rows.some(
      (row) => row.nasName === device.ipAddress || row.ipAddress === device.ipAddress,
    );
  }

  function openCreate() {
    setError(null);
    setNotice(null);
    setDraft({
      ...EMPTY_DRAFT,
      siteId:
        siteFilter !== "all" && siteFilter !== "none"
          ? siteFilter
          : (sites[0]?.id ?? ""),
    });
  }

  async function runScan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setDiscoveryBusy(true);
    setDiscoveryError(null);
    setNotice(null);
    setDiscoveryResult(null);
    try {
      const response = await fetch("/api/network/discovery", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          scope: "subnet",
          range: discoveryRange,
          ...(discoverySiteId ? { siteId: discoverySiteId } : {}),
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as DiscoveryResponse;
      if (!response.ok) throw new Error(payload.error ?? "The LAN scan could not run.");
      setDiscoveryResult(payload);
      if (!payload.devices?.length) {
        const detail = payload.collectors?.map((item) => item.detail).filter(Boolean).join(" ");
        if (detail) setNotice(detail);
      }
    } catch (cause) {
      setDiscoveryError(cause instanceof Error ? cause.message : "The LAN scan could not run.");
    } finally {
      setDiscoveryBusy(false);
    }
  }

  function pickDiscovered(row: DiscoveredRow) {
    setError(null);
    setNotice(null);
    setDraft({
      ...EMPTY_DRAFT,
      name: row.hostname || row.model || `MikroTik ${row.ipAddress ?? ""}`.trim(),
      nasName: row.ipAddress ?? "",
      siteId:
        siteFilter !== "all" && siteFilter !== "none"
          ? siteFilter
          : (sites[0]?.id ?? ""),
      routerUsername: "admin",
      apiPort: String(row.apiPort ?? 8728),
    });
  }

  function openEdit(row: RouterRow) {
    setError(null);
    setNotice(null);
    setDraft({
      id: row.id,
      name: row.name,
      nasName: row.nasName ?? row.ipAddress ?? "",
      siteId: row.siteId ?? sites[0]?.id ?? "",
      routerUsername: row.routerUsername ?? "admin",
      routerPassword: "",
      apiPort: String(row.apiPort),
    });
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;
    if (!draft.siteId) {
      setError("Choose the site this router belongs to. Create a site first if the list is empty.");
      return;
    }

    setBusy(draft.id ?? "new");
    setError(null);
    setNotice(null);
    try {
      const data = new FormData();
      for (const [key, value] of Object.entries(draft)) {
        if (key !== "id") data.set(key, value);
      }

      let response: Response;
      if (!draft.id) {
        response = await fetch("/api/network/devices", { method: "POST", body: data });
      } else {
        data.set("id", draft.id);
        response = await fetch("/api/network/devices", { method: "PUT", body: data });
      }
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(payload.error ?? "Could not save the router.");

      if (draft.id) {
        const siteData = new FormData();
        siteData.set("siteId", draft.siteId);
        siteData.set("returnTo", "/dashboard/network");
        const siteResponse = await fetch(`/api/network/routers/${draft.id}/site`, {
          method: "POST",
          body: siteData,
        });
        if (!siteResponse.ok) {
          throw new Error("Router details were saved, but its site could not be updated.");
        }
      }

      setDraft(null);
      setNotice(draft.id ? "Router updated." : "Router added.");
      await load();
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the router.");
    } finally {
      setBusy(null);
    }
  }

  async function check(row: RouterRow) {
    setBusy(row.id);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`/api/network/routers/${row.id}/check`, { method: "POST" });
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        pending?: boolean;
        jobId?: string;
        reachable?: boolean | null;
      };
      if (!response.ok) throw new Error(payload.error ?? "The router check could not run.");
      if (response.status === 202 && payload.pending && payload.jobId) {
        for (let attempt = 0; attempt < 25; attempt += 1) {
          await new Promise((resolve) => window.setTimeout(resolve, 2000));
          const statusResponse = await fetch(
            `/api/network/routers/${row.id}/check?jobId=${encodeURIComponent(payload.jobId)}`,
            { cache: "no-store" },
          );
          const statusPayload = (await statusResponse.json().catch(() => ({}))) as {
            pending?: boolean;
            error?: string;
            reachable?: boolean | null;
          };
          if (!statusResponse.ok) {
            throw new Error(statusPayload.error ?? "Could not read the router check result.");
          }
          if (!statusPayload.pending) {
            if (statusPayload.reachable === false) setError("Router is offline.");
            await load();
            return;
          }
        }
        setError("Router check timed out.");
        await load();
        return;
      }
      if (payload.reachable === false) setError("Router is offline.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The router check could not run.");
    } finally {
      setBusy(null);
    }
  }

  async function remove(row: RouterRow) {
    if (
      !window.confirm(
        `Delete router "${row.name}"? This removes its router record from this workspace.`,
      )
    ) {
      return;
    }
    setBusy(row.id);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`/api/network/devices/${row.id}`, { method: "DELETE" });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(payload.error ?? "Could not delete the router.");
      setNotice("Router deleted.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete the router.");
    } finally {
      setBusy(null);
    }
  }

  const columns: Array<DataTableColumn<RouterRow>> = [
    {
      key: "router",
      header: "Router",
      render: (row) => (
        <div className="min-w-0">
          <div className="truncate text-[13.5px] font-semibold text-platform-ink">{row.name}</div>
          <div className="mt-0.5 truncate text-[12px] text-platform-faint">
            {row.vendor ?? "MikroTik"}
            {row.osVersion ? ` · RouterOS ${row.osVersion}` : ""}
          </div>
        </div>
      ),
    },
    {
      key: "site",
      header: "Site",
      render: (row) =>
        row.siteName ? (
          <Link
            href={`/dashboard/network?site=${row.siteId}`}
            className="text-[13px] font-medium text-platform-ink hover:text-platform-accent"
          >
            {row.siteName}
          </Link>
        ) : (
          <StatusPill tone="warn">No site</StatusPill>
        ),
    },
    {
      key: "address",
      header: "Address",
      hideBelow: "md",
      render: (row) => (
        <div className="min-w-0 font-mono text-[12px] text-platform-muted">
          <div className="truncate">{row.ipAddress ?? row.nasName ?? "—"}</div>
          <div className="mt-0.5 text-[11px] text-platform-faint">API port {row.apiPort}</div>
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (row) => {
        const state = routerState(row);
        return (
          <div>
            <StatusPill tone={state.tone}>{state.label}</StatusPill>
            <div className="mt-1 text-[11px] text-platform-faint">
              {checkedAt(row.healthCheckedAt)}
            </div>
          </div>
        );
      },
    },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (row) =>
        canManage ? (
          <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
            <button
              type="button"
              onClick={() => void check(row)}
              disabled={busy !== null}
              className={`text-[12.5px] font-medium text-platform-accent hover:underline disabled:opacity-50 ${platformFocusRing} rounded`}
            >
              {busy === row.id ? "Checking…" : "Check"}
            </button>
            <button
              type="button"
              onClick={() => openEdit(row)}
              disabled={busy !== null}
              className={`text-[12.5px] font-medium text-platform-muted hover:text-platform-ink disabled:opacity-50 ${platformFocusRing} rounded`}
            >
              Edit
            </button>
            <button
              type="button"
              onClick={() => void remove(row)}
              disabled={busy !== null}
              className={`text-[12.5px] font-medium text-platform-danger hover:underline disabled:opacity-50 ${platformFocusRing} rounded`}
            >
              Delete
            </button>
          </div>
        ) : (
          <span className="text-[12px] text-platform-faint">View only</span>
        ),
    },
  ];

  const modalOpen = draft !== null;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 overflow-hidden rounded-2xl border border-platform-line bg-platform-panel">
        <SummaryCard label="Routers" value={summary.total} />
        <SummaryCard label="Online" value={summary.online} tone="ok" />
        <SummaryCard label="Offline" value={summary.offline} tone={summary.offline > 0 ? "danger" : "muted"} />
      </div>

      {error ? <FormError message={error} /> : null}
      {notice ? (
        <p role="status" className="rounded-xl border border-platform-ok/35 bg-platform-ok/10 px-3 py-2 text-[12.5px] text-platform-ok">
          {notice}
        </p>
      ) : null}

      {canManage ? (
        <Panel
          title="Find MikroTik routers"
          description="Scan this site's local network. The scan does not change any router."
        >
          <form onSubmit={(event) => void runScan(event)} className="flex flex-wrap items-end gap-2 border-b border-platform-line pb-3">
            <label className="min-w-[170px]">
              <span className="mb-1.5 block text-[12px] font-medium text-platform-muted">Site for this scan</span>
              <select
                value={discoverySiteId}
                onChange={(event) => setDiscoverySiteId(event.target.value)}
                className={FIELD}
              >
                <option value="">Choose a site</option>
                {sites.map((site) => (
                  <option key={site.id} value={site.id}>{site.name}</option>
                ))}
              </select>
            </label>
            <label className="min-w-[220px] flex-1">
              <span className="mb-1.5 block text-[12px] font-medium text-platform-muted">Private range to scan</span>
              <input
                required
                value={discoveryRange}
                onChange={(event) => setDiscoveryRange(event.target.value)}
                placeholder="192.168.88.0/24"
                className={`${FIELD} font-mono`}
              />
            </label>
            <button
              type="submit"
              disabled={discoveryBusy || !discoveryRange.trim()}
              className={`${shellTokens.buttonPrimary} ${platformFocusRing} disabled:cursor-not-allowed disabled:opacity-50`}
            >
              {discoveryBusy ? "Scanning LAN…" : "Scan LAN"}
            </button>
          </form>
          {discoveryError ? (
            <div className="mt-3">
              <FormError message={discoveryError} />
            </div>
          ) : null}
          {discoveryResult ? (
            <div className="mt-3 space-y-2">
              {discoveryResult.status === "pending" ? (
                <p className="text-[12.5px] text-platform-muted">
                  Scanning the local network…
                </p>
              ) : (
                <p className="text-[12.5px] text-platform-muted">
                  {discoveryResult.found ?? discoveryResult.devices?.length ?? 0} device(s) found.
                  {discoveryResult.collectors?.[0]?.detail ? ` ${discoveryResult.collectors[0].detail}` : ""}
                </p>
              )}
              {discoveryResult.status !== "pending" && (discoveryResult.devices ?? []).length === 0 ? (
                <p className="rounded-xl border border-platform-line px-3 py-3 text-[12.5px] text-platform-muted">
                  No MikroTik answered on that range. Check that the agent host is on the same LAN/VLAN and that the range includes the router address.
                </p>
              ) : discoveryResult.status === "pending" ? null : (
                <div className="divide-y divide-platform-line rounded-xl border border-platform-line">
                  {(discoveryResult.devices ?? []).map((device) => (
                    <div key={device.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5">
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold text-platform-ink">
                          {device.hostname ?? device.model ?? "MikroTik router"}
                        </div>
                        <div className="mt-0.5 text-[12px] text-platform-muted">
                          <span className="font-mono">{device.ipAddress ?? "unknown address"}</span>
                          {device.model ? ` · ${device.model}` : ""}
                          {device.osVersion ? ` · RouterOS ${device.osVersion}` : ""}
                          {device.apiPort ? ` · API ${device.apiPort}` : ""}
                        </div>
                        <div className="mt-0.5 text-[11px] text-platform-faint">
                          {discoveredRegistered(device)
                            ? "Already registered"
                            : device.status === "ignored"
                              ? "Ignored"
                              : "Ready to add"}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => pickDiscovered(device)}
                        disabled={discoveredRegistered(device) || sites.length === 0}
                        title={sites.length === 0 ? "Create a site first" : undefined}
                        className={`${shellTokens.buttonSecondary} ${platformFocusRing} disabled:cursor-not-allowed disabled:opacity-50`}
                      >
                        Use this router
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : null}
        </Panel>
      ) : null}

      <Panel
        title="Registered routers"
        description="MikroTik routers at your sites. Status updates by itself."
        actions={
          canManage ? (
            <button
              type="button"
              onClick={openCreate}
              disabled={sites.length === 0}
              title={sites.length === 0 ? "Create a site first" : undefined}
              className={`${shellTokens.buttonPrimary} ${platformFocusRing} disabled:cursor-not-allowed disabled:opacity-50`}
            >
              <svg aria-hidden viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
                <path d="M10 4.5v11M4.5 10h11" />
              </svg>
              Add router
            </button>
          ) : undefined
        }
      >
        <div className="mb-2 flex flex-wrap items-center gap-2 border-b border-platform-line pb-3">
          <label className="relative min-w-[190px] max-w-sm flex-1">
            <span className="sr-only">Search routers</span>
            <svg
              aria-hidden
              viewBox="0 0 20 20"
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-platform-faint"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
            >
              <circle cx="8.5" cy="8.5" r="5.5" />
              <path d="m13 13 4 4" />
            </svg>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search name, address, site or OS"
              className={`${FIELD} pl-9`}
            />
          </label>
          <label className="min-w-[160px]">
            <span className="sr-only">Filter by site</span>
            <select
              value={siteFilter}
              onChange={(event) => setSiteFilter(event.target.value)}
              className={FIELD}
            >
              <option value="all">All sites</option>
              {sites.map((site) => (
                <option key={site.id} value={site.id}>
                  {site.name}
                </option>
              ))}
              <option value="none">No site</option>
            </select>
          </label>
          <span className="ml-auto flex items-center gap-1.5 text-[12px] text-platform-faint">
            <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-platform-ok" />
            Live · {filtered.length} of {rows.length}
          </span>
        </div>

        {loading && rows.length === 0 ? (
          <p className="py-8 text-center text-[13px] text-platform-muted">Loading routers…</p>
        ) : (
          <DataTable
            columns={columns}
            rows={filtered}
            rowKey={(row) => row.id}
            caption="Registered routers"
            empty={
              <EmptyState
                title={rows.length === 0 ? "No routers yet" : "No routers match"}
                message={
                  rows.length === 0
                    ? "Add your first MikroTik router and assign it to a site."
                    : "Try another search or site filter."
                }
                action={
                  rows.length === 0 && canManage && sites.length > 0 ? (
                    <button
                      type="button"
                      onClick={openCreate}
                      className={`${shellTokens.buttonPrimary} ${platformFocusRing}`}
                    >
                      Add router
                    </button>
                  ) : undefined
                }
              />
            }
          />
        )}
      </Panel>

      {modalOpen && draft ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/45 p-4 backdrop-blur-sm"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && busy === null) setDraft(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="router-form-title"
            className="my-auto w-full max-w-2xl rounded-2xl border border-platform-line bg-platform-panel shadow-console"
          >
            <div className="flex items-start justify-between gap-3 border-b border-platform-line px-5 py-4">
              <div>
                <h2 id="router-form-title" className="text-[16px] font-semibold text-platform-ink">
                  {draft.id ? "Edit router" : "Add router"}
                </h2>
                <p className="mt-0.5 text-[12.5px] text-platform-muted">
                  RouterOS API connection details. Credentials are stored encrypted.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDraft(null)}
                disabled={busy !== null}
                aria-label="Close"
                className={`${shellTokens.iconButton} ${platformFocusRing}`}
              >
                <svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden>
                  <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                </svg>
              </button>
            </div>
            <form onSubmit={(event) => void save(event)} className="space-y-4 px-5 py-5">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1.5 block text-[13px] font-medium text-platform-ink">Router name</span>
                  <input
                    required
                    autoFocus
                    value={draft.name}
                    onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                    placeholder="Westlands Core"
                    className={FIELD}
                  />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-[13px] font-medium text-platform-ink">Site</span>
                  <select
                    required
                    value={draft.siteId}
                    onChange={(event) => setDraft({ ...draft, siteId: event.target.value })}
                    className={FIELD}
                  >
                    <option value="">Choose a site</option>
                    {sites.map((site) => (
                      <option key={site.id} value={site.id}>
                        {site.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block sm:col-span-2">
                  <span className="mb-1.5 block text-[13px] font-medium text-platform-ink">Address or hostname</span>
                  <input
                    required
                    value={draft.nasName}
                    onChange={(event) => setDraft({ ...draft, nasName: event.target.value })}
                    placeholder="192.168.50.1"
                    className={`${FIELD} font-mono`}
                  />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-[13px] font-medium text-platform-ink">RouterOS API port</span>
                  <input
                    required
                    type="number"
                    min="1"
                    max="65535"
                    value={draft.apiPort}
                    onChange={(event) => setDraft({ ...draft, apiPort: event.target.value })}
                    className={`${FIELD} font-mono`}
                  />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-[13px] font-medium text-platform-ink">RouterOS username</span>
                  <input
                    autoComplete="off"
                    value={draft.routerUsername}
                    onChange={(event) => setDraft({ ...draft, routerUsername: event.target.value })}
                    placeholder="admin"
                    className={FIELD}
                  />
                </label>
                <label className="block sm:col-span-2">
                  <span className="mb-1.5 block text-[13px] font-medium text-platform-ink">RouterOS password</span>
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={draft.routerPassword}
                    onChange={(event) => setDraft({ ...draft, routerPassword: event.target.value })}
                    placeholder={draft.id ? "Leave blank to keep the saved password" : "Leave blank if no password is set"}
                    className={FIELD}
                  />
                  <span className="mt-1.5 block text-[12px] text-platform-muted">
                    On a new router, leave the password blank if its account has no password. When editing, leave it blank to keep the saved password.
                  </span>
                </label>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-platform-line pt-4">
                <button
                  type="button"
                  onClick={() => setDraft(null)}
                  disabled={busy !== null}
                  className={`${shellTokens.buttonSecondary} ${platformFocusRing}`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy !== null || !draft.siteId}
                  className={`${shellTokens.buttonPrimary} ${platformFocusRing} disabled:cursor-not-allowed disabled:opacity-50`}
                >
                  {busy !== null ? "Saving…" : draft.id ? "Save changes" : "Add router"}
                </button>
              </div>
            </form>
          </section>
        </div>
      ) : null}
    </div>
  );
}
