/**
 * Compatibility UI kit over Platform V2.
 *
 * The remaining screens still import Card, Table, Button and the other
 * helpers from this file. Each helper now delegates to the Platform V2
 * primitives or uses the same `platform-*` tokens, so a page that has not
 * been rewritten line by line still renders with the same light surfaces,
 * rounded panels, blue actions and plain status pills as the new screens.
 */

import { Children, cloneElement, isValidElement, useId } from "react";
import { smoothPath } from "@/components/charts";
import {
  EmptyState as PlatformEmptyState,
  PageHeader as PlatformPageHeader,
  Panel,
  StatusPill,
} from "@/components/platform/ui";
import {
  platformFocusRing,
  platformText,
  shellTokens,
  type StatusTone,
} from "@/lib/platform/tokens";

const FIELD =
  "w-full rounded-xl border border-platform-line bg-platform-panel px-3 py-2 text-[13.5px] text-platform-ink placeholder:text-platform-faint outline-none transition focus:border-platform-accent focus:ring-2 focus:ring-platform-accent/15";

export function Card({
  title,
  description,
  action,
  children,
  className = "",
  tone = "plain",
  bodyClassName = "",
}: {
  title?: string;
  description?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  tone?: "plain" | "accent" | "attention";
  bodyClassName?: string;
}) {
  return (
    <Panel
      title={title}
      description={description}
      actions={action}
      tone={tone}
      className={className}
      bodyClassName={bodyClassName}
    >
      {children}
    </Panel>
  );
}

export function SectionHeading({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <h2 className={`${platformText.sectionTitle} ${className}`}>{children}</h2>
  );
}

export function StatStrip({
  stats,
  className = "",
}: {
  stats: Array<{
    label: string;
    value: string | number;
    hint?: string;
    tone?: "neutral" | "good" | "bad" | "warn";
  }>;
  className?: string;
}) {
  return (
    <div
      className={`grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4 ${className}`}
    >
      {stats.map((stat) => {
        const toneClass = {
          neutral: "text-platform-ink",
          good: "text-platform-ok",
          bad: "text-platform-danger",
          warn: "text-platform-warn",
        }[stat.tone ?? "neutral"];

        return (
          <div
            key={stat.label}
            className="min-w-0 rounded-2xl border border-platform-line bg-platform-panel px-4 py-3.5 shadow-console"
          >
            <div className="truncate text-[12.5px] font-medium text-platform-muted">
              {stat.label}
            </div>
            <div
              className={`metric-number mt-2 flex items-baseline gap-1.5 text-[22px] font-semibold leading-none tracking-[-0.02em] tabular-nums sm:text-[26px] ${toneClass}`}
            >
              {splitCurrency(stat.value)}
            </div>
            {stat.hint ? (
              <div className="mt-2 truncate text-[12px] text-platform-faint">
                {stat.hint}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

export function splitCurrency(value: string | number): React.ReactNode {
  if (typeof value !== "string") return value;
  const match = value.match(/^([A-Z]{2,3})\s+(.*)$/);
  if (!match) return value;
  const [, currency, figure] = match;
  return (
    <>
      <span className="text-[12px] font-medium uppercase tracking-[0.08em] text-platform-faint">
        {currency}
      </span>
      <span>{figure}</span>
    </>
  );
}

export function Stat({
  label,
  value,
  hint,
  tone = "neutral",
  delta,
}: {
  label: string;
  value: string | number;
  hint?: string;
  tone?: "neutral" | "good" | "bad" | "warn";
  delta?: {
    value: string;
    direction: "up" | "down" | "flat";
    goodWhen?: "up" | "down";
  };
}) {
  const toneClass = {
    neutral: "text-platform-ink",
    good: "text-platform-ok",
    bad: "text-platform-danger",
    warn: "text-platform-warn",
  }[tone];

  return (
    <div className="min-w-0 rounded-2xl border border-platform-line bg-platform-panel px-4 py-3 shadow-console">
      <div className="truncate text-[12.5px] font-medium text-platform-muted">
        {label}
      </div>
      <div className="mt-1.5 flex items-baseline gap-2">
        <span
          className={`metric-number text-[22px] font-semibold leading-none tracking-[-0.02em] tabular-nums sm:text-[26px] ${toneClass}`}
        >
          {value}
        </span>
        {delta ? <DeltaPill {...delta} /> : null}
      </div>
      {hint ? (
        <div className="mt-1.5 truncate text-[12px] text-platform-faint">
          {hint}
        </div>
      ) : null}
    </div>
  );
}

export function DeltaPill({
  value,
  direction,
  goodWhen = "up",
}: {
  value: string;
  direction: "up" | "down" | "flat";
  goodWhen?: "up" | "down";
}) {
  const arrow = { up: "↑", down: "↓", flat: "→" }[direction];
  const isGood = direction === "flat" ? null : direction === goodWhen;

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11.5px] font-medium ${
        isGood === null
          ? "border-platform-line bg-platform-elevated text-platform-muted"
          : isGood
            ? "border-platform-ok/35 bg-platform-ok/10 text-platform-ok"
            : "border-platform-danger/35 bg-platform-danger/10 text-platform-danger"
      }`}
    >
      <span aria-hidden>{arrow}</span>
      {value}
    </span>
  );
}

export function Kpi({
  label,
  value,
  hint,
  tone = "neutral",
  delta,
  trend,
}: {
  label: string;
  value: string | number;
  hint?: string;
  tone?: "neutral" | "good" | "bad" | "warn";
  delta?: {
    value: string;
    direction: "up" | "down" | "flat";
    goodWhen?: "up" | "down";
  };
  trend?: number[];
}) {
  const toneClass = {
    neutral: "text-platform-ink",
    good: "text-platform-ok",
    bad: "text-platform-danger",
    warn: "text-platform-warn",
  }[tone];

  return (
    <div className="relative min-w-0 rounded-2xl border border-platform-line bg-platform-panel px-4 py-3.5 shadow-console">
      <div className="truncate text-[12.5px] font-medium text-platform-muted">
        {label}
      </div>
      <div className="mt-1.5 flex items-end justify-between gap-3">
        <div className="flex min-w-0 items-baseline gap-2">
          <span
            className={`metric-number font-semibold leading-none tracking-[-0.02em] tabular-nums ${
              typeof value === "string" && value.length > 11
                ? "text-[22px] sm:text-[1.375rem]"
                : "text-[22px] sm:text-[26px]"
            } ${toneClass}`}
          >
            {value}
          </span>
          {delta ? <DeltaPill {...delta} /> : null}
        </div>
        {trend && trend.length > 1 ? <Sparkline points={trend} /> : null}
      </div>
      {hint ? (
        <div className="mt-2 text-[12px] text-platform-faint">{hint}</div>
      ) : null}
    </div>
  );
}

export function Sparkline({
  points,
  className = "",
  tone = "emerald",
}: {
  points: number[];
  className?: string;
  tone?: "emerald" | "amber" | "rose" | "zinc";
}) {
  const stroke = {
    emerald: "#1B5FE0",
    amber: "#9A520C",
    rose: "#B93A34",
    zinc: "#5C6F88",
  }[tone];

  const gradientId = useId().replace(/:/g, "");
  if (points.length < 2) return null;

  const width = 88;
  const height = 28;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;

  const coordinates = points.map((point, index) => ({
    x: (index / (points.length - 1)) * width,
    y: height - ((point - min) / span) * (height - 4) - 2,
  }));
  const path = smoothPath(coordinates);
  const area = `${path} L${width} ${height} L0 ${height} Z`;
  const last = coordinates[coordinates.length - 1]!;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      className={`overflow-visible ${className}`}
      aria-hidden
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.2" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${gradientId})`} />
      <path
        d={path}
        fill="none"
        stroke={stroke}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
      <circle cx={last.x} cy={last.y} r="2.2" fill={stroke} />
    </svg>
  );
}

const GOOD_BADGE = new Set([
  "active",
  "success",
  "paid",
  "resolved",
  "applied",
  "working",
  "trial",
  "online",
  "pppoe",
  "admin",
  "technician",
]);
const WARN_BADGE = new Set([
  "pending",
  "reminder",
  "escalate",
  "grace",
  "open",
  "in_progress",
  "hotspot",
  "degraded",
  "accountant",
]);
const BAD_BADGE = new Set([
  "suspended",
  "failed",
  "expired",
  "terminated",
  "overdue",
  "reversed",
  "suspend",
  "offline",
]);

function badgeTone(value: string): StatusTone {
  if (GOOD_BADGE.has(value)) return "ok";
  if (WARN_BADGE.has(value)) return "warn";
  if (BAD_BADGE.has(value)) return "danger";
  if (value === "info") return "info";
  return "neutral";
}

export function Badge({
  value,
  children,
}: {
  value: string;
  children?: React.ReactNode;
}) {
  return (
    <StatusPill tone={badgeTone(value)}>
      {children ?? value.replace(/_/g, " ")}
    </StatusPill>
  );
}

export type HideBelow = "sm" | "md" | "lg" | "xl";

const HIDE_BELOW: Record<HideBelow, string> = {
  sm: "hidden sm:table-cell",
  md: "hidden md:table-cell",
  lg: "hidden lg:table-cell",
  xl: "hidden xl:table-cell",
};

export function Table({
  headers,
  columns,
  children,
  empty,
}: {
  headers: string[];
  columns?: Array<{
    align?: "left" | "right";
    numeric?: boolean;
    hideBelow?: HideBelow;
  }>;
  children: React.ReactNode;
  empty?: string;
}) {
  const alignOf = (index: number) => columns?.[index]?.align ?? "left";
  const hideOf = (index: number) => {
    const below = columns?.[index]?.hideBelow;
    return below ? HIDE_BELOW[below] : "";
  };

  const rowCount = Children.count(children);
  const rows = Children.map(children, (row) => {
    if (!isValidElement(row)) return row;

    const rowChildren = (row.props as { children?: React.ReactNode }).children;
    if (Children.count(rowChildren) !== headers.length) return row;

    const cells = Children.map(rowChildren, (cell, index) => {
      if (!isValidElement(cell)) return cell;

      const props = cell.props as { className?: string };
      const extra = [
        hideOf(index),
        alignOf(index) === "right" ? "text-right" : "",
      ]
        .filter(Boolean)
        .join(" ");
      if (!extra) return cell;

      return cloneElement(
        cell as React.ReactElement<{ className?: string }>,
        { className: [props.className, extra].filter(Boolean).join(" ") },
      );
    });

    return cloneElement(
      row as React.ReactElement<{ children?: React.ReactNode }>,
      { children: cells },
    );
  });

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left text-[13px]">
        <thead>
          <tr className="border-b border-platform-line">
            {headers.map((h, i) => (
              <th
                key={h}
                scope="col"
                className={`px-3 py-2.5 ${platformText.tableHeader} ${
                  alignOf(i) === "right" ? "text-right" : "text-left"
                } ${hideOf(i)}`}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        {rowCount === 0 && empty ? (
          <tbody>
            <tr>
              <td colSpan={headers.length}>
                <EmptyState message={empty} />
              </td>
            </tr>
          </tbody>
        ) : (
          <tbody className="divide-y divide-platform-line/70">{rows}</tbody>
        )}
      </table>
    </div>
  );
}

export function EmptyState({
  message,
  action,
}: {
  message: string;
  action?: React.ReactNode;
}) {
  return <PlatformEmptyState message={message} action={action} />;
}

export function Button({
  children,
  variant = "primary",
  className = "",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "danger" | "ghost";
}) {
  const variants = {
    primary: shellTokens.buttonPrimary,
    secondary: shellTokens.buttonSecondary,
    danger:
      "inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-platform-danger/35 bg-platform-panel px-3.5 text-[13px] font-medium text-platform-danger transition-colors hover:border-platform-danger/60 hover:bg-platform-danger/10",
    ghost:
      "inline-flex h-9 items-center justify-center gap-1.5 rounded-xl px-3.5 text-[13px] font-medium text-platform-muted transition-colors hover:bg-platform-elevated hover:text-platform-ink",
  };
  return (
    <button
      className={`disabled:cursor-not-allowed disabled:opacity-50 ${platformFocusRing} ${variants[variant]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

export function Input({
  label,
  name,
  type = "text",
  defaultValue,
  value,
  onChange,
  placeholder,
  required,
  hint,
  list,
  className = "",
}: {
  label: string;
  name: string;
  type?: string;
  defaultValue?: string | number;
  value?: string;
  onChange?: (event: React.ChangeEvent<HTMLInputElement>) => void;
  placeholder?: string;
  required?: boolean;
  hint?: string;
  list?: string;
  className?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[13px] font-medium text-platform-ink">
        {label}
      </span>
      <input
        name={name}
        type={type}
        defaultValue={value === undefined ? defaultValue : undefined}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        required={required}
        list={list}
        className={`${FIELD} ${className}`}
      />
      {hint ? (
        <span className="mt-1.5 block text-[12px] text-platform-muted">
          {hint}
        </span>
      ) : null}
    </label>
  );
}

export function Select({
  label,
  name,
  options,
  defaultValue,
  value,
  onChange,
  required,
  hint,
  className = "",
}: {
  label: string;
  name: string;
  options: Array<{ value: string; label: string }>;
  defaultValue?: string;
  value?: string;
  onChange?: (event: React.ChangeEvent<HTMLSelectElement>) => void;
  required?: boolean;
  hint?: string;
  className?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[13px] font-medium text-platform-ink">
        {label}
      </span>
      <select
        name={name}
        defaultValue={value === undefined ? defaultValue : undefined}
        value={value}
        onChange={onChange}
        required={required}
        className={`${FIELD} ${className}`}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {hint ? (
        <span className="mt-1.5 block text-[12px] text-platform-muted">
          {hint}
        </span>
      ) : null}
    </label>
  );
}

export function Textarea({
  label,
  name,
  defaultValue,
  value,
  onChange,
  rows = 4,
  placeholder,
  hint,
  className = "",
}: {
  label: string;
  name: string;
  defaultValue?: string;
  value?: string;
  onChange?: (event: React.ChangeEvent<HTMLTextAreaElement>) => void;
  rows?: number;
  placeholder?: string;
  hint?: string;
  className?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[13px] font-medium text-platform-ink">
        {label}
      </span>
      <textarea
        name={name}
        rows={rows}
        defaultValue={value === undefined ? defaultValue : undefined}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        className={`${FIELD} resize-y leading-relaxed ${className}`}
      />
      {hint ? (
        <span className="mt-1.5 block text-[12px] text-platform-muted">
          {hint}
        </span>
      ) : null}
    </label>
  );
}

export function PageHeader({
  title,
  description,
  action,
  eyebrow,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  eyebrow?: React.ReactNode;
}) {
  return (
    <PlatformPageHeader
      className="mb-5"
      title={title}
      description={description}
      actions={action}
      eyebrow={eyebrow}
    />
  );
}
