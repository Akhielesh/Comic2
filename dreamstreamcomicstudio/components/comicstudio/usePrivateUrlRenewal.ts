// usePrivateUrlRenewal: five-minute private art links, renewed while the person is here, never on a clock (fx-sleep).
//
// Private Director art and legacy page art are signed for PRIVATE_URL_TTL_MS (5 minutes). The backend container sleeps
// 15 minutes after the last request, so an open tab must not ask for links on a timer: nothing here arms one. The hook
// looks at the protected links:
//   - when they change (a load, a stream's new URLs, a renewal): it renews those with less than PRIVATE_RENEW_BEFORE_MS
//     left, as a view rendering them would;
//   - when the person is here: the tab turns visible, the window gets focus, the network comes back (a return), or a
//     pointer press, touch, wheel or trackpad scroll, or key press (input: at most one look per PRIVATE_INPUT_LOOK_MS).
//     Then it renews, in one call, every link with less than PRIVATE_RENEW_EARLY_MS left, so someone reading or
//     working never sees art blank at the five-minute mark, while a tab nobody touches asks nothing.
// A link is asked for at most once per PRIVATE_RETRY_GAP_MS, and only at one of those looks. A renewal that did not land
// (the link is the same at the next look) is asked for again by input after a doubling wait (15 s, then 30 s), and after
// PRIVATE_INPUT_RETRIES asks only by the person's next return, which starts over: a failing backend is never asked every
// 15 s, and an offline tab asks nothing (the network coming back is a return). A link that ran out is reported through
// `expired` at the first look after it did (the views also hide an expired link whenever they render). The views add
// the rest: an <img> that fails asks again (onImageError), and useStudio's urlFor asks at render time with < 30 s left.
// Callers: useStudio (the board, its readers), useHistory (the moment list and one moment's book) and the owner preview
// (PublicComicReader ProjectReader). `renew` gets the due paths and may return the ones it asked for (the others stay due
// for the next look); what it calls is the caller's.
// A return is the resume coordinator's (services/resume.ts, RES-1), in its `soon` lane: after the studio's catch-up read
// has settled, so links that read already re-signed are not asked for twice, and nothing races a backend still waking.

import { useCallback, useEffect, useRef } from 'react';
import { onReturn } from '../../services/resume';
import {
  isProtectedStudioPath,
  PRIVATE_INPUT_LOOK_MS,
  PRIVATE_INPUT_RETRIES,
  PRIVATE_RENEW_BEFORE_MS,
  PRIVATE_RENEW_EARLY_MS,
  PRIVATE_RETRY_GAP_MS,
  type UrlEntry
} from './signedAssets';

const hidden = (): boolean => typeof document !== 'undefined' && document.visibilityState === 'hidden';
/** Offline an ask can only fail (and would spend a retry): the network coming back is a return, which looks again. */
const offline = (): boolean => typeof navigator !== 'undefined' && navigator.onLine === false;

/** What made the hook look: the links changed, the person's input, or the person came back. */
type Look = 'change' | 'input' | 'return';

/** One path asked for: when, for which link (its expiry), and how many asks in a row have not landed. */
interface Ask {
  at: number;
  expiresAt: number;
  tries: number;
}

/** May a link asked for before (`prior`, not landed) be asked for again now? */
const mayAskAgain = (prior: Ask, now: number, look: Look): boolean => {
  if (now - prior.at < PRIVATE_RETRY_GAP_MS) return false;
  if (look === 'return') return true;
  return prior.tries < PRIVATE_INPUT_RETRIES && now - prior.at >= PRIVATE_RETRY_GAP_MS * 2 ** (prior.tries - 1);
};

export function usePrivateUrlRenewal(
  entries: Record<string, UrlEntry>,
  renew: (paths: string[]) => readonly string[] | void,
  expired: () => void
) {
  const callbacks = useRef({ renew, expired });
  callbacks.current = { renew, expired };
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  /** The asks that have not landed yet, per path (a renewed link replaces its entry and clears its ask). */
  const asks = useRef(new Map<string, Ask>());
  /** Paths already reported as run out (until they are renewed). */
  const reported = useRef(new Set<string>());

  /** One look at the links: renew those close to running out, report the ones that ran out. */
  const look = useCallback((kind: Look) => {
    if (hidden()) return;
    const beforeMs = kind === 'change' ? PRIVATE_RENEW_BEFORE_MS : PRIVATE_RENEW_EARLY_MS;
    const online = !offline();
    const now = Date.now();
    const due = new Map<string, Ask>();
    let ranOut = false;
    for (const [path, entry] of Object.entries(entriesRef.current)) {
      if (!entry || !isProtectedStudioPath(path)) continue;
      if (entry.expiresAt > now) reported.current.delete(path);
      else if (!reported.current.has(path)) {
        reported.current.add(path);
        ranOut = true;
      }
      if (!online || entry.expiresAt - now > beforeMs) continue;
      const prior = asks.current.get(path);
      if (prior && !mayAskAgain(prior, now, kind)) continue;
      // A return starts the count over; otherwise this is one more ask in a row.
      due.set(path, { at: now, expiresAt: entry.expiresAt, tries: (kind === 'return' ? 0 : prior?.tries ?? 0) + 1 });
    }
    if (ranOut) callbacks.current.expired();
    if (!due.size) return;
    // `void` from a caller that asks for every due path (the owner preview reloads them all).
    const taken = callbacks.current.renew([...due.keys()]) as readonly string[] | undefined;
    for (const path of taken ?? [...due.keys()]) {
      const ask = due.get(path);
      if (ask) asks.current.set(path, ask);
    }
  }, []);

  // The links changed: forget paths that left and asks that landed (a new link), and look as a render would.
  useEffect(() => {
    for (const [path, ask] of [...asks.current]) if (entries[path]?.expiresAt !== ask.expiresAt) asks.current.delete(path);
    for (const path of [...reported.current]) if (!(path in entries)) reported.current.delete(path);
    look('change');
  }, [entries, look]);

  // The person is here: back to the tab, back online, or pressing, touching, scrolling with a wheel or trackpad, or
  // typing (one look per PRIVATE_INPUT_LOOK_MS). A scroll event alone is not counted: a page can scroll by itself.
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    let lastInput = -Infinity;
    const back = () => look('return');
    const onInput = () => {
      const now = Date.now();
      if (now - lastInput < PRIVATE_INPUT_LOOK_MS) return;
      lastInput = now;
      look('input');
    };
    const input: AddEventListenerOptions = { capture: true, passive: true };
    const inputs = ['pointerdown', 'touchstart', 'wheel', 'keydown'] as const;
    const offReturn = onReturn(back, { lane: 'soon' });
    for (const type of inputs) window.addEventListener(type, onInput, input);
    return () => {
      offReturn();
      for (const type of inputs) window.removeEventListener(type, onInput, input);
    };
  }, [look]);
}
