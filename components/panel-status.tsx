import { Card } from "@/components/ui";

/**
 * The small warning that stands in for the body of a page whose data
 * failed.
 *
 * Every dashboard page uses this, so the operator sees one shape and one
 * sentence wherever a source did not answer. It is deliberately quiet and
 * does not say what failed: an operator cannot act on a database error,
 * and the details belong in the server log. What matters is that the rest
 * of the app is still usable.
 */
export function PanelProblem({ label }: { label: string }) {
  return (
    <Card title={label} className="mb-8">
      <div className="flex items-start gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-[13px] leading-relaxed text-amber-200">
        <span
          aria-hidden
          className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400"
        />
        <span>
          This part of the page could not load just now. The rest of the app
          still works. Reload to try again.
        </span>
      </div>
    </Card>
  );
}
