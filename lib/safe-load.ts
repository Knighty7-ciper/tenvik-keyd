/**
 * ONE SOURCE AT A TIME.
 *
 * A dashboard page reads several separate sources. With `Promise.all` a
 * single failing source rejects the whole read, and the operator gets an
 * error screen instead of a page. Each source goes through `safely`
 * instead: a failure is recorded against that one source, the reason is
 * logged, and the rest of the page still loads.
 *
 * The caller decides what a failed source means for the panels built from
 * it — usually a small warning card in place of those panels.
 */

export type Loaded<T> = { ok: true; value: T } | { ok: false };

export async function safely<T>(source: Promise<T>): Promise<Loaded<T>> {
  try {
    return { ok: true, value: await source };
  } catch (error) {
    console.error("A dashboard source failed to load:", error);
    return { ok: false };
  }
}

/**
 * A stand-in for a source that failed.
 *
 * Use it only where the value is never read: the page checks the source
 * first and renders a warning instead of the panels built from it. It
 * exists so the rest of the file keeps its real types.
 */
export function unreadable<T>(standIn: unknown): T {
  return standIn as T;
}
