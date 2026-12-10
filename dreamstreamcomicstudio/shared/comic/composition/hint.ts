// The words that make a turn about page layouts (LAY-1; docs/features/page-compositions.md § In chat): the layout tool
// group's `when` (with PANEL_FIX_HINT_RE) and its GROUP_HINTS entry read this one list, so set_page_layout,
// shuffle_layout and arrange_book are offered only on such a turn. Every other turn's toolset stays as it was. Pure.

/**
 * "lay out page 3 as one big picture", "shuffle page 2", "rearrange the pages", "make the pages more cinematic",
 * "a splash page for the reveal", "a different panel layout". Not "layer" or "outline"; not "grid" alone in a sentence
 * about something else ("the grid of windows") unless it names panels or pages.
 */
export const LAYOUT_HINT_RE =
  /\b(?:lay\s*-?\s*outs?|laid out|lay(?:ing)? (?:it|them|this|that|the (?:pages?|panels?|book)|pages? \d+) out|re-?arrange\w*|arrangements?|compositions?|shuffle\w*|splash(?: page)?|full[- ]page (?:picture|panel|spread)|one big (?:picture|panel|image)|panel (?:grid|shapes?|sizes?|arrangement)|page (?:family|families|rhythm|pacing|shapes?)|(?:pages?|panels?) (?:more|less) (?:cinematic|varied|bold|calm|dynamic|steady|manga|classic)|(?:more|less) (?:cinematic|dynamic|varied) (?:pages?|panels?|layouts?))\b/i;

/** A turn about page layouts (the words above). */
export const isLayoutTurn = (text: string | undefined): boolean => !!text && LAYOUT_HINT_RE.test(text);
