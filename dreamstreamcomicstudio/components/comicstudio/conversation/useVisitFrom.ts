// The conversation's side of questionVisit.ts: when this visit to the open comic began. It listens for the tab being
// hidden and shown again, and never keeps a timer.

import { useEffect, useRef, useState } from 'react';
import type { ComicDoc } from '../../../shared/comic/doc';
import { leaveVisit, returnToVisit, visitFromOf } from '../questionVisit';

/** Chats of one comic on screen at once (the pane, and a phone's ask sheet): the visit ends with the last of them. */
const shown = new Map<string, number>();

export const useVisitFrom = (doc: ComicDoc | null | undefined): number | undefined => {
  const [, setVisit] = useState(0);
  const docRef = useRef(doc);
  docRef.current = doc;
  const id = doc?.id;
  useEffect(() => {
    if (!id) return undefined;
    const back = () => {
      if (returnToVisit(docRef.current)) setVisit((n) => n + 1);
    };
    const onVisibility = () => (document.visibilityState === 'hidden' ? leaveVisit(id) : back());
    shown.set(id, (shown.get(id) ?? 0) + 1);
    back();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      const left = (shown.get(id) ?? 1) - 1;
      if (left > 0) shown.set(id, left);
      else {
        shown.delete(id);
        leaveVisit(id);
      }
    };
  }, [id]);
  return visitFromOf(doc);
};
