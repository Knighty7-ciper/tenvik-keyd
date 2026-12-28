"use client";

/**
 * Workspace switcher for the top bar.
 *
 * Shows the current workspace, lets a person with more than one workspace
 * switch, and keeps links to workspace settings and plan billing. Styled
 * with the operator theme tokens so it reads in both light and dark mode.
 */

import { useEffect, useRef, useState } from "react";
import Link from "next/link";

interface Workspace {
  tenantId: string;
  name: string;
  slug: string;
  role: string;
  lastUsedAt: string | null;
  current: boolean;
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 20 20"
      className={`h-4 w-4 shrink-0 text-platform-faint transition-transform ${open ? "rotate-180" : ""}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m5 7.5 5 5 5-5" />
    </svg>
  );
}

export function WorkspaceSwitcher({
  currentName,
  variant = "navbar",
  showSites = true,
  showIntegrations = true,
  showInvoices = true,
}: {
  currentName: string;
  variant?: "sidebar" | "navbar";
  /** Only offer links this role can open. */
  showSites?: boolean;
  showIntegrations?: boolean;
  showInvoices?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [switching, setSwitching] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [createName, setCreateName] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const current = workspaces.find((workspace) => workspace.current) ?? workspaces[0];
  const currentSlug = current?.slug;
  const canInvite = current?.role === "admin";
  const settingsHref = currentSlug ? `/workspaces/${currentSlug}` : "/workspaces";
  const membersHref = currentSlug ? `/workspaces/${currentSlug}/members` : "/workspaces";

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const response = await fetch("/api/auth/organisations", { credentials: "same-origin" });
        if (!response.ok) return;
        const data = (await response.json()) as { organisations?: Workspace[] };
        if (!cancelled) setWorkspaces(data.organisations ?? []);
      } catch {
        // Keep the current workspace name if the list cannot load.
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (container.current && !container.current.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  async function switchTo(tenantId: string) {
    setSwitching(tenantId);
    try {
      const response = await fetch("/api/auth/switch-organisation", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tenantId }),
      });
      if (!response.ok) {
        setSwitching(null);
        return;
      }
      window.location.reload();
    } catch {
      setSwitching(null);
    }
  }

  async function createWorkspace(event: React.FormEvent) {
    event.preventDefault();
    if (createName.trim().length < 2) return;
    setCreating(true);
    setCreateError(null);
    try {
      const response = await fetch("/api/organisations", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: createName.trim() }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        tenantId?: string;
        message?: string;
      };
      if (!response.ok || !data.tenantId) {
        setCreateError(data.message ?? "We could not create that workspace.");
        setCreating(false);
        return;
      }
      const switched = await fetch("/api/auth/switch-organisation", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tenantId: data.tenantId }),
      });
      if (!switched.ok) {
        setCreateError("Workspace created. Reload the page to open it.");
        setCreating(false);
        return;
      }
      window.location.reload();
    } catch {
      setCreateError("We could not reach the server. Please try again.");
      setCreating(false);
    }
  }

  return (
    <div className="relative w-full" ref={container}>
      <button
        type="button"
        aria-label={"Workspace: " + currentName}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className={
          variant === "navbar"
            ? "flex min-h-9 w-full items-center gap-1.5 rounded-xl px-2.5 text-left transition hover:bg-platform-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-platform-focus/70"
            : "flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border border-platform-line bg-platform-elevated px-3 py-2 text-left transition hover:border-platform-rule focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-platform-focus/70"
        }
      >
        <span className="min-w-0 truncate text-[13.5px] font-semibold text-platform-ink">
          {currentName}
        </span>
        <Chevron open={open} />
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="Workspace menu"
          className="absolute left-0 top-full z-50 mt-2 max-h-[min(70vh,520px)] w-[304px] max-w-[calc(100vw-72px)] overflow-y-auto overscroll-contain rounded-2xl border border-platform-line bg-platform-panel p-2.5 text-platform-ink shadow-console"
        >
          <div className="px-1.5 pb-2">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-[13.5px] font-semibold">{currentName}</p>
                <p className="mt-0.5 text-[11.5px] text-platform-faint">Workspace</p>
              </div>
              {workspaces.length > 1 ? (
                <span className="shrink-0 text-[11.5px] font-medium text-platform-faint">
                  {workspaces.length} workspaces
                </span>
              ) : null}
            </div>
            {workspaces.length > 1 ? (
              <div className="mt-2 space-y-0.5 border-t border-platform-line pt-2">
                <p className="px-1 pb-1 text-[11.5px] font-semibold text-platform-faint">
                  Switch workspace
                </p>
                {workspaces.map((workspace) => (
                  <button
                    key={workspace.tenantId}
                    type="button"
                    disabled={switching !== null}
                    onClick={() =>
                      workspace.current ? setOpen(false) : void switchTo(workspace.tenantId)
                    }
                    className={`flex min-h-9 w-full items-center justify-between gap-2 rounded-lg px-2.5 text-left text-[12.5px] transition disabled:opacity-50 ${
                      workspace.current
                        ? "bg-platform-accent/10 font-semibold text-platform-accent"
                        : "font-medium text-platform-muted hover:bg-platform-elevated hover:text-platform-ink"
                    }`}
                  >
                    <span className="min-w-0 truncate">{workspace.name}</span>
                    <span className="shrink-0 text-[11px] text-platform-faint">
                      {switching === workspace.tenantId
                        ? "Switching…"
                        : workspace.current
                          ? "Current"
                          : ""}
                    </span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          <Link
            href={currentSlug ? `/workspaces/${currentSlug}/subscription` : "/pricing"}
            onClick={() => setOpen(false)}
            className="flex min-h-9 w-full items-center justify-center rounded-xl border border-platform-accent/35 bg-platform-accent/[0.07] px-2.5 text-[12.5px] font-semibold text-platform-accent transition hover:bg-platform-accent/15"
          >
            Plan &amp; billing
          </Link>

          <div className="mt-2 grid grid-cols-2 gap-1.5">
            <Link
              href={settingsHref}
              onClick={() => setOpen(false)}
              className="flex min-h-9 items-center justify-center rounded-xl border border-platform-line bg-platform-elevated px-2 text-[12.5px] font-medium text-platform-ink transition hover:border-platform-accent/50"
            >
              Settings
            </Link>
            <Link
              href={membersHref}
              onClick={() => setOpen(false)}
              className="flex min-h-9 items-center justify-center rounded-xl border border-platform-line bg-platform-elevated px-2 text-[12.5px] font-medium text-platform-ink transition hover:border-platform-accent/50"
            >
              {canInvite ? "Invite staff" : "Members"}
            </Link>
          </div>

          {showSites || showIntegrations || showInvoices ? (
            <div className="mt-2 border-t border-platform-line pt-1.5">
              <p className="px-2 pb-1 pt-1 text-[11.5px] font-semibold text-platform-faint">Go to</p>
              <div className="space-y-0.5">
                {showSites ? (
                  <Link
                    href="/dashboard/sites"
                    onClick={() => setOpen(false)}
                    className="flex min-h-9 items-center rounded-lg px-2.5 text-[12.5px] font-medium text-platform-muted transition hover:bg-platform-elevated hover:text-platform-ink"
                  >
                    Sites
                  </Link>
                ) : null}
                {showIntegrations ? (
                  <Link
                    href="/dashboard/integrations"
                    onClick={() => setOpen(false)}
                    className="flex min-h-9 items-center rounded-lg px-2.5 text-[12.5px] font-medium text-platform-muted transition hover:bg-platform-elevated hover:text-platform-ink"
                  >
                    Integrations
                  </Link>
                ) : null}
                {showInvoices ? (
                  <Link
                    href="/dashboard/billing"
                    onClick={() => setOpen(false)}
                    className="flex min-h-9 items-center rounded-lg px-2.5 text-[12.5px] font-medium text-platform-muted transition hover:bg-platform-elevated hover:text-platform-ink"
                  >
                    Invoices
                  </Link>
                ) : null}
              </div>
            </div>
          ) : null}

          <div className="mt-2 border-t border-platform-line pt-2">
            {createOpen ? (
              <form onSubmit={createWorkspace} className="space-y-1.5">
                <input
                  value={createName}
                  onChange={(event) => setCreateName(event.target.value)}
                  placeholder="Workspace name"
                  aria-label="New workspace name"
                  autoFocus
                  className="w-full rounded-lg border border-platform-line bg-platform-elevated px-2.5 py-1.5 text-[12.5px] text-platform-ink placeholder:text-platform-faint focus:border-platform-accent focus:outline-none"
                />
                <div className="flex gap-1.5">
                  <button
                    type="submit"
                    disabled={creating || createName.trim().length < 2}
                    className="flex min-h-9 flex-1 items-center justify-center rounded-lg bg-platform-accent px-2 text-[12.5px] font-semibold text-platform-accent-contrast transition hover:bg-platform-accent-strong disabled:opacity-50"
                  >
                    {creating ? "Creating…" : "Create & open"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCreateOpen(false)}
                    className="min-h-9 rounded-lg border border-platform-line px-2.5 text-[12.5px] text-platform-muted"
                  >
                    Cancel
                  </button>
                </div>
                {createError ? (
                  <p className="px-0.5 text-[11px] text-platform-danger">{createError}</p>
                ) : null}
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="flex min-h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-platform-line bg-platform-elevated px-2.5 text-[12.5px] font-semibold text-platform-ink transition hover:border-platform-accent/50"
              >
                <span aria-hidden className="text-base font-normal leading-none">+</span>
                New workspace
              </button>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
