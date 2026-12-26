/**
 * Platform V2 design tokens.
 *
 * The CSS variables in `app/globals.css` hold the values; this module holds
 * the TypeScript vocabulary the shared primitives and shell use. Keeping the
 * class strings here means a status colour or surface treatment is decided
 * once, not repeated in every page.
 */

/** Layout constants shared by the shell, drawer and sticky page elements. */
export const platformLayout = {
  topbarHeight: "3rem",
  sidebarWidth: "15.5rem",
  contentMaxWidth: "1680px",
  contentGutter: "px-4 sm:px-6 lg:px-8",
} as const;

export type StatusTone = "neutral" | "info" | "ok" | "warn" | "danger";

/**
 * Status colours carry state on a pill: border, tinted fill, text and a dot.
 * The dot keeps status legible when colour alone is not enough.
 */
export const statusToneStyles: Record<
  StatusTone,
  { pill: string; dot: string }
> = {
  neutral: {
    pill: "border-platform-line bg-platform-panel text-platform-muted",
    dot: "bg-platform-faint",
  },
  info: {
    pill: "border-platform-accent/35 bg-platform-accent/10 text-platform-accent",
    dot: "bg-platform-accent",
  },
  ok: {
    pill: "border-platform-ok/35 bg-platform-ok/10 text-platform-ok",
    dot: "bg-platform-ok",
  },
  warn: {
    pill: "border-platform-warn/35 bg-platform-warn/10 text-platform-warn",
    dot: "bg-platform-warn",
  },
  danger: {
    pill: "border-platform-danger/35 bg-platform-danger/10 text-platform-danger",
    dot: "bg-platform-danger",
  },
};

/** Typography steps used by the Platform V2 primitives. */
export const platformText = {
  eyebrow:
    "text-[11px] font-semibold uppercase tracking-[0.14em] text-platform-faint",
  pageTitle:
    "text-[24px] font-semibold leading-tight tracking-[-0.02em] text-platform-ink sm:text-[28px]",
  sectionTitle:
    "text-[15px] font-semibold leading-tight tracking-[-0.01em] text-platform-ink",
  body: "text-[13px] leading-relaxed text-platform-muted",
  meta: "text-[12px] text-platform-faint",
  tableHeader:
    "text-[11px] font-semibold uppercase tracking-[0.1em] text-platform-faint",
} as const;

/** Shared focus treatment for interactive controls. */
export const platformFocusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-platform-focus/70 focus-visible:ring-offset-2 focus-visible:ring-offset-platform-surface";

/** Shell framing classes, kept together so the chrome stays consistent. */
export const shellTokens = {
  root: "min-h-screen bg-platform-surface text-platform-ink",
  skipLink:
    "sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[80] focus:rounded-md focus:bg-platform-accent focus:px-3 focus:py-2 focus:text-[13px] focus:font-medium focus:text-platform-accent-contrast",
  topbar:
    "sticky top-0 z-40 flex h-12 w-full items-center gap-2 border-b border-platform-line bg-platform-panel px-3 sm:gap-3 sm:px-5 lg:px-6",
  sidebar:
    "sticky top-12 z-30 hidden h-[calc(100vh-48px)] w-[248px] shrink-0 flex-col border-r border-platform-line bg-platform-panel/60 lg:flex",
  main: "relative min-h-[calc(100vh-48px)] overflow-x-clip px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] pt-4 sm:px-6 lg:px-8 lg:pt-6",
  navGroupButton:
    "flex min-h-9 w-full items-center justify-between gap-2 rounded-md px-2.5 text-left text-[11px] font-semibold uppercase tracking-[0.12em] transition-colors",
  navItem:
    "relative flex min-h-9 items-center justify-between gap-2 rounded-md px-2.5 text-[13.5px] leading-5 transition-colors",
  iconButton:
    "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-platform-muted transition-colors hover:bg-platform-elevated hover:text-platform-ink",
} as const;
