"use client";

/**
 * The actions on one access account.
 *
 * WHY IT IS A LIST AND NOT A TOOLBAR
 *
 * These five buttons used to sit in one row at the end of a table row: five
 * words in five boxes, all the same size, the destructive one next to the
 * one an operator presses every day. The reader had to decode a toolbar
 * before they could act.
 *
 * Here each action is a line: what it does in three words, what happens
 * when you press it in one sentence, and the button alone on the right.
 * The password actions are together at the top, because they are the ones
 * an operator comes here for; removing the account is last, in red, and it
 * asks before it does anything.
 *
 * WHAT A RESULT SAYS
 *
 * One sentence, in words: "Saved here. The router was not reached." The
 * stored error is not shown — it carries router ids and transport
 * messages that an operator cannot act on. What the routers answered is
 * kept under a fold, for the person who does need it.
 *
 * The password is shown once, in the panel, when it is set or reset, and
 * when it is revealed. It is never put in the URL and never written
 * anywhere but the DOM of the page the operator is looking at.
 */

import { useState } from "react";
import { useRouter } from "next/navigation";

export interface AccessAccountActionsProps {
  accountId: string;
  username: string;
  /** The account's state, so the button says the opposite of what it does. */
  status: string;
  /** Is there a password stored? */
  hasPassword: boolean;
  /** May this operator read a password back? */
  canReveal: boolean;
}

type Result = {
  tone: "good" | "warn" | "bad";
  text: string;
  notes?: string[];
};

const SMALL_BUTTON =
  "rounded-md border px-2.5 py-1 text-[11px] transition-colors disabled:opacity-40";
const QUIET_BUTTON = `${SMALL_BUTTON} border-platform-line text-platform-muted hover:border-platform-rule hover:text-platform-ink`;
const PRIMARY_BUTTON = `${SMALL_BUTTON} border-platform-ok/35 text-platform-accent hover:border-platform-accent/50/70`;
const DANGER_BUTTON = `${SMALL_BUTTON} border-platform-danger/35 text-platform-danger hover:border-platform-danger/70`;

/** What to say when the record was written and the network was not reached. */
const NOT_REACHED =
  "Saved here. The router was not reached, so it still has the old copy. Run it again when the router is back.";

export function AccessAccountActions({
  accountId,
  username,
  status,
  hasPassword,
  canReveal,
}: AccessAccountActionsProps) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [password, setPassword] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState("");
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");

  async function act(action: string, body: Record<string, string> = {}) {
    setBusy(action);
    setResult(null);
    setPassword(null);
    setCopyState("idle");

    const done: Record<string, string> = {
      disable: "Saved. The account cannot connect now.",
      enable: "Saved. The account can connect again.",
      delete: "Saved. The username and password are gone.",
      "re-provision": "Saved. The account was sent to the routers.",
      "reset-password": "Saved. The new password is below.",
      reveal: "The password on this account is:",
    };

    try {
      const form = new FormData();
      form.set("action", action);
      for (const [key, value] of Object.entries(body)) form.set(key, value);

      const response = await fetch(`/api/access-accounts/${accountId}`, {
        method: "POST",
        body: form,
      });
      const payload = await response.json().catch(() => ({}));

      if (!response.ok) {
        setResult({
          tone: "bad",
          text: payload.error ?? "That did not work. Nothing was changed.",
        });
        return;
      }

      const notes: string[] = Array.isArray(payload.routers) ? payload.routers : [];

      setResult(
        payload.ok === false
          ? { tone: "warn", text: NOT_REACHED, notes }
          : {
              tone: "good",
              text: done[action] ?? "Saved.",
              notes: notes.length > 0 ? notes : undefined,
            },
      );

      if (typeof payload.password === "string") {
        setPassword(payload.password);
      }

      // The page is server-rendered, so it holds a copy from before the
      // write. It is read again; the sentence above is already correct.
      router.refresh();
    } catch {
      setResult({ tone: "bad", text: "The console could not be reached." });
    } finally {
      setBusy(null);
    }
  }

  function reset(passwordValue?: string) {
    void act("reset-password", passwordValue ? { password: passwordValue } : {}).then(
      () => {
        setTyped("");
        setTyping(false);
      },
    );
  }

  const disabled = busy !== null;
  const isDisabled = status === "disabled";

  return (
    <div className="w-full">
      {result ? (
        <div className="mb-3">
          <p
            role={result.tone === "bad" ? "alert" : "status"}
            aria-live={result.tone === "bad" ? "assertive" : "polite"}
            className={`text-[12px] leading-relaxed ${
              result.tone === "bad"
                ? "text-platform-danger"
                : result.tone === "warn"
                  ? "text-platform-warn"
                  : "text-platform-muted"
            }`}
          >
            {result.text}
          </p>
          {result.notes ? (
            <details className="mt-1.5">
              <summary className="cursor-pointer text-[11px] text-platform-faint underline-offset-2 hover:text-platform-muted hover:underline">
                What the routers answered
              </summary>
              <ul className="mt-1.5 space-y-1">
                {result.notes.map((note, index) => (
                  <li
                    key={index}
                    className="font-mono text-[10.5px] leading-snug text-platform-faint"
                  >
                    {note}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      ) : null}

      {password ? (
        <div className="mb-3 rounded-md border border-platform-warn/35 bg-platform-warn/10 px-2.5 py-2">
          <div className="font-mono text-[13px] text-platform-warn">{password}</div>
          <div className="mt-1 flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(password);
                  setCopyState("copied");
                } catch {
                  setCopyState("failed");
                }
              }}
              className="rounded-xl border border-platform-warn/35 px-2 py-0.5 text-[10.5px] text-platform-warn transition-colors hover:border-platform-warn/35 hover:bg-platform-warn/10"
            >
              {copyState === "copied" ? "Copied" : copyState === "failed" ? "Copy unavailable" : "Copy it"}
            </button>
            <span className="text-[10.5px] text-platform-warn">
              shown once — write it down
            </span>
          </div>
        </div>
      ) : null}

      <div className="divide-y divide-platform-line/60">
        <Line
          title="New password"
          hint="Makes one, sends the account out again and shows it once."
        >
          <button
            type="button"
            onClick={() => reset()}
            disabled={disabled}
            className={PRIMARY_BUTTON}
          >
            {busy === "reset-password" && !typing ? "Working…" : "Make one"}
          </button>
          <button
            type="button"
            onClick={() => setTyping((value) => !value)}
            disabled={disabled}
            className={QUIET_BUTTON}
          >
            {typing ? "Cancel" : "Type my own"}
          </button>
        </Line>

        {typing ? (
          <form
            className="flex flex-wrap items-center gap-2 bg-platform-surface/40 px-2 py-2.5"
            onSubmit={(event) => {
              event.preventDefault();
              if (typed.length > 0) reset(typed);
            }}
          >
            <input
              type="text"
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              placeholder="the password you want"
              aria-label="The new password for this account"
              className="min-w-[12rem] flex-1 rounded-md border border-platform-line bg-platform-panel px-2 py-1 font-mono text-[12px] text-platform-ink placeholder:text-platform-faint focus:border-platform-accent focus-ring-console"
            />
            <button
              type="submit"
              disabled={disabled || typed.length === 0}
              className={QUIET_BUTTON}
            >
              {busy === "reset-password" ? "Setting…" : "Set it"}
            </button>
            <span className="text-[10.5px] text-platform-faint">Eight characters or more.</span>
          </form>
        ) : null}

        {canReveal ? (
          <Line
            title="Read the password"
            hint={
              hasPassword
                ? "For a customer who has lost it."
                : "There is no password on this account yet."
            }
          >
            <button
              type="button"
              onClick={() => void act("reveal")}
              disabled={disabled || !hasPassword}
              className={QUIET_BUTTON}
            >
              {busy === "reveal" ? "Reading…" : "Show it"}
            </button>
          </Line>
        ) : null}

        <Line
          title={isDisabled ? "Switch the account on" : "Switch the account off"}
          hint={
            isDisabled
              ? "The subscriber can connect again."
              : "They cannot connect. They keep the plan and the bill."
          }
        >
          <button
            type="button"
            onClick={() => void act(isDisabled ? "enable" : "disable")}
            disabled={disabled}
            className={isDisabled ? PRIMARY_BUTTON : QUIET_BUTTON}
          >
            {busy === "disable" || busy === "enable"
              ? "Working…"
              : isDisabled
                ? "Switch it on"
                : "Switch it off"}
          </button>
        </Line>

        <Line
          title="Send it to the routers again"
          hint="For a router that was replaced or reset."
        >
          <button
            type="button"
            onClick={() => void act("re-provision")}
            disabled={disabled}
            className={QUIET_BUTTON}
          >
            {busy === "re-provision" ? "Sending…" : "Send it again"}
          </button>
        </Line>

        <Line
          title="Remove the account"
          hint="The username and password go. The subscriber, the plan and the bill stay."
        >
          <button
            type="button"
            onClick={() => {
              if (
                window.confirm(
                  `Remove the account for ${username}? The subscriber, their plan and their billing stay.`,
                )
              ) {
                void act("delete");
              }
            }}
            disabled={disabled}
            className={DANGER_BUTTON}
          >
            {busy === "delete" ? "Removing…" : "Remove it"}
          </button>
        </Line>
      </div>
    </div>
  );
}

/**
 * One action.
 *
 * The words are the wide side, the button is the narrow side, and the
 * button is the only thing on its line that looks pressable. That is what
 * makes five actions read as a list rather than as a wall.
 */
function Line({
  title,
  hint,
  children,
}: {
  title: string;
  hint: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-2.5">
      <div className="min-w-0">
        <div className="text-[13px] text-platform-ink">{title}</div>
        <div className="text-[11px] leading-snug text-platform-faint">{hint}</div>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">{children}</div>
    </div>
  );
}
