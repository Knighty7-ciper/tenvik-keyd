/**
 * Platform V2 design tokens.
 *
 * The CSS variables in `app/globals.css` hold the colour values; this module
 * holds the TypeScript vocabulary the shared primitives and shell use.
 * The look is an internet-service workspace: light, clear and friendly in
 * the day, deep navy at night, with blue for actions and plain status words.
 */

/** Layout constants shared by the shell, drawer and sticky page elements. */
export const platformLayout = {
  topbarHeight: "3.75rem",
  sidebarWidth: "16rem",
  contentMaxWidth: "1480px",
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
    pill: "border-platform-line bg-platform-elevated text-platform-muted",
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
  eyebrow: "text-[12px] font-medium text-platform-faint",
  pageTitle:
    "text-[24px] font-semibold leading-tight tracking-[-0.02em] text-platform-ink sm:text-[28px]",
  sectionTitle:
    "text-[16px] font-semibold leading-snug tracking-[-0.01em] text-platform-ink",
  body: "text-[13.5px] leading-relaxed text-platform-muted",
  meta: "text-[12px] text-platform-faint",
  tableHeader: "text-[12px] font-medium text-platform-faint",
} as const;

/** Shared focus treatment for interactive controls. */
export const platformFocusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-platform-focus/70 focus-visible:ring-offset-2 focus-visible:ring-offset-platform-surface";

/** Shell framing classes, kept together so the chrome stays consistent. */
export const shellTokens = {
  root: "min-h-screen bg-platform-surface text-platform-ink",
  skipLink:
    "sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[80] focus:rounded-xl focus:bg-platform-accent focus:px-3 focus:py-2 focus:text-[13px] focus:font-semibold focus:text-platform-accent-contrast",
  topbar:
    "sticky top-0 z-40 flex h-[60px] w-full items-center gap-2 border-b border-platform-line bg-platform-panel px-3 sm:gap-3 sm:px-5 lg:px-6",
  sidebar:
    "sticky top-[60px] z-30 hidden h-[calc(100vh-60px)] w-[256px] shrink-0 flex-col border-r border-platform-line bg-platform-panel lg:flex",
  main: "relative min-h-[calc(100vh-60px)] overflow-x-clip px-4 pb-[calc(2rem+env(safe-area-inset-bottom,0px))] pt-6 sm:px-6 lg:px-8",
  brandMark:
    "grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-platform-accent text-platform-accent-contrast",
  navGroupLabel:
    "px-3 pb-1.5 pt-4 text-[12px] font-semibold text-platform-faint",
  navItem:
    "relative flex min-h-10 items-center justify-between gap-2 rounded-xl px-3 text-[13.5px] leading-5 transition-colors",
  iconButton:
    "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-platform-line bg-platform-panel text-platform-muted transition-colors hover:border-platform-rule hover:text-platform-ink",
  buttonPrimary:
    "inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-platform-accent px-3.5 text-[13px] font-semibold text-platform-accent-contrast transition-colors hover:bg-platform-accent-strong",
  buttonSecondary:
    "inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-platform-line bg-platform-panel px-3.5 text-[13px] font-medium text-platform-ink transition-colors hover:border-platform-accent/50 hover:bg-platform-accent/[0.04]",
} as const;
