/**
 * Runs `worker` over `items` with at most `limit` in flight at once.
 *
 * `cursor++` needs no lock: the read-and-increment never yields, so two lanes
 * can never claim the same index.
 */
export async function runWithConcurrency<T>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<void>,
): Promise<void> {
  let cursor = 0;
  const lanes = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      await worker(items[index], index);
    }
  });
  await Promise.all(lanes);
}
