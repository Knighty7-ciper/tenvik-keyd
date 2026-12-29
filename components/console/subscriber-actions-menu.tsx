"use client";

/**
 * The actions on a subscriber, in the header.
 *
 * The detail page used to be ten cards, and one of them was an "Actions"
 * card holding boxes inside boxes with every action on it at once: pause,
 * re-enable, extend, refresh, password, staff, account number, delete.
 * Eight buttons in one box is a form, not a set of actions, and the two
 * an operator reaches for were buried in it.
 *
 * Now the two are buttons — Pause and Extend — and the rest live behind
 * one menu. A rare action that needs a value opens a small panel under
 * the menu rather than a card on the page.
 *
 * Every action reports what actually happened, because "the account is on
 * in the platform but the router still has the old copy" is a thing the
 * operator must know, not something to smooth over.
 */

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

type Panel = "extend" | "password" | "account-number" | null;

export function SubscriberActionsMenu({
  subscriptionId,
  status,
  suspendReason,
  isStaff,
  accountNumber,
  currentPeriodEnd,
  canRenew,
  canManage,
  isTrial,
}: {
  subscriptionId: string;
  status: string;
  suspendReason: string | null;
  isStaff: boolean;
  accountNumber: string;
  currentPeriodEnd: string;
  canRenew: boolean;
  canManage: boolean;
  isTrial: boolean;
}) {
  const router = useRouter();
  const root = useRef<HTMLDivElement>(null);

  const [menu, setMenu] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<
    | { kind: "idle" }
    | { kind: "ok"; message: string }
    | { kind: "error"; message: string }
  >({ kind: "idle" });

  const [extendDays, setExtendDays] = useState("7");
  const [newAccountNumber, setNewAccountNumber] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [issuedPassword, setIssuedPassword] = useState<string | null>(null);

  const isPaused = status === "suspended" && suspendReason === "operator_pause";
  const canPause =
    !isPaused &&
    (status === "active" || status === "grace" || status === "suspended");

  // Clicking away closes whatever is open.
  useEffect(() => {
    if (!menu && !panel) return;
    const onPointerDown = (event: MouseEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) {
        setMenu(false);
        setPanel(null);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenu(false);
        setPanel(null);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menu, panel]);

  async function act(action: string, fields: Record<string, string> = {}) {
    setBusy(action);
    setOutcome({ kind: "idle" });

    const form = new FormData();
    form.set("action", action);
    for (const [key, value] of Object.entries(fields)) form.set(key, value);

    try {
      const response = await fetch(`/api/subscribers/${subscriptionId}`, {
        method: "POST",
        body: form,
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setOutcome({
          kind: "error",
          message: data.error ?? "That did not work.",
        });
        return;
      }

      if (data.password) {
        setIssuedPassword(data.password);
        setNewPassword("");
      }

      setOutcome({ kind: "ok", message: data.detail ?? "Done." });
      setMenu(false);
      setPanel(null);
      router.refresh();
    } catch {
      setOutcome({
        kind: "error",
        message: "The console could not reach the platform.",
      });
    } finally {
      setBusy(null);
    }
  }

  const button =
    "inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50";

  const renewEligible =
    canRenew &&
    !isTrial &&
    status !== "suspended" &&
    status !== "cancelled" &&
    status !== "churned" &&
    new Date(currentPeriodEnd).getTime() < Date.now();

  if (!canManage && !renewEligible) return null;

  return (
    <div ref={root} className="relative flex items-center gap-2">
      {canManage ? (
        isPaused ? (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => act("resume")}
            className={`${button} bg-platform-accent text-platform-accent-contrast hover:bg-platform-accent-strong`}
          >
            {busy === "resume" ? "Re-enabling…" : "Re-enable"}
          </button>
        ) : (
          <button
            type="button"
            disabled={busy !== null || !canPause}
            onClick={() => act("pause")}
            className={`${button} border border-platform-line bg-platform-panel text-platform-ink hover:border-platform-rule`}
          >
            {busy === "pause" ? "Pausing…" : "Pause"}
          </button>
        )
      ) : null}

      {renewEligible ? (
        <form action="/api/subscriptions/renew" method="post">
          <input type="hidden" name="subscriptionId" value={subscriptionId} />
          <button
            type="submit"
            className={`${button} bg-platform-accent text-platform-accent-contrast hover:bg-platform-accent-strong`}
          >
            Renew
          </button>
        </form>
      ) : null}

      {canManage ? (
        <>
          <button
            type="button"
            disabled={busy !== null || status === "cancelled"}
            onClick={() => {
              setPanel(panel === "extend" ? null : "extend");
              setMenu(false);
            }}
            className={`${button} border border-platform-line bg-platform-panel text-platform-ink hover:border-platform-rule`}
          >
            Extend
          </button>

          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={menu}
            aria-label="More actions"
            onClick={() => {
              setMenu((v) => !v);
              setPanel(null);
            }}
            className={`${button} h-[38px] w-[38px] border border-platform-line bg-platform-panel px-0 text-platform-faint hover:border-platform-rule hover:text-platform-ink`}
          >
        <svg
          viewBox="0 0 20 20"
          width="16"
          height="16"
          fill="currentColor"
          aria-hidden
        >
          <circle cx="4" cy="10" r="1.6" />
          <circle cx="10" cy="10" r="1.6" />
          <circle cx="16" cy="10" r="1.6" />
        </svg>
          </button>
        </>
      ) : null}

      {canManage && outcome.kind !== "idle" ? (
        <p
          role="status"
          className={`absolute right-0 top-full z-30 mt-2 w-[300px] rounded-xl border px-3 py-2 text-[12.5px] ${
            outcome.kind === "ok"
              ? "border-platform-ok/35 bg-platform-accent/5 text-platform-ok"
              : "border-platform-danger/35 bg-platform-danger/10 text-platform-danger"
          }`}
        >
          {outcome.message}
        </p>
      ) : null}

      {/* THE MENU. The rare actions, out of the way but one click down. */}
      {canManage && menu ? (
        <div
          role="menu"
          className="absolute right-0 top-full z-20 mt-2 w-[260px] rounded-xl border border-platform-line bg-platform-panel p-1 shadow-lg"
        >
          <MenuItem
            label="Refresh on the network"
            hint="Rewrite the account on FreeRADIUS and the routers."
            disabled={busy !== null}
            onClick={() => act("refresh")}
          />
          <MenuItem
            label={isStaff ? "Remove the staff mark" : "Mark as staff"}
            hint={
              isStaff
                ? "Start billing this account again."
                : "Put it on the network without billing it."
            }
            disabled={busy !== null}
            onClick={() => act("staff", { isStaff: isStaff ? "0" : "1" })}
          />
          <MenuItem
            label="Set a new password"
            hint="Written to FreeRADIUS."
            onClick={() => {
              setPanel("password");
              setMenu(false);
            }}
          />
          <MenuItem
            label="Change the account number"
            hint="The reference they pay with."
            onClick={() => {
              setPanel("account-number");
              setMenu(false);
            }}
          />
        </div>
      ) : null}

      {/* THE PANELS. An action that needs a value, opened from the menu. */}
      {canManage && panel === "extend" ? (
        <PanelShell title="Extend the paid period" onClose={() => setPanel(null)}>
          <p className="text-[12.5px] text-platform-faint">
            Adds paid days without moving the billing date.
          </p>
          <div className="mt-3 flex items-end gap-2">
            <label className="block w-24">
              <span className="mb-1.5 block text-[13px] text-platform-faint">Days</span>
              <input
                name="extendDays"
                value={extendDays}
                onChange={(e) => setExtendDays(e.target.value)}
                className="w-full rounded-xl border border-platform-line bg-platform-surface px-3 py-2 text-sm text-platform-ink focus-ring-console"
              />
            </label>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => act("extend", { days: extendDays })}
              className={`${button} bg-platform-accent text-platform-accent-contrast hover:bg-platform-accent-strong`}
            >
              {busy === "extend" ? "Extending…" : "Extend"}
            </button>
          </div>
          <p className="mt-3 text-[12px] text-platform-faint">
            Currently paid to {currentPeriodEnd.slice(0, 10)}.
          </p>
        </PanelShell>
      ) : null}

      {canManage && panel === "password" ? (
        <PanelShell title="Set a new PPPoE password" onClose={() => setPanel(null)}>
          {issuedPassword ? (
            <>
              <p className="text-[12.5px] text-platform-warn">
                Shown once. There is no way to read it back.
              </p>
              <p className="mt-2 font-mono text-[13px] text-platform-ink">
                {issuedPassword}
              </p>
              <button
                type="button"
                onClick={() => setIssuedPassword(null)}
                className="mt-3 text-[12.5px] text-platform-faint hover:text-platform-ink"
              >
                I have written it down
              </button>
            </>
          ) : (
            <>
              <p className="text-[12.5px] text-platform-faint">
                Blank generates one. Minimum 8 characters.
              </p>
              <input
                type="password"
                name="newPassword"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="leave blank to generate one"
                className="mt-3 w-full rounded-xl border border-platform-line bg-platform-surface px-3 py-2 text-sm text-platform-ink placeholder:text-platform-faint focus-ring-console"
              />
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => act("password", { password: newPassword })}
                className={`${button} mt-3 bg-platform-accent text-platform-accent-contrast hover:bg-platform-accent-strong`}
              >
                {busy === "password" ? "Setting…" : "Set the password"}
              </button>
            </>
          )}
        </PanelShell>
      ) : null}

      {canManage && panel === "account-number" ? (
        <PanelShell
          title="Change the account number"
          onClose={() => setPanel(null)}
        >
          <p className="text-[12.5px] text-platform-faint">
            The reference they pay with. The PPPoE username does not change.
          </p>
          <input
            name="newAccountNumber"
            value={newAccountNumber}
            onChange={(e) => setNewAccountNumber(e.target.value)}
            placeholder={accountNumber}
            className="mt-3 w-full rounded-xl border border-platform-line bg-platform-surface px-3 py-2 font-mono text-sm text-platform-ink placeholder:text-platform-faint focus-ring-console"
          />
          <button
            type="button"
            disabled={busy !== null}
            onClick={() =>
              act("account-number", { accountNumber: newAccountNumber })
            }
            className={`${button} mt-3 bg-platform-accent text-platform-accent-contrast hover:bg-platform-accent-strong`}
          >
            {busy === "account-number" ? "Saving…" : "Change it"}
          </button>
        </PanelShell>
      ) : null}
    </div>
  );
}

function MenuItem({
  label,
  hint,
  onClick,
  disabled,
}: {
  label: string;
  hint?: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className="block w-full rounded-xl px-3 py-2 text-left transition-colors hover:bg-platform-elevated/60 disabled:opacity-40"
    >
      <span className="block text-[13.5px] text-platform-ink">{label}</span>
      {hint ? (
        <span className="mt-0.5 block text-[12px] text-platform-faint">{hint}</span>
      ) : null}
    </button>
  );
}

function PanelShell({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="absolute right-0 top-full z-20 mt-2 w-[320px] rounded-xl border border-platform-line bg-platform-panel p-4 shadow-lg">
      <div className="mb-2 flex items-start justify-between gap-3">
        <h3 className="text-[16px] font-semibold leading-tight text-platform-ink">{title}</h3>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="text-platform-faint hover:text-platform-ink"
        >
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden>
            <path
              d="M4 4l8 8M12 4l-8 8"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </div>
      {children}
    </div>
  );
}
