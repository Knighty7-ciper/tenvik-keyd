"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { EmptyState, FormError, StatusPill } from "@/components/platform/ui";
import { platformFocusRing, shellTokens, type StatusTone } from "@/lib/platform/tokens";

type SiteRouter = {
  id: string;
  name: string;
  ipAddress: string | null;
  nasName: string;
  healthStatus: string | null;
  isActive: boolean;
};

type Site = {
  id: string;
  name: string;
  code: string;
  region: string | null;
  address: string | null;
  timezone: string;
  isActive: boolean;
  routers: SiteRouter[];
  _count: { subscriptions: number };
};

type SiteForm = {
  mode: "create" | "edit";
  id?: string;
  name: string;
  code: string;
  region: string;
  address: string;
  timezone: string;
};

const FIELD =
  "w-full rounded-xl border border-platform-line bg-platform-panel px-3 py-2 text-[13.5px] text-platform-ink placeholder:text-platform-faint outline-none transition focus:border-platform-accent focus:ring-2 focus:ring-platform-accent/15";

function routerState(router: SiteRouter): { tone: StatusTone; label: string } {
  if (!router.isActive) return { tone: "neutral", label: "Switched off" };
  switch (router.healthStatus) {
    case "online":
      return { tone: "ok", label: "Working" };
    case "offline":
      return { tone: "danger", label: "Offline" };
    case "degraded":
      return { tone: "warn", label: "Needs a check" };
    default:
      return { tone: "neutral", label: "Not checked" };
  }
}

function SummaryCard({
  label,
  value,
  hint,
}: {
  label: string;
  value: string | number;
  hint: string;
}) {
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

export function SiteManagementTable({
  sites,
  canManage,
  initialError = null,
  initialNotice = null,
}: {
  sites: Site[];
  canManage: boolean;
  initialError?: string | null;
  initialNotice?: string | null;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [form, setForm] = useState<SiteForm | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(initialError);
  const [notice, setNotice] = useState<string | null>(initialNotice);

  const totals = useMemo(() => {
    const routers = sites.flatMap((site) => site.routers);
    return {
      sites: sites.length,
      routers: routers.length,
      working: routers.filter((item) => item.isActive && item.healthStatus === "online").length,
      subscribers: sites.reduce((sum, site) => sum + site._count.subscriptions, 0),
      emptySites: sites.filter((site) => site.routers.length === 0).length,
    };
  }, [sites]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return sites;
    return sites.filter((site) =>
      [
        site.name,
        site.code,
        site.region,
        site.address,
        ...site.routers.map((item) => item.name),
      ].some((value) => value?.toLowerCase().includes(needle)),
    );
  }, [sites, query]);

  function openCreate() {
    setError(null);
    setNotice(null);
    setForm({
      mode: "create",
      name: "",
      code: "",
      region: "",
      address: "",
      timezone: "Africa/Nairobi",
    });
  }

  function openEdit(site: Site) {
    setError(null);
    setNotice(null);
    setForm({
      mode: "edit",
      id: site.id,
      name: site.name,
      code: site.code,
      region: site.region ?? "",
      address: site.address ?? "",
      timezone: site.timezone,
    });
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form) return;
    const name = form.name.trim();
    const code = form.code.trim().toUpperCase();
    if (!name || (form.mode === "create" && !code)) {
      setError("A site needs a name and a short code.");
      return;
    }

    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const payload = {
        name,
        ...(form.mode === "create" ? { code } : {}),
        region: form.region.trim(),
        address: form.address.trim(),
        timezone: form.timezone.trim() || "Africa/Nairobi",
      };
      const response = await fetch(
        form.mode === "create" ? "/api/sites" : `/api/sites/${form.id}`,
        {
          method: form.mode === "create" ? "POST" : "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
      };
      if (!response.ok) {
        throw new Error(body.message ?? body.error ?? "Could not save the site.");
      }
      setNotice(form.mode === "create" ? "Site added." : "Site updated.");
      setForm(null);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the site.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(site: Site) {
    if (
      !window.confirm(
        `Delete "${site.name}"? Its routers and subscribers stay, but they will no longer be assigned to a site.`,
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`/api/sites/${site.id}`, { method: "DELETE" });
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
      };
      if (!response.ok) {
        throw new Error(body.message ?? body.error ?? "Could not delete the site.");
      }
      setNotice("Site deleted.");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete the site.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="grid grid-cols-2 gap-3 border-b border-platform-line p-4 sm:p-5 lg:grid-cols-4">
        <SummaryCard label="Sites" value={totals.sites} hint="Locations on record" />
        <SummaryCard
          label="Routers"
          value={totals.routers}
          hint={`${totals.working} working right now`}
        />
        <SummaryCard
          label="Subscribers"
          value={totals.subscribers}
          hint="Assigned to a site"
        />
        <SummaryCard
          label="Sites without a router"
          value={totals.emptySites}
          hint={totals.emptySites > 0 ? "Add a router to these sites" : "Every site has a router"}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-platform-line p-4 sm:px-5">
        <label className="relative min-w-[200px] max-w-sm flex-1">
          <span className="sr-only">Search sites</span>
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
            placeholder="Search sites, codes or routers"
            className={`${FIELD} pl-9`}
          />
        </label>
        <div className="flex items-center gap-2">
          <span className="text-[12px] text-platform-faint">
            {filtered.length} of {sites.length} {sites.length === 1 ? "site" : "sites"}
          </span>
          {canManage ? (
            <button
              type="button"
              onClick={openCreate}
              className={`${shellTokens.buttonPrimary} ${platformFocusRing}`}
            >
              <svg aria-hidden viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
                <path d="M10 4.5v11M4.5 10h11" />
              </svg>
              Add site
            </button>
          ) : null}
        </div>
      </div>

      {error ? <FormError className="mx-4 mt-4 sm:mx-5" message={error} /> : null}
      {notice ? (
        <p role="status" className="mx-4 mt-4 rounded-xl border border-platform-ok/35 bg-platform-ok/10 px-3 py-2 text-[12.5px] text-platform-ok sm:mx-5">
          {notice}
        </p>
      ) : null}

      {form ? (
        <form onSubmit={(event) => void save(event)} className="border-b border-platform-line bg-platform-elevated/50 p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-semibold text-platform-ink">
                {form.mode === "create" ? "Add a site" : `Edit ${form.name || "site"}`}
              </h2>
              <p className="mt-0.5 text-[12.5px] text-platform-muted">
                A site groups the routers and subscribers at one place.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setForm(null)}
              disabled={busy}
              className={`${shellTokens.buttonSecondary} ${platformFocusRing}`}
            >
              Cancel
            </button>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-medium text-platform-ink">Site name</span>
              <input
                required
                autoFocus
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                placeholder="Westlands"
                className={FIELD}
              />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-medium text-platform-ink">Short code</span>
              <input
                required={form.mode === "create"}
                value={form.code}
                disabled={form.mode === "edit"}
                onChange={(event) => setForm({ ...form, code: event.target.value.toUpperCase() })}
                placeholder="WST"
                className={`${FIELD} font-mono uppercase disabled:opacity-60`}
              />
              <span className="mt-1.5 block text-[12px] text-platform-muted">
                {form.mode === "edit" ? "The site code cannot be changed." : "Short unique code, for example WST."}
              </span>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-medium text-platform-ink">Region</span>
              <input
                value={form.region}
                onChange={(event) => setForm({ ...form, region: event.target.value })}
                placeholder="Nairobi"
                className={FIELD}
              />
            </label>
            <label className="block sm:col-span-2">
              <span className="mb-1.5 block text-[13px] font-medium text-platform-ink">Address</span>
              <input
                value={form.address}
                onChange={(event) => setForm({ ...form, address: event.target.value })}
                placeholder="Waiyaki Way, Westlands"
                className={FIELD}
              />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-medium text-platform-ink">Timezone</span>
              <input
                value={form.timezone}
                onChange={(event) => setForm({ ...form, timezone: event.target.value })}
                placeholder="Africa/Nairobi"
                className={`${FIELD} font-mono`}
              />
            </label>
          </div>
          <div className="mt-4 flex items-center gap-2">
            <button
              type="submit"
              disabled={busy}
              className={`${shellTokens.buttonPrimary} ${platformFocusRing}`}
            >
              {busy ? "Saving…" : form.mode === "create" ? "Add site" : "Save changes"}
            </button>
          </div>
        </form>
      ) : null}

      {sites.length === 0 ? (
        <EmptyState
          title="No sites yet"
          message="Add your first site, then connect the routers that serve it."
          action={
            canManage ? (
              <button
                type="button"
                onClick={openCreate}
                className={`${shellTokens.buttonPrimary} ${platformFocusRing}`}
              >
                Add the first site
              </button>
            ) : undefined
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No matching sites"
          message="Try a different site name, code or router name."
        />
      ) : (
        <ul className="divide-y divide-platform-line/70">
          {filtered.map((site) => (
            <li key={site.id} className="p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-platform-accent/10 text-platform-accent">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
                      <path d="M4 20V6.5L12 3l8 3.5V20" />
                      <path d="M9 13h.01M12 13h.01M15 13h.01M10 20v-3h4v3" />
                    </svg>
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/dashboard/sites/${site.id}/subscribers`}
                        className={`truncate text-[15px] font-semibold text-platform-ink hover:text-platform-accent ${platformFocusRing}`}
                      >
                        {site.name}
                      </Link>
                      <span className="rounded-md border border-platform-line bg-platform-elevated px-1.5 py-0.5 font-mono text-[10.5px] text-platform-muted">
                        {site.code}
                      </span>
                      {!site.isActive ? <StatusPill tone="neutral">Not active</StatusPill> : null}
                    </div>
                    <p className="mt-1 text-[12.5px] text-platform-muted">
                      {[site.address, site.region, site.timezone].filter(Boolean).join(" · ") || "No address recorded"}
                    </p>
                    <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-platform-faint">
                      <span>
                        <strong className="font-semibold text-platform-ink">{site.routers.length}</strong>{" "}
                        {site.routers.length === 1 ? "router" : "routers"}
                      </span>
                      <span>
                        <strong className="font-semibold text-platform-ink">{site._count.subscriptions}</strong>{" "}
                        {site._count.subscriptions === 1 ? "subscriber" : "subscribers"}
                      </span>
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/dashboard/sites/${site.id}/subscribers`}
                    className={`${shellTokens.buttonSecondary} ${platformFocusRing}`}
                  >
                    Subscribers
                  </Link>
                  <Link
                    href={`/dashboard/network?site=${site.id}`}
                    className={`${shellTokens.buttonSecondary} ${platformFocusRing}`}
                  >
                    Routers
                  </Link>
                  {canManage ? (
                    <>
                      <button
                        type="button"
                        onClick={() => openEdit(site)}
                        disabled={busy}
                        className={`${shellTokens.buttonSecondary} ${platformFocusRing}`}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void remove(site)}
                        disabled={busy}
                        className={`inline-flex h-9 items-center justify-center rounded-xl border border-platform-danger/35 bg-platform-panel px-3 text-[13px] font-medium text-platform-danger transition-colors hover:bg-platform-danger/10 disabled:opacity-50 ${platformFocusRing}`}
                      >
                        Delete
                      </button>
                    </>
                  ) : null}
                </div>
              </div>

              {site.routers.length === 0 ? (
                <div className="mt-4 rounded-xl border border-dashed border-platform-line px-4 py-3 text-[12.5px] text-platform-muted">
                  No routers at this site yet.{" "}
                  <Link
                    href={`/dashboard/network?site=${site.id}`}
                    className="font-medium text-platform-accent hover:underline"
                  >
                    Open routers
                  </Link>{" "}
                  to connect one.
                </div>
              ) : (
                <ul className="mt-4 grid gap-2 sm:grid-cols-2">
                  {site.routers.map((router) => {
                    const state = routerState(router);
                    return (
                      <li
                        key={router.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-platform-line bg-platform-elevated/40 px-3 py-2.5"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-[13px] font-medium text-platform-ink">
                            {router.name}
                          </div>
                          <div className="mt-0.5 truncate font-mono text-[11px] text-platform-faint">
                            {router.ipAddress ?? router.nasName}
                          </div>
                        </div>
                        <StatusPill tone={state.tone}>{state.label}</StatusPill>
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
