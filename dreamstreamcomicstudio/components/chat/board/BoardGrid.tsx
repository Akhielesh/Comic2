// The board's tiles on one grid, section names included. One grid for all sections means a tile dragged from one to
// another is the same element all the way: nothing reloads, and a finger never loses it.
import React, { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { ChevronDown, MoreHorizontal, Pencil, RefreshCw, Trash2 } from 'lucide-react';
import type { Board, BoardSection, BoardTile as Tile, TileSize } from '../../../shared/board/types';
import { cn } from '../../../lib/utils';
import { IconButton, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '../../ds';
import { CLIP_TEXT, FOCUS_RING, HEADING, LIFTED, MUTED, RADIUS_PANEL } from '../studioDesign';
import { BoardTile, isLiveTile } from './BoardTile';
import type { BoardActions } from './boardActions';
import { packTiles, roomAfter, type Placed } from './pack';
import { GAP_PX, SIZE_NAMES, colsFor, rowPx, sizeOf, type BoardCols } from './tileSizes';
import { useFlip } from './useFlip';
import type { Held } from './useTileDrag';

export const useBoardCols = (ref: RefObject<HTMLElement | null>): BoardCols => {
  const [cols, setCols] = useState<BoardCols>(6);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => el.clientWidth > 0 && setCols(colsFor(el.clientWidth));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const watcher = new ResizeObserver(measure);
    watcher.observe(el);
    return () => watcher.disconnect();
  }, [ref]);
  return cols;
};

/** The board as it would be if the held tile were dropped now. */
export const withHeld = (tiles: readonly Tile[], held: Held | null): readonly Tile[] => {
  const tile = held && tiles.find((t) => t.id === held.id);
  if (!held || !tile) return tiles;
  const others = tiles.filter((t) => t.id !== held.id);
  others.splice(held.place.index, 0, { ...tile, sectionId: held.place.sectionId ?? undefined });
  return others;
};

export interface SectionActions {
  toggle(section: BoardSection): void;
  rename(section: BoardSection): void;
  refresh(section: BoardSection): void;
  remove(section: BoardSection): void;
}

const SectionHeader: React.FC<{ section: BoardSection; count: number; canRefresh: boolean; locked: boolean; actions: SectionActions }> = ({ section, count, canRefresh, locked, actions }) => (
  <>
    <h2 className={cn('m-0 flex min-w-0 flex-1 items-center text-base leading-6', HEADING)}>
      <button
        type="button"
        aria-expanded={!section.collapsed}
        onClick={() => actions.toggle(section)}
        className={cn('flex min-w-0 items-center gap-1.5 rounded-[var(--ds-radius-sm)] text-left coarse:min-h-[var(--ds-density-touch)]', FOCUS_RING)}
      >
        <ChevronDown aria-hidden="true" className={cn('size-4 shrink-0 text-[var(--ds-muted)] transition-transform duration-[var(--ds-motion-medium)] motion-reduce:transition-none', section.collapsed && '-rotate-90')} />
        <span className={CLIP_TEXT}>{section.title}</span>
        <span className={cn('shrink-0 text-xs font-normal tabular-nums tracking-normal', MUTED)}>
          {count}
          <span className="sr-only"> {count === 1 ? 'tile' : 'tiles'}</span>
        </span>
      </button>
    </h2>
    <Menu>
      <MenuTrigger asChild>
        <IconButton size="sm" label={`Options for ${section.title}`}>
          <MoreHorizontal />
        </IconButton>
      </MenuTrigger>
      <MenuContent align="end">
        {canRefresh && (
          <MenuItem onSelect={() => actions.refresh(section)}>
            <RefreshCw /> Refresh section
          </MenuItem>
        )}
        {!locked && (
          <>
            <MenuItem onSelect={() => actions.rename(section)}>
              <Pencil /> Rename
            </MenuItem>
            <MenuSeparator />
            <MenuItem onSelect={() => actions.remove(section)}>
              <Trash2 /> Remove section, keep its tiles
            </MenuItem>
          </>
        )}
      </MenuContent>
    </Menu>
  </>
);

interface Block {
  section: BoardSection | null;
  tiles: Tile[];
  placed: Placed[];
  /** The first grid row of its tiles, counted from 1. */
  top: number;
  rows: number;
}

/** A row of offers under a full board is lower than a row of tiles: it asks for less attention. */
const OFFER_ROW_PX = 104;

/** How many offers to show after the last tile: what fits beside it, or a row of their own. */
export const offersFor = (tiles: readonly Tile[], sections: readonly BoardSection[], cols: BoardCols, most: number): number => {
  const last = sections[sections.length - 1];
  if (!most || last?.collapsed) return 0;
  const own = last ? tiles.filter((t) => t.sectionId === last.id) : tiles;
  return own.length ? roomAfter(own.map((t) => ({ id: t.id, size: sizeOf(t) })), cols, most) || Math.min(most, Math.max(2, cols / 2)) : 0;
};

/** Where everything goes: each section's name, then its tiles, packed on their own. `offers` come after the last tile. */
export const layOut = (tiles: readonly Tile[], sections: readonly BoardSection[], cols: BoardCols, offers = 0): { blocks: Block[]; template: string } => {
  const blocks: Block[] = [];
  const template: string[] = [];
  const known = new Set(sections.map((s) => s.id));
  for (const section of [null, ...sections]) {
    const own = tiles.filter((t) => (section ? t.sectionId === section.id : !t.sectionId || !known.has(t.sectionId)));
    if (!section && !own.length) continue;
    if (section) template.push('auto');
    const open = !section?.collapsed;
    const items = own.map((t) => ({ id: t.id, size: sizeOf(t) }));
    const isLast = section ? section === sections[sections.length - 1] : !sections.length;
    const extra = Array.from({ length: isLast && open ? offers : 0 }, (_, i) => ({ id: `offer-${i}`, size: (cols >= 6 && offers === 2 ? 'm' : 's') as TileSize }));
    const beside = extra.length > 0 && extra.length <= roomAfter(items, cols, extra.length);
    const placed = open ? packTiles(beside ? [...items, ...extra.map((e) => ({ ...e, size: 's' as const }))] : items, cols) : [];
    const tileRows = placed.reduce((n, p) => Math.max(n, p.row + p.h), 0);
    if (!beside) placed.push(...packTiles(extra, cols).map((p) => ({ ...p, row: p.row + tileRows })));
    const rows = open ? Math.max(section && !own.length ? 1 : 0, placed.reduce((n, p) => Math.max(n, p.row + p.h), 0)) : 0;
    blocks.push({ section, tiles: own, placed, top: template.length + 1, rows });
    for (let i = 0; i < rows; i += 1) template.push(section && !own.length ? '72px' : `${i >= tileRows ? OFFER_ROW_PX : rowPx(cols)}px`);
  }
  return { blocks, template: template.join(' ') };
};

export interface Stretching {
  id: string;
  size: TileSize;
}

export interface BoardGridProps {
  board: Board;
  cols: BoardCols;
  held: Held | null;
  stretching: Stretching | null;
  lit: ReadonlySet<string>;
  /** Tiles that were not here when the board opened. */
  arrived: ReadonlySet<string>;
  entering: boolean;
  actions: BoardActions;
  sectionActions: SectionActions;
  rootRef: RefObject<HTMLDivElement | null>;
  /** What could come next, drawn as tiles that are not there yet. */
  offers: readonly { key: string; node: React.ReactNode }[];
}

const NO_SECTIONS: readonly BoardSection[] = [];

export const BoardGrid: React.FC<BoardGridProps> = ({ board, cols, held, stretching, lit, arrived, entering, actions, sectionActions, rootRef, offers }) => {
  const sections = board.sections ?? NO_SECTIONS;
  const locked = !!board.locked;
  const shownOffers = useMemo(() => offersFor(board.tiles, sections, cols, offers.length), [board.tiles, sections, cols, offers.length]);
  const { blocks, template } = useMemo(() => layOut(withHeld(board.tiles, held), sections, cols, shownOffers), [board.tiles, held, sections, cols, shownOffers]);
  // While a tile is held the elements stay in their saved order and only their places change, so nothing is
  // re-inserted (a video would start over). Once it lands, the order is the reading order again.
  const settled = useMemo(() => layOut(board.tiles, sections, cols), [board.tiles, sections, cols]);
  const spots = useMemo(() => new Map(blocks.flatMap((b) => b.placed.map((p) => [p.id, { ...p, top: b.top }] as const))), [blocks]);
  const byId = useMemo(() => new Map(board.tiles.map((t) => [t.id, t])), [board.tiles]);

  const signature = `${cols}|${blocks.map((b) => `${b.section?.id ?? ''}@${b.top}:${b.placed.filter((p) => !p.id.startsWith('offer-')).map((p) => `${p.id},${p.col},${p.row},${p.w},${p.h}`).join(';')}`).join('|')}`;
  useFlip(rootRef, signature, held?.by === 'pointer' ? held.id : null);

  const heldSpot = held ? spots.get(held.id) : undefined;
  const counts = new Map(blocks.map((b) => [b.section?.id ?? '', b.tiles.length]));

  return (
    <div
      ref={rootRef}
      className={cn('relative grid', entering && 'ds-stagger')}
      style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridTemplateRows: template, gap: GAP_PX }}
    >
      {settled.blocks.flatMap((home) => {
        const now = blocks.find((b) => (b.section?.id ?? '') === (home.section?.id ?? '')) ?? home;
        const id = home.section?.id ?? '';
        const nodes: React.ReactNode[] = [
          <div key={`zone:${id}`} data-drop-zone={id} aria-hidden="true" className="pointer-events-none" style={{ gridColumn: '1 / -1', gridRow: `${now.section ? now.top - 1 : now.top} / span ${Math.max(1, now.rows + (now.section ? 1 : 0))}`, animation: 'none' }} />
        ];
        if (home.section)
          nodes.push(
            <div key={`section:${id}`} id={`board-section-${id}`} className="flex min-w-0 scroll-mt-28 items-center gap-2 pt-3" style={{ gridColumn: '1 / -1', gridRow: now.top - 1 }}>
              <SectionHeader section={home.section} count={counts.get(id) ?? 0} canRefresh={home.tiles.some(isLiveTile)} locked={locked} actions={sectionActions} />
            </div>
          );
        if (home.section && !home.section.collapsed && !now.tiles.length)
          nodes.push(
            <p key={`empty:${id}`} className={cn('m-0 flex items-center justify-center border border-dashed border-[var(--ds-hairline)] text-xs', RADIUS_PANEL, MUTED)} style={{ gridColumn: '1 / -1', gridRow: now.top }}>
              Nothing in this section yet. Drag a tile here.
            </p>
          );
        for (const p of home.placed) {
          const tile = byId.get(p.id);
          const spot = spots.get(p.id) ?? { ...p, top: home.top };
          if (!tile) continue;
          const mine = held?.id === p.id;
          nodes.push(
            <div
              key={p.id}
              data-flip={p.id}
              data-tile-id={p.id}
              data-lit={lit.has(p.id) || undefined}
              data-held={mine || undefined}
              className={cn('relative min-w-0', arrived.has(p.id) && 'ds-scale-in')}
              style={{ gridColumn: `${spot.col + 1} / span ${spot.w}`, gridRow: `${spot.top + spot.row} / span ${spot.h}`, ...(mine ? { zIndex: 2, touchAction: 'none' } : null) }}
            >
              <div className={cn('h-full', RADIUS_PANEL, mine && LIFTED, lit.has(p.id) && 'outline outline-2 outline-offset-2 outline-[color:var(--ds-focus)]')}>
                <BoardTile tile={tile} size={sizeOf(tile)} w={spot.w} h={spot.h} cols={cols} sections={sections} locked={locked} actions={actions} />
              </div>
              {stretching?.id === p.id && (
                <div
                  aria-hidden="true"
                  className={cn('pointer-events-none absolute left-0 top-0 flex items-end justify-end border-2 border-dashed border-[var(--ds-focus)] p-2', RADIUS_PANEL)}
                  style={{ width: 'var(--stretch-w)', height: 'var(--stretch-h)', zIndex: 3 }}
                >
                  <span className={cn('bg-[var(--ds-ink)] px-2 py-0.5 text-xs font-medium text-[var(--ds-canvas)]', 'rounded-[var(--ds-radius-chip)]')}>{SIZE_NAMES[stretching.size]}</span>
                </div>
              )}
            </div>
          );
        }
        return nodes;
      })}
      {/* The last offer (search for anything) always stays; the ones before it give way when there is less room. */}
      {(shownOffers < offers.length ? [...offers.slice(0, shownOffers - 1), ...offers.slice(-1)] : offers).slice(0, shownOffers).map((offer, i) => {
        const spot = spots.get(`offer-${i}`);
        return spot ? (
          <div key={offer.key} className={cn('min-w-0 transition-opacity duration-[var(--ds-motion-fast)]', held && 'opacity-0')} style={{ gridColumn: `${spot.col + 1} / span ${spot.w}`, gridRow: `${spot.top + spot.row} / span ${spot.h}` }}>
            {offer.node}
          </div>
        ) : null;
      })}
      {held && heldSpot && (
        <div
          aria-hidden="true"
          className={cn('border-2 border-dashed border-[var(--ds-control-border)] bg-[var(--ds-well)]', RADIUS_PANEL)}
          style={{ gridColumn: `${heldSpot.col + 1} / span ${heldSpot.w}`, gridRow: `${heldSpot.top + heldSpot.row} / span ${heldSpot.h}`, animation: 'none' }}
        />
      )}
    </div>
  );
};
