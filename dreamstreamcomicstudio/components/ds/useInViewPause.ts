/**
 * useInViewPause — Atlas hooks/useInViewPause.ts: holds the CSS loops inside an element (styles/ds-motion.css
 * `.ds-live-dot`, `.ds-caret`, `.ds-marquee`, and the `.ds-skeleton` / `.ds-shimmer-text` loading loops) still
 * while it is off screen or the tab is in the background, by marking it `data-inview="false"`. An infinite
 * animation keeps the browser producing a frame every 16 ms even where nobody can see it; this lets the page
 * go idle. ONE IntersectionObserver and one visibility listener serve every host on the page, and each
 * callback only flips an attribute, so a page full of live dots costs no React renders. Before the first
 * observation, and where IntersectionObserver is missing, the attribute is absent and the loops simply run.
 *
 * A host can also pass a listener (the second argument): it is told `true` / `false` each time the element's
 * on-screen state changes (a hidden tab counts as off screen). useRefreshWhenStale uses it so a widget reads
 * fresh data when it comes into view, from the same shared observer.
 */
import { useEffect, useRef, type RefObject } from 'react';

/** The attribute styles/ds-motion.css reads to hold the ambient loops. */
export const inViewAttribute = 'data-inview';

/** Start a loop a little before it scrolls in, so it is already moving when it appears. */
export const inViewRootMargin = '96px 0px';

/** Told whether the element is on screen (and its tab visible), each time that changes. */
export type InViewListener = (inView: boolean) => void;

interface ObservedHost {
  /** How many hooks observe this element (normally one). */
  users: number;
  /** The last intersection the observer reported; null until its first report. */
  intersecting: boolean | null;
  /** Hosts that asked to hear about changes. */
  listeners: Set<InViewListener>;
  /** The on-screen state the listeners last heard; null before the first report. */
  told: boolean | null;
}

let sharedObserver: IntersectionObserver | null = null;
const hosts = new Map<Element, ObservedHost>();

const isPageHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

/** Writes the host's attribute from what is known: a hidden tab first, then the last intersection. */
function paint(element: Element, host: ObservedHost) {
  if (isPageHidden()) element.setAttribute(inViewAttribute, 'false');
  else if (host.intersecting === null) element.removeAttribute(inViewAttribute);
  else element.setAttribute(inViewAttribute, host.intersecting ? 'true' : 'false');
}

/** Tells the listeners when the on-screen state changed (nothing before the observer's first report). */
function tell(host: ObservedHost) {
  if (host.intersecting === null || host.listeners.size === 0) return;
  const inView = host.intersecting && !isPageHidden();
  if (host.told === inView) return;
  host.told = inView;
  host.listeners.forEach((listener) => listener(inView));
}

function markInView(entries: IntersectionObserverEntry[]) {
  for (const entry of entries) {
    const host = hosts.get(entry.target);
    if (!host) continue;
    host.intersecting = entry.isIntersecting;
    paint(entry.target, host);
    tell(host);
  }
}

/** A background tab draws nothing, but its loops still count as running: hold them until it is shown again. */
function handleVisibilityChange() {
  hosts.forEach((host, element) => {
    paint(element, host);
    tell(host);
  });
}

function observe(element: Element, listener?: InViewListener) {
  const existing = hosts.get(element);
  if (existing) {
    existing.users += 1;
    if (listener) {
      existing.listeners.add(listener);
      // A late joiner hears the state already known, even when nobody was listening when the observer reported it.
      if (existing.intersecting !== null) {
        const inView = existing.intersecting && !isPageHidden();
        if (existing.told === inView) listener(inView);
        else tell(existing);
      }
    }
    return;
  }
  if (!sharedObserver) {
    sharedObserver = new IntersectionObserver(markInView, { rootMargin: inViewRootMargin });
    document.addEventListener('visibilitychange', handleVisibilityChange);
  }
  const host: ObservedHost = { users: 1, intersecting: null, listeners: new Set(listener ? [listener] : []), told: null };
  hosts.set(element, host);
  sharedObserver.observe(element);
  paint(element, host);
}

function unobserve(element: Element, listener?: InViewListener) {
  const host = hosts.get(element);
  if (!host || !sharedObserver) return;
  if (listener) host.listeners.delete(listener);
  host.users -= 1;
  if (host.users > 0) return;
  hosts.delete(element);
  sharedObserver.unobserve(element);
  element.removeAttribute(inViewAttribute);
  if (hosts.size === 0) {
    sharedObserver.disconnect();
    sharedObserver = null;
    document.removeEventListener('visibilitychange', handleVisibilityChange);
  }
}

/**
 * Mark `ref`'s element data-inview="false" while it is off screen or the tab is hidden, and tell `onChange` (when
 * given) each time that changes. The latest `onChange` is always the one called; changing it re-observes nothing.
 */
export function useInViewPause<T extends Element>(ref: RefObject<T | null>, onChange?: InViewListener): void {
  const latest = useRef(onChange);
  latest.current = onChange;
  const wantsChanges = onChange !== undefined;
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof IntersectionObserver === 'undefined') return;
    const listener: InViewListener | undefined = wantsChanges ? (inView) => latest.current?.(inView) : undefined;
    observe(element, listener);
    return () => unobserve(element, listener);
  }, [ref, wantsChanges]);
}
