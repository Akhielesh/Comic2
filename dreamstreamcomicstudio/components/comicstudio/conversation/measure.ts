// The conversation's two widths, on one centre line. Words, the message box and everything read line by line share one
// readable measure; cards of pictures and pages may grow past it, evenly on both sides, where the pane has the room. On
// a phone and in a narrow column both are simply the full width.

import type { Card } from '../../../shared/comic/doc';

/** A readable line (about 75 characters at 14 px) and the composer under it. */
export const MEASURE = 'mx-auto w-full max-w-[46rem]';
/** The most a picture card takes, and the conversation column itself. */
export const ART_MEASURE = 'mx-auto w-full max-w-[64rem]';

/** Cards that are read by looking: the book's pages, and pictures to choose between. */
const PICTURE_CARDS: ReadonlySet<string> = new Set<Card['type']>(['breakdown', 'style_choice']);
export const isPictureCard = (type: string): boolean => PICTURE_CARDS.has(type);

/**
 * The scroller's soft edges: words fade out under the bar above and the box below instead of being sliced through. The
 * top fades only once something is scrolled past it. Read back from the latest, the foot clears fully, which is where
 * the "Jump to latest" button sits, so it never covers a line.
 */
export const logFade = ({ scrolled, pinned }: { scrolled: boolean; pinned: boolean }): string => {
  const top = scrolled ? 'transparent, black 28px' : 'black, black';
  const foot = pinned ? 'black calc(100% - 12px), transparent' : 'black calc(100% - 88px), transparent calc(100% - 52px)';
  return `linear-gradient(to bottom, ${top}, ${foot})`;
};
