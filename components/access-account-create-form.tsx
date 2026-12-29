"use client";

/**
 * Creating an access account by hand.
 *
 * Four things are needed and no more: the subscriber the account belongs
 * to, the username they dial in with, and the password. The username and
 * the password are set by the operator; the platform does not make either one.
 *
 * The failures are the important part. A duplicate username, a password
 * that is too short and a subscriber who already has an account are three
 * different mistakes, and each one says what to do about it.
 */

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Input, Select } from "@/components/ui";

export interface AccessAccountSubscriber {
  id: string;
  name: string;
  accountNumber: string;
  username: string;
  hasAccount: boolean;
  accessType: string;
  planName: string;
}

export interface AccessAccountCreateFormProps {
  subscribers: AccessAccountSubscriber[];
  routers: Array<{ id: string; name: string }>;
  fixedAccessType?: "pppoe" | "hotspot";
}

export function AccessAccountCreateForm({
  subscribers,
  routers,
  fixedAccessType = "pppoe",
}: AccessAccountCreateFormProps) {
  const router = useRouter();
  const [subscriptionId, setSubscriptionId] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(true);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const [routerId, setRouterId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{
    username: string;
    password: string;
    detail: string;
    routers: string[];
  } | null>(null);

  const chosen = subscribers.find((sub) => sub.id === subscriptionId) ?? null;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setCreated(null);
    setCopyState("idle");

    try {
      const form = new FormData();
      form.set("subscriptionId", subscriptionId);
      form.set("username", username);
      form.set("password", password);
      form.set("accessType", fixedAccessType);
      form.set("routerId", routerId);

      const response = await fetch("/api/access-accounts", {
        method: "POST",
        body: form,
      });
      const payload = await response.json().catch(() => ({}));

      if (!response.ok) {
        setError(payload.error ?? "The account could not be created.");
        return;
      }

      setCreated({
        username: payload.username,
        password: payload.password,
        detail: payload.detail ?? "",
        routers: payload.routers ?? [],
      });
      setPassword("");
      setShowPassword(false);
      setSubscriptionId("");
      setUsername("");
      router.refresh();
    } catch {
      setError("The console could not be reached.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          className="sm:col-span-2"
          label="Subscriber"
          name="subscriptionId"
          value={subscriptionId}
          onChange={(event) => {
            const id = event.target.value;
            setSubscriptionId(id);
            // The operator sets the username and the password themselves.
            // The platform does not derive either one.
          }}
          options={[
            { value: "", label: "Choose a subscriber…" },
            ...subscribers.map((sub) => ({
              value: sub.id,
              label: sub.hasAccount
                ? `${sub.name} · ${sub.accountNumber} — already has an account`
                : `${sub.name} · ${sub.accountNumber}`,
            })),
          ]}
          hint={
            chosen
              ? `Plan ${chosen.planName}`
              : "Subscribers without an account go first."
          }
        />

        <Input
          label="Username"
          name="username"
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          placeholder="acc0001"
          required
          hint="Set by you. At least three letters or digits. Required."
        />

        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <Input
              label="Password"
              name="password"
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="At least 8 characters"
              hint="Eight characters or more. Required."
            />
          </div>
          <button
            type="button"
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
            onClick={() => setShowPassword((visible) => !visible)}
            className="mt-7 rounded-xl border border-platform-line px-2.5 py-2 text-platform-muted transition-colors hover:border-platform-rule hover:text-platform-ink"
          >
            {showPassword ? (
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
                <path d="M10 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z" />
                <path fillRule="evenodd" d="M.664 10.59a1.651 1.651 0 0 1 0-1.186A10.004 10.004 0 0 1 10 3c3.981 0 7.5 2.216 9.336 5.404.27.47.27 1.186 0 1.656A10.004 10.004 0 0 1 10 17c-3.981 0-7.5-2.216-9.336-5.41ZM14 10a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z" clipRule="evenodd" />
              </svg>
            ) : (
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
                <path fillRule="evenodd" d="M3.28 2.22a.75.75 0 0 0-1.06 1.06l14.5 14.5a.75.75 0 1 0 1.06-1.06l-1.745-1.745a10.029 10.029 0 0 0 3.3-4.38 1.651 1.651 0 0 0 0-1.185A10.004 10.004 0 0 0 9.999 3a9.956 9.956 0 0 0-4.744 1.194L3.28 2.22ZM7.752 6.69l1.092 1.092a2.5 2.5 0 0 1 3.374 3.373l1.091 1.092a4 4 0 0 0-5.557-5.557Z" clipRule="evenodd" />
                <path d="m10.748 13.93 2.523 2.523a9.987 9.987 0 0 1-3.27.547c-3.981 0-7.5-2.216-9.336-5.404a1.651 1.651 0 0 1 0-1.186A10.007 10.007 0 0 1 2.839 6.89l2.204 2.204a4.002 4.002 0 0 0 5.705 4.836Z" />
              </svg>
            )}
          </button>
        </div>

        <input type="hidden" name="accessType" value={fixedAccessType} />

        <Select
          label="Put it on a router as well"
          name="routerId"
          value={routerId}
          onChange={(event) => setRouterId(event.target.value)}
          options={[
            { value: "", label: "No — let the platform do it" },
            ...routers.map((router) => ({ value: router.id, label: router.name })),
          ]}
          hint="Optional. Choose a router to write it there too."
        />
      </div>

      <div className="flex flex-wrap items-center gap-3 border-t border-platform-line/60 pt-3">
        <Button type="submit" disabled={busy || !subscriptionId}>
          {busy ? "Creating…" : "Create the account"}
        </Button>
        <span className="text-[11px] text-platform-faint">
          {subscriptionId
            ? "The password is shown once, after it is set."
            : "Choose a subscriber first."}
        </span>
      </div>

      {error ? (
        <p
          role="alert"
          aria-live="assertive"
          className="rounded-lg border border-platform-danger/35 bg-platform-danger/10 px-3 py-2 text-sm text-platform-danger"
        >
          {error}
        </p>
      ) : null}

      {created ? (
        <div
          role="status"
          aria-live="polite"
          className="rounded-lg border border-platform-warn/35 bg-platform-warn/10 px-3 py-2.5"
        >
          <div className="text-sm text-platform-warn">
            {created.username} was created.
          </div>
          <div className="mt-1 font-mono text-sm text-platform-warn">
            {created.password}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(created.password);
                  setCopyState("copied");
                } catch {
                  setCopyState("failed");
                }
              }}
              className="rounded-xl border border-platform-warn/35 px-2 py-0.5 text-[11px] text-platform-warn transition-colors hover:border-platform-warn/35 hover:bg-platform-warn/10"
            >
              {copyState === "copied"
                ? "Copied"
                : copyState === "failed"
                  ? "Copy unavailable"
                  : "Copy the password"}
            </button>
            <span className="text-[11px] text-platform-warn">
              shown once — write it down or send it to the subscriber
            </span>
          </div>
          {created.detail ? (
            <p className="mt-1.5 text-[11px] text-platform-warn">{created.detail}</p>
          ) : null}
          {created.routers.length > 0 ? (
            <p className="mt-1 text-[11px] text-platform-warn">
              {created.routers.join(" · ")}
            </p>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}
