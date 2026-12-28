import React, { useMemo, useState } from 'react';
import { Check, ChevronsUpDown, Lock, Plus } from 'lucide-react';
import type { Board } from '../../../shared/board/types';
import { cn } from '../../../lib/utils';
import { Popover, PopoverContent, PopoverTrigger, SearchField } from '../../ds';
import { CLIP_TEXT, DENSITY, FOCUS_ITEM, FOCUS_RING, HEADING, MUTED, RADIUS_CONTROL } from '../studioDesign';

export interface BoardSwitcherProps {
  boards: readonly Board[];
  current: Board;
  onPick: (id: string) => void;
  onNew: () => void;
}

const ROW = cn('flex w-full min-w-0 items-center gap-2.5 px-2 py-2 text-left text-[13px] leading-5 hover:bg-[var(--ds-overlay-hover)]', RADIUS_CONTROL, DENSITY.coarse, FOCUS_ITEM);

export const BoardMark: React.FC<{ board: Pick<Board, 'icon' | 'name'>; className?: string }> = ({ board, className }) => (
  <span aria-hidden="true" className={cn('flex size-6 shrink-0 items-center justify-center text-base leading-none', className)}>
    {board.icon || <span className={cn('text-xs font-semibold', MUTED)}>{board.name.charAt(0).toUpperCase()}</span>}
  </span>
);

export const BoardSwitcher: React.FC<BoardSwitcherProps> = ({ boards, current, onPick, onNew }) => {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState('');
  const shown = useMemo(() => {
    const q = term.trim().toLowerCase();
    return q ? boards.filter((b) => b.name.toLowerCase().includes(q)) : boards;
  }, [boards, term]);
  const close = () => {
    setOpen(false);
    setTerm('');
  };
  return (
    <Popover open={open} onOpenChange={(next) => (next ? setOpen(true) : close())}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={`Board: ${current.name}. Switch board`} className={cn('flex h-9 min-w-0 max-w-full items-center gap-1.5 px-1.5 hover:bg-[var(--ds-hover)]', RADIUS_CONTROL, DENSITY.coarse, FOCUS_RING)}>
          <BoardMark board={current} />
          <span className={cn('text-sm leading-5', CLIP_TEXT, HEADING)}>{current.name}</span>
          {current.locked && <Lock className={cn('size-3.5 shrink-0', MUTED)} aria-label="Locked" />}
          <ChevronsUpDown className={cn('size-3.5 shrink-0', MUTED)} aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-1.5">
        {boards.length > 6 && (
          <div className="p-1 pb-2">
            <SearchField value={term} onChange={setTerm} label="Find a board" placeholder="Find a board" />
          </div>
        )}
        <ul className="m-0 max-h-80 list-none overflow-y-auto overscroll-contain p-0">
          {shown.map((board) => (
            <li key={board.id}>
              <button
                type="button"
                aria-current={board.id === current.id || undefined}
                className={ROW}
                onClick={() => {
                  close();
                  onPick(board.id);
                }}
              >
                <BoardMark board={board} />
                <span className={cn('flex-1 font-medium text-[var(--ds-ink)]', CLIP_TEXT)}>{board.name}</span>
                <span className={cn('shrink-0 text-xs tabular-nums', MUTED)}>
                  {board.tiles.length} {board.tiles.length === 1 ? 'tile' : 'tiles'}
                </span>
                <Check className={cn('size-4 shrink-0', board.id !== current.id && 'invisible')} aria-hidden="true" />
              </button>
            </li>
          ))}
          {shown.length === 0 && <li className={cn('px-2 py-3 text-[13px]', MUTED)}>No board has that name.</li>}
        </ul>
        <div className="mt-1 border-t border-[var(--ds-hairline)] pt-1">
          <button
            type="button"
            className={cn(ROW, 'font-medium text-[var(--ds-ink)]')}
            onClick={() => {
              close();
              onNew();
            }}
          >
            <span className="flex size-6 shrink-0 items-center justify-center">
              <Plus className="size-4" aria-hidden="true" />
            </span>
            New board
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
};
