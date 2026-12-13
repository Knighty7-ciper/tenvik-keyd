import { Card } from "@/components/ui";

/**
 * The small warning that stands in for a panel whose data failed.
 *
 * It is deliberately quiet and does not say what failed: an operator
 * cannot act on a database error, and the details belong in the server
 * log. What matters is that the rest of the page is still usable.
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
          This part of the page could not load just now. The rest of the page
          still works. Reload to try again.
        </span>
      </div>
    </Card>
  );
}

/**
 * Renders a section, or its warning, depending on whether it loaded.
 *
 * A section that needs several sources gets `ok` as the AND of all of
 * them, so it never draws a panel from a half-read page.
 */
export function PanelGroup({
  ok,
  label,
  className,
  children,
}: {
  ok: boolean;
  label: string;
  className?: string;
  children: React.ReactNode;
}) {
  if (!ok) {
    return (
      <div className={className}>
        <PanelProblem label={label} />
      </div>
    );
  }
  return <>{children}</>;
}
