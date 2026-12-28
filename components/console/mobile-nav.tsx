"use client";

/**
 * The console navigation on a phone.
 *
 * Opens as a drawer with every permitted task visible, grouped in the same
 * plain sections as the desktop sidebar. No nested collapsible menus.
 */

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { createPortal } from "react-dom";
import { NavIcon } from "@/components/console/nav-icon";
import { isNavPathActive } from "@/lib/platform/navigation";
import { platformFocusRing, shellTokens } from "@/lib/platform/tokens";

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

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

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
        className="absolute inset-0 bg-black/50 backdrop-blur-sm"
      />
      <aside
        aria-label="Console navigation"
        className="absolute inset-y-0 left-0 flex w-[280px] max-w-[88vw] flex-col border-r border-platform-line bg-platform-panel text-platform-ink shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-platform-line px-4 py-3">
          <span className="flex items-center gap-2 text-[16px] font-bold tracking-[-0.03em]">
            <span className="grid h-8 w-8 place-items-center rounded-xl bg-platform-accent text-platform-accent-contrast">
              <svg
                aria-hidden
                viewBox="0 0 24 24"
                className="h-5 w-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M5 10.5a9.5 9.5 0 0 1 14 0" />
                <path d="M8.2 13.5a5.2 5.2 0 0 1 7.6 0" />
                <circle cx="12" cy="17.2" r="1.1" fill="currentColor" stroke="none" />
              </svg>
            </span>
            Tenvik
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
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>

        <nav
          aria-label="Console navigation"
          className="scrollbar-none min-h-0 flex-1 overflow-y-auto px-3 pb-6"
        >
          {groups.map((group) => (
            <section key={group.group} aria-label={group.group}>
              <p className={shellTokens.navGroupLabel}>{group.group}</p>
              <div className="space-y-0.5">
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
                          ? "bg-platform-accent/10 font-semibold text-platform-accent"
                          : "font-medium text-platform-muted hover:bg-platform-elevated hover:text-platform-ink"
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <NavIcon
                          path={item.path}
                          className={`h-[18px] w-[18px] shrink-0 ${
                            active ? "text-platform-accent" : "text-platform-faint"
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
            </section>
          ))}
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
        className={`${shellTokens.iconButton} ${platformFocusRing}`}
      >
        <svg viewBox="0 0 20 20" width="18" height="18" fill="none" aria-hidden>
          <path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      </button>

      {mounted && drawer ? createPortal(drawer, document.body) : null}
    </>
  );
}
