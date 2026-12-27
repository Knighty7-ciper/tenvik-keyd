"use client";

/**
 * The console navigation on a phone — Platform V2.
 *
 * THE DRAWER
 *
 * It opens over the content, lists the six operator groups, and closes when
 * a destination is chosen.
 *
 * IT IS RENDERED IN A PORTAL
 *
 * The drawer is a fixed overlay: `position: fixed; inset: 0`. It is rendered
 * from inside the console header, which may gain a filter or transform; any
 * of those make the header the containing block for fixed descendants. The
 * portal moves the drawer to the end of the document so no ancestor can trap
 * it.
 */

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { createPortal } from "react-dom";
import { NavIcon } from "@/components/console/nav-icon";
import {
  findActiveNavGroup,
  isNavPathActive,
} from "@/lib/platform/navigation";
import {
  platformFocusRing,
  shellTokens,
} from "@/lib/platform/tokens";

export interface MobileNavGroup {
  group: string;
  items: Array<{ path: string; label: string }>;
}

export function MobileNav({
  groups,
  unreadMessages = 0,
}: {
  groups: MobileNavGroup[];
  unreadMessages?: number;
}) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const pathname = usePathname();
  const activeGroup =
    findActiveNavGroup(groups, pathname)?.group ?? groups[0]?.group ?? "Overview";
  const [openGroups, setOpenGroups] = useState<string[]>([activeGroup]);

  useEffect(() => {
    setOpenGroups((current) =>
      current.includes(activeGroup) ? current : [...current, activeGroup],
    );
  }, [activeGroup]);

  // The portal can only be opened from the browser.
  useEffect(() => {
    setMounted(true);
  }, []);

  // A destination was chosen: get out of the way.
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  // The page behind the drawer must not scroll while the drawer is open.
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  // Escape closes it, because a drawer that can only be closed by
  // pressing its own button is a drawer somebody gets stuck in.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const drawer = open ? (
    <div className="fixed inset-0 z-50 lg:hidden">
      <button
        type="button"
        aria-label="Close navigation"
        onClick={() => setOpen(false)}
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
      />
      <aside
        aria-label="Console navigation"
        className="absolute inset-y-0 left-0 flex w-[264px] max-w-[88vw] flex-col border-r border-platform-line bg-platform-panel text-platform-ink shadow-2xl shadow-black/40"
      >
        <div className="flex items-center justify-between border-b border-platform-line px-4 py-3">
          <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-platform-faint">
            Navigation
          </span>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close navigation"
            className={`${shellTokens.iconButton} ${platformFocusRing}`}
          >
            <svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden>
              <path
                d="M5 5l10 10M15 5L5 15"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>

        <nav
          aria-label="Console navigation"
          className="scrollbar-none min-h-0 flex-1 space-y-3 overflow-y-auto px-2.5 py-3"
        >
          {groups.map((group) => {
            const expanded = openGroups.includes(group.group);
            const groupActive = group.items.some((item) =>
              isNavPathActive(pathname, item.path),
            );
            return (
              <section key={group.group}>
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() =>
                    setOpenGroups((current) =>
                      expanded
                        ? current.filter((name) => name !== group.group)
                        : [...current, group.group],
                    )
                  }
                  className={`${shellTokens.navGroupButton} ${platformFocusRing} ${
                    groupActive
                      ? "text-platform-ink"
                      : "text-platform-faint hover:bg-platform-elevated hover:text-platform-muted"
                  }`}
                >
                  <span>{group.group}</span>
                  <svg
                    aria-hidden
                    viewBox="0 0 20 20"
                    className={`h-3.5 w-3.5 transition-transform ${expanded ? "rotate-180" : ""}`}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="m5 7.5 5 5 5-5" />
                  </svg>
                </button>
                {expanded ? (
                  <div className="mt-0.5 space-y-0.5">
                    {group.items.map((item) => {
                      const active = isNavPathActive(pathname, item.path);
                      return (
                        <Link
                          key={item.path}
                          href={item.path}
                          aria-current={active ? "page" : undefined}
                          onClick={() => setOpen(false)}
                          className={`${shellTokens.navItem} ${platformFocusRing} ${
                            active
                              ? "bg-platform-accent/10 font-semibold text-platform-ink"
                              : "text-platform-muted hover:bg-platform-elevated hover:text-platform-ink"
                          }`}
                        >
                          {active ? (
                            <span
                              aria-hidden
                              className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-platform-accent"
                            />
                          ) : null}
                          <span className="flex min-w-0 items-center gap-2.5">
                            <NavIcon
                              path={item.path}
                              className={`h-4 w-4 shrink-0 ${
                                active ? "text-platform-accent" : "opacity-75"
                              }`}
                            />
                            <span className="truncate">{item.label}</span>
                          </span>
                          {item.path === "/dashboard/messages" && unreadMessages > 0 ? (
                            <span className="rounded-full bg-platform-accent px-1.5 py-0.5 text-[10px] font-semibold leading-none text-platform-accent-contrast">
                              {unreadMessages}
                            </span>
                          ) : null}
                        </Link>
                      );
                    })}
                  </div>
                ) : null}
              </section>
            );
          })}
        </nav>
      </aside>
    </div>
  ) : null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open navigation"
        aria-expanded={open}
        className={`${shellTokens.iconButton} h-9 w-9 border border-platform-line bg-platform-panel ${platformFocusRing}`}
      >
        <svg viewBox="0 0 20 20" width="18" height="18" fill="none" aria-hidden>
          <path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </button>

      {mounted && drawer ? createPortal(drawer, document.body) : null}
    </>
  );
}
