// What the brief and the suggestions share: the tiles' lines once they have settled, and what this board remembers.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { tileIdentityOf } from '../../../shared/board/ops';
import type { Board, TileSummaries } from '../../../shared/board/types';
import { SIGNALS_CHANGED, recordSummaries, recordVisit, signalsFor, type BoardSignals } from '../../../services/board/signals';
import { onReturn } from '../../../services/resume';

/** Tiles land one by one; the words wait for this much quiet so they are written once, not once per tile. */
export const SETTLE_MS = 700;

export interface BoardSense {
  /** Empty until the first tiles have settled. */
  settled: TileSummaries;
  ready: boolean;
  signals: BoardSignals;
  /** Read at the time the rest was: the words say "today" and mean it. */
  now: Date;
}

export const useBoardSense = (board: Board, summaries: TileSummaries): BoardSense => {
  const all = board.tiles.length > 0 && board.tiles.every((t) => summaries[t.id]);
  const text = useMemo(() => JSON.stringify(summaries), [summaries]);
  // The visit is on record before the first words are written, so "since your last visit" means the one before this.
  const [settled, setSettled] = useState<TileSummaries>(() => {
    recordVisit(board);
    return all ? summaries : {};
  });
  const [tick, setTick] = useState(0);
  const again = useCallback(() => setTick((n) => n + 1), []);

  useEffect(() => {
    if (text === '{}') return;
    const timer = setTimeout(() => {
      const next = JSON.parse(text) as TileSummaries;
      recordSummaries(board, next);
      setSettled((was) => (JSON.stringify(was) === text ? was : next));
      again();
    }, all ? 0 : SETTLE_MS);
    return () => clearTimeout(timer);
    // The board object changes with every edit; only what its tiles say matters here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, all, again]);

  const layout = board.tiles.map((t) => [t.id, tileIdentityOf(t), t.size, t.colSpan, t.heightPx].join('~')).join('\n');
  useEffect(() => {
    recordVisit(board);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout]);

  useEffect(() => {
    window.addEventListener(SIGNALS_CHANGED, again);
    const off = onReturn(() => {
      recordVisit(board);
      again();
    }, { lane: 'later' });
    return () => {
      window.removeEventListener(SIGNALS_CHANGED, again);
      off();
    };
  }, [board, again]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const read = useMemo(() => ({ signals: signalsFor(board.id), now: new Date() }), [board, settled, tick]);
  return { settled, ready: Object.keys(settled).length > 0, ...read };
};
