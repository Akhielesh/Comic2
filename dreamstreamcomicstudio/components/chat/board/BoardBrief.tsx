// The line at the top of a board: what matters now, what changed since last time. Each sentence and each fact jumps to the
// tile it came from. Text only appears, once, and never moves about.
import React, { useMemo, useState } from 'react';
import { cn } from '../../../lib/utils';
import { purposeOf } from '../../../shared/board/purpose';
import { composeBrief, type BriefPart } from '../../../services/board/brief';
import { recordOpen } from '../../../services/board/signals';
import { Button } from '../../ds/Button';
import { claimPlayed } from '../../ds/playedOnce';
import { useReducedMotion } from '../../ds/useReducedMotion';
import { FOCUS_RING, INK, MUTED, RADIUS_PILL } from '../studioDesign';
import { WIDGET_CATALOG } from '../widgetCatalog';
import type { BoardBriefProps } from './slots';
import { useBoardSense } from './useBoardSense';

export interface BoardBriefExtras {
  /** Outlines the tile a sentence or fact is about while it is pointed at. */
  onHighlight?: (tileIds: string[]) => void;
}

type Go = (tileId: string) => void;

const Sentence: React.FC<{ part: BriefPart; first: boolean; index: number; playKey: string; go: Go; point: (tileId: string | null) => void }> = ({ part, first, index, playKey, go, point }) => {
  const [fresh] = useState(() => claimPlayed(playKey));
  const look = cn(first ? INK : MUTED, fresh && 'ds-blur-in');
  const style = fresh && index ? { animationDelay: `calc(${index} * 3 * var(--ds-motion-stagger))` } : undefined;
  if (!part.tileId) return <span className={look} style={style}>{part.text}</span>;
  const id = part.tileId;
  return (
    <a
      href={`#tile-${id}`}
      // An anchor, not a button: it wraps with the sentence, and it does go somewhere.
      onClick={(e) => {
        e.preventDefault();
        go(id);
      }}
      onMouseEnter={() => point(id)}
      onMouseLeave={() => point(null)}
      onFocus={() => point(id)}
      onBlur={() => point(null)}
      className={cn('ds-link rounded-[2px] no-underline hover:text-[var(--ds-ink)]', look, FOCUS_RING)}
      style={style}
    >
      {part.text}
    </a>
  );
};

const Brief: React.FC<BoardBriefProps & BoardBriefExtras> = ({ board, summaries, onFocusTile, onHighlight }) => {
  const { settled, ready, signals, now } = useBoardSense(board, summaries);
  const reduced = useReducedMotion();
  const brief = useMemo(() => composeBrief(board, settled, signals, now), [board, settled, signals, now]);
  if (!board.tiles.length) return null;
  // Until the tiles have spoken only a trip's dates are worth saying; anything else keeps its line free, so nothing jumps.
  if (!ready && purposeOf(board, settled, now)?.kind !== 'trip') return <div data-slot="board-brief" className="min-h-7" />;
  if (!brief.parts.length) return null;

  const go: Go = (tileId) => {
    recordOpen(board.id, tileId);
    onHighlight?.([]);
    onFocusTile(tileId);
  };
  const point = (tileId: string | null) => onHighlight?.(tileId ? [tileId] : []);
  const iconOf = (tileId: string) => {
    const tool = board.tiles.find((t) => t.id === tileId)?.tool;
    return WIDGET_CATALOG.find((d) => d.tool === tool)?.icon;
  };

  return (
    <div data-slot="board-brief" className="min-w-0">
      <p className="m-0 max-w-[72ch] text-pretty text-[length:var(--ds-text-lg)] leading-7">
        {brief.parts.map((part, i) => (
          <React.Fragment key={part.text}>
            {i > 0 ? ' ' : null}
            <Sentence part={part} first={i === 0} index={i} playKey={`brief:${board.id}:${part.text}`} go={go} point={point} />
          </React.Fragment>
        ))}
      </p>
      {brief.facts.length ? (
        <ul
          aria-label="More on this board"
          // One line that scrolls on a narrow screen: three chips stacked would push the board itself out of sight.
          className={cn(
            'ds-stagger -mx-1 mb-0 mt-2 flex list-none gap-2 overflow-x-auto p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
            !reduced && 'ds-fade-edge-x'
          )}
        >
          {brief.facts.map((f) => {
            const Icon = iconOf(f.tileId);
            return (
              <li key={f.text} className="max-w-full shrink-0">
                <Button
                  variant="outline"
                  size="sm"
                  className={cn(RADIUS_PILL, 'font-normal')}
                  onClick={() => go(f.tileId)}
                  onMouseEnter={() => point(f.tileId)}
                  onMouseLeave={() => point(null)}
                  onFocus={() => point(f.tileId)}
                  onBlur={() => point(null)}
                >
                  {Icon ? <Icon aria-hidden="true" className={cn('size-3.5', MUTED)} /> : null}
                  <span className="min-w-0 truncate">{f.text}</span>
                </Button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
};

export const BoardBrief: React.FC<BoardBriefProps & BoardBriefExtras> = (props) => <Brief key={props.board.id} {...props} />;
