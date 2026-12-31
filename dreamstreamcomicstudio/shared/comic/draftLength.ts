// How many pages a Director draft of an idea plans (server directorDraft.ts runs it; the client quotes it before the
// tap: "Draft it for me" on Home and "Draft page plan" in the studio, docs/features/cost-optimization.md § Planning
// states its cost). One reading on both sides, so the planning price shown is the one the draft is checked against.
// Length words (KID-3, docs/features/simple-creation.md § The right book): "a short story", "a quick comic" and "a
// bedtime story" mean the shape's Short, "a long comic" and "a chapter book" its Long, in every voice — only where the
// person asks for one (never in quoted speech, a script line or "long ago"). A kids book with no length said takes its
// book shape's own length (shared/comic/bookShape.ts, the one owner of book length). Pure: no I/O, no registry import.

import type { BookShape } from './bookShape.js';
import { DEFAULT_FORMAT, type Format } from './doc.js';

/** Short · Medium · Long for grown-ups (owner-tunable; the kids shapes have their own in bookShape.ts). */
export const GROWN_LENGTHS: readonly [number, number, number] = [4, 6, 12];
/** Never more than this many pages unless the person asked (owner decision 5). */
export const UNASKED_MAX = 8;
/** A young creator who asks for more than UNASKED_MAX pages gets at most this many, with one line saying so. */
export const YOUNG_ASK_MAX = 12;

const UNITS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const COUNT_WORDS = [...UNITS, 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen',
  'twenty', ...UNITS.map(unit => 'twenty ' + unit), 'thirty', ...UNITS.map(unit => 'thirty ' + unit), 'forty'];
const COUNT = '(\\d{1,3}|' + [...COUNT_WORDS].reverse().join('|') + ')';
const BOOK = '(?:comic(?: book)?|manga|storybook|picture book|book|story|strip|graphic novel|issue|webtoon)';
// "about 15 pages", "at least 10 pages", "no more than 8 pages": the number is still the one they said.
const ROUGHLY =
  '(?:(?:about|around|roughly|approx|approximately|exactly|at least|at most|up to|maybe|just|only|like|say|a total of|total of|total|max|maximum|maximum of|min|minimum|minimum of|no more than|not more than|no less than) )*';
// What may follow a count that was wished for. "I need 2 pages redrawn" and "2 pages with more action" are about pages
// the comic has; "12 pages including the cover" and "12 pages about a robot" are about the comic.
const LONG_ENOUGH =
  "(?= ?(?:$|[\\n,.;:!?)]|(?:please|long|total|in total|in all|altogether|or so|or less|or more|max|maximum|tops|at most|at least|including|incl|counting|not counting|plus|about|but|so|because|if|then|(?:with|and|without) (?:an? |the |its )?(?:[a-z]+ )?covers?|for (?:it|this|now|me|us|my|our|kids|the (?:comic|book|story)))\\b))";
const WISH = "(?:i|we)(?:'d| would)? (?:want|need|like)(?: (?:it|this|the " + BOOK + ")(?: to (?:be|have))?| to have)?";
const REQUIREMENTS = new RegExp('\\b(?:' + [
  COUNT + ' pages? (?:long )?' + BOOK,
  // "a 6-page bedtime story", "an 8-page short comic": the count names the book with a word or two between.
  COUNT + " page (?:[a-z']+ ){1,2}" + BOOK,
  BOOK + ' (?:in|of|with|across) ' + ROUGHLY + COUNT + ' pages?',
  BOOK + ' ' + ROUGHLY + COUNT + ' pages' + LONG_ENOUGH,
  '(?:in|make it|keep it to|length of|page count of|aim for) ' + COUNT + ' pages?',
  '(?:make|keep) (?:it|this|the ' + BOOK + ') (?:(?:into|to|at|be|in|under) )?' + ROUGHLY + COUNT + ' pages?',
  '(?:create|write|draw|draft|plan|give me|make me) (?:an? )?' + COUNT + ' pages?',
  // A child's own way of asking ("I want 100 pages!"): a plural count after a wish, never "page 3".
  "(?:i want(?: it)?|i'd like(?: it)?|i would like(?: it)?|can it be|can it have) (?:an? )?" + COUNT + ' pages',
  // "I need 12 pages", "it should be about 7 pages", "let's do 12 pages", "make us 10 pages".
  '(?:' + WISH + '|(?:should|must|could|can|will|would|has to|have to|needs to|need to|want to) (?:be|have)|(?:make|give|write|draw|plan) (?:me|us)|(?:do|go for|go with|aim for|keep to)) ' + ROUGHLY + COUNT + ' pages' + LONG_ENOUGH,
  // "page count 10", "total pages: 10", "pages: 10", never "pages 3 and 4".
  '(?:page count|total pages|number of pages|(?<=(?:^|[\\n,.;(]) ?)pages(?= ?[:=]))(?: is| of| to| ?[:=])? ?' + COUNT + '(?= ?(?:$|[\\n.;!?)]|, ?[a-z]))',
  // The message opens with it: "12 pages of a robot learning to dance", "8 pages about my dog".
  '(?<=^ ?)' + ROUGHLY + '(?!(?:[1-3]|one|two|three) )' + COUNT + ' pages(?= (?:about|of an?|of my|on|for) )',
  // A count said as its own clause ("…for my 5-year-old, 8 pages please"), never "she read 40 pages of her diary".
  '(?<=^|\\n|[,.;:!?(] ?|\\b(?:and|just|only|about|around|maybe|exactly) )' + ROUGHLY + COUNT + ' pages?' + LONG_ENOUGH
  // Not a length: "make it 2 pages longer", "write 3 pages more", "give me 2 pages in another style".
].join('|') + ')(?! (?:longer|shorter|more|fewer|less|extra|again|darker|lighter|brighter|redrawn|redone|rewritten|in (?:another|a new|a different|other))\\b|\\w)', 'g');

const normalize = (text: string): string => text.toLowerCase().replace(/[’]/g, "'").replace(/[-‐‑–—]/g, ' ').replace(/[^\S\n]+/g, ' ');

/** The ways a page count is typed, as one: "12pages", "12 pgs", "a 12-pager", "a dozen pages". */
const spelled = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^\S\n]+/g, ' ')
    .replace(/(\d)(?=(?:pages?|pgs?)\b)/g, '$1 ')
    .replace(/(?<=\d ?)pgs?\b/g, 'pages')
    .replace(/\b(?:a )?dozen pages\b/g, '12 pages')
    .replace(/([a-z\d])[ -]pager\b/g, '$1 page comic');

/** A length said as a range ("15-20 pages", "10 to 12 pages", "between 6 and 8 pages"). */
export interface StatedRange {
  min: number;
  max: number;
}

const countOf = (token: string): number => (/^\d/.test(token) ? Number(token) : COUNT_WORDS.indexOf(token) + 1);
const TENS_RE = /\b(twenty|thirty)[-‐‑](?=(?:one|two|three|four|five|six|seven|eight|nine)\b)/g;
const RANGE_RE = new RegExp('\\b(?:between )?' + COUNT + '(?: ?[-‐‑–—] ?| to | till | until | and )' + COUNT + '(?=[ -]?pages?\\b)', 'g');
/** Where a range stands while the length is read: a count of its own that no comic can ask for. */
const RANGE_MARK = 900;
/** The middle of a range, as one page count. */
export const middleOf = (range: StatedRange): number => Math.round((range.min + range.max) / 2);

/** The last length a sentence asks for: one count, or a range with its middle. */
const statedLength = (text: string): { pages: number; range?: StatedRange } | undefined => {
  const ranges: StatedRange[] = [];
  const marked = spelled(text).replace(TENS_RE, '$1 ').replace(RANGE_RE, (said: string, a: string, b: string) => {
    const min = countOf(a);
    const max = countOf(b);
    // "3 and 4 pages" adds up to nothing: "and" is a range only after "between".
    if (!(min >= 1 && max > min) || (/ and /.test(said) && !said.startsWith('between ')) || ranges.length >= 99) return said;
    ranges.push({ min, max });
    return String(RANGE_MARK + ranges.length - 1);
  });
  let format: RegExpMatchArray | undefined;
  for (const match of normalize(marked).matchAll(REQUIREMENTS)) format = match;
  const token = format?.slice(1).find(Boolean);
  if (!token) return undefined;
  const pages = countOf(token);
  const range = ranges[pages - RANGE_MARK];
  return range ? { pages: middleOf(range), range } : { pages };
};

/** The page count a sentence asks for ("a 4-page comic", "make it 8 pages", "I want 100 pages"), the last one said
 *  winning ("a 4 page comic … actually make it 8 pages" asks 8), or undefined. A range asks for its middle ("15-20
 *  pages" asks 18). Ordinary narrative numbers never count. */
export function statedPageCount(text: string): number | undefined {
  return statedLength(text)?.pages;
}

/** The range a sentence asks for, when the last length it names is one ("15-20 pages"); undefined for one count. */
export function statedPageRange(text: string): StatedRange | undefined {
  return statedLength(text)?.range;
}

const NOUN = '(?:comics?|stor(?:y|ies)|books?|storybooks?|picture books?|tales?|strips?|reads?|ones?|versions?|manga|webtoons?|sagas?|adventures?)';
// A word or two between the length and its noun ("a short, funny story"), never a function word ("as long as the story").
const BETWEEN = "(?:(?!(?:as|of|ago|the|and|but|to|in|on|at|for|with|time|way|before|after)\\b)[a-z']+ ){0,2}";
// Where a length is a request: a sentence or clause opening ("A short story about a fox.", "…, a long one"), or after
// asking ("write a short story", "I'd like a long comic", "it should be a quick one"). "He tells a long story" is not.
const ASK = "(?:^|\\n|[.!?,;:(] ?|\\b(?:make|write|draw|create|do|plan|draft|give|want|like|need|just|please|try|be|tell) (?:me |us |it |this )?)(?:(?:an?|one|another) )?";
const SHORT_RE = new RegExp(
  [
    `${ASK}(?:short|quick)(?: and sweet)? ${BETWEEN}${NOUN}\\b(?! by\\b| from\\b)`,
    `${ASK}bedtime (?:stor(?:y|ies)|books?|tales?|comics?|reads?)\\b`,
    '\\b(?:keep|make) (?:it|this|the (?:comic|story|book)) (?:short|quick|brief)\\b',
    '\\b(?:can|could) (?:it|this) be (?:short|quick|shorter)\\b',
    '\\b(?:short and sweet|nice and short)\\b',
    `${ASK}quick read\\b`
  ].join('|'),
  'g'
);
// A book in chapters ("a chapter book", "in chapters"); "chapter 3" or "three chapters and a prologue" tell the story.
const LONG_RE = new RegExp(
  [
    `${ASK}(?:long|longer) ${BETWEEN}${NOUN}\\b`,
    '\\b(?:keep|make) (?:it|this|the (?:comic|story|book)) (?:long|longer)\\b',
    '\\b(?:can|could) (?:it|this) be (?:long|longer)\\b',
    `${ASK}chapter books?\\b`,
    '\\b(?:in|into|with|across|over) (?:a few |several |some |many |multiple |)chapters\\b'
  ].join('|'),
  'g'
);
// The story's own words are never a request: quoted speech, and script lines ("MARLOWE: …", "INT. BAR – NIGHT",
// "PANEL 2", "CAPTION: …"). Idioms that only sound like a length ("it's a long story", "long story short") neither.
// A quote of two words or more is speech; one quoted word ('a "short" comic') is still the person's own.
const QUOTED_RE = /"[^"\n]*\s[^"\n]*"|“[^”\n]*\s[^”\n]*”|«[^»\n]*\s[^»\n]*»/g;
const SCRIPT_LINE_RE = /^[ \t]*(?:(?!(?:NOTE|NB|PS|EDIT|UPDATE|IDEA)\b)[A-Z][A-Z0-9 .'’-]{1,30}(?:\([^)\n]*\))?[ \t]*:|(?:INT|EXT)\.|(?:PAGE|PANEL)[ \t]+\d).*$/gm;
const IDIOM_RE = /\b(?:(?:it|that|this)'s a long story|(?:it|that|this) (?:is|was) a long story|(?:to make a )?long story short)\b/g;
const askedPart = (text: string): string => normalize(text.replace(QUOTED_RE, ' ').replace(SCRIPT_LINE_RE, ' ')).replace(IDIOM_RE, ' ');

/** The length a sentence asks for in words: 'short' ("a short story", "keep it short", "a bedtime story") or 'long'
 *  ("a long comic", "a chapter book"), the last one said winning. Only where it is asked: never "long ago", "chapter
 *  3", "a long past bedtime", a quoted "it's a long story", a script line, or "the short story by …". */
export function lengthWordOf(text: string): 'short' | 'long' | undefined {
  const t = askedPart(text);
  let short = -1;
  let long = -1;
  for (const m of t.matchAll(SHORT_RE)) short = m.index ?? short;
  for (const m of t.matchAll(LONG_RE)) long = m.index ?? long;
  if (short < 0 && long < 0) return undefined;
  return long > short ? 'long' : 'short';
}

/** Every Format field the person can set is still the default (the language aside: it follows the person). */
export const formatUntouched = (format: Partial<Format>): boolean =>
  (Object.keys(DEFAULT_FORMAT) as (keyof Format)[]).every((k) => k === 'language' || format[k] === undefined || format[k] === DEFAULT_FORMAT[k]);

/** The last line of a kind wins: picking a second Original's look after a first one drafts the second look. */
export const lastLine = (idea: string, re: RegExp): RegExpMatchArray | undefined => {
  let last: RegExpMatchArray | undefined;
  for (const match of idea.matchAll(re)) last = match;
  return last;
};

/** The Library's visible format line ("Format: 8-page comic, portrait, left to right."). */
export const LAYOUT_LINE = /^format:[ \t]*[0-9]{1,3}[- ]pages? (comic|manga),[ \t]*(portrait|landscape),[ \t]*(left to right|right to left)\.?[ \t]*$/gim;

/** A young creator's ask above UNASKED_MAX, clamped to YOUNG_ASK_MAX (everyone else gets what they asked). */
export const youngAsk = (asked: number, young: boolean | undefined): number => (young && asked > UNASKED_MAX ? Math.min(asked, YOUNG_ASK_MAX) : asked);

/**
 * The page count a draft of `idea` plans: its (last) format line, else a stated count (a young creator's ask clamped
 * to YOUNG_ASK_MAX), else a length word (the shape's Short or Long, else GROWN_LENGTHS), else — while the format is
 * untouched — the book shape's own length, else the comic's own. Once the book's length was offered (`shape.settled`)
 * the length on the comic is the person's (a tile they picked, or a set-up they undid): neither an earlier length word
 * in the idea ("a bedtime story") nor the shape's own length plans over it; a stated count still does. Never above
 * `maximum`. A handmade book never gets here: its length comes from its words (server draftHandmadeBook).
 */
export function draftPageCount(
  doc: { format: Pick<Format, 'pageCount'> & Partial<Format> },
  idea: string,
  maximum: number,
  shape?: Pick<BookShape, 'pages' | 'lengths' | 'young' | 'settled'> | null
): number {
  const clamp = (n: number) => Math.min(maximum, Math.max(1, Math.round(n)));
  const layout = lastLine(idea, LAYOUT_LINE);
  const asked = statedPageCount(layout?.[0] ?? idea);
  if (asked !== undefined) return clamp(layout ? asked : youngAsk(asked, shape?.young));
  if (layout) return clamp(doc.format.pageCount);
  const word = shape?.settled ? undefined : lengthWordOf(idea);
  const lengths = shape?.lengths ?? GROWN_LENGTHS;
  if (word) return clamp(word === 'short' ? lengths[0] : lengths[2]);
  if (shape && !shape.settled && formatUntouched(doc.format)) return clamp(shape.pages);
  return clamp(doc.format.pageCount);
}
