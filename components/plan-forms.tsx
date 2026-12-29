"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Input, Textarea } from "@/components/ui";

/**
 * Package creation and editing.
 *
 * The form describes the commercial offer and the service customers receive.
 * Network identity and enforcement settings are managed by Tenvik and ISP
 * settings rather than exposed as package-level implementation details.
 */
export interface PlanFormValues {
  id?: string;
  name: string;
  description: string;
  price: string;
  prepaidPrice: string;
  downloadKbps: number;
  uploadKbps: number;
  dataCapGb: number;
  validityDays: number;
  maxDevices: number;
  recurringEnabled: boolean;
  prepaidEnabled: boolean;
  supportsPppoe: boolean;
  supportsHotspot: boolean;
  isHotspot: boolean;
  isActive: boolean;
}

function usePlanForm(path: string, method: "POST" | "PUT") {
  const router = useRouter();
  const [state, setState] = useState<
    | { kind: "idle" }
    | { kind: "saving" }
    | { kind: "saved"; message: string }
    | { kind: "error"; message: string }
  >({ kind: "idle" });
  const [resetToken, setResetToken] = useState(0);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);

    setState({ kind: "saving" });

    try {
      const response = await fetch(path, { method, body: data });
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        detail?: string;
      };

      if (!response.ok) {
        setState({
          kind: "error",
          message: payload.error ?? "That could not be saved.",
        });
        return;
      }

      setState({
        kind: "saved",
        message: payload.detail ?? "Saved.",
      });
      if (path === "/api/plans") setResetToken((value) => value + 1);
      form.reset();
      router.refresh();
    } catch {
      setState({
        kind: "error",
        message:
          "The platform could not be reached. Check the server and try again.",
      });
    }
  }

  return { state, onSubmit, resetToken };
}

/**
 * The fields a plan is made of.
 */
function PlanFields({
  plan,
  showActive,
  defaultValidityDays = 1,
}: {
  plan?: PlanFormValues;
  showActive?: boolean;
  defaultValidityDays?: number;
}) {
  const [recurringEnabled, setRecurringEnabled] = useState(plan?.recurringEnabled ?? true);
  const [prepaidEnabled, setPrepaidEnabled] = useState(plan?.prepaidEnabled ?? true);
  const [supportsPppoe, setSupportsPppoe] = useState(plan?.supportsPppoe ?? true);
  const [supportsHotspot, setSupportsHotspot] = useState(plan?.supportsHotspot ?? false);
  const [recurringPriceValue, setRecurringPriceValue] = useState(plan?.price ?? "");
  const [prepaidPriceValue, setPrepaidPriceValue] = useState(plan?.prepaidPrice ?? "");
  const priceValue = recurringEnabled ? recurringPriceValue : (prepaidPriceValue || recurringPriceValue);

  return (
    <div className="space-y-5">
      <section>
        <h3 className="text-[13px] font-semibold text-platform-ink">Package identity</h3>
        <p className="mt-1 text-[12px] text-platform-faint">The product name and description customers recognise.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Input
            label="Package name"
            name="name"
            defaultValue={plan?.name ?? ""}
            placeholder="Home 10 Mbps"
          />
          <Input
            label={recurringEnabled ? "Monthly price (KES)" : "Prepaid price (KES)"}
            name="price"
            type="number"
            value={priceValue}
            onChange={(event) => {
              const value = event.target.value;
              if (recurringEnabled) {
                setRecurringPriceValue(value);
              } else {
                setPrepaidPriceValue(value);
              }
            }}
            placeholder="2000"
          />
          {recurringEnabled && prepaidEnabled ? (
            <Input
              label="Prepaid price (KES)"
              name="prepaidPrice"
              type="number"
              value={prepaidPriceValue}
              onChange={(event) => setPrepaidPriceValue(event.target.value)}
              placeholder="Same as monthly price"
              hint="Separate price for prepaid sales. Leave blank to use the monthly price."
            />
          ) : null}
          <Textarea
            label="Description"
            name="description"
            defaultValue={plan?.description ?? ""}
            rows={2}
            className="sm:col-span-2"
          />
        </div>
      </section>

      <section className="border-t border-platform-line pt-4">
        <h3 className="text-[13px] font-semibold text-platform-ink">How can customers buy it?</h3>
        <p className="mt-1 text-[12px] text-platform-faint">These are sales options, not network login methods.</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <label className="flex items-start gap-2 rounded-lg border border-platform-line bg-platform-surface p-3 text-[13px] text-platform-muted">
            <input
              type="checkbox"
              name="recurringEnabled"
              checked={recurringEnabled}
              onChange={(event) => setRecurringEnabled(event.target.checked)}
              className="mt-0.5 h-3.5 w-3.5 accent-platform-accent"
            />
            <input type="hidden" name="recurringEnabled" value="off" />
            <span><strong className="block font-medium text-platform-ink">Monthly recurring subscription</strong><span className="text-[11px] text-platform-faint">A billed service with a monthly renewal period.</span></span>
          </label>
          <label className="flex items-start gap-2 rounded-lg border border-platform-line bg-platform-surface p-3 text-[13px] text-platform-muted">
            <input
              type="checkbox"
              name="prepaidEnabled"
              checked={prepaidEnabled}
              onChange={(event) => setPrepaidEnabled(event.target.checked)}
              className="mt-0.5 h-3.5 w-3.5 accent-platform-accent"
            />
            <input type="hidden" name="prepaidEnabled" value="off" />
            <span><strong className="block font-medium text-platform-ink">Prepaid access</strong><span className="text-[11px] text-platform-faint">A voucher or one-off purchase with validity.</span></span>
          </label>
        </div>
        {prepaidEnabled && supportsHotspot && (
          <div className="mt-3 max-w-xs">
            <Input
              label="HotSpot prepaid service validity (days)"
              name="validityDays"
              type="number"
              defaultValue={plan?.validityDays ?? defaultValidityDays}
              placeholder="1"
              hint="How long HotSpot access lasts after activation. Voucher redeem-by expiry is set when generating the batch."
            />
          </div>
        )}
      </section>

      <section className="border-t border-platform-line pt-4">
        <h3 className="text-[13px] font-semibold text-platform-ink">Where can it connect?</h3>
        <p className="mt-1 text-[12px] text-platform-faint">Choose the access methods this service supports. This is independent of how it is sold.</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <label className="flex items-center gap-2 rounded-lg border border-platform-line bg-platform-surface p-3 text-[13px] text-platform-muted">
            <input
              type="checkbox"
              name="supportsPppoe"
              checked={supportsPppoe}
              onChange={(event) => setSupportsPppoe(event.target.checked)}
              className="h-3.5 w-3.5 accent-platform-accent"
            />
            <input type="hidden" name="supportsPppoe" value="off" />
            PPPoE
          </label>
          <label className="flex items-center gap-2 rounded-lg border border-platform-line bg-platform-surface p-3 text-[13px] text-platform-muted">
            <input
              type="checkbox"
              name="supportsHotspot"
              checked={supportsHotspot}
              onChange={(event) => setSupportsHotspot(event.target.checked)}
              className="h-3.5 w-3.5 accent-platform-accent"
            />
            <input type="hidden" name="supportsHotspot" value="off" />
            HotSpot
          </label>
        </div>
      </section>

      <section className="border-t border-platform-line pt-4">
        <h3 className="text-[13px] font-semibold text-platform-ink">Internet service</h3>
        <p className="mt-1 text-[12px] text-platform-faint">The service level shared by every subscriber on this package.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Input
            label="Download speed (kbps)"
            name="downloadKbps"
            type="number"
            defaultValue={plan?.downloadKbps ?? 10000}
            placeholder="10000"
          />
          <Input
            label="Upload speed (kbps)"
            name="uploadKbps"
            type="number"
            defaultValue={plan?.uploadKbps ?? 2000}
            placeholder="2000"
          />
          <Input
            label="Fair-use allowance (GB)"
            name="dataCapGb"
            type="number"
            defaultValue={plan?.dataCapGb ?? 0}
            placeholder="Unlimited"
            hint="Leave at zero for unlimited. The ISP's fair-use policy controls what happens after the allowance."
          />
          {supportsHotspot && (
            <Input
              label="Maximum simultaneous HotSpot devices"
              name="maxDevices"
              type="number"
              defaultValue={plan?.maxDevices ?? 1}
              placeholder="1"
              hint="Maximum simultaneous HotSpot logins for the same account or voucher."
            />
          )}
        </div>
      </section>

      <section className="border-t border-platform-line pt-4">
        <h3 className="text-[13px] font-semibold text-platform-ink">Customer portal</h3>
        <label className="mt-3 flex items-center gap-2 text-[13px] text-platform-muted">
          <input
            type="checkbox"
            name="isHotspot"
            value="on"
            defaultChecked={plan?.isHotspot ?? false}
            disabled={!supportsHotspot || !prepaidEnabled}
            className="h-3.5 w-3.5 accent-platform-accent"
          />
          Show this package on the HotSpot customer portal
          <input type="hidden" name="isHotspot" value="off" />
        </label>
      </section>

      {showActive && (
        <section className="border-t border-platform-line pt-4">
          <label className="flex items-center gap-2 text-[13px] text-platform-muted">
            <input
              type="checkbox"
              name="isActive"
              defaultChecked={plan?.isActive ?? true}
              className="h-3.5 w-3.5 accent-platform-accent"
            />
            Available for new sales
          </label>
        </section>
      )}
    </div>
  );
}

/**
 * Add a package.
 */
export function PlanCreateForm({
  defaultValidityDays = 30,
}: {
  defaultValidityDays?: number;
}) {
  const { state, onSubmit, resetToken } = usePlanForm("/api/plans", "POST");

  return (
    <form onSubmit={onSubmit}>
      <PlanFields key={resetToken} defaultValidityDays={defaultValidityDays} />

      {state.kind === "error" && (
        <p className="mt-3 rounded-xl border border-platform-danger/35 bg-platform-danger/10 px-3 py-2 text-xs text-platform-danger">
          {state.message}
        </p>
      )}

      {state.kind === "saved" && (
        <p className="mt-3 rounded-xl border border-platform-ok/35 bg-platform-accent/10 px-3 py-2 text-xs text-platform-ok">
          {state.message} Push it to the routers below so the network knows
          the speed.
        </p>
      )}

      <div className="mt-4">
        <Button type="submit" disabled={state.kind === "saving"}>
          {state.kind === "saving" ? "Saving…" : "Add the package"}
        </Button>
      </div>
    </form>
  );
}

/**
 * Change a package, and push it to the routers.
 *
 * The two are separate buttons because they are separate things: saving
 * is the operator's decision and always works, and pushing is a write to
 * hardware that can fail, and it says so when it does.
 */
export function PlanRowActions({ plan }: { plan: PlanFormValues }) {
  const router = useRouter();
  const { state, onSubmit } = usePlanForm(`/api/plans/${plan.id}`, "POST");
  const [push, setPush] = useState<
    | { kind: "idle" }
    | { kind: "working" }
    | { kind: "done"; message: string }
    | { kind: "error"; message: string }
  >({ kind: "idle" });
  const [removal, setRemoval] = useState<
    | { kind: "idle" }
    | { kind: "working" }
    | { kind: "done" }
    | { kind: "error"; message: string }
  >({ kind: "idle" });

  async function deletePlan() {
    if (
      !window.confirm(
        `Permanently delete “${plan.name}” from the database? This only works when no service, voucher, or price-history records use it.`,
      )
    ) {
      return;
    }

    setRemoval({ kind: "working" });
    try {
      const response = await fetch(`/api/plans/${plan.id}`, {
        method: "DELETE",
      });
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        setRemoval({
          kind: "error",
          message: payload.error ?? "The package could not be deleted.",
        });
        return;
      }

      setRemoval({ kind: "done" });
      router.refresh();
    } catch {
      setRemoval({
        kind: "error",
        message: "The platform could not be reached. The package was not confirmed deleted.",
      });
    }
  }

  async function pushToNetwork() {
    setPush({ kind: "working" });
    try {
      const body = new FormData();
      body.set("action", "network");
      const response = await fetch(`/api/plans/${plan.id}`, {
        method: "POST",
        body,
      });
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        detail?: string;
      };
      if (!response.ok) {
        setPush({
          kind: "error",
          message: payload.error ?? "The routers could not be reached.",
        });
        return;
      }
      setPush({
        kind: "done",
        message: payload.detail ?? "The profile was written to the routers.",
      });
    } catch {
      setPush({
        kind: "error",
        message: "The platform could not be reached.",
      });
    }
  }

  return (
    <div className="space-y-3">
      <form onSubmit={onSubmit}>
        <input type="hidden" name="action" value="update" />
        <PlanFields plan={plan} showActive />

        {state.kind === "error" && (
          <p className="mt-3 rounded-xl border border-platform-danger/35 bg-platform-danger/10 px-3 py-2 text-xs text-platform-danger">
            {state.message}
          </p>
        )}

        {state.kind === "saved" && (
          <p className="mt-3 rounded-xl border border-platform-ok/35 bg-platform-accent/10 px-3 py-2 text-xs text-platform-ok">
            Saved. Push it to the routers so the network enforces the speed.
          </p>
        )}

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button type="submit" disabled={state.kind === "saving"}>
            {state.kind === "saving" ? "Saving…" : "Save"}
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={pushToNetwork}
            disabled={push.kind === "working" || removal.kind === "working"}
          >
            {push.kind === "working" ? "Writing…" : "Push to the routers"}
          </Button>
          <Button
            type="button"
            variant="danger"
            onClick={deletePlan}
            disabled={removal.kind === "working" || removal.kind === "done"}
          >
            {removal.kind === "working" ? "Deleting…" : "Delete package"}
          </Button>
        </div>

        {removal.kind === "error" && (
          <p role="alert" className="mt-3 rounded-xl border border-platform-danger/35 bg-platform-danger/10 px-3 py-2 text-xs text-platform-danger">
            {removal.message}
          </p>
        )}

        {push.kind === "done" && (
          <p className="mt-3 rounded-xl border border-platform-ok/35 bg-platform-accent/10 px-3 py-2 text-xs text-platform-ok">
            {push.message}
          </p>
        )}

        {push.kind === "error" && (
          <p className="mt-3 rounded-xl border border-platform-danger/35 bg-platform-danger/10 px-3 py-2 text-xs text-platform-danger">
            {push.message}
          </p>
        )}
      </form>
    </div>
  );
}
