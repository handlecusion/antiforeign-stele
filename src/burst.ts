export interface BurstOptions {
  /** The next request after this many in a window signals a burst. */
  limit: number;
  windowMs: number;
  /** Maximum number of distinct keys in a window. Defaults to 1,024. */
  maxKeys?: number;
}

export function createBurstCounter({ limit, windowMs, maxKeys = 1024 }: BurstOptions) {
  for (const [name, value] of Object.entries({ limit, windowMs, maxKeys })) {
    if (!Number.isSafeInteger(value) || value <= 0) {
      throw new RangeError("burst." + name + " must be a positive safe integer");
    }
  }

  const counts = new Map<string, number>();
  let windowId = -1;
  const skippedBy = { missing: 0, invalid: 0, capacity: 0 };

  // All keys share a fixed window. No per-key timers or searches for stale entries.
  function rotate() {
    const now = Date.now();
    const current = Math.floor(now / windowMs);
    if (current !== windowId) {
      counts.clear();
      windowId = current;
    }
    return now;
  }

  /** Seconds until reset for exceeded keys. Zero means no limit was exceeded. */
  function hit(key: string | undefined): number {
    const now = rotate();
    if (typeof key !== "string" || key.length === 0 || key.length > 128) {
      if (key === undefined) skippedBy.missing++;
      else skippedBy.invalid++;
      return 0;
    }
    const count = counts.get(key) ?? 0;
    // Preserve existing counts under churn, never group strangers into one bucket.
    if (count === 0 && counts.size >= maxKeys) {
      skippedBy.capacity++;
      return 0;
    }
    if (count >= limit) return Math.ceil((windowMs - now % windowMs) / 1000);
    counts.set(key, count + 1);
    return 0;
  }

  function stats() {
    rotate();
    return {
      trackedKeys: counts.size,
      skipped: skippedBy.missing + skippedBy.invalid + skippedBy.capacity,
      skippedBy: { ...skippedBy },
    };
  }

  return { hit, stats };
}
