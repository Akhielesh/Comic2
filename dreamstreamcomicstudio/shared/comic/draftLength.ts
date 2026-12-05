// How many pages a Director draft of an idea plans (server directorDraft.ts runs it; the client quotes it before the
// tap: "Draft it for me" on Home and "Draft page plan" in the studio, docs/features/cost-optimization.md § Planning
// states its cost). One reading on both sides, so the planning price shown is the one the draft is checked against.
// Length words (KID-3, docs/features/simple-creation.md § The right book): "short", "quick" and "bedtime" mean the
// shape's Short, "long" and "chapter" its Long, in every voice. A kids book with no length said takes its book shape's
// own length (shared/comic/bookShape.ts, the one owner of book length). Pure: no I/O, no registry import.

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
const REQUIREMENTS = new RegExp('\\b(?:' + [
  COUNT + ' pages? ' + BOOK,
  BOOK + ' (?:in|of|with|across) ' + COUNT + ' pages?',
  '(?:in|make it|keep it to|length of|page count of|aim for) ' + COUNT + ' pages?',
  '(?:create|write|draw|draft|plan|give me) (?:an? )?' + COUNT + ' pages?',
  // A child's own way of asking ("I want 100 pages!"): a plural count after a wish, never "page 3".
  "(?:i want|i'd like|i would like|can it be|can it have) (?:an? )?" + COUNT + ' pages'
].join('|') + ')\\b', 'g');

const normalize = (text: string): string => text.toLowerCase().replace(/[’]/g, "'").replace(/[-‐‑–—]/g, ' ').replace(/[^\S\n]+/g, ' ');

/** The page count a sentence asks for ("a 4-page comic", "make it 8 pages", "I want 100 pages"), the last one said
 *  winning ("a 4 page comic … actually make it 8 pages" asks 8), or undefined. Ordinary narrative numbers never count. */
export function statedPageCount(text: string): number | undefined {
  let format: RegExpMatchArray | undefined;
  for (const match of normalize(text).matchAll(REQUIREMENTS)) format = match;
  const token = format?.slice(1).find(Boolean);
  if (!token) return undefined;
  return /^\d/.test(token) ? Number(token) : COUNT_WORDS.indexOf(token) + 1;
}

const NOUN = '(?:comics?|stor(?:y|ies)|books?|storybooks?|picture books?|tales?|strips?|reads?|ones?|versions?|manga|webtoons?|sagas?|adventures?)';
const BETWEEN = "(?:[a-z']+ ){0,2}";
const SHORT_RE = new RegExp(
  [
    '\\bbedtime\\b',
    `\\b(?:short|quick)(?: and sweet)? ${BETWEEN}${NOUN}\\b`,
    '\\b(?:keep|make) (?:it|this|the (?:comic|story|book)) (?:short|quick|brief)\\b',
    '\\b(?:short and sweet|nice and short|quick read)\\b'
  ].join('|'),
  'g'
);
// "Chapter" without a number after it ("a chapter book", "with chapters"); "chapter 3" names a part of the story.
const NUMBER_AFTER = '(?! ?(?:\\d|[ivx]+\\b|one\\b|two\\b|three\\b|four\\b|five\\b|six\\b|seven\\b|eight\\b|nine\\b|ten\\b))';
const LONG_RE = new RegExp(
  [
    `\\b(?:long|longer) ${BETWEEN}${NOUN}\\b`,
    '\\b(?:keep|make) (?:it|this|the (?:comic|story|book)) (?:long|longer)\\b',
    `\\bchapters?\\b${NUMBER_AFTER}`
  ].join('|'),
  'g'
);

/** The length a sentence asks for in words: 'short' ("a short story", "keep it short", "bedtime") or 'long' ("a long
 *  comic", "a chapter book"), the last one said winning; undefined for "long ago" or "chapter 3". */
export function lengthWordOf(text: string): 'short' | 'long' | undefined {
  const t = normalize(text);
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
 * untouched — the book shape's own length, else the comic's own. Never above `maximum`. A handmade book never gets
 * here: its length comes from its words (server draftHandmadeBook).
 */
export function draftPageCount(
  doc: { format: Pick<Format, 'pageCount'> & Partial<Format> },
  idea: string,
  maximum: number,
  shape?: Pick<BookShape, 'pages' | 'lengths' | 'young'> | null
): number {
  const clamp = (n: number) => Math.min(maximum, Math.max(1, Math.round(n)));
  const layout = lastLine(idea, LAYOUT_LINE);
  const asked = statedPageCount(layout?.[0] ?? idea);
  if (asked !== undefined) return clamp(layout ? asked : youngAsk(asked, shape?.young));
  if (layout) return clamp(doc.format.pageCount);
  const word = lengthWordOf(idea);
  const lengths = shape?.lengths ?? GROWN_LENGTHS;
  if (word) return clamp(word === 'short' ? lengths[0] : lengths[2]);
  if (shape && formatUntouched(doc.format)) return clamp(shape.pages);
  return clamp(doc.format.pageCount);
}
