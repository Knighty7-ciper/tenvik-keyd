/**
 * ONE PATTERN FOR A DASHBOARD PAGE.
 *
 * A page reads its sources together. If every source answers, the page
 * draws. If any source fails, the page draws its header and one small
 * warning, and nothing else — so no panel is ever built from a value that
 * did not arrive, and there are no stand-in values to mistake for real
 * data. The reason is logged, and the rest of the app is unaffected.
 */

export type Loaded<T> = { ok: true; value: T } | { ok: false };

export async function loadTogether<
  T extends readonly Promise<unknown>[],
>(
  sources: T,
): Promise<Loaded<{ [K in keyof T]: Awaited<T[K]> }>> {
  const results = await Promise.allSettled(sources);

  const failed = results.find(
    (result): result is PromiseRejectedResult => result.status === "rejected",
  );

  if (failed) {
    console.error("A dashboard source failed to load:", failed.reason);
    return { ok: false };
  }

  return {
    ok: true,
    value: results.map(
      (result) => (result as PromiseFulfilledResult<unknown>).value,
    ) as unknown as { [K in keyof T]: Awaited<T[K]> },
  };
}
