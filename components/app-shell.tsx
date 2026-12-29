"use client";

/**
 * Tenvik operator workspace shell.
 *
 * A light, clear service-desk layout: the operator's own brand and the
 * workspace switcher in the top bar, one search box, a quick "Add
 * subscriber" button, and a flat sidebar with every permitted task visible.
 * Groups are always open, because staff should not have to hunt inside
 * collapsible sections.
 */

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { can, matchRoute, navFor, type StaffRole } from "@/lib/routes";
import { WorkspaceSwitcher } from "@/components/workspace-switcher";
import { MobileNav } from "@/components/console/mobile-nav";
import { NavIcon } from "@/components/console/nav-icon";
import { ThemeToggle } from "@/components/theme-toggle";
import { WorkspaceSearch } from "@/components/console/workspace-search";
import { isNavPathActive } from "@/lib/platform/navigation";
import { platformFocusRing, shellTokens } from "@/lib/platform/tokens";
import { brandInitial, type ConsoleBrand } from "@/lib/branding";

export interface TrialBannerInfo {
  planName: string | null;
  daysLeft: number;
  endsAt: string;
  billingHref: string;
}

function BrandMark({
  name,
  logoUrl,
}: {
  name: string;
  logoUrl: string | null;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [logoUrl]);

  if (logoUrl && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={logoUrl}
        alt=""
        className="h-full w-full rounded-xl object-cover"
        onError={() => setFailed(true)}
      />
    );
  }

  return (
    <span aria-hidden className="text-[15px] font-bold leading-none">
      {brandInitial(name)}
    </span>
  );
}

export function AppShell({
  children,
  role,
  tenantName,
  fullName,
  brand,
  unreadMessages = 0,
  trial = null,
}: {
  children: React.ReactNode;
  role: StaffRole;
  tenantName: string;
  fullName: string;
  brand: ConsoleBrand;
  unreadMessages?: number;
  trial?: TrialBannerInfo | null;
}) {
  const groups = navFor(role);
  const [profileOpen, setProfileOpen] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const nameParts = fullName.trim().split(/\s+/).filter(Boolean);
  const initials = (nameParts.length > 1
    ? `${nameParts[0]?.[0] ?? ""}${nameParts[nameParts.length - 1]?.[0] ?? ""}`
    : (nameParts[0] ?? "T").slice(0, 2)
  ).toUpperCase();
  const pathname = usePathname();
  const canAddSubscriber = can(role, "manageSubscribers");
  const roleCanOpen = (path: string) => {
    const route = matchRoute(path);
    return !route?.roles || route.roles.includes(role);
  };

  useEffect(() => {
    if (!profileOpen) return;
    const closeOutside = (event: PointerEvent) => {
      if (!profileMenuRef.current?.contains(event.target as Node)) setProfileOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setProfileOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [profileOpen]);

  useEffect(() => {
    setProfileOpen(false);
  }, [pathname]);

  // Use the operator's own name and logo in the browser tab of the console.
  useEffect(() => {
    const title = brand.name;
    const logo = brand.logoUrl;
    const icons: Array<[string, string]> = logo
      ? [
          ['link[rel~="icon"]', logo],
          ['link[rel="apple-touch-icon"]', logo],
        ]
      : [
          ['link[rel~="icon"]', "/favicon.ico"],
          ['link[rel="apple-touch-icon"]', "/apple-touch-icon.png"],
        ];
    const enforceBrand = () => {
      if (document.title !== title) document.title = title;
      for (const [selector, href] of icons) {
        document.head.querySelectorAll<HTMLLinkElement>(selector).forEach((link) => {
          if (link.getAttribute("href") !== href) link.setAttribute("href", href);
        });
      }
    };
    enforceBrand();
    const observer = new MutationObserver(enforceBrand);
    observer.observe(document.head, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["href", "rel"],
    });
    return () => observer.disconnect();
  }, [brand.name, brand.logoUrl]);

  return (
    <div className={shellTokens.root} data-platform-shell="v2">
      <a href="#console-main" className={shellTokens.skipLink}>
        Skip to content
      </a>

      {trial ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-platform-accent/20 bg-platform-accent/[0.07] px-4 py-1.5 text-[12px] text-platform-accent sm:px-6"
        >
          <span>
            {trial.planName ? `${trial.planName} premium trial` : "Premium trial"}
            {" · "}
            {trial.daysLeft > 0
              ? `${trial.daysLeft} ${trial.daysLeft === 1 ? "day" : "days"} left`
              : "ends today"}
            {" · ends "}
            {new Date(trial.endsAt).toLocaleDateString("en-GB", {
              day: "numeric",
              month: "short",
              year: "numeric",
              timeZone: "UTC",
            })}
          </span>
          <Link
            href={trial.billingHref}
            className={`rounded-lg border border-platform-accent/35 px-2.5 py-0.5 text-[12px] font-medium text-platform-accent transition hover:bg-platform-accent/10 ${platformFocusRing}`}
          >
            Plan &amp; billing
          </Link>
        </div>
      ) : null}

      <header className={shellTokens.topbar}>
        <div className="flex min-w-0 shrink-0 items-center gap-1.5 sm:gap-2.5 md:gap-3">
          <div className="flex lg:hidden">
            <MobileNav
              groups={groups.map((group) => ({ group: group.group, items: group.items }))}
              brand={brand}
              unreadMessages={unreadMessages}
            />
          </div>
          <Link
            href="/dashboard"
            className={`flex min-w-0 shrink items-center gap-2 rounded-xl px-1 py-1 ${platformFocusRing}`}
            aria-label={`${brand.name} home`}
          >
            <span className={`${shellTokens.brandMark} overflow-hidden p-1.5`}>
              <BrandMark name={brand.name} logoUrl={brand.logoUrl} />
            </span>
            <span className="hidden max-w-[12rem] truncate text-[17px] font-bold tracking-[-0.03em] text-platform-ink lg:inline">
              {brand.name}
            </span>
          </Link>
          <span aria-hidden className="hidden h-6 w-px bg-platform-line md:block" />
          <div className="w-[108px] min-w-0 shrink sm:w-[150px] md:w-[180px] lg:w-[220px]">
            <WorkspaceSwitcher
              currentName={tenantName}
              variant="navbar"
              showSites={roleCanOpen("/dashboard/sites")}
              showIntegrations={roleCanOpen("/dashboard/integrations")}
              showInvoices={roleCanOpen("/dashboard/billing")}
            />
          </div>
        </div>

        <div className="flex min-w-0 flex-1 justify-center px-1 sm:px-4">
          <WorkspaceSearch />
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {canAddSubscriber ? (
            <Link
              href="/dashboard/subscribers/new"
              className={`${shellTokens.buttonPrimary} hidden lg:inline-flex ${platformFocusRing}`}
            >
              <svg
                aria-hidden
                viewBox="0 0 20 20"
                className="h-4 w-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
              >
                <path d="M10 4.5v11M4.5 10h11" />
              </svg>
              Add subscriber
            </Link>
          ) : null}
          <ThemeToggle />
          <div ref={profileMenuRef} className="relative">
            <button
              type="button"
              aria-label={"Open profile menu for " + fullName}
              aria-haspopup="menu"
              aria-expanded={profileOpen}
              onClick={() => setProfileOpen((open) => !open)}
              className={`grid h-9 w-9 place-items-center rounded-full border border-platform-line bg-platform-accent/10 text-[12px] font-semibold text-platform-accent transition hover:border-platform-accent/50 ${platformFocusRing}`}
            >
              {initials}
            </button>
            {profileOpen ? (
              <div
                role="menu"
                aria-label="Profile menu"
                className="absolute right-0 top-full z-50 mt-2 w-[232px] overflow-hidden rounded-2xl border border-platform-line bg-platform-panel shadow-console"
              >
                <div className="border-b border-platform-line px-4 py-3">
                  <div className="truncate text-[13px] font-semibold text-platform-ink">
                    {fullName}
                  </div>
                  <div className="mt-0.5 truncate text-[12px] text-platform-faint">
                    {tenantName}
                  </div>
                </div>
                <div className="p-1.5">
                  {roleCanOpen("/dashboard/settings") ? (
                    <Link
                      href="/dashboard/settings"
                      role="menuitem"
                      onClick={() => setProfileOpen(false)}
                      className={`flex items-center rounded-xl px-3 py-2 text-[13px] text-platform-muted transition hover:bg-platform-elevated hover:text-platform-ink ${platformFocusRing}`}
                    >
                      Settings
                    </Link>
                  ) : null}
                  <form action="/api/auth/logout" method="post">
                    <button
                      role="menuitem"
                      type="submit"
                      className={`flex w-full items-center rounded-xl px-3 py-2 text-left text-[13px] text-platform-muted transition hover:bg-platform-danger/10 hover:text-platform-danger ${platformFocusRing}`}
                    >
                      Sign out
                    </button>
                  </form>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </header>

      <div className="min-h-[calc(100vh-60px)] lg:flex">
        <aside className={shellTokens.sidebar}>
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
                        className={`${shellTokens.navItem} ${platformFocusRing} ${
                          active
                            ? "bg-platform-accent/10 font-semibold text-platform-accent"
                            : "font-medium text-platform-muted hover:bg-platform-elevated hover:text-platform-ink"
                        }`}
                      >
                        {active ? (
                          <span
                            aria-hidden
                            className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-platform-accent"
                          />
                        ) : null}
                        <span className="flex min-w-0 items-center gap-2.5 pl-0.5">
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

        <div className="min-w-0 flex-1">
          <main id="console-main" className={shellTokens.main}>
            <div className="mx-auto w-full max-w-[1480px]">{children}</div>
          </main>
        </div>
      </div>
    </div>
  );
}
