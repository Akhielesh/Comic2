// The part of a board that moves: its grid, a tile in hand, an edge being dragged. One canvas per board.
import React, { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type RefObject } from 'react';
import type { Board } from '../../../shared/board/types';
import type { SmartPick } from '../../../services/smartPicks';
import { announce } from '../../ds';
import { claimPlayed, hasPlayed } from '../../ds/playedOnce';
import { BoardGrid, useBoardCols, type SectionActions, type Stretching } from './BoardGrid';
import type { BoardActions } from './boardActions';
import { nextForBoard } from './NextForBoard';
import { GAP_PX, SIZE_NAMES, heightOf, nearestSize, sizeOf, spanOf } from './tileSizes';
import { DRAG_HELP_ID } from './TileShell';
import { tileName } from './tileWords';
import { useTileDrag, type DropPlace } from './useTileDrag';

export interface CanvasHandle {
  grab: BoardActions['grab'];
  grabKey: BoardActions['grabKey'];
  stretch: BoardActions['stretch'];
  tileElement(id: string): HTMLElement | null;
}

export interface BoardCanvasProps {
  board: Board;
  scroller: RefObject<HTMLElement | null>;
  actions: BoardActions;
  sectionActions: SectionActions;
  lit: ReadonlySet<string>;
  picks: readonly SmartPick[];
  onMove: (tileId: string, place: DropPlace) => void;
  onHold: (holding: boolean) => void;
  onAddPick: (pick: SmartPick) => void;
  onAddMore: () => void;
  onImport: () => void;
}

const NO_OFFERS: [] = [];

/** How long an arriving tile keeps its entrance: past this, moving it in the page must not play it again. */
const ENTRANCE_MS = 700;

export const BoardCanvas = React.forwardRef<CanvasHandle, BoardCanvasProps>(function BoardCanvas(
  { board, scroller, actions, sectionActions, lit, picks, onMove, onHold, onAddPick, onAddMore, onImport },
  ref
) {
  const root = useRef<HTMLDivElement>(null);
  const cols = useBoardCols(root);
  const latest = useRef({ board, cols, actions });
  latest.current = { board, cols, actions };

  const dragBoard = useMemo(
    () => ({
      tiles: board.tiles,
      nameOf: (id: string) => {
        const tile = board.tiles.find((t) => t.id === id);
        return tile ? tileName(tile) : 'The tile';
      },
      sectionName: (id: string | null) => board.sections?.find((s) => s.id === id)?.title
    }),
    [board.tiles, board.sections]
  );
  const { held, grab, grabKey } = useTileDrag({ root, scroller, board: dragBoard, onDrop: onMove });

  const [stretching, setStretching] = useState<Stretching | null>(null);
  const letGo = useRef<(() => void) | null>(null);
  const element = useCallback((id: string) => root.current?.querySelector<HTMLElement>(`[data-flip="${CSS.escape(id)}"]`) ?? null, []);

  const stretch = useCallback<BoardActions['stretch']>(
    (event, id, edge) => {
      const el = element(id);
      const tile = latest.current.board.tiles.find((t) => t.id === id);
      if (event.button !== 0 || !el || !tile || !root.current) return;
      event.preventDefault();
      event.stopPropagation();
      const start = { x: event.clientX, y: event.clientY, id: event.pointerId };
      const from = sizeOf(tile);
      const span = spanOf(from, latest.current.cols);
      const width = root.current.clientWidth;
      const cell = (width - GAP_PX * (latest.current.cols - 1)) / latest.current.cols;
      const box = { w: span.w * cell + (span.w - 1) * GAP_PX, h: heightOf(span.h, latest.current.cols) };
      let size = from;
      // The outline follows the pointer through two variables; React hears only when the named size changes.
      const draw = (w: number, h: number) => {
        el.style.setProperty('--stretch-w', `${w}px`);
        el.style.setProperty('--stretch-h', `${h}px`);
      };
      const end = (save: boolean) => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', cancel);
        window.removeEventListener('keydown', key, true);
        el.style.removeProperty('--stretch-w');
        el.style.removeProperty('--stretch-h');
        letGo.current = null;
        setStretching(null);
        if (save && size !== from) latest.current.actions.resize(id, size);
      };
      const move = (e: PointerEvent) => {
        if (e.pointerId !== start.id) return;
        const w = Math.max(cell, Math.min(width, box.w + (edge === 'bottom' ? 0 : e.clientX - start.x)));
        const h = Math.max(heightOf(1, latest.current.cols), Math.min(heightOf(3, latest.current.cols), box.h + (edge === 'right' ? 0 : e.clientY - start.y)));
        draw(w, h);
        const next = nearestSize(w, h, width, latest.current.cols);
        if (next === size) return;
        size = next;
        setStretching({ id, size });
        announce(SIZE_NAMES[size]);
      };
      const up = (e: PointerEvent) => e.pointerId === start.id && end(true);
      const cancel = (e: PointerEvent) => e.pointerId === start.id && end(false);
      const key = (e: KeyboardEvent) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        end(false);
      };
      letGo.current?.();
      letGo.current = () => end(false);
      draw(box.w, box.h);
      setStretching({ id, size });
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', cancel);
      window.addEventListener('keydown', key, true);
    },
    [element]
  );
  useEffect(() => () => letGo.current?.(), []);
  useImperativeHandle(ref, () => ({ grab, grabKey, stretch, tileElement: element }), [element, grab, grabKey, stretch]);

  const holding = !!held || !!stretching;
  useEffect(() => onHold(holding), [holding, onHold]);

  // The first time a board opens in this visit its tiles arrive one after another; after that only new tiles do.
  const played = `board:${board.id}`;
  const [entering, setEntering] = useState(() => !hasPlayed(played));
  const settledIds = useRef(new Set(board.tiles.map((t) => t.id)));
  const [, redraw] = useState(0);
  const arrived = new Set(board.tiles.filter((t) => !settledIds.current.has(t.id)).map((t) => t.id));
  const arriving = [...arrived].join();
  useEffect(() => {
    claimPlayed(played);
    const timer = window.setTimeout(() => setEntering(false), ENTRANCE_MS);
    return () => window.clearTimeout(timer);
  }, [played]);
  useEffect(() => {
    if (!arriving) return;
    const timer = window.setTimeout(() => {
      arriving.split(',').forEach((id) => settledIds.current.add(id));
      redraw((n) => n + 1);
    }, ENTRANCE_MS);
    return () => window.clearTimeout(timer);
  }, [arriving]);

  return (
    <>
      <p id={DRAG_HELP_ID} className="sr-only">
        Press Space to pick this tile up, the arrow keys to move it, Space to drop it and Escape to put it back.
      </p>
      <BoardGrid
        rootRef={root}
        board={board}
        cols={cols}
        held={held}
        stretching={stretching}
        lit={lit}
        arrived={arrived}
        entering={entering}
        actions={actions}
        sectionActions={sectionActions}
        offers={board.locked ? NO_OFFERS : nextForBoard({ picks, onAdd: onAddPick, onImport, onMore: onAddMore })}
      />
    </>
  );
});
