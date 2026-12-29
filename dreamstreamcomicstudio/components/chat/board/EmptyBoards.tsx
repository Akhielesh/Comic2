// No boards yet: say what a board is for, then offer spaces that are useful the moment they open.
import React from 'react';
import { Plus } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds';
import { CLIP_TEXT, FOCUS_RING, HEADING, LIFT, MUTED, OVERLINE, SECTION_CARD, TEXT_2XL, WRAP_TEXT } from '../studioDesign';
import { STARTING_SPACES, type StartingSpace } from './startingSpaces';
import { tileIcon, tileName } from './tileWords';

const SpaceCard: React.FC<{ space: StartingSpace; onStart: () => void }> = ({ space, onStart }) => (
  <button type="button" onClick={onStart} className={cn(SECTION_CARD, 'flex h-full min-w-0 flex-col gap-3 p-4 text-left', LIFT, FOCUS_RING)}>
    <span className="flex w-full min-w-0 items-center gap-2.5">
      <span aria-hidden="true" className="text-xl leading-none">
        {space.icon}
      </span>
      <span className={cn('text-[15px] leading-6', CLIP_TEXT, HEADING)}>{space.name}</span>
    </span>
    <span className={cn('flex-1 text-[13px] leading-5', MUTED, WRAP_TEXT)}>{space.description}</span>
    <span className={cn('flex w-full min-w-0 items-center gap-3 text-xs', MUTED)}>
      {space.tiles.slice(0, 2).map((t, i) => {
        const Icon = tileIcon(t.tool);
        return (
          <span key={`${t.tool}-${i}`} className="flex min-w-0 items-center gap-1">
            <Icon className="size-3.5 shrink-0" aria-hidden="true" />
            <span className={CLIP_TEXT}>{tileName(t)}</span>
          </span>
        );
      })}
      {space.tiles.length > 2 && <span className="shrink-0">+{space.tiles.length - 2}</span>}
    </span>
  </button>
);

/** The spaces to start from, grouped: the person's own things first. */
export const StartingSpaces: React.FC<{ onStart: (space: StartingSpace) => void }> = ({ onStart }) => {
  const groups = [
    { title: 'Yours', spaces: STARTING_SPACES.filter((s) => s.group === 'personal') },
    { title: 'Live', spaces: STARTING_SPACES.filter((s) => s.group === 'live') }
  ].filter((g) => g.spaces.length);
  return (
    <div className="flex flex-col gap-6">
      {groups.map((g) => (
        <section key={g.title}>
          {groups.length > 1 && <h2 className={cn('m-0 mb-2', OVERLINE)}>{g.title}</h2>}
          <div className="ds-stagger grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(min(100%,16rem),1fr))]">
            {g.spaces.map((s) => (
              <SpaceCard key={s.id} space={s} onStart={() => onStart(s)} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
};

export interface EmptyBoardsProps {
  onStart: (space: StartingSpace) => void;
  onBlank: () => void;
  /** Set when there are boards already and this is for one more. */
  onCancel?: () => void;
}

export const EmptyBoards: React.FC<EmptyBoardsProps> = ({ onStart, onBlank, onCancel }) => (
  <div className="relative mx-auto w-full max-w-[110rem] px-4 pb-10 sm:px-6">
    <div className="pb-7 pt-7 sm:pt-9">
      <h1 className={cn('m-0 max-w-xl text-balance', HEADING, TEXT_2XL, 'sm:text-[length:var(--ds-text-3xl)] sm:leading-9')}>{onCancel ? 'Start a new board' : 'A space for the things you keep checking'}</h1>
      <p className={cn('m-0 mt-2 max-w-xl text-pretty text-sm leading-6', MUTED)}>
        Put a trip, your spending, a few stocks or the weekend forecast in one place. It catches up when you come back to it.
      </p>
      <div className="mt-5 flex flex-wrap gap-2">
        <Button variant="outline" onClick={onBlank}>
          <Plus /> Start with an empty board
        </Button>
        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </div>
    <StartingSpaces onStart={onStart} />
  </div>
);
