import Link from "next/link";
import { DETAIL_TABS } from "@/lib/console/tabs";
import { platformFocusRing } from "@/lib/platform/tokens";

const LABELS: Record<string, string> = {
  overview: "Summary",
  billing: "Bills",
  network: "Connection",
  edit: "Edit",
};

/**
 * The tabs on the subscriber detail page.
 *
 * These are links, not client state, so each tab has an address and
 * survives a reload. The Edit tab is only offered to staff who can change
 * the subscriber.
 */
export function DetailTabs({
  id,
  active,
  canEdit = true,
  canViewBilling = true,
}: {
  id: string;
  active: string;
  canEdit?: boolean;
  canViewBilling?: boolean;
}) {
  const tabs = DETAIL_TABS.filter(
    (tab) =>
      (tab !== "edit" || canEdit) && (tab !== "billing" || canViewBilling),
  );
  return (
    <nav
      aria-label="Subscriber sections"
      className="flex gap-1 overflow-x-auto border-b border-platform-line"
    >
      {tabs.map((tab) => {
        const current = tab === active;
        return (
          <Link
            key={tab}
            href={`/dashboard/subscribers/${id}?tab=${tab}`}
            aria-current={current ? "page" : undefined}
            className={`-mb-px whitespace-nowrap rounded-t-lg border-b-2 px-3.5 pb-2.5 pt-2 text-[13.5px] font-medium transition-colors ${platformFocusRing} ${
              current
                ? "border-platform-accent text-platform-ink"
                : "border-transparent text-platform-muted hover:bg-platform-elevated/60 hover:text-platform-ink"
            }`}
          >
            {LABELS[tab] ?? tab}
          </Link>
        );
      })}
    </nav>
  );
}
