"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Input, Select } from "@/components/ui";

/**
 * Edit the details of one account.
 *
 * The rule this form follows: **a field the operator did not touch is not
 * changed.** Every field is sent, and the platform works out the
 * difference between "sent empty" and "not sent" — so clearing a field
 * clears it, and a field the form never rendered is left alone.
 *
 * That distinction is why the form sends every field it renders: it is
 * simpler to be explicit about what the operator saw than to guess.
 */
export function SubscriberEditForm({
  subscriptionId,
  accountNumber,
  customer,
  subscription,
  sites,
}: {
  subscriptionId: string;
  accountNumber: string;
  customer: {
    firstName: string | null;
    lastName: string | null;
    fullName: string;
    phone: string | null;
    email: string | null;
    location: string | null;
    latitude: number | null;
    longitude: number | null;
    kraPin: string | null;
  };
  subscription: {
    radiusUsername: string;
    authAuthority: string;
    resolvedAuthAuthority: string | null;
    accountingSource: string | null;
    provisionState: string | null;
    provisionAppliedAt: Date | null;
    siteId: string | null;
    connectionType: string | null;
  };
  sites: { id: string; name: string; region: string | null }[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    setFailed(false);

    const form = new FormData(event.currentTarget);
    form.set("action", "edit");

    try {
      const response = await fetch(`/api/subscribers/${subscriptionId}`, {
        method: "POST",
        body: form,
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setFailed(true);
        setMessage(data.error ?? "The account could not be saved.");
        return;
      }

      setMessage(data.detail ?? "The account was updated.");
      setOpen(false);
      router.refresh();
    } catch {
      setFailed(true);
      setMessage("The console could not reach the platform.");
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <div>
        <Button variant="secondary" onClick={() => setOpen(true)}>
          Edit the details
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {message ? (
        <p
          className={`rounded-xl border px-3 py-2 text-xs ${
            failed
              ? "border-platform-danger/35 bg-platform-danger/10 text-platform-danger"
              : "border-platform-ok/35 bg-platform-accent/5 text-platform-ok"
          }`}
        >
          {message}
        </p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label="Full name"
          name="fullName"
          defaultValue={customer.fullName}
          required
        />
        <div>
          <span className="mb-1 block text-[13px] text-platform-faint">
            Account number
          </span>
          <p className="rounded-xl border border-platform-line bg-platform-panel px-3 py-2 font-mono text-sm text-platform-muted">
            {accountNumber}
          </p>
          <span className="mt-1 block text-[12px] text-platform-faint">
            The number they pay with. It cannot be changed.
          </span>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label="Phone number"
          name="phone"
          type="tel"
          defaultValue={customer.phone ?? ""}
          placeholder="0712 345 678"
          hint="Any format: 0712 345 678, 254712345678 or +254712345678."
        />
        <Input
          label="Email"
          name="email"
          type="email"
          defaultValue={customer.email ?? ""}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label="Location"
          name="location"
          defaultValue={customer.location ?? ""}
          placeholder="Kilimani, Nairobi"
        />
        <Input
          label="KRA PIN"
          name="kraPin"
          defaultValue={customer.kraPin ?? ""}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label="Latitude"
          name="latitude"
          defaultValue={customer.latitude ?? ""}
          placeholder="-1.2921"
        />
        <Input
          label="Longitude"
          name="longitude"
          defaultValue={customer.longitude ?? ""}
          placeholder="36.8219"
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Select
          label="Site"
          name="siteId"
          defaultValue={subscription.siteId ?? ""}
          options={[
            { value: "", label: "Not set" },
            ...sites.map((site) => ({
              value: site.id,
              label: site.region ? `${site.name} · ${site.region}` : site.name,
            })),
          ]}
          hint="The town or estate that serves them"
        />
        <Select
          label="How they connect"
          name="connectionType"
          defaultValue={subscription.connectionType ?? ""}
          options={[
            { value: "", label: "Not set" },
            { value: "fiber", label: "Fibre" },
            { value: "wireless", label: "Wireless" },
            { value: "fixed_wireless", label: "Fixed wireless" },
            { value: "hotspot", label: "Hotspot" },
          ]}
        />
      </div>

      <Input
        label="PPPoE username"
        name="radiusUsername"
        defaultValue={subscription.radiusUsername}
        hint="What they dial in with. Changing it means re-provisioning the account."
      />

      <div className="rounded-md border border-platform-line bg-platform-surface/40 px-3 py-2 text-xs text-platform-muted">
        <div>
          Last applied authority: <span className="text-platform-ink">{subscription.resolvedAuthAuthority === "freeradius"
            ? "Central FreeRADIUS"
            : subscription.resolvedAuthAuthority === "router_local"
              ? "Local MikroTik"
              : "Not yet verified"}</span>
        </div>
        <div>
          Accounting source: <span className="text-platform-ink">{subscription.accountingSource === "radius"
            ? "FreeRADIUS accounting"
            : subscription.accountingSource === "routeros"
              ? "RouterOS session counters"
              : "Not yet recorded"}</span>
          {subscription.provisionAppliedAt ? ` · ${new Date(subscription.provisionAppliedAt).toLocaleString()}` : ""}
        </div>
        {subscription.provisionState === "failed" && (
          <p className="mt-1 text-platform-warn">
            Latest provisioning attempt failed. The previous applied authority remains in effect.
          </p>
        )}
      </div>

      <Select
        label="Authentication authority"
        name="authAuthority"
        defaultValue={subscription.authAuthority}
        options={[
          { value: "router_local", label: "Local MikroTik" },
          { value: "automatic", label: "Automatic policy" },
          { value: "freeradius", label: "Central FreeRADIUS" },
        ]}
        hint="Changing this re-provisions the subscriber."
      />

      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? "Saving…" : "Save the details"}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
