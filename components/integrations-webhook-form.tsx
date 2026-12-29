"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Input } from "@/components/ui";

/**
 * Add a webhook endpoint. The signing secret is shown once, with a copy
 * button; it is stored encrypted and cannot be read back.
 */
export function IntegrationsWebhookForm({
  events,
}: {
  events: readonly string[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string[]>([events[0] ?? ""]);
  const [copied, setCopied] = useState(false);

  function toggle(eventName: string) {
    setChosen((current) =>
      current.includes(eventName)
        ? current.filter((item) => item !== eventName)
        : [...current, eventName],
    );
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);

    if (chosen.length === 0) {
      setError("Pick at least one event for the endpoint to receive.");
      return;
    }

    setBusy(true);
    setError(null);

    try {
      const response = await fetch("/api/integrations/webhooks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          url: String(form.get("url") ?? ""),
          events: chosen,
        }),
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setError(data.error ?? "The endpoint was not added.");
        return;
      }

      setSecret(data.secret);
      setCopied(false);
      formElement.reset();
      router.refresh();
    } catch {
      setError("Could not reach the platform.");
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!secret || !secret.trim()) return;
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
    } catch {
      setError("Clipboard access was blocked. Copy the secret manually before leaving.");
    }
  }

  return (
    <div>
      <form onSubmit={submit} className="grid gap-3">
        <Input
          label="Destination URL"
          name="url"
          type="url"
          required
          placeholder="https://hooks.example.co.ke/tenvik"
          hint="HTTPS only. The endpoint must resolve to a public address."
        />

        <fieldset>
          <legend className="mb-1.5 block text-[13px] font-medium text-platform-ink">
            Events to send
          </legend>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {events.map((eventName) => (
              <label
                key={eventName}
                className="flex items-center gap-1.5 text-[12.5px] text-platform-muted"
              >
                <input
                  type="checkbox"
                  checked={chosen.includes(eventName)}
                  onChange={() => toggle(eventName)}
                  className="h-3.5 w-3.5 rounded accent-platform-accent"
                />
                <span className="font-mono">{eventName}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={busy}>
            {busy ? "Adding…" : "Add endpoint"}
          </Button>
          {error ? <span className="text-[12px] text-platform-danger">{error}</span> : null}
        </div>
      </form>

      {secret ? (
        <div className="mt-4 rounded-xl border border-platform-ok/35 bg-platform-ok/10 px-4 py-3">
          <p className="text-[12.5px] text-platform-ok">
            Copy this signing secret now. It is shown once and cannot be read
            back; a lost secret must be replaced.
          </p>
          <div className="mt-2 flex items-center gap-2">
            <code className="min-w-0 flex-1 overflow-x-auto rounded-xl border border-platform-line bg-platform-panel px-3 py-2 font-mono text-[12px] text-platform-ink">
              {secret}
            </code>
            <button
              type="button"
              onClick={() => void copy()}
              className="shrink-0 rounded-xl border border-platform-line bg-platform-panel px-3 py-2 text-[12px] font-medium text-platform-ink transition-colors hover:border-platform-accent/50"
            >
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <p className="mt-2 text-[12px] leading-relaxed text-platform-muted">
            The receiver verifies each request with{" "}
            <span className="font-mono text-platform-ink">X-Tenvik-Signature</span>{" "}
            carrying{" "}
            <span className="font-mono text-platform-ink">t=&lt;unix&gt;,v1=&lt;hex hmac&gt;</span>{" "}
            over{" "}
            <span className="font-mono text-platform-ink">&quot;&lt;timestamp&gt;.&lt;raw body&gt;&quot;</span>.
            Reject timestamps older than five minutes.
          </p>
        </div>
      ) : null}
    </div>
  );
}
