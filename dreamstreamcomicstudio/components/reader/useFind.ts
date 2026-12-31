// Finding words in the open file: hits come in while the file is still being searched, and the first one that is not
// behind the reader is shown.
import { useCallback, useEffect, useRef, useState } from 'react';
import { comparePlaces } from '../../services/reader/place';
import type { FindHit, ReaderHandle, ReaderPlace } from '../../services/reader/types';

/** Past this many nobody steps through them; the search stops and says so. */
export const MOST_HITS = 1_000;
const TYPING_MS = 160;
const SHOW_MS = 120;

export interface Finding {
  query: string;
  setQuery(query: string): void;
  matchCase: boolean;
  setMatchCase(on: boolean): void;
  hits: readonly FindHit[];
  /** The one the reader stands on; -1 for none. */
  at: number;
  looking: boolean;
  /** Stopped at MOST_HITS. */
  more: boolean;
  step(by: 1 | -1): void;
  go(index: number): void;
}

const NONE: readonly FindHit[] = [];

export const useFind = (handle: ReaderHandle | null, open: boolean, here: () => ReaderPlace | null): Finding => {
  const [query, setQuery] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const [found, setFound] = useState<{ hits: readonly FindHit[]; looking: boolean; more: boolean }>({ hits: NONE, looking: false, more: false });
  const [at, setAt] = useState(-1);
  const place = useRef(here);
  place.current = here;
  const words = open ? query.trim() : '';

  useEffect(() => {
    setAt(-1);
    if (!handle || !words) return setFound({ hits: NONE, looking: false, more: false });
    setFound((was) => ({ ...was, looking: true }));
    const stop = new AbortController();
    const from = place.current();
    let shown = false;
    const start = setTimeout(async () => {
      const hits: FindHit[] = [];
      let last = 0;
      const tell = (looking: boolean, more = false) => {
        if (stop.signal.aborted) return;
        last = Date.now();
        setFound({ hits: [...hits], looking, more });
        if (shown || !hits.length) return;
        // The first hit at or after the page being read; the first of all when there is none, once every hit is known.
        const ahead = from ? hits.findIndex((h) => comparePlaces(h.place, from) >= 0) : 0;
        if (ahead < 0 && looking) return;
        shown = true;
        const index = Math.max(0, ahead);
        setAt(index);
        handle.goTo(hits[index].place);
      };
      try {
        for await (const hit of handle.find(words, { signal: stop.signal, matchCase })) {
          if (stop.signal.aborted) return;
          hits.push(hit);
          if (hits.length >= MOST_HITS) return tell(false, true);
          if (Date.now() - last > SHOW_MS) tell(true);
        }
        tell(false);
      } catch {
        tell(false);
      }
    }, TYPING_MS);
    return () => {
      clearTimeout(start);
      stop.abort();
    };
  }, [handle, words, matchCase]);

  const go = useCallback((index: number) => {
    const hit = found.hits[index];
    if (!hit || !handle) return;
    setAt(index);
    handle.goTo(hit.place);
  }, [found.hits, handle]);
  const step = (by: 1 | -1) => {
    const { length } = found.hits;
    if (length) go((at + by + length) % length);
  };
  return { query, setQuery, matchCase, setMatchCase, hits: found.hits, at, looking: found.looking, more: found.more, step, go };
};
