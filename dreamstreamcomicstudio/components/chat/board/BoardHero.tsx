// The top of a board: its name, what it is for, and whether what it shows can be trusted right now.
import React from 'react';
import { CalendarDays } from 'lucide-react';
import type { Board, BoardPurpose, TileSummaries } from '../../../shared/board/types';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, HEADING, MUTED, RADIUS_PANEL, TEXT_2XL, WRAP_TEXT } from '../studioDesign';
import { Ago } from './Ago';
import { BoardBrief } from './BoardBrief';
import { BoardMark } from './BoardSwitcher';
import { isLiveTile } from './BoardTile';
import { tileStore } from './tileStore';

const day = (iso?: string) => {
  const d = iso ? new Date(`${iso.slice(0, 10)}T12:00:00`) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
};

/** "In 5 days, Mar 3 to Mar 9". Null without dates, or once they are past. */
export const datesInWords = (purpose: BoardPurpose | undefined, now: Date): string | null => {
  const start = day(purpose?.start);
  const end = day(purpose?.end) ?? start;
  if (!start || !end) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
  const until = (d: Date) => Math.round((d.getTime() - today.getTime()) / 86_400_000);
  if (until(end) < 0) return null;
  const write = (d: Date) => d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const span = start.getTime() === end.getTime() ? write(start) : `${write(start)} to ${write(end)}`;
  const left = until(start);
  const lead = left > 1 ? `In ${left} days` : left === 1 ? 'Tomorrow' : left === 0 ? 'Starts today' : 'On now';
  return `${lead}, ${span}`;
};

export interface BoardHeroProps {
  board: Board;
  summaries: TileSummaries;
  /** What is under it already says this name in large letters. */
  named?: boolean;
  onFocusTile: (id: string) => void;
  onRetry: (tileIds: string[]) => void;
  /** Outlines the tiles a sentence is about while it is pointed at. */
  onHighlight?: (tileIds: string[]) => void;
}

export const BoardHero: React.FC<BoardHeroProps> = ({ board, summaries, named = false, onFocusTile, onRetry, onHighlight }) => {
  const live = board.tiles.filter(isLiveTile).map((t) => ({ id: t.id, state: tileStore.get(t.id) }));
  // The oldest, so the line never promises more than the tile that is furthest behind.
  const read = live.map((t) => t.state.asOf).filter((at): at is string => !!at).sort();
  const down = live.filter((t) => t.state.phase === 'failed');
  const failed = down.map((t) => t.id);
  const offline = down.some((t) => t.state.failure?.passing) && typeof navigator !== 'undefined' && navigator.onLine === false;
  // A page under it that says the name says the dates too.
  const dates = named ? null : datesInWords(board.purpose, new Date());
  return (
    <div className="pb-4 pt-4 md:pt-7">
      <div className="flex min-w-0 items-start gap-4">
        {!named && <BoardMark board={board} className={cn('hidden size-12 border border-[var(--ds-hairline)] bg-[var(--ds-surface)] text-2xl md:flex', RADIUS_PANEL)} />}
        <div className="min-w-0 flex-1">
          {/* On a phone the bar above already says the name. */}
          <h1 className={cn('sr-only m-0', !named && 'md:not-sr-only', HEADING, TEXT_2XL, WRAP_TEXT)}>{board.name}</h1>
          {board.reason && <p className={cn('m-0 max-w-2xl text-pretty text-sm leading-6', MUTED, WRAP_TEXT)}>{board.reason}</p>}
          <BoardBrief board={board} summaries={summaries} onFocusTile={onFocusTile} onHighlight={onHighlight} />
          {/* The line keeps its place while prices load; a board of the person's own tiles has nothing to put there. */}
          {(dates || live.length > 0) && (
            <div className={cn('mt-1 flex min-h-5 min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-xs leading-5', MUTED)}>
              {dates && (
                <span className="flex items-center gap-1.5 text-[var(--ds-ink)]">
                  <CalendarDays className="size-3.5" aria-hidden="true" /> {dates}
                </span>
              )}
              {read.length > 0 && <Ago iso={read[0]} prefix="Updated " />}
              {failed.length > 0 && (
                <span className="flex items-center gap-1.5">
                  {offline ? (read.length ? 'You are offline. This is what was saved' : 'You are offline') : failed.length === 1 ? '1 tile could not refresh' : `${failed.length} tiles could not refresh`}
                  <button type="button" onClick={() => onRetry(failed)} className={cn('rounded-[var(--ds-radius-sm)] font-medium text-[var(--ds-ink)] underline underline-offset-2 coarse:min-h-[var(--ds-density-touch)]', FOCUS_RING)}>
                    Retry
                  </button>
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
