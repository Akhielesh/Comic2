// Tiny in-process TTL cache. Dependency-free (no Redis required) — coalesces
// repeated expensive reads (dashboards, catalogs, aggregations) within a short
// window to cut latency and downstream cost. Per-process, so it's a best-effort
// speedup, not a correctness mechanism; values must tolerate being slightly stale.

interface Entry<T> {
  value: T;
  setAt: number;
  expiresAt: number;
}

export class TtlCache<T = unknown> {
  private store = new Map<string, Entry<T>>();
  private inflight = new Map<string, Promise<T>>();

  /** `keepMs`: how long a value stays readable through getStale after it expired (0: it is gone at once). */
  constructor(private defaultTtlMs = 30_000, private maxEntries = 500, private keepMs = 0) {}

  get(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    const now = Date.now();
    if (entry.expiresAt < now) {
      if (entry.expiresAt + this.keepMs < now) this.store.delete(key);
      return undefined;
    }
    return entry.value;
  }

  /**
   * The last value, even an expired one, when it is not older than `maxAgeMs`: a stand-in for when the source does not
   * answer now. `at` is when it was read, and whoever shows it says so.
   */
  getStale(key: string, maxAgeMs = Infinity): { value: T; at: number } | undefined {
    const entry = this.store.get(key);
    const now = Date.now();
    if (!entry || entry.expiresAt + this.keepMs < now || now - entry.setAt > maxAgeMs) return undefined;
    return { value: entry.value, at: entry.setAt };
  }

  set(key: string, value: T, ttlMs = this.defaultTtlMs): void {
    // Cheap LRU-ish bound: evict the oldest-inserted key when full.
    this.store.delete(key);
    if (this.store.size >= this.maxEntries) {
      const oldest = this.store.keys().next().value;
      if (oldest !== undefined) this.store.delete(oldest);
    }
    const now = Date.now();
    this.store.set(key, { value, setAt: now, expiresAt: now + ttlMs });
  }

  delete(key: string): void {
    this.store.delete(key);
    this.inflight.delete(key);
  }

  clear(): void {
    this.store.clear();
    this.inflight.clear();
  }

  /**
   * Return a cached value or compute it. Concurrent callers for the same key share
   * a single in-flight computation (request coalescing), so a burst of identical
   * requests triggers the expensive work once. Failures are not cached. `ttlMs` may
   * depend on the value: an answer can say itself how long it stays true.
   */
  async getOrSet(key: string, compute: () => Promise<T>, ttlMs: number | ((value: T) => number) = this.defaultTtlMs): Promise<T> {
    const cached = this.get(key);
    if (cached !== undefined) return cached;

    const pending = this.inflight.get(key);
    if (pending) return pending;

    // A read begun before a credential rotation/deletion may finish afterwards.
    // Only the current read can publish a value or remove its in-flight marker.
    const promise = Promise.resolve().then(compute).then(value => {
      if (this.inflight.get(key) === promise) this.set(key, value, typeof ttlMs === 'function' ? ttlMs(value) : ttlMs);
      return value;
    }).finally(() => {
      if (this.inflight.get(key) === promise) this.inflight.delete(key);
    });
    this.inflight.set(key, promise);
    return promise;
  }
}

/**
 * Wait for a shared read until the caller's own stop. The read itself goes on for whoever else asked for it (and for the
 * cache), so one person's cancel never fails another's answer.
 */
export const orStopped = <T>(work: Promise<T>, signal?: AbortSignal): Promise<T> => {
  if (!signal) return work;
  if (signal.aborted) {
    work.catch(() => undefined);
    return Promise.reject(signal.reason);
  }
  return new Promise<T>((resolve, reject) => {
    const stop = () => reject(signal.reason);
    signal.addEventListener('abort', stop, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
};
