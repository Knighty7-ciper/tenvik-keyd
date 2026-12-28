/**
 * Platform V2 shared primitives.
 *
 * These are the building blocks the redesigned pages use as they are
 * migrated slice by slice. They read Platform V2 tokens (`platform-*`) and
 * stay server-safe: the interactive pieces live in their own client modules.
 */

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import {
  platformText,
  statusToneStyles,
  type StatusTone,
} from "@/lib/platform/tokens";

/* -------------------------------------------------------------------------- */
/* Page header                                                                */
/* -------------------------------------------------------------------------- */

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  meta,
  className = "",
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  meta?: ReactNode;
  className?: string;
}) {
  return (
    <header
      className={`flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between ${className}`}
    >
      <div className="min-w-0 space-y-1">
        {eyebrow ? <p className={platformText.eyebrow}>{eyebrow}</p> : null}
        <h1 className={platformText.pageTitle}>{title}</h1>
        {description ? (
          <p className={`max-w-[70ch] ${platformText.body}`}>{description}</p>
        ) : null}
        {meta ? (
          <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 ${platformText.meta}`}>
            {meta}
          </div>
        ) : null}
      </div>
      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
      ) : null}
    </header>
  );
}

/* -------------------------------------------------------------------------- */
/* Panel                                                                      */
/* -------------------------------------------------------------------------- */

export function Panel({
  title,
  description,
  actions,
  tone = "plain",
  children,
  className = "",
  bodyClassName = "",
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  /** `accent` marks the panel that is the point of the screen; `attention` marks one that needs action. */
  tone?: "plain" | "accent" | "attention";
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  const border =
    tone === "attention"
      ? "border-platform-warn/45"
      : tone === "accent"
        ? "border-platform-accent/45"
        : "border-platform-line";
  const hasHeader = Boolean(title || description || actions);

  return (
    <section
      className={cn(
        "flex min-w-0 flex-col rounded-2xl border bg-platform-panel shadow-console",
        border,
        className,
      )}
    >
      {hasHeader ? (
        <header className="flex flex-wrap items-start justify-between gap-3 px-5 pb-1 pt-4 sm:px-5 sm:pt-5">
          <div className="min-w-0">
            {title ? <h2 className={platformText.sectionTitle}>{title}</h2> : null}
            {description ? (
              <p className="mt-1 max-w-[70ch] text-[12.5px] leading-snug text-platform-muted">
                {description}
              </p>
            ) : null}
          </div>
          {actions ? (
            <div className="flex flex-wrap items-center gap-2">{actions}</div>
          ) : null}
        </header>
      ) : null}
      <div
        className={cn(
          "flex min-w-0 flex-1 flex-col",
          hasHeader ? "px-5 pb-4 pt-2 sm:pb-5" : "p-5",
          bodyClassName,
        )}
      >
        {children}
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Toolbar                                                                    */
/* -------------------------------------------------------------------------- */

export function Toolbar({
  children,
  actions,
  label,
  className = "",
}: {
  children?: ReactNode;
  actions?: ReactNode;
  label?: string;
  className?: string;
}) {
  return (
    <div
      role="toolbar"
      aria-label={label}
      className={`flex flex-wrap items-center gap-2 border-b border-platform-line py-2.5 ${className}`}
    >
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        {children}
      </div>
      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
      ) : null}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Data table                                                                 */
/* -------------------------------------------------------------------------- */

export type DataTableColumn<T> = {
  key: string;
  header: ReactNode;
  align?: "left" | "right";
  numeric?: boolean;
  hideBelow?: "sm" | "md" | "lg" | "xl";
  render: (row: T, index: number) => ReactNode;
};

const HIDE_BELOW: Record<NonNullable<DataTableColumn<unknown>["hideBelow"]>, string> = {
  sm: "hidden sm:table-cell",
  md: "hidden md:table-cell",
  lg: "hidden lg:table-cell",
  xl: "hidden xl:table-cell",
};

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  caption,
  empty = "Nothing here yet.",
  dense = false,
  className = "",
}: {
  columns: Array<DataTableColumn<T>>;
  rows: T[];
  rowKey: (row: T, index: number) => string;
  caption?: string;
  empty?: ReactNode;
  dense?: boolean;
  className?: string;
}) {
  const cellPadding = dense ? "px-3 py-2.5" : "px-3 py-3";

  return (
    <div className={`w-full overflow-x-auto ${className}`}>
      <table className="w-full border-collapse text-left text-[13px]">
        {caption ? <caption className="sr-only">{caption}</caption> : null}
        <thead>
          <tr className="border-b border-platform-line">
            {columns.map((column) => {
              const alignRight = column.align === "right" || column.numeric;
              const hide = column.hideBelow ? HIDE_BELOW[column.hideBelow] : "";
              return (
                <th
                  key={column.key}
                  scope="col"
                  className={`${cellPadding} ${platformText.tableHeader} ${alignRight ? "text-right" : "text-left"} ${hide}`}
                >
                  {column.header}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="py-6">
                {typeof empty === "string" ? (
                  <EmptyState message={empty} />
                ) : (
                  empty
                )}
              </td>
            </tr>
          ) : (
            rows.map((row, index) => (
              <tr
                key={rowKey(row, index)}
                className="border-b border-platform-line/70 last:border-b-0"
              >
                {columns.map((column) => {
                  const alignRight = column.align === "right" || column.numeric;
                  const hide = column.hideBelow ? HIDE_BELOW[column.hideBelow] : "";
                  return (
                    <td
                      key={column.key}
                      className={`${cellPadding} align-top text-platform-ink ${alignRight ? "text-right" : "text-left"} ${column.numeric ? "font-mono tabular-nums" : ""} ${hide}`}
                    >
                      {column.render(row, index)}
                    </td>
                  );
                })}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Status pill                                                                */
/* -------------------------------------------------------------------------- */

export function StatusPill({
  tone = "neutral",
  children,
  className = "",
}: {
  tone?: StatusTone;
  children: ReactNode;
  className?: string;
}) {
  const styles = statusToneStyles[tone];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-medium leading-4 ${styles.pill} ${className}`}
    >
      <span aria-hidden className={`h-1.5 w-1.5 shrink-0 rounded-full ${styles.dot}`} />
      {children}
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/* Empty state                                                                */
/* -------------------------------------------------------------------------- */

export function EmptyState({
  title,
  message,
  action,
  className = "",
}: {
  title?: ReactNode;
  message: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex flex-col items-center justify-center gap-1.5 px-4 py-7 text-center ${className}`}
    >
      {title ? (
        <p className="text-[13.5px] font-semibold text-platform-ink">{title}</p>
      ) : null}
      <p className="max-w-[46ch] text-[12.5px] leading-relaxed text-platform-muted">
        {message}
      </p>
      {action ? <div className="pt-2">{action}</div> : null}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Form error                                                                 */
/* -------------------------------------------------------------------------- */

export function FormError({
  message,
  className = "",
}: {
  message?: string | null;
  className?: string;
}) {
  if (!message) return null;
  return (
    <p
      role="alert"
      className={`flex items-start gap-2 rounded-xl border border-platform-danger/35 bg-platform-danger/10 px-3 py-2 text-[12.5px] leading-snug text-platform-danger ${className}`}
    >
      <svg
        aria-hidden
        viewBox="0 0 20 20"
        className="mt-0.5 h-4 w-4 shrink-0"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      >
        <circle cx="10" cy="10" r="7" />
        <path d="M10 6.2v4.4M10 13.4v.2" />
      </svg>
      <span>{message}</span>
    </p>
  );
}
