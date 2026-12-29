"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Input, Select } from "@/components/ui";

/**
 * Create an API key. The token is shown once, with a copy button, and the
 * platform keeps only a hash of it after this response.
 */
export function IntegrationsKeyForm({
  scopes,
}: {
  scopes: readonly string[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string[]>([scopes[0] ?? ""]);
  const [copied, setCopied] = useState(false);

  function toggle(scope: string) {
    setChosen((current) =>
      current.includes(scope)
        ? current.filter((item) => item !== scope)
        : [...current, scope],
    );
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);

    if (chosen.length === 0) {
      setError("Pick at least one scope. A key with no scope can do nothing.");
      return;
    }

    setBusy(true);
    setError(null);

    try {
      const response = await fetch("/api/integrations/api-keys", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: String(form.get("name") ?? ""),
          scopes: chosen,
          expiresInDays: Number(form.get("expiresInDays") ?? 0) || undefined,
        }),
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setError(data.error ?? "The key was not created.");
        return;
      }

      setToken(data.token);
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
    if (!token) return;
    try {
      await navigator.clipboard.writeText(token);
      setCopied(true);
    } catch {
      setError("Clipboard access was blocked. Copy the key manually before leaving.");
    }
  }

  return (
    <div>
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <Input
          label="Key name"
          name="name"
          required
          placeholder="Finance dashboard"
        />
        <Select
          label="Expires in"
          name="expiresInDays"
          defaultValue="0"
          options={[
            { value: "0", label: "Never" },
            { value: "30", label: "30 days" },
            { value: "90", label: "90 days" },
            { value: "365", label: "A year" },
          ]}
        />

        <fieldset className="sm:col-span-2">
          <legend className="mb-1.5 block text-[13px] font-medium text-platform-ink">
            What the key may do
          </legend>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {scopes.map((scope) => (
              <label
                key={scope}
                className="flex items-center gap-1.5 text-[12.5px] text-platform-muted"
              >
                <input
                  type="checkbox"
                  checked={chosen.includes(scope)}
                  onChange={() => toggle(scope)}
                  className="h-3.5 w-3.5 rounded accent-platform-accent"
                />
                <span className="font-mono">{scope}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <Button type="submit" disabled={busy}>
            {busy ? "Creating…" : "Create key"}
          </Button>
          {error ? (
            <span className="text-[12px] text-platform-danger">{error}</span>
          ) : null}
        </div>
      </form>

      {token ? (
        <div className="mt-4 rounded-xl border border-platform-ok/35 bg-platform-ok/10 px-4 py-3">
          <p className="text-[12.5px] text-platform-ok">
            Copy this key now. It is shown once; the platform stores only a hash,
            so a lost key must be replaced.
          </p>
          <div className="mt-2 flex items-center gap-2">
            <code className="min-w-0 flex-1 overflow-x-auto rounded-xl border border-platform-line bg-platform-panel px-3 py-2 font-mono text-[12px] text-platform-ink">
              {token}
            </code>
            <button
              type="button"
              onClick={() => void copy()}
              className="shrink-0 rounded-xl border border-platform-line bg-platform-panel px-3 py-2 text-[12px] font-medium text-platform-ink transition-colors hover:border-platform-accent/50"
            >
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
