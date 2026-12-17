// "Played once in this visit" (fn-feel; docs/features/comic-studio-motion.md § Studio feel): the one store for the moments
// that must never repeat on a remount, a tab switch back or a second surface. ImageDevelop keys a picture per surface
// (`page:`, `frame:`, `thumb:`, `tile:` + the stored path) and the studio's moment grammar keys its own (`ready:` + the
// comic and the take), so one bounded set holds both and one reset clears both. Memory only: a reload starts fresh.

/** Keys that already played in this visit, oldest first (a Set keeps insertion order). */
const played = new Set<string>();

/** At most this many keys are kept; past it the oldest goes first, so a long session never grows it. */
export const PLAYED_ONCE_MAX = 600;

/** Whether `key` already played in this visit. */
export const hasPlayed = (key: string): boolean => played.has(key);

/** Marks `key` played. Returns false when it already was (the caller then stays still). */
export const claimPlayed = (key: string): boolean => {
  if (played.has(key)) return false;
  played.add(key);
  if (played.size > PLAYED_ONCE_MAX) {
    const oldest = played.values().next().value;
    if (oldest !== undefined) played.delete(oldest);
  }
  return true;
};

/** Tests and the QA harness only. */
export const __resetPlayedOnce = (): void => played.clear();
