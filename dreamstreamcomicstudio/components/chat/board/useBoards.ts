// The saved boards, as React state. Every save hands back freshly parsed objects; the ones that did not change are
// swapped for the objects already on screen, so changing one tile re-renders one tile.
import { useEffect, useState } from 'react';
import type { Board } from '../../../shared/board/types';
import { listDashboards, onDashboardsChanged } from '../../../services/customDashboards';

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

export const reuse = (before: readonly Board[], after: Board[]): Board[] => {
  const known = new Map(before.map((b) => [b.id, b]));
  return after.map((board) => {
    const old = known.get(board.id);
    if (!old) return board;
    if (same(old, board)) return old;
    const tiles = new Map(old.tiles.map((t) => [t.id, t]));
    const next = board.tiles.map((t) => {
      const was = tiles.get(t.id);
      return was && same(was, t) ? was : t;
    });
    const unmoved = next.length === old.tiles.length && next.every((t, i) => t === old.tiles[i]);
    return { ...board, tiles: unmoved ? old.tiles : next, ...(board.sections && same(old.sections, board.sections) ? { sections: old.sections } : {}) };
  });
};

export const useBoards = (): Board[] => {
  const [boards, setBoards] = useState<Board[]>(() => listDashboards());
  useEffect(() => onDashboardsChanged(() => setBoards((before) => reuse(before, listDashboards()))), []);
  return boards;
};
