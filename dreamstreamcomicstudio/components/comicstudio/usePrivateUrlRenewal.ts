// usePrivateUrlRenewal: five-minute private art links, renewed while the person is here, never on a clock (fx-sleep).
//
// Private Director art and legacy page art are signed for PRIVATE_URL_TTL_MS (5 minutes). The backend container sleeps
// 15 minutes after the last request, so an open tab must not ask for links on a timer: nothing here arms one. The hook
// looks at the protected links:
//   - when they change (a load, a stream's new URLs, a renewal): it renews those with less than PRIVATE_RENEW_BEFORE_MS
//     left, as a view rendering them would;
//   - when the person is here: the tab turns visible, the window gets focus, the network comes back, or a pointer or
//     key press (at most one look per PRIVATE_INPUT_LOOK_MS). Then it renews, in one call, every link with less than
//     PRIVATE_RENEW_EARLY_MS left, so someone reading or working never sees art blank at the five-minute mark, while a
//     tab nobody touches asks nothing.
// A link is asked for at most once per PRIVATE_RETRY_GAP_MS and only at one of those looks, so a renewal that failed
// is tried again on the person's next return, never every 15 s. A link that ran out is reported through `expired` at
// the first look after it did (the views also hide an expired link whenever they render). The views add the rest: an
// <img> that fails asks again (onImageError), and useStudio's urlFor asks at render time with < 30 s left.
// Callers: useStudio (the board, its readers), useHistory (the moment list and one moment's book) and the owner preview
// (PublicComicReader ProjectReader). `renew` gets the due paths; what it calls is the caller's.

import { useCallback, useEffect, useRef } from 'react';
import { isProtectedStudioPath, PRIVATE_INPUT_LOOK_MS, PRIVATE_RENEW_BEFORE_MS, PRIVATE_RENEW_EARLY_MS, PRIVATE_RETRY_GAP_MS, type UrlEntry } from './signedAssets';

const hidden = (): boolean => typeof document !== 'undefined' && document.visibilityState === 'hidden';

export function usePrivateUrlRenewal(entries: Record<string, UrlEntry>, renew: (paths: string[]) => void, expired: () => void) {
  const callbacks = useRef({ renew, expired });
  callbacks.current = { renew, expired };
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  /** When each path was last asked for. */
  const attempts = useRef(new Map<string, number>());
  /** Paths already reported as run out (until they are renewed). */
  const reported = useRef(new Set<string>());

  /** One look at the links: renew those within `beforeMs` of running out, report the ones that ran out. */
  const look = useCallback((beforeMs: number) => {
    if (hidden()) return;
    const now = Date.now();
    const due: string[] = [];
    let ranOut = false;
    for (const [path, entry] of Object.entries(entriesRef.current)) {
      if (!entry || !isProtectedStudioPath(path)) continue;
      if (entry.expiresAt > now) reported.current.delete(path);
      else if (!reported.current.has(path)) {
        reported.current.add(path);
        ranOut = true;
      }
      if (entry.expiresAt - now > beforeMs) continue;
      if (now - (attempts.current.get(path) ?? -Infinity) < PRIVATE_RETRY_GAP_MS) continue;
      due.push(path);
    }
    if (ranOut) callbacks.current.expired();
    if (!due.length) return;
    for (const path of due) attempts.current.set(path, now);
    callbacks.current.renew(due);
  }, []);

  // The links changed: forget paths that left, and look as a render would.
  useEffect(() => {
    for (const path of [...attempts.current.keys()]) if (!(path in entries)) attempts.current.delete(path);
    for (const path of [...reported.current]) if (!(path in entries)) reported.current.delete(path);
    look(PRIVATE_RENEW_BEFORE_MS);
  }, [entries, look]);

  // The person is here: back to the tab, back online, or pressing and pointing (one look per PRIVATE_INPUT_LOOK_MS).
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    let lastInput = -Infinity;
    const onReturn = () => look(PRIVATE_RENEW_EARLY_MS);
    const onInput = () => {
      const now = Date.now();
      if (now - lastInput < PRIVATE_INPUT_LOOK_MS) return;
      lastInput = now;
      look(PRIVATE_RENEW_EARLY_MS);
    };
    const input: AddEventListenerOptions = { capture: true, passive: true };
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('focus', onReturn);
    window.addEventListener('online', onReturn);
    window.addEventListener('pointerdown', onInput, input);
    window.addEventListener('keydown', onInput, input);
    return () => {
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('focus', onReturn);
      window.removeEventListener('online', onReturn);
      window.removeEventListener('pointerdown', onInput, input);
      window.removeEventListener('keydown', onInput, input);
    };
  }, [look]);
}
