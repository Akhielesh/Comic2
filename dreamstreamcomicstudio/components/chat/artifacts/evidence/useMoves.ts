import { useCallback, useMemo } from 'react';
import type { EvidenceBoardArtifact, EvidenceFinding } from '../../../../apiTypes';
import type { Move, Moves } from '../../../../shared/evidence/strength';
import { type OwnRow, ownRows } from '../ownRows';

// Where a person put a quote that they read differently, and the ones they left out. It is kept in this browser under the
// claim's own id, so the same claim asked again is sorted the same way (ownRows.ts). Each move is kept for one quote of
// one page, by a short mark made from both: a new check numbers its quotes anew, and a move must never land on another.
const ROWS = ownRows<Moves>('ds.evidence.v1', 40);
/** Moves kept for one claim. Quotes that a later check no longer brings up are the first to go. */
const MOST = 60;

const isMove = (v: unknown): v is Move => v === 'for' || v === 'against' || v === 'unclear' || v === 'out';

/** A short mark for one quote of one page. Nothing of either can be read from it. */
export const markOf = (f: Pick<EvidenceFinding, 'url' | 'quote'>): string => {
  let a = 5381;
  let b = 52711;
  for (const c of `${f.url} ${(f.quote ?? '').replace(/\s+/g, ' ').trim()}`) {
    const n = c.codePointAt(0)!;
    a = (Math.imul(a, 33) ^ n) >>> 0;
    b = (Math.imul(b, 31) ^ n) >>> 0;
  }
  return `q${a.toString(36)}${b.toString(36)}`;
};

type Board = Pick<EvidenceBoardArtifact, 'id' | 'findings'>;
const kept = (row: OwnRow | null): Moves => {
  const all = row?.value;
  return all && typeof all === 'object' ? Object.fromEntries(Object.entries(all).filter((e): e is [string, Move] => /^q/.test(e[0]) && isMove(e[1]))) : {};
};
/** What was kept, for the quotes that are here, under the ids they have on this board. */
const laidOver = (d: Board, row: OwnRow | null): Moves => {
  const all = kept(row);
  return Object.fromEntries((d.findings ?? []).flatMap((f): [string, Move][] => (Object.hasOwn(all, markOf(f)) ? [[f.id, all[markOf(f)]]] : [])));
};

export const keptMoves = (d: Board): Moves => laidOver(d, ROWS.get(d.id));

export interface MoveApi {
  moves: Moves;
  /** Put one on a side, leave it out, or (undefined) back where it was. */
  move: (id: string, to: Move | undefined) => void;
  reset: () => void;
}

export const useMoves = (d: EvidenceBoardArtifact): MoveApi => {
  const row = ROWS.use(d.id);
  const moves = useMemo(() => laidOver(d, row), [d, row]);
  // A made-up board in the gallery is a picture of the card: it leaves nothing behind.
  const put = useCallback((all: Moves) => ROWS.put(d.id, Object.keys(all).length ? all : null, { here: d.example === true }), [d]);
  const move = useCallback(
    (id: string, to: Move | undefined) => {
      const f = d.findings.find((x) => x.id === id);
      if (!f) return;
      const { [markOf(f)]: _before, ...rest } = kept(ROWS.get(d.id));
      // Back on the side it came from is no change at all.
      put(to && to !== f.side ? Object.fromEntries([[markOf(f), to] as const, ...Object.entries(rest)].slice(0, MOST)) : rest);
    },
    [put, d]
  );
  const reset = useCallback(() => put({}), [put]);
  return { moves, move, reset };
};
