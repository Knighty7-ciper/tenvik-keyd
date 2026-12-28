"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { platformFocusRing } from "@/lib/platform/tokens";

/**
 * The moves on one visit.
 *
 * The buttons offered are the moves the platform accepts from where the
 * visit is now, so an offered button works. A finished visit has no move
 * buttons. A visit that is still open can be given to a technician.
 */
export function WorkOrderActions({
  workOrderId,
  moves,
  canAssign,
  staff,
  currentAssignee,
}: {
  workOrderId: string;
  moves: string[];
  canAssign: boolean;
  staff: Array<{ id: string; fullName: string; role: string }>;
  currentAssignee: string | null;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [assignee, setAssignee] = useState(currentAssignee ?? "");

  useEffect(() => {
    setAssignee(currentAssignee ?? "");
  }, [currentAssignee]);

  if (moves.length === 0 && !canAssign) {
    return <span className="text-[12px] text-platform-faint">Finished</span>;
  }

  async function act(action: string) {
    setBusy(true);
    setMessage(null);
    setError(null);

    try {
      const response = await fetch(`/api/work-orders/${workOrderId}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action,
          ...(action === "assign" ? { assignedToId: assignee } : {}),
        }),
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setError(data.error ?? "That did not work.");
        return;
      }

      setMessage(data.detail ?? "Saved.");
      router.refresh();
    } catch {
      setError("Could not reach the platform.");
    } finally {
      setBusy(false);
    }
  }

  const smallButton =
    "inline-flex h-8 shrink-0 items-center justify-center rounded-lg border px-2.5 text-[12px] font-medium transition-colors disabled:opacity-50";

  return (
    <div className="flex flex-col items-start gap-2 md:items-end">
      {canAssign ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <select
            value={assignee}
            onChange={(event) => setAssignee(event.target.value)}
            aria-label="Assign this visit"
            disabled={busy}
            className="h-8 max-w-[160px] rounded-lg border border-platform-line bg-platform-panel px-2 text-[12px] text-platform-ink outline-none focus:border-platform-accent"
          >
            <option value="">Not assigned</option>
            {staff.map((person) => (
              <option key={person.id} value={person.id}>
                {person.fullName}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={busy || !assignee}
            onClick={() => void act("assign")}
            className={`${smallButton} border-platform-line bg-platform-panel text-platform-ink hover:border-platform-accent/60 ${platformFocusRing}`}
          >
            Assign
          </button>
        </div>
      ) : null}

      {moves.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {moves.map((move) => (
            <button
              key={move}
              type="button"
              disabled={busy}
              onClick={() => void act(move)}
              className={`${smallButton} ${platformFocusRing} ${
                move === "cancel"
                  ? "border-platform-line bg-platform-panel text-platform-danger hover:border-platform-danger/50 hover:bg-platform-danger/10"
                  : move === "complete"
                    ? "border-platform-ok/45 bg-platform-ok/10 text-platform-ok hover:bg-platform-ok/15"
                    : "border-platform-accent/45 bg-platform-accent/10 text-platform-accent hover:bg-platform-accent/15"
              }`}
            >
              {busy ? "Saving…" : label(move)}
            </button>
          ))}
        </div>
      ) : null}

      {message ? (
        <span role="status" className="text-[11.5px] text-platform-ok">
          {message}
        </span>
      ) : null}
      {error ? (
        <span role="alert" className="max-w-[220px] text-[11.5px] text-platform-danger">
          {error}
        </span>
      ) : null}
    </div>
  );
}

function label(move: string): string {
  switch (move) {
    case "dispatch":
      return "Send technician";
    case "start":
      return "Start work";
    case "complete":
      return "Mark complete";
    case "cancel":
      return "Cancel visit";
    default:
      return move;
  }
}
