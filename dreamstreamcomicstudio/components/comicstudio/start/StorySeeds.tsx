// Story seeds (KID-3, docs/features/simple-creation.md § The right book): three picture starters for the young and
// simple voices' empty studio, drawn from art the app already ships (public/assets/comic-sample). A tap sends the
// tile's premise sentence as the first message, the same as typing it: the Director takes it from there (and the book
// it sets up follows the reader, shared/comic/bookShape.ts). The sample looks' thumbnails show the paper-boat scene
// again, so they are not separate starters. KID-4 reuses this row.
//
// On a phone the starters are one swipe row (each tile about two thirds of the row, so the next one peeks in); a phone
// held sideways, a tablet and a desktop show the three across. The pictures are decoration (alt=""): each button is
// named by its title, and its premise is its description. Right to left, the row and its swipe mirror with the page.

import React, { useId } from 'react';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, RADIUS_CONTROL, TRANSITION } from '../../chat/studioDesign';
import { useFormFactor } from '../mobile/useFormFactor';
import { surfaceOf } from '../voice/studioHint';

export interface StorySeed {
  id: string;
  title: string;
  /** The premise the tap sends. */
  text: string;
  src: string;
  /** The file's own pixel size (no layout shift while it loads). */
  width: number;
  height: number;
  /** Where the crop keeps the scene's subject. */
  focus?: string;
}

const ROOT = '/assets/comic-sample';

export const STORY_SEEDS: readonly StorySeed[] = [
  {
    id: 'smallest-rescuer',
    title: 'The smallest rescuer',
    text: 'A tiny mouse finds a hedgehog shivering in the rain, and with a little help from an owl keeps them both warm.',
    src: `${ROOT}/a-small-giant-page-1-480.webp`,
    width: 480,
    height: 600,
    focus: '50% 35%'
  },
  {
    id: 'paper-boat',
    title: 'The paper boat',
    text: 'Two friends race along the canal at dusk to catch a paper boat before the rain comes.',
    src: `${ROOT}/paper-boat-cover.webp`,
    width: 768,
    height: 1152,
    focus: '50% 40%'
  },
  {
    id: 'robot-friend',
    title: 'A robot friend in space',
    text: 'An astronaut on an icy moon frees a little robot rover from the ice, and the two become friends under Jupiter.',
    src: `${ROOT}/hello-europa-page-1-480.webp`,
    width: 480,
    height: 320
  }
];

export interface StorySeedsProps {
  /** Sends the premise (the conversation's send, or KID-4's start). */
  onPick(text: string): void;
  disabled?: boolean;
  className?: string;
  /** The group's accessible name. */
  label?: string;
}

export const StorySeeds: React.FC<StorySeedsProps> = ({ onPick, disabled, className, label = 'Picture starters' }) => {
  const ff = useFormFactor();
  const id = useId();
  // A phone held upright swipes; held sideways it has the width for all three.
  const swipe = surfaceOf(ff) === 'phone' && ff.heightClass !== 'compact';
  return (
    <div
      role="group"
      aria-label={label}
      data-story-seeds={swipe ? 'swipe' : 'grid'}
      className={cn(
        'min-w-0',
        swipe
          ? '-mx-2 flex snap-x snap-mandatory gap-2 overflow-x-auto overscroll-x-contain px-2 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'
          : 'grid grid-cols-3 gap-2',
        className
      )}
    >
      {STORY_SEEDS.map((seed) => (
        <button
          key={seed.id}
          type="button"
          disabled={disabled}
          aria-describedby={`${id}-${seed.id}`}
          data-story-seed={seed.id}
          onClick={() => onPick(seed.text)}
          className={cn(
            'group flex min-w-0 flex-col overflow-hidden border border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)] text-start hover:border-[var(--ds-control-border-hover)] hover:bg-[var(--ds-hover)] disabled:cursor-not-allowed disabled:opacity-50',
            RADIUS_CONTROL,
            TRANSITION,
            FOCUS_RING,
            swipe ? 'w-[min(66%,13rem)] shrink-0 snap-start' : 'w-full'
          )}
        >
          <span aria-hidden className="block aspect-[4/3] w-full overflow-hidden bg-[var(--ds-well)]">
            <img
              src={seed.src}
              alt=""
              width={seed.width}
              height={seed.height}
              loading="lazy"
              decoding="async"
              draggable={false}
              className="block h-full w-full select-none object-cover"
              style={seed.focus ? { objectPosition: seed.focus } : undefined}
            />
          </span>
          <span className="line-clamp-2 px-2.5 py-2 text-[13px] font-medium leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere] coarse:text-[14px]">{seed.title}</span>
        </button>
      ))}
      {/* The premises, outside the buttons so each is named by its title alone (and out of the layout: sr-only). */}
      <span className="sr-only">
        {STORY_SEEDS.map((seed) => (
          <span key={seed.id} id={`${id}-${seed.id}`}>
            {seed.text}
          </span>
        ))}
      </span>
    </div>
  );
};

export default StorySeeds;
