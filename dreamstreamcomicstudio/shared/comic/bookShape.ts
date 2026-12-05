// The book a reader gets (KID-3, docs/features/simple-creation.md § The right book). The voice is how the Director
// talks; the book follows the audience: "a bedtime story for my 5-year-old" is a 4-page picture book with big
// pictures, the kids lettering and Read to me on, while the Director still talks to the parent as a grown-up. One
// owner-tunable table (owner decision 5), the single owner of book length: the end-of-turn set-up (server director.ts),
// a Director draft (directorDraft.ts and the client's planning quote, through draftLength.ts), the Shape tiles and the
// BOOK summary line all read it. Grown-ups get null: DEFAULT_FORMAT is unchanged. Pure: no I/O, $0.

import { DEFAULT_FORMAT, type AspectRatio, type ComicDoc, type ComicKind, type Format, type OptionChoice } from './doc.js';
import { GROWN_LENGTHS, LAYOUT_LINE, UNASKED_MAX, YOUNG_ASK_MAX, formatUntouched, lastLine, lengthWordOf, statedPageCount, youngAsk } from './draftLength.js';
import { DEFAULT_LETTERING, type LetteringPresetId } from './lettering/style.js';
import type { DocOp } from './ops.js';
import { isKidsAudience, isLittleKidsAudience } from './safety.js';
import type { Voice } from './voice.js';

export { GROWN_LENGTHS, UNASKED_MAX, YOUNG_ASK_MAX, formatUntouched, lengthWordOf, statedPageCount };

export type BookAudience = 'littleKids' | 'kids';

interface ShapeRow {
  /** 'storybook', or (kids only) whatever the person said: "comic" or "manga". */
  kind: 'storybook';
  /** Only when the person names one ("a comic for kids") does the kind follow their words. */
  kindFromWords: boolean;
  /** The picture-book page. A comic or manga keeps its own shape. */
  aspect: AspectRatio;
  /** Short · Medium · Long. */
  lengths: readonly [number, number, number];
  pages: number;
  /** A young creator's own default. */
  youngPages: number;
  lettering: 'kids';
  /** About this many words a page in all (the writer's budget; panelRules counts them). */
  wordsPerPage: number;
  /** The words saved as the brief's audience when nobody wrote one. */
  audienceWords: string;
  /** "for little kids" (the BOOK line). */
  forWhom: string;
}

/** Owner decision 5 (each value one constant). `grown: null` keeps DEFAULT_FORMAT. */
export const BOOK_SHAPES: Readonly<{ littleKids: ShapeRow; kids: ShapeRow; grown: null }> = {
  littleKids: {
    kind: 'storybook',
    kindFromWords: false,
    aspect: '3:4',
    lengths: [4, 6, 8],
    pages: 4,
    youngPages: 4,
    lettering: 'kids',
    wordsPerPage: 25,
    audienceWords: 'Little kids',
    forWhom: 'little kids'
  },
  kids: {
    kind: 'storybook',
    kindFromWords: true,
    aspect: '3:4',
    lengths: [4, 6, 8],
    pages: 6,
    youngPages: 4,
    lettering: 'kids',
    wordsPerPage: 45,
    audienceWords: 'Kids',
    forWhom: 'kids'
  },
  grown: null
};

/** A picture-book page read aloud takes about this long (the reading minutes on every Length tile). */
export const SECONDS_PER_PAGE = 40;

export interface BookShape {
  audience: BookAudience;
  kind: Extract<ComicKind, 'storybook' | 'comic' | 'manga'>;
  /** The page shape it wants (3:4 for a picture book; a comic or manga keeps DEFAULT_FORMAT's). */
  aspect: AspectRatio;
  lengths: readonly [number, number, number];
  /** The pages it plans: a stated count, else a length word, else the default (never above maxPages). */
  pages: number;
  lettering: 'kids';
  /** Read to me on (the storybook kind; fn-readaloud's ReaderSettings.readAloud). */
  readAloud: boolean;
  wordsPerPage: number;
  /** A young creator (their default and the 12-page clamp). */
  young: boolean;
  /** Where the audience came from: the brief (or the picture-book kind), the person's words, or a young creator. */
  source: 'brief' | 'words' | 'young';
  /** The audience the brief should carry when it has none: from the person's words, or a young creator's book. */
  audiencePatch?: string;
  /** A young creator asked for more than UNASKED_MAX pages: what they asked and what they get. */
  clamped?: { asked: number; pages: number };
}

const GROWN_RE = /\b(?:teens?|teenagers?|young adults?|ya|adults?|grown[- ]?ups?|mature)\b/i;
/** Who a book is for, in the person's words: "for my 5-year-old", "for kids 3–6", "a children's book", "toddlers". */
const FOR_WHOM_RE =
  /\bfor (?:my |our |a |the |young |little |small |)(?:(?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)[- ]?(?:years?|yrs?)[- ]?olds?|kids?|children|child|toddlers?|preschoolers?|little ones|babies|baby|grandkids?|class(?:room)?|students|first graders|kindergartners?)\b(?:\s*(?:aged?|ages?)?\s*\d{1,2}(?:\s*(?:[-–]|to)\s*\d{1,2})?)?/i;
const KIDS_BOOK_RE = /\b(?:kids?'?|children'?s)\s+(?:comic|book|story|storybook|picture book|tale)s?\b|\bpicture book\b|\b(?:toddlers?|preschoolers?|little ones)\b/i;
const AGES_RE = /\b(?:ages?|aged)\s*\d{1,2}(?:\s*(?:[-–]|to)\s*\d{1,2})?\b|\b\d{1,2}[- ]?(?:years?|yrs?)[- ]?olds?\b/i;
/** "A bedtime story for my daughter": a parent's own child, with a bedtime or a picture book to go with it. */
const OWN_CHILD_RE = /\bfor (?:my|our) (?:son|daughter|grandson|granddaughter|niece|nephew|little one)\b/i;

/** The kids audience the person's own words name, or undefined (a teen or grown-up audience names none). */
export const audienceInWords = (text: string): BookAudience | undefined => {
  const t = (text || '').slice(0, 4000).replace(/[’‘]/g, "'");
  if (!t.trim()) return undefined;
  const phrase = FOR_WHOM_RE.exec(t)?.[0] ?? KIDS_BOOK_RE.exec(t)?.[0] ?? AGES_RE.exec(t)?.[0] ?? (/\b(?:bedtime|picture book)\b/i.test(t) ? OWN_CHILD_RE.exec(t)?.[0] : undefined);
  if (!phrase) return undefined;
  if (/\bfor (?:the )?(?:teens?|teenagers?|young adults?|adults?|grown[- ]?ups?)\b/i.test(t)) return undefined;
  const as = { brief: { audience: phrase, notes: [] as string[] }, format: DEFAULT_FORMAT } as unknown as Pick<ComicDoc, 'brief' | 'format'>;
  if (isLittleKidsAudience(as)) return 'littleKids';
  if (isKidsAudience(as) || OWN_CHILD_RE.test(phrase) || /\b(?:grandkids?|class(?:room)?|students|graders|kindergartners?)\b/i.test(phrase)) return 'kids';
  return undefined;
};

/** The audience the brief already names (a kids audience, the storybook kind), 'grown' for a stated older one. */
const briefAudienceOf = (doc: Pick<ComicDoc, 'brief' | 'format'>): BookAudience | 'grown' | undefined => {
  if (isLittleKidsAudience(doc)) return 'littleKids';
  if (isKidsAudience(doc)) return 'kids';
  return GROWN_RE.test(doc.brief?.audience || '') ? 'grown' : undefined;
};

/** The kind the person's words name for a kids book ("a comic for kids" stays a comic). */
const kindInWords = (text: string): 'comic' | 'manga' | 'storybook' | undefined => {
  if (/\bmanga\b/i.test(text)) return 'manga';
  if (/\b(?:picture[- ]?book|storybook)\b/i.test(text)) return 'storybook';
  if (/\b(?:comics?|comic[- ]book|graphic novel)\b/i.test(text)) return 'comic';
  return undefined;
};

/**
 * The book for this comic, this person and these words (`text`: what the person said; the caller joins their recent
 * messages), or null for a grown-up book. A kids audience comes from the brief (isKidsAudience, which includes the
 * storybook kind) or from the words ("for my 5-year-old"); a young creator with no audience stated gets the kids shape
 * with its young default. Pages: a stated count (a young creator's ask above 8 clamped to 12), else a length word,
 * else the default; never above `maxPages`.
 */
export const bookShapeFor = (
  doc: Pick<ComicDoc, 'brief' | 'format'>,
  voice: Voice | undefined,
  text: string,
  opts: { young?: boolean; maxPages?: number } = {}
): BookShape | null => {
  const young = voice === 'young' || !!opts.young;
  const said = `${text || ''}\n${doc.brief?.premise || ''}\n${(doc.brief?.notes || []).join('\n')}`;
  const fromBrief = briefAudienceOf(doc);
  if (fromBrief === 'grown') return null;
  const fromWords = fromBrief ? undefined : audienceInWords(text || '');
  const audience: BookAudience | undefined = fromBrief ?? fromWords ?? (young ? 'kids' : undefined);
  if (!audience) return null;
  const row = BOOK_SHAPES[audience];
  const wordKind = row.kindFromWords ? kindInWords(said) : undefined;
  const kind = doc.format?.kind === 'storybook' ? 'storybook' : wordKind ?? row.kind;
  const max = Math.max(1, opts.maxPages ?? Number.POSITIVE_INFINITY);
  const asked = statedPageCount(text || '');
  const word = lengthWordOf(text || '');
  let pages = young ? row.youngPages : row.pages;
  let clamped: BookShape['clamped'];
  if (asked !== undefined) {
    pages = youngAsk(asked, young);
    if (pages !== asked) clamped = { asked, pages };
  } else if (word) pages = word === 'short' ? row.lengths[0] : row.lengths[2];
  pages = Math.max(1, Math.min(max, pages));
  if (clamped) clamped = { asked: clamped.asked, pages };
  const needsAudience = !(doc.brief?.audience || '').trim() && !fromBrief;
  return {
    audience,
    kind,
    aspect: kind === 'storybook' ? row.aspect : DEFAULT_FORMAT.pageAspect,
    lengths: row.lengths,
    pages,
    lettering: row.lettering,
    readAloud: kind === 'storybook',
    wordsPerPage: row.wordsPerPage,
    young,
    source: fromBrief ? 'brief' : fromWords ? 'words' : 'young',
    ...(needsAudience ? { audiencePatch: row.audienceWords } : {}),
    ...(clamped ? { clamped } : {})
  };
};

/**
 * The book a Director draft of `idea` takes: the server's draft (directorDraft.ts) and the client's planning quote
 * (planningQuote.ts) read the same one, so the quote prices the pages the draft plans. None when the idea carries the
 * Library's format line (that line is the book).
 */
export const draftShape = (
  doc: Pick<ComicDoc, 'brief' | 'format'>,
  voice: Voice | undefined,
  idea: string,
  opts: { young?: boolean; maxPages?: number } = {}
): BookShape | null => (lastLine(idea || '', LAYOUT_LINE) ? null : bookShapeFor(doc, voice, idea || '', opts));

/** About how many minutes `pages` take to read aloud ("about 3 minutes"). */
export const readingMinutes = (pages: number): number => Math.max(1, Math.ceil((Math.max(1, pages) * SECONDS_PER_PAGE) / 60));
export const minutesWords = (pages: number): string => {
  const m = readingMinutes(pages);
  return `about ${m} minute${m === 1 ? '' : 's'}`;
};
export const pagesWords = (pages: number): string => (pages === 1 ? '1 page' : `${pages} pages`);

/** The book in words: "4-page picture book", "6-page comic", "manga". */
export const bookWords = (kind: ComicKind, pages: number): string =>
  `${pages}-page ${kind === 'storybook' ? 'picture book' : kind === 'manga' ? 'manga' : kind === 'webtoon' ? 'webtoon' : kind === 'strip' ? 'strip' : 'comic'}`;

/**
 * The Length tiles (Short · Medium · Long), each a free page-count patch with a page-stack picture and its reading
 * minutes. The comic's own count joins as its own tile when it is none of the three (a young creator's 12, say), so the
 * picked tile is always one of them.
 */
export const lengthTiles = (shape: Pick<BookShape, 'lengths' | 'pages'>, current?: number): OptionChoice[] => {
  const counts: number[] = [...shape.lengths];
  const now = current ?? shape.pages;
  if (!counts.includes(now)) counts.push(now);
  counts.sort((a, b) => a - b);
  return counts.map((n) => ({
    id: `len-${n}`,
    label: pagesWords(n),
    consequence: minutesWords(n),
    visual: { kind: 'pages', count: n },
    action: { type: 'patch', ops: [{ op: 'format', patch: { pageCount: n } }] }
  }));
};

/**
 * The ops that make this comic the shape's book, only what differs: the format (kind, the picture-book page — each
 * drawing maps it to the page model's nearest shape, prompts.ts pageAspectFor — the reading direction a manga needs,
 * the pages), the kids lettering (never over a lettering pick or drawn-in lettering), Read to me on for a picture book
 * (never over the person's own off), and the audience when the brief names none. Empty when it already is that book.
 */
export const applyShapeOps = (doc: Pick<ComicDoc, 'brief' | 'format' | 'letterStyle' | 'reader'>, shape: BookShape): DocOp[] => {
  const ops: DocOp[] = [];
  const f = doc.format;
  const format: Partial<Format> = {};
  if (f.kind !== shape.kind) format.kind = shape.kind;
  if (shape.kind === 'storybook' && f.pageAspect !== shape.aspect) format.pageAspect = shape.aspect;
  if (shape.kind === 'manga' && f.readingDirection !== 'rtl') format.readingDirection = 'rtl';
  if (f.pageCount !== shape.pages) format.pageCount = shape.pages;
  if (Object.keys(format).length) ops.push({ op: 'format', patch: format });
  const ls = doc.letterStyle ?? DEFAULT_LETTERING;
  // 'kids' is one of the Pro looks: stored like any look (a studio commit, as tools.ts does for a Pro lettering tile).
  const kids = shape.lettering as unknown as LetteringPresetId;
  if (ls.auto !== false && f.lettering !== 'in_art' && ls.presetId !== kids) {
    ops.push({ op: 'letter_style', patch: { presetId: kids, auto: true, keepOverrides: true } });
  }
  if (shape.readAloud && doc.reader?.readAloud === undefined) ops.push({ op: 'reader', patch: { readAloud: true } });
  if (shape.audiencePatch && !(doc.brief?.audience || '').trim()) ops.push({ op: 'brief', patch: { audience: shape.audiencePatch } });
  return ops;
};

/** A doc that has not been set up as any book yet: the format untouched, nothing planned, no pages. */
export const shapeOpen = (doc: Pick<ComicDoc, 'format' | 'planStatus' | 'pages'>): boolean =>
  formatUntouched(doc.format) && doc.planStatus === 'none' && !(doc.pages || []).length;

/** The writer's budget for a kids book: about 25 words a page for little kids, 45 for kids; undefined for grown-ups. */
export const wordsPerPageFor = (doc: Pick<ComicDoc, 'brief' | 'format'>): number | undefined => {
  const a = briefAudienceOf(doc);
  return a === 'littleKids' ? BOOK_SHAPES.littleKids.wordsPerPage : a === 'kids' ? BOOK_SHAPES.kids.wordsPerPage : undefined;
};

/**
 * The Director's BOOK line before anything is planned ("BOOK: 4-page picture book for little kids, about 25 words a
 * page; never ask about length."), '' for a grown-up book or once pages are planned (the writer carries the budget
 * then). With `shape` (the book this turn will set up) it says so, so the Director never names it twice or asks.
 */
export const bookLine = (doc: Pick<ComicDoc, 'brief' | 'format' | 'planStatus' | 'pages'>, shape?: BookShape | null): string => {
  if (doc.planStatus !== 'none' || (doc.pages || []).length) return '';
  if (shape && shapeOpen(doc)) {
    return `BOOK: ${bookWords(shape.kind, shape.pages)} for ${BOOK_SHAPES[shape.audience].forWhom}; the studio sets it up free as your turn ends and says so. Don't repeat it or ask about length.`;
  }
  const a = briefAudienceOf(doc);
  if (a !== 'littleKids' && a !== 'kids') return '';
  return `BOOK: ${bookWords(doc.format.kind, doc.format.pageCount)} for ${BOOK_SHAPES[a].forWhom}, about ${BOOK_SHAPES[a].wordsPerPage} words a page; never ask about length.`;
};
