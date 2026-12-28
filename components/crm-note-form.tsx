"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FormError } from "@/components/platform/ui";
import { platformFocusRing, shellTokens } from "@/lib/platform/tokens";

/**
 * Add a note to a customer's history. The note is stored as an audit row,
 * so it keeps its author and time and cannot be edited or deleted.
 */
export function CrmNoteForm({ customerId }: { customerId: string }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = note.trim();
    if (!text) {
      setError("Write something before saving the note.");
      return;
    }

    setBusy(true);
    setMessage(null);
    setError(null);

    try {
      const response = await fetch("/api/customers/notes", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ customerId, note: text }),
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setError(data.error ?? "The note was not saved.");
        return;
      }

      setNote("");
      setMessage("Note saved.");
      router.refresh();
    } catch {
      setError("Could not reach the platform.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <label className="block">
        <span className="mb-1.5 block text-[13px] font-medium text-platform-ink">
          Add a note
        </span>
        <textarea
          value={note}
          onChange={(event) => setNote(event.target.value)}
          rows={3}
          maxLength={4000}
          placeholder="What did the customer ask for, and what did you agree?"
          className="w-full resize-y rounded-xl border border-platform-line bg-platform-panel px-3 py-2 text-[13.5px] leading-relaxed text-platform-ink placeholder:text-platform-faint outline-none transition focus:border-platform-accent focus:ring-2 focus:ring-platform-accent/15"
        />
      </label>

      <div className="mt-2.5 flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={busy}
          className={`${shellTokens.buttonPrimary} ${platformFocusRing}`}
        >
          {busy ? "Saving…" : "Save note"}
        </button>
        {message ? (
          <span role="status" className="text-[12.5px] text-platform-ok">
            {message}
          </span>
        ) : null}
      </div>
      {error ? <FormError message={error} className="mt-2.5" /> : null}
    </form>
  );
}
