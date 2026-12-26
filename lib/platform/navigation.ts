/**
 * Navigation matching helpers shared by the desktop sidebar and mobile drawer.
 *
 * `/dashboard` is the overview index, so it matches only itself; every other
 * entry also stays active on its child routes (for example a subscriber
 * detail page keeps the Subscribers item lit).
 */

export function isNavPathActive(pathname: string, path: string): boolean {
  if (path === "/dashboard") return pathname === "/dashboard";
  return pathname === path || pathname.startsWith(`${path}/`);
}

export function findActiveNavGroup<
  T extends { group: string; items: Array<{ path: string }> },
>(groups: T[], pathname: string): T | undefined {
  return groups.find((group) =>
    group.items.some((item) => isNavPathActive(pathname, item.path)),
  );
}
