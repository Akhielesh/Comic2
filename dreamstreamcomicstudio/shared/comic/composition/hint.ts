// The words that make a turn about page layouts (LAY-1; docs/features/page-compositions.md § In chat). Every book with
// pages carries set_page_layout and try_variations whatever the words are; on these words the layout group also brings
// shuffle_layout and arrange_book, and keeps its seats first (GROUP_HINTS reads the same list). Pure.

/** A feel a page can be laid out for ("more dramatic", "calmer"): the words after "page 3 … more" or "page 3 … feel". */
const FEEL = '(?:dramatic|calm|calmer|exciting|quiet|quieter|intense|tense|tenser|dynamic|epic|punchy|open|spacious|busy|cinematic|big|bigger)';

/**
 * "lay out page 3 as one big picture", "shuffle page 2", "rearrange the panels", "make the pages more cinematic",
 * "a splash page for the reveal", "a different panel layout", "make page 3 more dramatic", "make page 3 feel bigger".
 * Not "layer" or "outline"; not "grid" alone in a sentence about something else ("the grid of windows") unless it names
 * panels or pages; and words that are layout words only beside pages or panels ("rearrange", "arrangement",
 * "composition", "shuffle", "splash") never count alone: "a flower arrangement", "the fish splash", "the robot
 * shuffles", "rearrange the scenes" are story words.
 */
const LAYOUT_PHRASES: readonly string[] = [
  'lay\\s*-?\\s*outs?',
  'laid out',
  'lay(?:ing)? (?:it|them|this|that|the (?:pages?|panels?|book)|pages? \\d+) out',
  're-?arrange\\w* (?:the |these |those |this |that |its |my |our )?(?:pages?|panels?)',
  '(?:page|panel) (?:arrangements?|compositions?)',
  '(?:arrangements?|compositions?) (?:of|for|on) (?:the |this |that |each |every |its )?(?:pages?|panels?)',
  'shuffle\\w* (?:the |this |that |its |my )?(?:pages?|panels?|layouts?)',
  'splash (?:pages?|panels?|spreads?)',
  'full[- ]page (?:picture|panel|spread)',
  'one big (?:picture|panel|image)',
  'panel (?:grid|shapes?|sizes?)',
  'page (?:family|families|rhythm|pacing|shapes?)',
  '(?:pages?|panels?) (?:more|less) (?:cinematic|varied|bold|calm|dynamic|steady|manga|classic)',
  '(?:more|less) (?:cinematic|dynamic|varied) (?:pages?|panels?|layouts?)',
  // One page's feel: "make page 3 more dramatic", "page 4 should feel calmer", "give page 2 a less busy look".
  `pages? ?\\d+\\b[^.?!\\n]{0,40}?\\b(?:(?:more|less) ${FEEL}|feel (?:(?:more|less) )?${FEEL})`
];

/**
 * How people say it without a layout word: "add a splash", "they all look the same", "the pages are boring", "more
 * action", "make it a webtoon", "vertical scroll". These seat the layout tools; they never make a question to the person a
 * layout question (isLayoutQuestion reads the list above only: "a webtoon or a comic?" is a fair thing to ask).
 */
const PLAIN_PHRASES: readonly string[] = [
  '(?:add|insert|put in|want|need|make (?:it|this|that|page \\d+|panel \\d+)|turn (?:it|this|that|page \\d+|panel \\d+) into|do) (?:in )?(?:a |an |one |another )?(?:big |full |huge )?splash(?! (?:of|in|on|sound|word|sticker|effect))',
  '(?:all |they |pages? |panels? )(?:all )?(?:look|feel|are|seem)s? (?:all )?(?:exactly |kind of |too |so |pretty much )?(?:the same|alike|samey|identical|repetitive|similar|boring|flat|plain|dull)',
  '(?:boring|samey|flat|dull|repetitive) (?:pages?|panels?|layouts?)',
  '(?:more|bigger|less) (?:action|drama|energy|punch|impact)',
  '(?:more|different|another|other|two|three|four|[2-4]) (?:versions?|options?|takes?|ways) (?:of|for|to (?:lay out|show|do)) (?:the |this |that |my )?(?:pages?|layouts?|panels?)',
  'webtoon',
  'vertical[- ]scroll\\w*',
  'scroll(?:s|ing)? (?:down|vertically)'
];

export const LAYOUT_HINT_RE = new RegExp(`\\b(?:${[...LAYOUT_PHRASES, ...PLAIN_PHRASES].map((p) => `(?:${p})`).join('|')})\\b`, 'i');
const LAYOUT_WORD_RE = new RegExp(`\\b(?:${LAYOUT_PHRASES.map((p) => `(?:${p})`).join('|')})\\b`, 'i');

/** A turn about page layouts (the words above). */
export const isLayoutTurn = (text: string | undefined): boolean => !!text && LAYOUT_HINT_RE.test(text);

/** Page, panel or layout words: a question about layouts names at least one (ask_user's layout refusal). */
const LAYOUT_SUBJECT_RE = /\b(?:layouts?|laid out|pages?|panels?|spreads?)\b/i;

/**
 * A question about page layouts (ask_user's refusal, replies.ts layoutAskRefusal): the turn words above, about pages,
 * panels or a layout. "How should Mara lay out the garden?" is a story question.
 */
export const isLayoutQuestion = (text: string | undefined): boolean => !!text && LAYOUT_WORD_RE.test(text) && LAYOUT_SUBJECT_RE.test(text);

/**
 * Words that make a turn about the page design (LAY-5; page-compositions.md § The Originals' designs): "a different page
 * design", "laid out like Hat Shop", "lay it out like The Fox Who Borrowed Tomorrow", "make the pages look like
 * Harbor", "cream paper", "page numbers". The layout group's design half reads this with a Studio Original's title
 * (originalStyles kitTitleIn); "make it look like a dragon" is a drawing ask, so "look like" counts only after pages,
 * the book or the comic.
 */
export const DESIGN_HINT_RE =
  /\b(?:page[- ]designs?|laid out like|lay(?:ing)?\b[^.?!\n]{0,24}?\bout like|(?:pages?|book|comic) (?:to |should |could |would )?looks? like|(?:cream|white|newsprint|kraft|mist) paper|page numbers?|running heads?)\b/i;

/** A turn about the page design (the words above). */
export const isDesignTurn = (text: string | undefined): boolean => !!text && DESIGN_HINT_RE.test(text);
