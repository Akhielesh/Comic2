// How wide the covers on the Library's shelves are, for the cover size a person picked (Arrange) and the row's width.
// The shelf then fits whole covers to its row with the next one peeking in (components/ds/Shelf.tsx `fit`).
import type { CoverSize } from '../../../services/libraryLayout';
import type { ShelfLook } from './tileLook';

/** Cover widths in px: a wide page, a tablet, a phone. Far enough apart that a fitted row never makes a smaller choice the larger cover. */
export const SHELF_COVER_PX: Record<CoverSize, readonly [wide: number, middle: number, narrow: number]> = {
  small: [132, 120, 92],
  medium: [180, 164, 142],
  large: [248, 232, 240]
};
const coverPx = (size: CoverSize) => (row: number): number => SHELF_COVER_PX[size][row >= 960 ? 0 : row >= 560 ? 1 : 2];

/** One object per size, so a shelf measures itself again only when the size changes. */
export const SHELF_LOOK: Record<CoverSize, ShelfLook> = {
  small: { cardPx: coverPx('small'), gapPx: 12, fit: true },
  medium: { cardPx: coverPx('medium'), gapPx: 16, fit: true },
  large: { cardPx: coverPx('large'), gapPx: 20, fit: true }
};

/** For you: a cover with its words beside it, three to a wide row, two to a tablet's, one and a peek on a phone. */
export const PICK_LOOK: ShelfLook = { cardPx: (row) => (row >= 960 ? 400 : row >= 560 ? 340 : 280), gapPx: 24, fit: true };
