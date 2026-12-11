// Opening another of the person's comics from inside the studio (PUB-2: the new issue after Start issue 2, an issue
// from its series page). The same pattern as newComic.ts: the request is an event the mounted shell answers with App's
// own opener (ComicPanelLinks.onOpenStudioWork); nothing is fetched here.

import { useEffect, useRef } from 'react';

export const OPEN_COMIC_EVENT = 'ds:open-comic';

/** Ask the mounted shell to open comic `id` in the studio; true when something handled it. */
export const requestOpenComic = (id: string): boolean => {
  if (typeof window === 'undefined' || typeof CustomEvent !== 'function' || !id) return false;
  return !window.dispatchEvent(new CustomEvent(OPEN_COMIC_EVENT, { cancelable: true, detail: { id } }));
};

/** The shell's side: open a comic on a request, when it has a way to. */
export const useOpenComicRequests = (open: ((id: string) => void) | undefined): void => {
  const openRef = useRef(open);
  openRef.current = open;
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onRequest = (e: Event) => {
      const run = openRef.current;
      const id = (e as CustomEvent<{ id?: unknown }>).detail?.id;
      // One opener answers: another mounted shell may have taken this request already.
      if (e.defaultPrevented || !run || typeof id !== 'string' || !id) return;
      e.preventDefault();
      run(id);
    };
    window.addEventListener(OPEN_COMIC_EVENT, onRequest);
    return () => window.removeEventListener(OPEN_COMIC_EVENT, onRequest);
  }, []);
};
