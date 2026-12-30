"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormError } from "@/components/platform/ui";
import { platformFocusRing, shellTokens } from "@/lib/platform/tokens";

/**
 * Add a subscriber.
 *
 * The internet username and password are set by the operator and shown
 * once, after the subscriber is created. They are stored encrypted and
 * there is no endpoint that reads them back.
 *
 * The form posts to /api/subscribers. Field names and defaults match the
 * API contract; network-only settings sit under "For technicians" so the
 * daily form stays short.
 */

export interface PlanOption {
  id: string;
  name: string;
  priceMinor: number;
}

export interface SiteOption {
  id: string;
  name: string;
  region: string | null;
}

export interface RouterOption {
  id: string;
  name: string;
}

const CONNECTION_TYPES = [
  { value: "fiber", label: "Fibre" },
  { value: "wireless", label: "Wireless" },
  { value: "fixed_wireless", label: "Fixed wireless" },
  { value: "hotspot", label: "Hotspot" },
];

const FIELD =
  "w-full rounded-xl border border-platform-line bg-platform-panel px-3 py-2 text-[13.5px] text-platform-ink placeholder:text-platform-faint outline-none transition focus:border-platform-accent focus:ring-2 focus:ring-platform-accent/15";

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-platform-line bg-platform-panel p-4 shadow-console sm:p-5">
      <div className="mb-4">
        <h2 className="text-[16px] font-semibold leading-snug tracking-[-0.01em] text-platform-ink">
          {title}
        </h2>
        {description ? (
          <p className="mt-1 text-[12.5px] text-platform-muted">{description}</p>
        ) : null}
      </div>
      {children}
    </section>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[13px] font-medium text-platform-ink">{label}</span>
      {children}
      {hint ? (
        <span className="mt-1.5 block text-[12px] leading-snug text-platform-muted">{hint}</span>
      ) : null}
    </label>
  );
}

function CheckboxRow({
  name,
  checked,
  disabled = false,
  onChange,
  title,
  description,
  indent = false,
}: {
  name: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
  title: string;
  description?: string;
  indent?: boolean;
}) {
  return (
    <label className={`flex items-start gap-3 ${indent ? "ml-7" : ""}`}>
      <input
        type="checkbox"
        name={name}
        value="1"
        checked={checked}
        disabled={disabled}
        onChange={onChange}
        className="mt-0.5 h-4 w-4 shrink-0 rounded border border-platform-rule accent-platform-accent disabled:opacity-40"
      />
      <span className="min-w-0">
        <span
          className={`block text-[13.5px] ${
            disabled ? "text-platform-faint" : "text-platform-ink"
          }`}
        >
          {title}
        </span>
        {description ? (
          <span className="mt-0.5 block text-[12px] leading-snug text-platform-muted">
            {description}
          </span>
        ) : null}
      </span>
    </label>
  );
}

export function SubscriberForm({
  plans,
  trialDays,
  sites = [],
  routers = [],
  nextAccountNumber = "",
  fixedAccessType,
}: {
  plans: PlanOption[];
  trialDays: number;
  sites?: SiteOption[];
  routers?: RouterOption[];
  nextAccountNumber?: string;
  fixedAccessType?: "pppoe" | "hotspot";
}) {
  const router = useRouter();
  const [state, setState] = useState<
    | { kind: "idle" }
    | { kind: "saving" }
    | { kind: "error"; message: string }
    | {
        kind: "created";
        id: string;
        username: string;
        password: string;
        networkFailed: boolean;
        routerNote: string | null;
      }
  >({ kind: "idle" });

  const [accessType, setAccessType] = useState<"pppoe" | "hotspot">(
    fixedAccessType ?? "pppoe",
  );
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  // Start on a normal paid service. A trial must be chosen on purpose so a
  // secretary adding a paying customer does not start free service by accident.
  const [trial, setTrial] = useState(false);
  const [trialAutoConvert, setTrialAutoConvert] = useState(false);
  const [isStaff, setIsStaff] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);

    setState({ kind: "saving" });

    try {
      const response = await fetch("/api/subscribers", {
        method: "POST",
        body: data,
      });
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        id?: string;
        radiusUsername?: string;
        radiusPassword?: string;
        router?: { ok: boolean; error?: string } | null;
      };

      if (!response.ok) {
        setState({
          kind: "error",
          message: payload.error ?? "The subscriber could not be added. Check the fields and try again.",
        });
        return;
      }

      const networkFailed = payload.router != null && !payload.router.ok;

      setState({
        kind: "created",
        id: payload.id ?? "",
        username: payload.radiusUsername ?? "",
        password: payload.radiusPassword ?? "",
        networkFailed,
        routerNote: networkFailed
          ? "The router did not answer yet. The login may not work until the system sends it again."
          : payload.router == null
            ? null
            : "The login was sent to the router.",
      });
      setCopyState("idle");
      setPassword("");
      // The next subscriber starts as a normal paid service again, not on
      // the trial or staff choices made for this one.
      setTrial(false);
      setTrialAutoConvert(false);
      setIsStaff(false);
      router.refresh();
    } catch {
      setState({
        kind: "error",
        message: "The platform could not be reached. Check the connection and try again.",
      });
    }
  }

  if (state.kind === "created") {
    const loginKind = accessType === "hotspot" ? "Hotspot" : "Home internet";
    return (
      <section
        className={`rounded-2xl border p-5 shadow-console ${
          state.networkFailed
            ? "border-platform-warn/45 bg-platform-panel"
            : "border-platform-ok/40 bg-platform-panel"
        }`}
      >
        <p
          role="status"
          className={`text-[16px] font-semibold ${
            state.networkFailed ? "text-platform-warn" : "text-platform-ok"
          }`}
        >
          {state.networkFailed
            ? "Subscriber saved — internet login not ready yet"
            : "Subscriber added"}
        </p>

        {state.routerNote ? (
          <p className="mt-2 text-[13px] leading-relaxed text-platform-muted">
            {state.routerNote}
          </p>
        ) : null}

        <div className="mt-4 rounded-xl border border-platform-warn/40 bg-platform-warn/[0.07] p-4">
          <p className="text-[12.5px] font-semibold text-platform-ink">
            {loginKind} login
          </p>
          <dl className="mt-3 grid gap-3 sm:grid-cols-2">
            <div className="min-w-0">
              <dt className="text-[12px] text-platform-muted">Username</dt>
              <dd className="mt-1 select-all break-all rounded-lg border border-platform-line bg-platform-panel px-2.5 py-1.5 font-mono text-[13px] text-platform-ink">
                {state.username}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-[12px] text-platform-muted">Password</dt>
              <dd className="mt-1 select-all break-all rounded-lg border border-platform-line bg-platform-panel px-2.5 py-1.5 font-mono text-[13px] text-platform-ink">
                {state.password}
              </dd>
            </div>
          </dl>
          <p className="mt-2 text-[12px] text-platform-muted">
            Give these details to the customer. Keep them somewhere safe.
          </p>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={async () => {
              const text = `Username: ${state.username}\nPassword: ${state.password}`;
              try {
                await navigator.clipboard.writeText(text);
                setCopyState("copied");
              } catch {
                setCopyState("failed");
              }
            }}
            className={`${shellTokens.buttonPrimary} ${platformFocusRing}`}
          >
            {copyState === "copied"
              ? "Copied"
              : copyState === "failed"
                ? "Copy unavailable — select the text"
                : "Copy login details"}
          </button>
          {state.id ? (
            <Link
              href={`/dashboard/subscribers/${state.id}`}
              className={`${shellTokens.buttonSecondary} ${platformFocusRing}`}
            >
              Open subscriber
            </Link>
          ) : null}
          <button
            type="button"
            onClick={() => setState({ kind: "idle" })}
            className={`inline-flex h-9 items-center rounded-xl px-3 text-[13px] font-medium text-platform-muted transition-colors hover:bg-platform-elevated hover:text-platform-ink ${platformFocusRing}`}
          >
            Add another
          </button>
        </div>
      </section>
    );
  }

  const isHotspot = accessType === "hotspot";

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <Section title="Customer details">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name">
            <input
              name="fullName"
              required
              placeholder="Grace Wanjiru"
              autoComplete="name"
              className={FIELD}
            />
          </Field>
          <Field label="Phone number" hint="Any format: 0712 345 678 or +254712345678.">
            <input
              name="phone"
              type="tel"
              autoComplete="tel"
              placeholder="0712 345 678"
              className={FIELD}
            />
          </Field>
          <Field
            label="Account number"
            hint="Your own number for this customer. Any format is fine; it must be unique."
          >
            <input
              name="accountNumber"
              required
              defaultValue={nextAccountNumber}
              placeholder="e.g. TEN-001 or 0712345678"
              className={`${FIELD} font-mono`}
            />
          </Field>
          <Field label="Email">
            <input
              name="email"
              type="email"
              autoComplete="email"
              placeholder="grace@example.co.ke"
              className={FIELD}
            />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Location">
              <input
                name="location"
                placeholder="Kilimani, Nairobi"
                className={FIELD}
              />
            </Field>
          </div>
        </div>
      </Section>

      <Section title="Package and connection">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Package">
            <select name="planId" required defaultValue="" className={FIELD}>
              <option value="" disabled>
                Choose a package
              </option>
              {plans.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.name} — KES {(plan.priceMinor / 100).toLocaleString("en-KE")}
                  {plan.priceMinor === 0 ? " (free)" : ""}
                </option>
              ))}
            </select>
          </Field>

          {sites.length > 0 ? (
            <Field label="Site" hint="The town or estate that serves the customer.">
              <select name="siteId" defaultValue="" className={FIELD}>
                <option value="">Not set</option>
                {sites.map((site) => (
                  <option key={site.id} value={site.id}>
                    {site.region ? `${site.name} · ${site.region}` : site.name}
                  </option>
                ))}
              </select>
            </Field>
          ) : null}

          <Field label="Installation type">
            <select name="connectionType" defaultValue="fiber" className={FIELD}>
              {CONNECTION_TYPES.map((type) => (
                <option key={type.value} value={type.value}>
                  {type.label}
                </option>
              ))}
            </select>
          </Field>

          {fixedAccessType ? (
            <input type="hidden" name="accessType" value={fixedAccessType} />
          ) : (
            <Field label="Login type">
              <select
                name="accessType"
                value={accessType}
                onChange={(event) =>
                  setAccessType(event.target.value === "hotspot" ? "hotspot" : "pppoe")
                }
                className={FIELD}
              >
                <option value="pppoe">Home internet (PPPoE)</option>
                <option value="hotspot">Hotspot (Wi-Fi login)</option>
              </select>
            </Field>
          )}
        </div>
      </Section>

      <Section
        title="Internet login"
        description="Give these details to the customer when the installation is done."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label={isHotspot ? "Hotspot username" : "PPPoE username"}
            hint="At least 3 letters or digits."
          >
            <input
              name="radiusUsername"
              required
              autoComplete="off"
              placeholder={isHotspot ? "hotspot username" : "the username they dial in with"}
              className={`${FIELD} font-mono`}
            />
          </Field>
          <div>
            <label
              htmlFor="new-subscriber-password"
              className="mb-1.5 block text-[13px] font-medium text-platform-ink"
            >
              {isHotspot ? "Hotspot password" : "PPPoE password"}
            </label>
            <div className="relative">
              <input
                id="new-subscriber-password"
                name="radiusPassword"
                type={showPassword ? "text" : "password"}
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="new-password"
                placeholder="At least 8 characters"
                className={`${FIELD} pr-16 font-mono`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((visible) => !visible)}
                className={`absolute right-1.5 top-1/2 -translate-y-1/2 rounded-lg px-2 py-1 text-[11.5px] font-medium text-platform-muted hover:bg-platform-elevated hover:text-platform-ink ${platformFocusRing}`}
              >
                {showPassword ? "Hide" : "Show"}
              </button>
            </div>
            <span className="mt-1.5 block text-[12px] leading-snug text-platform-muted">
              At least 8 characters.
            </span>
          </div>

          {routers.length > 0 ? (
            <div className="sm:col-span-2">
              <Field
                label="Router"
                hint="Leave on Automatic unless a technician tells you which router to use."
              >
                <select name="nasDeviceId" defaultValue="" className={FIELD}>
                  <option value="">Automatic</option>
                  {routers.map((device) => (
                    <option key={device.id} value={device.id}>
                      {device.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          ) : null}
        </div>

        <details className="group mt-4 rounded-xl border border-platform-line bg-platform-elevated/60">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3.5 py-2.5 text-[13px] font-medium text-platform-ink">
            For technicians: network settings
            <span
              aria-hidden
              className="text-platform-faint transition-transform group-open:rotate-180"
            >
              <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="m5 7.5 5 5 5-5" />
              </svg>
            </span>
          </summary>
          <div className="grid gap-4 border-t border-platform-line px-3.5 py-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Field
                label="Who checks the password"
                hint="Local MikroTik writes the login on the router. No RADIUS server is needed for this."
              >
                <select name="authAuthority" defaultValue="router_local" className={FIELD}>
                  <option value="router_local">Local MikroTik</option>
                  <option value="automatic">Automatic</option>
                  <option value="freeradius">Central FreeRADIUS</option>
                </select>
              </Field>
            </div>
            <Field label="Latitude">
              <input name="latitude" placeholder="-1.2921" className={`${FIELD} font-mono`} />
            </Field>
            <Field label="Longitude">
              <input name="longitude" placeholder="36.8219" className={`${FIELD} font-mono`} />
            </Field>
          </div>
        </details>
      </Section>

      <Section title="Trial and billing">
        <div className="space-y-4">
          <div className="rounded-xl border border-platform-line bg-platform-elevated/50 p-3.5">
            <CheckboxRow
              name="startTrial"
              checked={trial}
              onChange={(event) => setTrial(event.target.checked)}
              title={`Start a ${trialDays}-day free trial`}
              description={`Full service for ${trialDays} days. After that, the customer is billed or the service pauses.`}
            />
            <div className="mt-3">
              <CheckboxRow
                name="trialAutoConvert"
                checked={trialAutoConvert}
                disabled={!trial}
                onChange={(event) => setTrialAutoConvert(event.target.checked)}
                title="Take the first payment when the trial ends"
                description={
                  trial
                    ? "Sends a payment request to the customer's phone. Without a phone number, the service pauses."
                    : "Only applies to a trial."
                }
                indent
              />
            </div>
          </div>

          <div className="rounded-xl border border-platform-line bg-platform-elevated/50 p-3.5">
            <CheckboxRow
              name="isStaff"
              checked={isStaff}
              onChange={(event) => setIsStaff(event.target.checked)}
              title="Staff account"
              description="On the network, not billed."
            />
          </div>
        </div>
      </Section>

      {state.kind === "error" ? <FormError message={state.message} /> : null}

      <div className="flex flex-wrap items-center gap-3 pt-1">
        <button
          type="submit"
          disabled={state.kind === "saving"}
          className={`${shellTokens.buttonPrimary} h-10 px-4 ${platformFocusRing}`}
        >
          {state.kind === "saving" ? "Adding…" : "Add subscriber"}
        </button>
        <Link
          href="/dashboard/subscribers"
          className={`text-[13px] font-medium text-platform-muted hover:text-platform-ink ${platformFocusRing}`}
        >
          Cancel
        </Link>
      </div>
    </form>
  );
}
