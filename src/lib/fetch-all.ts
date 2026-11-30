// Bounded-concurrency fan-out for repository fetches.
//
// The dashboard used to fire one `git fetch` per registered repository at
// once. With a slow or unreachable remote every fetch sits on the server's
// network timeout, the browser's per-host connection pool fills up, and an
// ordinary repository load queues behind them — the UI then shows
// "Loading repository…" for minutes. Keeping a small concurrency window leaves
// connections free for interactive reads.
export const FETCH_ALL_CONCURRENCY = 3;
/** Background sweeps give up quickly so a dead remote cannot wedge the UI. */
export const BACKGROUND_FETCH_TIMEOUT_MS = 20_000;
/** A user-triggered sweep may legitimately take longer per repository. */
export const MANUAL_FETCH_TIMEOUT_MS = 60_000;

/** Run `worker` over `items` with at most `limit` promises in flight. */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
  const size = Math.max(1, Math.floor(limit));
  const results: PromiseSettledResult<R>[] = new Array(items.length);
  let next = 0;

  async function run(): Promise<void> {
    while (next < items.length) {
      const index = next;
      next += 1;
      try {
        results[index] = { status: 'fulfilled', value: await worker(items[index], index) };
      } catch (reason) {
        results[index] = { status: 'rejected', reason };
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(size, items.length) }, () => run()));
  return results;
}
