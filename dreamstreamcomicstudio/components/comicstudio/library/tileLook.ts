// How a comic looks on any of the Library's shelves (a comic, a series, a comic that comes out later): one 2:3 cover,
// its title and one quiet line, all one link. The rating is the line's first word, never on the art: a cover carries its
// own title. One place for the classes, so the shelves cannot drift apart.
import { cn } from '../../../lib/utils';
import { FOCUS_RING, RADIUS_CONTROL } from '../../chat/studioDesign';

export const TILE = cn('group/tile block min-w-0 no-underline', RADIUS_CONTROL, FOCUS_RING);
export const TILE_COVER = cn('relative block aspect-[2/3] overflow-hidden border border-[var(--ds-hairline)] bg-[var(--ds-well)] text-[var(--ds-muted)]', RADIUS_CONTROL);
export const TILE_TITLE = 'm-0 mt-2 line-clamp-2 text-[0.875rem] font-semibold leading-[1.35] text-[var(--ds-ink)] underline-offset-[3px] [overflow-wrap:anywhere] group-hover/tile:underline';
export const TILE_LINE = 'm-0 mt-0.5 line-clamp-2 text-[0.75rem] leading-[1.4] text-[var(--ds-muted)] [overflow-wrap:anywhere]';
/** The cover beside its words instead of over them (publicGallery.css): For you, and a row of one to three. */
export const TILE_BESIDE = cn(TILE, 'library-pick');
export const TILE_BESIDE_WORDS = 'library-pick-words';

/** How a shelf lays its covers out; the Library hands every shelf the same (shelfLook.ts). */
export interface ShelfLook {
  cardPx: number | ((rowPx: number) => number);
  gapPx?: number;
  fit?: boolean;
}
