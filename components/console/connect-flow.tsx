"use client";

/**
 * The Connect flow.
 *
 * Three acts, each one a control and a live state, and it ends by proving
 * the thing works rather than congratulating anybody. There are no
 * paragraphs here on purpose: a step says what to do, then says what the
 * platform has observed.
 *
 * The screen polls the one setup evaluator while an act is open, so the
 * moment a router is registered, the act turns green without a refresh.
 */

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { SetupState } from "@/lib/console/setup-state";

export function ConnectFlow({ initial }: { initial: SetupState }) {
  const [state, setState] = useState(initial);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/setup/state", {
        headers: { accept: "application/json" },
        cache: "no-store",
      });
      if (!response.ok) return;
      setState((await response.json()) as SetupState);
    } catch {
      // A poll that fails is not an error the operator can act on.
    }
  }, []);

  useEffect(() => {
    if (state.act === "done") return;
    const timer = setInterval(refresh, 6000);
    return () => clearInterval(timer);
  }, [refresh, state.act]);

  async function act(
    action: "skip-mpesa" | "skip-pppoe" | "skip-hotspot" | "complete",
  ) {
    setBusy(true);
    try {
      const response = await fetch("/api/setup/state", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action }),
      });
      if (response.ok) setState((await response.json()) as SetupState);
    } finally {
      setBusy(false);
    }
  }

  if (state.act === "done") {
    return (
      <div className="mx-auto max-w-2xl">
        <div className="rounded-xl border border-platform-ok/35 bg-platform-panel p-6 shadow-console">
          <p className="text-[12px] font-medium text-platform-ok">Live</p>
          <h2 className="mt-1 font-display text-[26px] font-semibold leading-tight tracking-[-0.02em] text-platform-ink">
            You are connected
          </h2>
          <dl className="mt-5 grid gap-3 border-t border-platform-line pt-5 sm:grid-cols-3">
            <Fact label="Sites" value={String(state.evidence.sites)} />
            <Fact label="Routers" value={String(state.evidence.routers)} />
            <Fact
              label="On the network"
              value={String(state.evidence.activeSubscriptions)}
            />
          </dl>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Link
              href="/dashboard"
              className="rounded-xl bg-platform-accent px-4 py-2 text-[13px] font-semibold text-platform-accent-contrast transition hover:bg-platform-accent-strong"
            >
              Open the dashboard
            </Link>
            <Link
              href="/dashboard/hotspot"
              className="text-[13px] text-platform-muted transition hover:text-platform-accent"
            >
              Look at your hotspot page
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const router = state.steps.find((step) => step.key === "router")!;
  const pppoe = state.steps.find((step) => step.key === "pppoe")!;
  const hotspot = state.steps.find((step) => step.key === "hotspot")!;
  const money = state.steps.find((step) => step.key === "money")!;

  return (
    <div className="mx-auto max-w-2xl">
      <ol className="flex items-center gap-2">
        {state.steps.map((step, index) => (
          <li key={step.key} className="flex flex-1 items-center gap-2">
            <span
              className={`h-1 flex-1 rounded-full ${
                step.done
                  ? "bg-platform-accent"
                  : step.key === state.act
                    ? "bg-platform-warn/40"
                    : "bg-platform-elevated"
              }`}
            />
            <span className="sr-only">
              {index + 1}. {step.title}
              {step.done ? " done" : ""}
            </span>
          </li>
        ))}
      </ol>

      <div className="mt-6 space-y-3">
        <Act
          index={1}
          title="Connect your router"
          state={router.done ? "done" : state.act === "router" ? "open" : "waiting"}
        >
          {router.done ? (
            <p className="text-[13px] text-platform-muted">
              {router.detail}
              <span className="ml-2 text-platform-ok">verified</span>
            </p>
          ) : (
            <div className="space-y-4">
              <p className="text-[12.5px] leading-5 text-platform-faint">
                Add the router, then put it at a site so subscribers can use it.
              </p>
              <ol className="space-y-2.5">
                <NumberedStep done={state.evidence.routers > 0} label="Add a router">
                  {state.evidence.routers > 0 ? (
                    <>{state.evidence.routers} registered</>
                  ) : (
                    <PathLink href="/dashboard/network">
                      Open routers
                    </PathLink>
                  )}
                </NumberedStep>

                <NumberedStep
                  done={state.evidence.routers > 0 && state.evidence.sites > 0}
                  label="Add it to a site"
                >
                  {state.evidence.sites > 0 && state.evidence.routers > 0 ? (
                    <>{state.evidence.sites} site(s)</>
                  ) : state.evidence.sites > 0 ? (
                    <PathLink href="/dashboard/network">Assign the router to a site</PathLink>
                  ) : (
                    <PathLink href="/dashboard/sites">Create a site</PathLink>
                  )}
                </NumberedStep>

                
              </ol>

              {state.evidence.provisioned > 0 ? (
                <p className="text-[12.5px] text-platform-faint">
                  {state.evidence.provisioned} account(s) written and read back
                  {state.evidence.failed > 0
                    ? `, ${state.evidence.failed} failed`
                    : ""}
                  .
                </p>
              ) : null}
            </div>
          )}
        </Act>

        <Act
          index={2}
          title="PPPoE accounts"
          state={
            pppoe.done
              ? "done"
              : state.act === "pppoe"
                ? "open"
                : "waiting"
          }
        >
          {pppoe.done ? (
            <p className="text-[13px] text-platform-muted">
              {pppoe.detail}
              <span className="ml-2 text-platform-ok">live</span>
            </p>
          ) : (
            <div className="space-y-2.5">
              <NumberedStep done={state.evidence.plans > 0} label="Create a package">
                {state.evidence.plans > 0 ? (
                  <>{state.evidence.plans} active</>
                ) : (
                  <PathLink href="/dashboard/plans">New package</PathLink>
                )}
              </NumberedStep>
              <NumberedStep
                done={state.evidence.pppoeSubscriptions > 0}
                label="Put somebody on PPPoE"
              >
                {state.evidence.pppoeSubscriptions > 0 ? (
                  <>{state.evidence.pppoeSubscriptions} active</>
                ) : (
                  <PathLink href="/dashboard/subscribers/new">
                    Add a PPPoE subscriber
                  </PathLink>
                )}
              </NumberedStep>
              <div className="pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => act("skip-pppoe")}
                  className="text-[12.5px] text-platform-faint transition hover:text-platform-muted disabled:opacity-50"
                >
                  Skip PPPoE for now
                </button>
              </div>
            </div>
          )}
        </Act>

        <Act
          index={3}
          title="Hotspot portal"
          state={
            hotspot.done
              ? "done"
              : state.act === "hotspot"
                ? "open"
                : "waiting"
          }
        >
          {hotspot.done ? (
            <p className="text-[13px] text-platform-muted">
              {hotspot.detail}
              <span className="ml-2 text-platform-ok">live</span>
            </p>
          ) : (
            <div className="space-y-2.5">
              <NumberedStep
                done={state.evidence.hotspotRouters > 0}
                label="Router points at the portal"
              >
                {state.evidence.hotspotRouters > 0 ? (
                  <>{state.evidence.hotspotRouters} router ready</>
                ) : (
                  <PathLink href="/dashboard/hotspot">Set up the hotspot</PathLink>
                )}
              </NumberedStep>
              <NumberedStep
                done={state.evidence.hotspotPlans > 0}
                label="Package on sale"
              >
                {state.evidence.hotspotPlans > 0 ? (
                  <>{state.evidence.hotspotPlans} on sale</>
                ) : (
                  <PathLink href="/dashboard/hotspot">Choose packages</PathLink>
                )}
              </NumberedStep>
              {state.evidence.hotspotRouters > 0 && state.evidence.hotspotPlans > 0 ? (
                <p className="text-[12.5px] text-platform-faint">
                  Ready. Nobody has joined the portal yet.
                </p>
              ) : null}
              <div className="pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => act("skip-hotspot")}
                  className="text-[12.5px] text-platform-faint transition hover:text-platform-muted disabled:opacity-50"
                >
                  Skip hotspot for now
                </button>
              </div>
            </div>
          )}
        </Act>

        <Act
          index={4}
          title="Take payments"
          state={money.done ? "done" : state.act === "money" ? "open" : "waiting"}
        >
          {money.done ? (
            <p className="text-[13px] text-platform-muted">{money.detail}</p>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-3">
                <Link
                  href="/dashboard/settings"
                  className="rounded-xl bg-platform-accent px-3.5 py-2 text-[13px] font-semibold text-platform-accent-contrast transition hover:bg-platform-accent-strong"
                >
                  Connect M-Pesa
                </Link>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => act("skip-mpesa")}
                  className="text-[13px] text-platform-muted transition hover:text-platform-ink disabled:opacity-50"
                >
                  Record payments by hand for now
                </button>
              </div>
              {state.evidence.mpesaSandbox ? (
                <p className="text-[12px] text-platform-faint">
                  Sandbox credentials count. Switch to live when you are ready.
                </p>
              ) : null}
            </div>
          )}
        </Act>
      </div>

      <div className="mt-6 flex items-center justify-between border-t border-platform-line pt-4">
        <button
          type="button"
          disabled={busy}
          onClick={() => act("complete")}
          className="text-[12.5px] text-platform-faint transition hover:text-platform-muted disabled:opacity-50"
        >
          Hide this guide
        </button>
        <Link
          href="/dashboard"
          className="text-[12.5px] text-platform-faint transition hover:text-platform-accent"
        >
          Back to the dashboard
        </Link>
      </div>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[11.5px] text-platform-faint">{label}</dt>
      <dd className="mt-0.5 truncate text-[15px] text-platform-ink">{value}</dd>
    </div>
  );
}

function Act({
  index,
  title,
  state,
  children,
}: {
  index: number;
  title: string;
  state: "done" | "open" | "waiting";
  children: React.ReactNode;
}) {
  return (
    <section
      className={`rounded-xl border p-5 transition-colors ${
        state === "open"
          ? "border-platform-ok/35 bg-platform-panel shadow-console"
          : "border-platform-line bg-platform-panel/60"
      }`}
    >
      <header className="flex items-center gap-3">
        <span
          className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border font-mono text-[11px] ${
            state === "done"
              ? "border-platform-ok/35 bg-platform-accent/15 text-platform-ok"
              : state === "open"
                ? "border-platform-warn/35 text-platform-warn"
                : "border-platform-rule text-platform-faint"
          }`}
        >
          {state === "done" ? "✓" : index}
        </span>
        <h2
          className={`text-[15px] font-semibold ${
            state === "waiting" ? "text-platform-faint" : "text-platform-ink"
          }`}
        >
          {title}
        </h2>
      </header>
      {state !== "waiting" ? (
        <div className="mt-4 pl-9">{children}</div>
      ) : null}
    </section>
  );
}

function NumberedStep({
  done,
  label,
  children,
}: {
  done: boolean;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <li className="flex items-baseline justify-between gap-3">
      <span
        className={`text-[13px] ${done ? "text-platform-faint" : "text-platform-ink"}`}
      >
        {label}
      </span>
      <span
        className={`shrink-0 text-[12.5px] ${done ? "text-platform-ok" : "text-platform-muted"}`}
      >
        {children}
      </span>
    </li>
  );
}

function PathLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="font-medium text-platform-ok transition hover:text-platform-accent"
    >
      {children} →
    </Link>
  );
}
