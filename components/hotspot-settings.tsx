"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";
import { Panel } from "@/components/platform/ui";
import { HotspotPortalPreview } from "@/components/hotspot-portal";

interface Branding {
  portalTitle: string;
  tagline: string;
  logoUrl: string;
  accent: string;
  supportPhone: string;
  supportEmail: string;
  showPackages: boolean;
  notes: string;
}

interface PlanRow {
  id: string;
  name: string;
  description: string | null;
  priceMinor: string;
  downloadKbps: number;
  uploadKbps: number;
  dataCapBytes: string;
  sessionTimeoutSeconds: number;
  onlineTimeLimitSeconds: number;
  maxDevices: number;
  hotspotDataLimitBytes: string;
  validityDays: number;
  isActive: boolean;
  isHotspot: boolean;
}

interface RouterRow {
  id: string;
  name: string;
  host: string;
  hotspotPortal: boolean;
  lastVerifiedAt: string | null;
  radiusServerIp: string | null;
  hasRadiusSecret: boolean;
  isActive: boolean;
}

interface StepReport {
  router: string;
  ok: boolean;
  changes: Array<{ step: string; action: string; detail?: string }>;
  checks: Array<{ step: string; ok: boolean; detail: string }>;
  error: string | null;
}

export function HotspotSettings({
  portalUrl,
  operatorName,
  branding,
  plans,
  routers,
}: {
  portalUrl: string;
  operatorName: string;
  branding: Branding;
  plans: PlanRow[];
  routers: RouterRow[];
}) {
  const router = useRouter();
  const [form, setForm] = useState(branding);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busyPlan, setBusyPlan] = useState<string | null>(null);

  async function saveBranding() {
    setSaving(true);
    setError(null);
    setSaved(null);
    try {
      const response = await fetch("/api/settings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ section: "hotspot", values: form }),
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setError(payload.error ?? "The settings could not be saved.");
        return;
      }
      setSaved("Saved. The portal shows these changes on the next load.");
      router.refresh();
    } catch {
      setError("The platform could not be reached.");
    } finally {
      setSaving(false);
    }
  }

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(portalUrl);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  async function toggleShelf(plan: PlanRow) {
    setError(null);
    setBusyPlan(plan.id);
    try {
      const response = await fetch("/api/plans", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ planId: plan.id, isHotspot: !plan.isHotspot }),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string };
        setError(payload.error ?? "That change could not be saved.");
        return;
      }
      router.refresh();
    } catch {
      setError("The platform could not be reached.");
    } finally {
      setBusyPlan(null);
    }
  }

  const onShelf = plans.filter((plan) => plan.isHotspot);
  const pointing = routers.filter((device) => device.hotspotPortal);
  const checked = routers.filter((device) => device.lastVerifiedAt !== null);

  return (
    <div className="space-y-4">
      {error && (
        <p className="rounded-xl border border-platform-danger/35 bg-platform-danger/10 px-3 py-2 text-xs text-platform-danger">
          {error}
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <SetupStep
          number="1"
          title="Your portal"
          detail={portalUrl ? "Address ready and brandable below." : "Set a public address first."}
          ready={Boolean(portalUrl)}
        />
        <SetupStep
          number="2"
          title="Packages on sale"
          detail={
            onShelf.length > 0
              ? `${onShelf.length} package${onShelf.length === 1 ? "" : "s"} visible on the portal.`
              : "No package is on the shelf yet."
          }
          ready={onShelf.length > 0}
        />
        <SetupStep
          number="3"
          title="Router setup"
          detail={
            pointing.length > 0
              ? `${pointing.length} of ${routers.length} router${routers.length === 1 ? "" : "s"} point at this portal.`
              : routers.length === 0
                ? "No router is registered yet."
                : checked.length > 0
                  ? "The router replied without a portal binding. Run setup below."
                  : "Not checked yet. Read the router below to see its state."
          }
          ready={pointing.length > 0}
        />
      </div>

      <Panel
        title="Portal address"
        description="Where customers land when they join the WiFi. The router adds /login to this address."
      >
        <div className="flex flex-wrap items-center gap-3">
          <code className="min-w-0 truncate rounded-xl border border-platform-line bg-platform-panel px-3 py-2 font-mono text-xs text-platform-ink">
            {portalUrl || "No public portal address configured"}
          </code>
          <Button variant="secondary" onClick={copyAddress} disabled={!portalUrl}>
            {copied ? "Copied" : "Copy address"}
          </Button>
          {portalUrl && (
            <a
              href={portalUrl}
              target="_blank"
              rel="noreferrer"
              className="text-xs font-medium text-platform-ok hover:text-platform-accent"
            >
              Open portal →
            </a>
          )}
        </div>
      </Panel>

      <Panel
        title="1. Brand the portal"
        description="Your name, colour and contact details. Customers never see Tenvik branding here."
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Name on the portal"
            value={form.portalTitle}
            placeholder={operatorName || "Your WiFi"}
            onChange={(value) => setForm({ ...form, portalTitle: value })}
          />
          <Field
            label="One line under it"
            value={form.tagline}
            placeholder="Connect to the internet"
            onChange={(value) => setForm({ ...form, tagline: value })}
          />
          <Field
            label="Logo image address"
            value={form.logoUrl}
            placeholder="https://…"
            onChange={(value) => setForm({ ...form, logoUrl: value })}
          />
          <Field
            label="Accent colour"
            value={form.accent}
            placeholder="#2E9E82"
            onChange={(value) => setForm({ ...form, accent: value })}
          />
          <Field
            label="Support number"
            value={form.supportPhone}
            placeholder="0700 000 000"
            onChange={(value) => setForm({ ...form, supportPhone: value })}
          />
          <Field
            label="Support email"
            value={form.supportEmail}
            placeholder="help@example.co.ke"
            onChange={(value) => setForm({ ...form, supportEmail: value })}
          />
          <Field
            label="Small notes"
            value={form.notes}
            placeholder="Any short note for customers"
            onChange={(value) => setForm({ ...form, notes: value })}
          />
        </div>

        <label className="mt-3 flex items-center gap-2 text-xs text-platform-muted">
          <input
            type="checkbox"
            checked={form.showPackages}
            onChange={(event) => setForm({ ...form, showPackages: event.target.checked })}
            className="h-4 w-4 rounded border-platform-rule bg-platform-panel text-platform-ok"
          />
          Offer packages on the portal
        </label>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button onClick={saveBranding} disabled={saving}>
            {saving ? "Saving…" : "Save portal changes"}
          </Button>
          {saved && <span className="text-xs text-platform-ok">{saved}</span>}
        </div>

        <div className="mt-5 rounded-xl border border-platform-line bg-platform-surface p-4">
          <p className="mb-3 text-[11px] font-medium uppercase tracking-wide text-platform-faint">
            Live customer preview
          </p>
          <HotspotPortalPreview
            branding={{
              portalTitle: form.portalTitle.trim() || `${operatorName || "Your"} WiFi`,
              tagline: form.tagline,
              logoUrl: form.logoUrl.trim() || null,
              accent: form.accent || "#3BE0A4",
              supportPhone: form.supportPhone.trim() || null,
              supportEmail: form.supportEmail.trim() || null,
              showPackages: form.showPackages,
              notes: form.notes.trim() || null,
            }}
            packages={plans
              .filter((plan) => plan.isActive && plan.isHotspot)
              .map((plan) => ({
                id: plan.id,
                name: plan.name,
                description: plan.description,
                priceMinor: plan.priceMinor,
                downloadKbps: plan.downloadKbps,
                uploadKbps: plan.uploadKbps,
                dataCapBytes: plan.dataCapBytes,
                validityDays: plan.validityDays,
                sessionTimeoutSeconds: plan.sessionTimeoutSeconds,
                onlineTimeLimitSeconds: plan.onlineTimeLimitSeconds,
                maxDevices: plan.maxDevices,
                hotspotDataLimitBytes: plan.hotspotDataLimitBytes,
              }))}
          />
        </div>
      </Panel>

      <Panel
        title="2. Choose packages"
        description="Packages marked On sale appear on the portal. Removing one does not delete it or change existing customers."
      >
        {plans.length === 0 ? (
          <p className="text-sm text-platform-faint">No package exists yet. Create one under Packages first.</p>
        ) : (
          <ul className="space-y-2">
            {plans.map((plan) => (
              <li
                key={plan.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-platform-line bg-platform-panel px-3 py-3"
              >
                <div>
                  <div className="flex items-center gap-2 text-sm text-platform-ink">
                    {plan.name}
                    {plan.isHotspot ? (
                      <span className="rounded-full bg-platform-ok/15 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-platform-ok">
                        On sale
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-0.5 font-mono text-[12px] text-platform-faint">
                    KES {Number(plan.priceMinor) / 100} · {plan.validityDays} day{plan.validityDays === 1 ? "" : "s"}
                  </div>
                </div>
                <Button
                  variant={plan.isHotspot ? "secondary" : "primary"}
                  onClick={() => toggleShelf(plan)}
                  disabled={busyPlan === plan.id}
                >
                  {busyPlan === plan.id
                    ? "Saving…"
                    : plan.isHotspot
                      ? "Remove from shelf"
                      : "Add to shelf"}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <HotspotRouterSetup routers={routers} />
    </div>
  );
}

/**
 * The complete router setup panel.
 *
 * The operator reads the router through the site LAN agent, picks the
 * customer bridge and runs one setup. The agent writes the gateway, pool,
 * DHCP, hotspot server, portal binding, firewall/NAT and RADIUS wiring
 * (when configured), then verifies every step by reading RouterOS back.
 */
interface LiveState {
  interfaces: Array<{ name: string; type: string; running: boolean }>;
  servers: Array<{ name: string | null; interface: string | null; profile: string | null }>;
  profiles: string[];
  pools: string[];
  activeSessions: number;
  portalLoginPagePresent: boolean;
}

function HotspotRouterSetup({ routers }: { routers: RouterRow[] }) {
  const pageRouter = useRouter();
  const [routerId, setRouterId] = useState(routers[0]?.id ?? "");
  const [live, setLive] = useState<LiveState | null>(null);
  const [reading, setReading] = useState(false);
  const [interfaceName, setInterfaceName] = useState("");
  const [addressCidr, setAddressCidr] = useState("10.20.0.1/24");
  const [poolRange, setPoolRange] = useState("10.20.0.10-10.20.0.254");
  const [configurePortal, setConfigurePortal] = useState(true);
  const [wireRadius, setWireRadius] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<StepReport | null>(null);

  const selected = routers.find((row) => row.id === routerId) ?? null;
  const radiusReady = Boolean(selected?.radiusServerIp && selected?.hasRadiusSecret);

  async function readRouter(clearReport = true) {
    if (!routerId) return;
    setReading(true);
    setError(null);
    if (clearReport) setReport(null);
    try {
      const response = await fetch(
        `/api/network/hotspot/live?nasDeviceId=${encodeURIComponent(routerId)}`,
        { cache: "no-store" },
      );
      const payload = (await response.json().catch(() => ({}))) as Partial<LiveState> & { error?: string };
      if (!response.ok) {
        setError(payload.error ?? "The router did not answer.");
        setLive(null);
        return;
      }
      setLive({
        interfaces: payload.interfaces ?? [],
        servers: payload.servers ?? [],
        profiles: payload.profiles ?? [],
        pools: payload.pools ?? [],
        activeSessions: payload.activeSessions ?? 0,
        portalLoginPagePresent: Boolean(payload.portalLoginPagePresent),
      });
      const bridges = (payload.interfaces ?? []).filter(
        (row) => row.type.toLowerCase() === "bridge",
      );
      const existing = payload.servers?.[0]?.interface ?? null;
      const named = bridges.find((row) => row.name.toLowerCase().includes("hotspot"))?.name ?? null;
      setInterfaceName(existing ?? named ?? bridges[0]?.name ?? "");
      // The read recorded what the router reported, so the tiles and the
      // router list above are now stale until the page re-renders.
      pageRouter.refresh();
    } catch {
      setError("The platform could not reach the LAN agent.");
    } finally {
      setReading(false);
    }
  }

  async function setupHotspot() {
    if (!routerId || !interfaceName) return;
    setBusy(true);
    setError(null);
    setReport(null);
    try {
      const response = await fetch("/api/network/hotspot/setup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          nasDeviceId: routerId,
          interfaceName,
          addressCidr,
          poolRange,
          configurePortal,
          wireRadius: radiusReady && wireRadius,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        router?: { name?: string };
        changes?: StepReport["changes"];
        checks?: StepReport["checks"];
      };
      if (!response.ok) {
        setError(payload.error ?? "The router could not be changed.");
        return;
      }
      setReport({
        router: payload.router?.name ?? selected?.name ?? "Router",
        ok: Boolean(payload.ok),
        changes: payload.changes ?? [],
        checks: payload.checks ?? [],
        error: payload.error ?? null,
      });
      await readRouter(false);
    } catch {
      setError("The platform could not reach the LAN agent.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel
      title="3. Set up the router"
      description="Read the router through the site LAN agent, then set up the hotspot and point it at your portal in one verified run."
    >
      {error && (
        <p className="mb-3 rounded-xl border border-platform-danger/35 bg-platform-danger/10 px-3 py-2 text-xs text-platform-danger">
          {error}
        </p>
      )}

      {routers.length === 0 ? (
        <p className="text-sm text-platform-faint">
          No router is registered yet. Add one on the Network page first.
        </p>
      ) : (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
            <label className="block">
              <span className="mb-1 block text-[13px] text-platform-faint">Router</span>
              <select
                value={routerId}
                onChange={(event) => {
                  setRouterId(event.target.value);
                  setLive(null);
                  setReport(null);
                  setInterfaceName("");
                }}
                className="w-full rounded-xl border border-platform-line bg-platform-panel px-3 py-2 text-sm text-platform-ink focus-ring-console focus:border-platform-accent"
              >
                {routers.map((row) => (
                  <option key={row.id} value={row.id} disabled={!row.isActive}>
                    {row.name} — {row.host} ·{" "}
                    {row.hotspotPortal
                      ? "portal on"
                      : row.lastVerifiedAt
                        ? "portal not bound"
                        : "not checked yet"}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex items-end">
              <Button variant="secondary" onClick={() => readRouter()} disabled={reading || !routerId}>
                {reading ? "Reading router…" : live ? "Read again" : "Read the router"}
              </Button>
            </div>
          </div>

          {!live && !reading && (
            <p className="rounded-xl border border-dashed border-platform-line bg-platform-surface px-3 py-3 text-xs text-platform-muted">
              Start by reading the router. The agent lists its bridges, hotspot servers, profiles and pools so you can choose safe values.
            </p>
          )}

          {live && (
            <>
              <div className="grid gap-2 text-[12px] sm:grid-cols-2 lg:grid-cols-4">
                <StatusTile
                  label="Hotspot servers"
                  value={
                    live.servers.length > 0
                      ? live.servers.map((row) => `${row.name ?? "unnamed"} on ${row.interface ?? "?"}`).join(", ")
                      : "None yet"
                  }
                />
                <StatusTile
                  label="Portal binding"
                  value={
                    live.portalLoginPagePresent
                      ? "Router redirects customers to your portal"
                      : "Router shows its own login page"
                  }
                />
                <StatusTile label="Customers online" value={String(live.activeSessions)} />
                <StatusTile
                  label="Router resources"
                  value={`${live.interfaces.length} interfaces · ${live.profiles.length} package profiles · ${live.pools.length} pools`}
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <label className="block">
                  <span className="mb-1 block text-[13px] text-platform-faint">Customer bridge</span>
                  <select
                    value={interfaceName}
                    onChange={(event) => setInterfaceName(event.target.value)}
                    className="w-full rounded-xl border border-platform-line bg-platform-panel px-3 py-2 text-sm text-platform-ink focus-ring-console focus:border-platform-accent"
                  >
                    <option value="">Choose a bridge…</option>
                    {live.interfaces.map((row) => (
                      <option key={row.name} value={row.name}>
                        {row.name} ({row.type}{row.running ? ", up" : ", down"})
                      </option>
                    ))}
                  </select>
                </label>
                <Field
                  label="Gateway address"
                  value={addressCidr}
                  placeholder="10.20.0.1/24"
                  onChange={setAddressCidr}
                />
                <Field
                  label="Customer address range"
                  value={poolRange}
                  placeholder="10.20.0.10-10.20.0.254"
                  onChange={setPoolRange}
                />
              </div>

              <div className="space-y-2 rounded-xl border border-platform-line bg-platform-surface p-3 text-xs text-platform-muted">
                <label className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    checked={configurePortal}
                    onChange={(event) => setConfigurePortal(event.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-platform-rule bg-platform-panel text-platform-ok"
                  />
                  <span>
                    <span className="font-medium text-platform-ink">Point the router at this portal</span>
                    <span className="block text-platform-faint">
                      Installs the local redirect page and adds the portal and payment hosts to the walled garden.
                    </span>
                  </span>
                </label>
                {radiusReady ? (
                  <label className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      checked={wireRadius}
                      onChange={(event) => setWireRadius(event.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-platform-rule bg-platform-panel text-platform-ok"
                    />
                    <span>
                      <span className="font-medium text-platform-ink">
                        Wire RADIUS at {selected?.radiusServerIp}
                      </span>
                      <span className="block text-platform-faint">
                        Enables RADIUS for Hotspot only, with interim accounting, CoA incoming and the firewall accept rule. PPPoE is not changed.
                      </span>
                    </span>
                  </label>
                ) : (
                  <p className="rounded-lg border border-platform-warn/30 bg-platform-warn/10 px-2.5 py-2 text-platform-warn">
                    RADIUS is not configured for this router. The hotspot uses local accounts until a RADIUS server and shared secret are saved.
                  </p>
                )}
                <p className="text-platform-faint">
                  Every run also adds the gateway address, customer pool, DHCP server/network, hotspot profile, hotspot server and NAT masquerade rule. Existing entries are kept and verified.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Button onClick={setupHotspot} disabled={busy || !interfaceName || !selected?.isActive}>
                  {busy ? "Setting up on router…" : "Set up hotspot and portal"}
                </Button>
                {!selected?.isActive && (
                  <p className="text-[11px] text-platform-danger">This router is inactive. Activate it first.</p>
                )}
              </div>
            </>
          )}

          {report && (
            <div
              className={`rounded-xl border p-3 ${
                report.ok
                  ? "border-platform-ok/35 bg-platform-ok/10"
                  : "border-platform-danger/35 bg-platform-danger/10"
              }`}
            >
              <p className="text-xs font-semibold text-platform-ink">
                {report.router} — {report.ok ? "setup complete" : "setup needs attention"}
              </p>
              {report.error && (
                <p className="mt-1 text-[12px] text-platform-danger">{report.error}</p>
              )}
              {report.checks.length > 0 && (
                <ul className="mt-2 space-y-1">
                  {report.checks.map((check, index) => (
                    <li key={`${check.step}-${index}`} className="flex gap-2 text-[11px] text-platform-muted">
                      <span className={check.ok ? "text-platform-ok" : "text-platform-danger"}>
                        {check.ok ? "✓" : "✕"}
                      </span>
                      <span>
                        <span className="font-medium text-platform-ink">{check.step}:</span> {check.detail}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {report.changes.length > 0 && (
                <details className="mt-2 text-[11px] text-platform-muted">
                  <summary className="cursor-pointer font-medium text-platform-ink">
                    What changed on the router ({report.changes.length})
                  </summary>
                  <ul className="mt-1.5 space-y-1">
                    {report.changes.map((change, index) => (
                      <li key={index}>
                        {change.step}: {change.action}
                        {change.detail ? ` — ${change.detail}` : ""}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          )}
        </div>
      )}
    </Panel>
  );
}

function SetupStep({
  number,
  title,
  detail,
  ready,
}: {
  number: string;
  title: string;
  detail: string;
  ready: boolean;
}) {
  return (
    <div className="rounded-xl border border-platform-line bg-platform-panel p-3.5 shadow-console">
      <div className="flex items-center gap-2">
        <span
          className={`flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-semibold ${
            ready
              ? "bg-platform-ok/15 text-platform-ok"
              : "bg-platform-surface text-platform-faint"
          }`}
        >
          {ready ? "✓" : number}
        </span>
        <span className="text-sm font-medium text-platform-ink">{title}</span>
      </div>
      <p className="mt-1.5 text-[12px] leading-relaxed text-platform-muted">{detail}</p>
    </div>
  );
}

function StatusTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-platform-line bg-platform-panel px-3 py-2.5">
      <div className="text-[10px] font-medium uppercase tracking-wide text-platform-faint">{label}</div>
      <div className="mt-0.5 text-[12px] text-platform-ink">{value}</div>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-[13px] text-platform-faint">{label}</span>
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="w-full rounded-xl border border-platform-line bg-platform-panel px-3 py-2 text-sm text-platform-ink focus-ring-console placeholder:text-platform-faint focus:border-platform-accent"
      />
    </label>
  );
}
