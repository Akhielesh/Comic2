// The `new_comic` client action (shared/comic/doc.ts ClientAction): the "Make another" chip a young or simple creator
// sees once every page is drawn (shared/comic/chipPolicy.ts MAKE_ANOTHER). useStudio's runClientAction raises the
// request; the mounted studio shell answers it with its own "New comic" link (the same one the side panel shows), the
// same pattern as Comic settings (openSettings.ts) and the Share sheet. Free: nothing is drawn or sent.

import { useEffect, useRef } from 'react';

export const NEW_COMIC_EVENT = 'ds:new-comic';

/** Ask the mounted shell to start a new comic; true when something handled it. */
export const requestNewComic = (): boolean => {
  if (typeof window === 'undefined' || typeof CustomEvent !== 'function') return false;
  return !window.dispatchEvent(new CustomEvent(NEW_COMIC_EVENT, { cancelable: true }));
};

/** The shell's side: start a new comic on a request, when the shell has a way to (else the request stays unhandled). */
export const useNewComicRequests = (start: (() => void) | undefined): void => {
  const startRef = useRef(start);
  startRef.current = start;
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onRequest = (e: Event) => {
      const run = startRef.current;
      if (!run) return;
      e.preventDefault();
      run();
    };
    window.addEventListener(NEW_COMIC_EVENT, onRequest);
    return () => window.removeEventListener(NEW_COMIC_EVENT, onRequest);
  }, []);
};
