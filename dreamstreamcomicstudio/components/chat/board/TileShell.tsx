// The frame every tile shares: one real header row (so the menu never sits on a price), the content, and a line for
// what just happened. The cards inside are the chat's own; their border and shadow are dropped here, because the
// tile already is the card.
import React, { useLayoutEffect, useRef, useState } from 'react';
import { GripVertical, Loader2 } from 'lucide-react';
import type { BoardSection, BoardTile, TileSize } from '../../../shared/board/types';
import { cn } from '../../../lib/utils';
import { Button, LiveDot } from '../../ds';
import { CLIP_TEXT, DENSITY, FOCUS_RING, MUTED, RADIUS_CONTROL, SECTION_CARD, TONE_TEXT } from '../studioDesign';
import { Ago } from './Ago';
import type { BoardActions } from './boardActions';
import { TileFrameContext, useTileFrame } from './data/parts';
import { PERSONAL_TOOLS } from './data/personalTiles';
import { TileMenu } from './TileMenu';
import { tileIcon, tileName } from './tileWords';

export const DRAG_HELP_ID = 'board-drag-help';

export const BARE_CARD =
  '[&>*]:!m-0 [&>*]:!animate-none [&>*]:!pt-1 [&>*]:!rounded-none [&>*]:!border-0 [&>*]:!bg-transparent [&>*]:!shadow-none ' +
  // Some cards wrap their surface once more (news, to measure itself).
  '[&>*>[data-surface]]:!m-0 [&>*>[data-surface]]:!animate-none [&>*>[data-surface]]:!rounded-none [&>*>[data-surface]]:!border-0 [&>*>[data-surface]]:!bg-transparent [&>*>[data-surface]]:!shadow-none';

/** A full card in a fixed space: it scrolls (extra large), or it is cut with a fade and a way to see the rest. */
export const CardWindow: React.FC<{ scroll: boolean; name: string; onOpen: () => void; children: React.ReactNode }> = ({ scroll, name, onOpen, children }) => {
  const box = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    const measure = () => setCut(!!box.current && !!inner.current && inner.current.offsetHeight > box.current.clientHeight + 6);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const watcher = new ResizeObserver(measure);
    if (box.current) watcher.observe(box.current);
    if (inner.current) watcher.observe(inner.current);
    return () => watcher.disconnect();
  }, []);
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={box} className={cn('min-h-0 flex-1 overflow-x-hidden', scroll ? 'overflow-y-auto [scrollbar-width:thin]' : 'overflow-y-hidden')}>
        <div ref={inner} className={BARE_CARD}>
          {children}
        </div>
      </div>
      {cut && !scroll && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex h-16 items-end justify-end bg-gradient-to-t from-[var(--ds-surface)] from-40% to-transparent p-2">
          <Button size="sm" variant="outline" className="pointer-events-auto can-hover:opacity-0 can-hover:focus-visible:opacity-100 can-hover:group-hover/tile:opacity-100" onClick={onOpen} aria-label={`Open ${name}`}>
            Open
          </Button>
        </div>
      )}
    </div>
  );
};

export interface TileShellProps {
  tile: BoardTile;
  size: TileSize;
  sections: readonly BoardSection[];
  locked: boolean;
  /** Too narrow for the age beside the name. */
  narrow: boolean;
  actions: BoardActions;
  canRefresh: boolean;
  canEdit: boolean;
  asOf?: string;
  busy?: boolean;
  /** Something is under way right now ("Market open"). */
  live?: string;
  /** Goes up when the content changed since it was last looked at. */
  changes?: number;
  /** One line under the content. */
  note?: React.ReactNode;
  children: React.ReactNode;
}

export const TileShell = React.forwardRef<HTMLElement, TileShellProps>(function TileShell(
  { tile, size, sections, locked, narrow, actions, canRefresh, canEdit, asOf, busy, live, changes = 0, note, children },
  ref
) {
  const Icon = tileIcon(tile.tool);
  const name = tileName(tile);
  // The person's own tiles put their count and their buttons in this header instead of drawing a second one.
  const own = PERSONAL_TOOLS.has(tile.tool);
  const { frame, headerRef, metaRef, actionsRef } = useTileFrame(name);
  return (
    <article ref={ref} aria-label={name} className={cn(SECTION_CARD, 'group/tile relative flex h-full min-h-0 w-full flex-col')}>
      <header
        ref={own ? headerRef : undefined}
        onPointerDown={locked ? undefined : (event) => actions.grab(event, tile.id)}
        className={cn('relative flex h-9 shrink-0 select-none items-center gap-1.5 pr-1 coarse:h-11 coarse:[-webkit-touch-callout:none]', narrow ? 'pl-3' : 'pl-2', !locked && 'fine:cursor-grab')}
      >
        {changes > 0 && <span key={changes} aria-hidden="true" className="ds-flash pointer-events-none absolute inset-0" />}
        {locked ? (
          <span className={cn('flex size-6 shrink-0 items-center justify-center', MUTED)} aria-hidden="true">
            <Icon className="size-4" />
          </span>
        ) : (
          <button
            type="button"
            data-drag-handle=""
            aria-label={`Move ${name}`}
            aria-describedby={DRAG_HELP_ID}
            onKeyDown={(event) => actions.grabKey(event, tile.id)}
            className={cn(narrow ? 'sr-only focus-visible:not-sr-only' : 'relative flex size-6 shrink-0 items-center justify-center fine:cursor-grab', RADIUS_CONTROL, MUTED, !narrow && cn(DENSITY.coarseSquare, 'coarse:-ml-2'), FOCUS_RING)}
          >
            <Icon className="size-4 can-hover:group-hover/tile:opacity-0" aria-hidden="true" />
            <GripVertical className="absolute size-4 opacity-0 can-hover:group-hover/tile:opacity-100" aria-hidden="true" />
          </button>
        )}
        <h3 title={name} className={cn('m-0 text-[13px] font-medium leading-5 text-[var(--ds-ink)]', CLIP_TEXT, own ? 'shrink' : 'flex-1')}>
          {name}
        </h3>
        {own && <span ref={metaRef} className={cn('flex-1 text-[12px] leading-5', MUTED, CLIP_TEXT)} />}
        {live && (
          <span className={cn('flex shrink-0 items-center', TONE_TEXT.success)} title={live}>
            <LiveDot />
            <span className="sr-only">{live}</span>
          </span>
        )}
        {busy ? (
          <span className={cn('flex shrink-0 items-center', MUTED)}>
            <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            <span className="sr-only">Refreshing</span>
          </span>
        ) : (
          !narrow && <Ago iso={asOf} className={cn('shrink-0 text-[11px] leading-4 tabular-nums', MUTED)} />
        )}
        {own && <span ref={actionsRef} className="flex shrink-0 items-center" />}
        <TileMenu tile={tile} size={size} sections={sections} locked={locked} canRefresh={canRefresh} canEdit={canEdit} actions={actions} />
      </header>
      <div className="flex min-h-0 flex-1 flex-col">{own ? <TileFrameContext.Provider value={frame}>{children}</TileFrameContext.Provider> : children}</div>
      {note}
      {!locked && (
        <div aria-hidden="true" className="hidden fine:contents">
          <span onPointerDown={(event) => actions.stretch(event, tile.id, 'right')} className="absolute inset-y-9 right-0 w-2 cursor-ew-resize" />
          <span onPointerDown={(event) => actions.stretch(event, tile.id, 'bottom')} className="absolute inset-x-3 bottom-0 h-2 cursor-ns-resize" />
          <span
            data-grip="corner"
            onPointerDown={(event) => actions.stretch(event, tile.id, 'corner')}
            className="absolute bottom-0 right-0 size-6 cursor-nwse-resize opacity-0 transition-opacity duration-[var(--ds-motion-fast)] after:absolute after:bottom-1.5 after:right-1.5 after:size-2 after:rounded-br-[3px] after:border-b-2 after:border-r-2 after:border-[color:var(--ds-control-border)] group-hover/tile:opacity-100"
          />
        </div>
      )}
    </article>
  );
});
