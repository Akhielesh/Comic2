// How wide the covers on the Library's shelves are, for the cover size a person picked (Arrange) and the row's width.
// The shelf then fits whole covers to its row with the next one peeking in (components/ds/Shelf.tsx `fit`).
import { SHELF_PEEK_PX } from '../../ds/Shelf';
import type { CoverSize } from '../../../services/libraryLayout';
import type { ShelfLook } from './tileLook';

/** Cover widths in px: a wide page, a tablet, a phone. Far enough apart that a fitted row never makes a smaller choice the larger cover. */
export const SHELF_COVER_PX: Record<CoverSize, readonly [wide: number, middle: number, narrow: number]> = {
  small: [132, 120, 92],
  medium: [180, 164, 142],
  large: [248, 232, 240]
};

/** How much larger than usual the page's text is (a browser's text size): 1 at 16 px, 2 at 200%. */
export const textScale = (): number => {
  const px = typeof window === 'undefined' ? 16 : parseFloat(window.getComputedStyle(document.documentElement).fontSize);
  return px > 16 ? px / 16 : 1;
};
/** Text so much larger that a title no longer fits its two lines (publicGallery.css, data-large-text). */
export const isLargeText = (): boolean => textScale() >= 1.3;
/**
 * A card's width for a row's: it grows with the text, so its words keep their room, and a row then counts as the narrower
 * one it has become. It is never so wide that the next card cannot peek in.
 */
const withText = (px: (row: number) => number) => (row: number): number => {
  const scale = textScale();
  const wide = px(row / scale) * scale;
  return scale > 1 && row > 0 ? Math.min(wide, row - SHELF_PEEK_PX - 24) : wide;
};
const coverPx = (size: CoverSize) => withText((row) => SHELF_COVER_PX[size][row >= 960 ? 0 : row >= 560 ? 1 : 2]);

/** One object per size, so a shelf measures itself again only when the size changes. */
export const SHELF_LOOK: Record<CoverSize, ShelfLook> = {
  small: { cardPx: coverPx('small'), gapPx: 12, fit: true },
  medium: { cardPx: coverPx('medium'), gapPx: 16, fit: true },
  large: { cardPx: coverPx('large'), gapPx: 20, fit: true }
};

const WIDE_GAP = 24;
/**
 * A cover with its words beside it: For you, and any row too short to fill the page with covers alone. Three to a wide
 * row, two to a tablet's, one and a peek on a phone.
 */
export const PICK_LOOK: ShelfLook = { cardPx: withText((row) => (row >= 960 ? (row + WIDE_GAP) / 3 - WIDE_GAP : row >= 560 ? 340 : 280)), gapPx: WIDE_GAP, fit: true };
/** With this many cards or fewer a row of covers would leave most of a wide page empty. */
export const SHORT_ROW_MAX = 3;
/** Browse by style: a small cover, the style's name, its number of comics. */
export const STYLE_LOOK: ShelfLook = { cardPx: withText(() => 232), gapPx: 12, fit: true };
