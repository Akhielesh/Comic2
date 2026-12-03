// The History header icon's width budget, as a leaf module: HistoryButton (and history/index) re-export it, and the
// Book bench's header slot reads it without importing the History panel and everything behind it.

/** A compact (phone) header shows the History icon only from this width; narrower, History lives in the ⋯ menu. */
export const HISTORY_HEADER_ICON_MIN_WIDTH = 480;
