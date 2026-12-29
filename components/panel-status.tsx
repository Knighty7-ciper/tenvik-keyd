import type { Loaded } from "@/lib/safe-load";
import { Card } from "@/components/ui";

/**
 * The small warning that stands in for a panel whose data failed.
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
      <div className="flex items-start gap-3 rounded-lg border border-platform-warn/35 bg-platform-warn/10 px-3 py-2.5 text-[13px] leading-relaxed text-platform-warn">
        <span
          aria-hidden
          className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-platform-warn/10"
        />
        <span>
          This part of the page could not load just now. The rest of the app
          still works. Reload to try again.
        </span>
      </div>
    </Card>
  );
}

/** The values behind a tuple of loaded sources. */
type Values<T extends readonly Loaded<unknown>[]> = {
  [K in keyof T]: T[K] extends Loaded<infer V> ? V : never;
};

/**
 * Draws one panel from the sources it needs, or shows its warning.
 *
 * `draw` is a function, so the panel's markup is only built when every
 * source answered. That is what lets a panel sit next to a failed one
 * without a stand-in value anywhere on the page.
 */
export function panelOf<
  T extends readonly Loaded<unknown>[],
  R extends React.ReactNode,
>(sources: T, label: string, draw: (...values: Values<T>) => R): R | React.ReactNode {
  const values: unknown[] = [];

  for (const source of sources as readonly Loaded<unknown>[]) {
    if (!source.ok) return <PanelProblem label={label} />;
    values.push(source.value);
  }

  return draw(...(values as unknown as Values<T>));
}
