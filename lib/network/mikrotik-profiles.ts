/**
 * The operator's plans, as MikroTik profiles.
 *
 * WHY A PROFILE AND NOT A PER-USER SETTING
 *
 * A plan is a thing many subscribers share. If the speed lived on the
 * subscriber's own account, then changing a price would mean rewriting
 * every account on the router — and until every one of them had been
 * rewritten, the network would be running two different speeds for the
 * same package. A profile is one row that everybody on the plan points
 * at, so a price change is one edit.
 *
 * MikroTik has two of them, because it has two kinds of customer:
 *
 *   /ppp/profile              the fixed-line side. The rate and the idle
 *                              timeout live here.
 *   /ip/hotspot/user/profile  the hotspot side. The rate and the session
 *                              timeout live here.
 *
 * The platform writes the profile types the package supports, plus any
 * access method still used by existing subscribers. Withdrawing a method
 * from new sales must not remove the profile an active subscriber needs.
 *
 * THE RATE STRING
 *
 * MikroTik writes a rate as "upload/download", from the client's point of
 * view, in kilobits per second — with a megabit suffix when the number
 * is a whole number of megabits. Inverting it is the classic "the
 * speeds are backwards" fault, so the conversion lives in one place
 * (toMikrotikRateLimit) and is used everywhere.
 */

/**
 * The profile name for a plan.
 *
 * The plan's RADIUS group, when it has one, because that is the name
 * the operator already gave the plan and the name the subscriber's
 * account will point at. A plan with no group gets a name derived from
 * its slug, so it still lands somewhere sensible on the router.
 */
export function profileNameFor(plan: {
  radiusGroup?: string | null;
  slug?: string | null;
}): string {
  const group = (plan.radiusGroup ?? "").trim();
  if (group.length > 0) return group;

  const slug = (plan.slug ?? "").trim();
  return slug.length > 0 ? slug : "plan";
}
