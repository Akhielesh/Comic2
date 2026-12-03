// Opening the Book bench from anywhere (New comic's third start, the empty conversation's "Bring a handmade book", the
// composer's "Use these photos", the storyboard card, the board): one window event that HandmadeSlot answers. A leaf
// module, so a card or a Gallery demo that only opens the bench never imports the slot, the bench's loader or History.

import { HISTORY_HEADER_ICON_MIN_WIDTH } from '../history/headerWidth';

export const OPEN_HANDMADE_EVENT = 'ds:open-handmade';

/**
 * A compact header shows the "Handmade book" icon only from this width. History's icon was measured to fit from 480 px
 * (HistoryButton.tsx); this one is a second 44 px control on the same header, so it needs 44 px more.
 */
export const HANDMADE_HEADER_ICON_MIN_WIDTH = HISTORY_HEADER_ICON_MIN_WIDTH + 44;

/** Open the Book bench from anywhere (a start, a starter, the composer nudge). */
export const openHandmadeBench = (): void => {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(OPEN_HANDMADE_EVENT));
};
