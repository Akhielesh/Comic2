import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Whether composed pages are on for this signed-in reader (LAY-5's "Use this page design" shows only then). The studio
 * API loads on demand (never in the Library's or the reader's first load) and asks GET /api/comic/caps once per account
 * per page session (studioApi fetchCaps keeps the answer); never on a timer, so the backend stays sleepable. False while
 * unknown, signed out, off, or when the read fails. `wanted` holds the read back until a button could show (the Library
 * waits for an Original's look actions to come into view, useSeenOnce; the End card for the end of the book).
 */
export function useComposedPagesCaps(accountId: string | null | undefined, wanted = true): boolean {
  const [on, setOn] = useState<{ id: string; on: boolean } | null>(null);
  useEffect(() => {
    if (!accountId || !wanted) return;
    let live = true;
    import('../studioApi')
      .then((m) => m.fetchCaps(accountId))
      .then((caps) => { if (live) setOn({ id: accountId, on: caps?.composedPages === true }); })
      .catch(() => { if (live) setOn({ id: accountId, on: false }); });
    return () => { live = false; };
  }, [accountId, wanted]);
  return !!accountId && wanted && on?.id === accountId && on.on;
}

/**
 * True once any element handed to the returned ref comes near the viewport: one IntersectionObserver for all of them,
 * let go once one is seen (true at once where IntersectionObserver is missing). It never resets, so a read it holds
 * back happens once. The Library hands it each Studio Original's look-actions row, so a page of community comics, or
 * Originals scrolled past unseen, never asks for the caps. A row that leaves the page is let go (the ref's cleanup); a
 * remount (StrictMode's included) watches the rows again.
 */
export function useSeenOnce<T extends Element>(rootMargin = '200px'): [(el: T | null) => (() => void) | undefined, boolean] {
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === 'undefined');
  const seenRef = useRef(seen);
  const rows = useRef(new Set<T>());
  const observer = useRef<IntersectionObserver | null>(null);
  const observerFor = useCallback(() => {
    observer.current ??= new IntersectionObserver(
      (entries) => {
        if (seenRef.current || !entries.some((e) => e.isIntersecting)) return;
        seenRef.current = true;
        observer.current?.disconnect();
        observer.current = null;
        setSeen(true);
      },
      { rootMargin }
    );
    return observer.current;
  }, [rootMargin]);
  const watch = useCallback(
    (el: T | null) => {
      if (!el || seenRef.current) return undefined;
      rows.current.add(el);
      observerFor().observe(el);
      return () => {
        rows.current.delete(el);
        observer.current?.unobserve(el);
      };
    },
    [observerFor]
  );
  useEffect(() => {
    if (!seenRef.current && rows.current.size) {
      const io = observerFor();
      rows.current.forEach((el) => io.observe(el));
    }
    return () => {
      observer.current?.disconnect();
      observer.current = null;
    };
  }, [observerFor]);
  return [watch, seen];
}
