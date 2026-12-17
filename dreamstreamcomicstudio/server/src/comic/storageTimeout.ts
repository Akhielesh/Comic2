// The time limit on a storage call: the asset store (assets.ts) and the read of the Studio Originals' protected keys
// (originals/protectedKeys.ts) share it, so a call that never answers fails the same way in both.

/** How long one storage operation may take. */
export const STORAGE_OP_TIMEOUT_MS = 30_000;

/** `work`, or a rejection marked `{ timeout: true }` once `ms` has passed. */
export const withTimeout = async <T>(work: PromiseLike<T>, ms: number, label: string): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve(work),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(Object.assign(new Error(`${label} timed out after ${ms}ms`), { timeout: true })), ms);
      })
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
};
