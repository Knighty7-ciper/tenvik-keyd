/**
 * ONE PATTERN FOR A DASHBOARD PAGE.
 *
 * A page reads its sources through `load`. If every source answers, the
 * page draws. If a source fails, the panel built from it is replaced by a
 * small warning, and every other panel still draws — so no panel is ever
 * built from a value that did not arrive, and there are no stand-in values
 * to mistake for real data. The reason is logged, and the rest of the app
 * is unaffected.
 */

export type Loaded<T> = { ok: true; value: T } | { ok: false };

export async function load<T>(source: Promise<T>): Promise<Loaded<T>> {
  try {
    return { ok: true, value: await source };
  } catch (error) {
    console.error("A dashboard source failed to load:", error);
    return { ok: false };
  }
}

/**
 * Reads several sources together, for a page that draws one panel from
 * all of them.
 */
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
