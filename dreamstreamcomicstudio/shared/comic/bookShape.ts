// The book a reader gets (KID-3, docs/features/simple-creation.md § The right book). The voice is how the Director
// talks; the book follows the audience: "a bedtime story for my 5-year-old" is a 4-page picture book with big
// pictures, the kids lettering and Read to me on, while the Director still talks to the parent as a grown-up. One
// owner-tunable table (owner decision 5), the single owner of book length: the end-of-turn set-up (server director.ts),
// a Director draft (directorDraft.ts and the client's planning quote, through draftLength.ts), the Shape tiles and the
// BOOK summary line all read it. Grown-ups get null: DEFAULT_FORMAT is unchanged. Pure: no I/O, $0.

import { DEFAULT_FORMAT, type AspectRatio, type Card, type ComicDoc, type ComicKind, type Format, type OptionChoice } from './doc.js';
import { GROWN_LENGTHS, LAYOUT_LINE, UNASKED_MAX, YOUNG_ASK_MAX, formatUntouched, lastLine, lengthWordOf, statedPageCount, youngAsk } from './draftLength.js';
import { DEFAULT_LETTERING, type LetteringPresetId } from './lettering/style.js';
import { defaultLayoutFormat, hasStartingFamily } from './composition/family.js';
import { PRO_EDIT_OPS_PATCHABLE, type DocOp } from './ops.js';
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
  /** The owner's lettering for a kids book: the Pro 'kids' look (shapeLettering says which look is stored today). */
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

/** Every book length a shape offers, shortest first: the Book card's Length tiles and the server's shorter book that
 *  fits (workPlan.ts shortBookOf) both read this one list, so a change to a shape's lengths reaches both. */
export const BOOK_LENGTHS: readonly number[] = [...new Set([...BOOK_SHAPES.littleKids.lengths, ...BOOK_SHAPES.kids.lengths])].sort((a, b) => a - b);

/** The counts a Length picker offers: `lengths`, with the comic's own count joining when it is none of them (a young
 *  creator's 12, say), so the picked tile is always one of them. Shortest first. */
export const lengthCounts = (lengths: readonly number[], current: number): number[] =>
  [...new Set([...lengths, current].filter((n) => Number.isFinite(n) && n > 0))].sort((a, b) => a - b);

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
  /** The lettering it sets (shapeLettering: the free 'storybook' look until Pro looks may be written). */
  lettering: ShapeLettering;
  /** Read to me starts on: the storybook kind's own default (readAloudOf), so nothing is stored for it. */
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
  /**
   * The book's length was offered on this comic already (a How long card, or any question about its length): the
   * person has seen it, so a length they picked again or a set-up they undid is theirs. The shape still says who the
   * book is for, but never sets it up or plans its own length again (setUpBook, a draft, the BOOK line).
   */
  settled?: boolean;
}

/** The lettering a kids book stores. The Pro 'kids' look obeys the switch the Director's own lettering tool and every
 *  client write obey (ops.ts PRO_EDIT_OPS_PATCHABLE): until it flips, the book gets the free 'storybook' look, which
 *  the automatic follow keeps (presetForComic) and Redo on the set-up's receipt can write back. */
export type ShapeLettering = 'kids' | 'storybook';
export const shapeLettering = (wish: 'kids', proLooks: boolean = PRO_EDIT_OPS_PATCHABLE): ShapeLettering => (proLooks ? wish : 'storybook');

const isLengthCard = (c: Card): boolean => c.type === 'options' && c.about === 'pages';

/** A length was offered on this comic (a Picked "How long" card or a question about its length, in the thread or in
 *  this turn's `cards`): the person has seen it, so the shape never sets the book up or plans its own length again. */
export const lengthOffered = (doc: Partial<Pick<ComicDoc, 'conversation'>>, cards: readonly Card[] = []): boolean =>
  cards.some(isLengthCard) || (doc.conversation || []).some((m) => (m.cards || []).some(isLengthCard));

const GROWN_RE = /\b(?:teens?|teenagers?|young adults?|ya|adults?|grown[- ]?ups?|mature)\b/i;
const AGE_WORD = '(?:\\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)';
// "for" after these names who the story is about, never who reads it ("police search for a 6-year-old").
const NOT_A_READER = String.raw`(?<!\b(?:search(?:es|ed|ing)?|look(?:s|ed|ing)?|hunt(?:s|ed|ing)?|wait(?:s|ed|ing)?|ask(?:s|ed|ing)?|fight(?:s|ing)?|fought|car(?:e|es|ed|ing)|pray(?:s|ed|ing)?|cr(?:y|ies|ied|ying)|mourn(?:s|ed|ing)?|griev(?:e|es|ed|ing)|reach(?:es|ed|ing)?|call(?:s|ed|ing)?|kill(?:s|ed|ing)?|die(?:s|d)?|dying|liv(?:e|es|ed|ing)|work(?:s|ed|ing)?|babysit(?:s|ting)?|ransom|reward|custody|responsible|blamed?|framed?)\s)`;
/** A school group that is young readers ("my kindergarten class", "our 2nd grade students"); a bare "class" or
 *  "students" names no age ("my class reunion", "my students about thermodynamics"). */
const SCHOOL = String.raw`(?:kindergarten|preschool|pre-?k|nursery|reception|primary(?: school)?|elementary(?: school)?|(?:first|second|third|fourth|fifth|1st|2nd|3rd|4th|5th)[- ]grade|grade (?:one|two|three|four|five|[1-5])|year (?:one|two|three|four|[1-4]))[- ](?:class(?:room)?|students|pupils|kids)`;
/** Who a book is for, in the person's words: "for my 5-year-old", "for kids 3–6", "for toddlers", "for babies". */
const FOR_WHOM_RE = new RegExp(
  String.raw`${NOT_A_READER}\bfor (?:my |our |a |the |young |little |small |)(?:${AGE_WORD}[- ]?(?:years?|yrs?)[- ]?olds?|kids?|children|child|toddlers?|preschoolers?|little ones|babies|grandkids?|first graders|kindergartners?|${SCHOOL})\b(?:\s*(?:aged?|ages?)?\s*\d{1,2}(?:\s*(?:[-–]|to)\s*\d{1,2})?)?`,
  'i'
);
/** A kids book by name: "a kids' comic", "a children's book", "a picture book", "a toddler book". */
const KIDS_BOOK_RE = /\b(?:kids'?|kid's|children'?s)\s+(?:comic|book|story|storybook|picture book|tale)s?\b|\bpicture book\b|\b(?:toddler|preschool|preschooler|kindergarten)s?'?\s+(?:comic|book|story|storybook|picture book|tale)s?\b/i;
/** An age as a reading level ("ages 4–6", "ages 5+", "for ages 6", "readers aged 7"), never a character's age. */
const AGES_RE = /\bages?\s*\d{1,2}\s*(?:(?:[-–]|to)\s*\d{1,2}|\+|and up)|\b(?:for|readers?|kids|children|audience)\s+(?:aged?|ages?)\s*\d{1,2}\b/i;
/** "A bedtime story for my daughter": a parent's own child, with a bedtime or a picture book to go with it. */
const OWN_CHILD_RE = /\bfor (?:my|our) (?:son|daughter|grandson|granddaughter|niece|nephew|little one|baby|toddler)\b/i;

/**
 * The kids audience the person's own words name as the book's READER, or undefined. A story's subject is not its
 * reader: a character's age ("a 7-year-old haunted by her twin"), a passing "toddlers", "my class reunion" or "for my
 * students about thermodynamics" name none, and a teen or grown-up audience names none.
 */
export const audienceInWords = (text: string): BookAudience | undefined => {
  const t = (text || '').slice(0, 4000).replace(/[’‘]/g, "'");
  if (!t.trim()) return undefined;
  const phrase = FOR_WHOM_RE.exec(t)?.[0] ?? KIDS_BOOK_RE.exec(t)?.[0] ?? AGES_RE.exec(t)?.[0] ?? (/\b(?:bedtime|picture book)\b/i.test(t) ? OWN_CHILD_RE.exec(t)?.[0] : undefined);
  if (!phrase) return undefined;
  if (/\bfor (?:the )?(?:teens?|teenagers?|young adults?|adults?|grown[- ]?ups?)\b/i.test(t)) return undefined;
  const as = { brief: { audience: phrase, notes: [] as string[] }, format: DEFAULT_FORMAT } as unknown as Pick<ComicDoc, 'brief' | 'format'>;
  if (isLittleKidsAudience(as)) return 'littleKids';
  if (isKidsAudience(as) || OWN_CHILD_RE.test(phrase) || /\b(?:grandkids?|class(?:room)?|students|pupils|graders|kindergartners?)\b/i.test(phrase)) return 'kids';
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
  doc: Pick<ComicDoc, 'brief' | 'format'> & Partial<Pick<ComicDoc, 'conversation'>>,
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
    lettering: shapeLettering(row.lettering),
    readAloud: kind === 'storybook',
    wordsPerPage: row.wordsPerPage,
    young,
    source: fromBrief ? 'brief' : fromWords ? 'words' : 'young',
    ...(needsAudience ? { audiencePatch: row.audienceWords } : {}),
    ...(clamped ? { clamped } : {}),
    ...(lengthOffered(doc) ? { settled: true } : {})
  };
};

/**
 * The book a Director draft of `idea` takes: the server's draft (directorDraft.ts) and the client's planning quote
 * (planningQuote.ts) read the same one, so the quote prices the pages the draft plans. None when the idea carries the
 * Library's format line (that line is the book).
 */
export const draftShape = (
  doc: Pick<ComicDoc, 'brief' | 'format'> & Partial<Pick<ComicDoc, 'conversation'>>,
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
/** The same with its article, as a sentence says it: "a 4-page picture book", "an 8-page comic", "an 11-page manga". */
export const aBookWords = (kind: ComicKind, pages: number): string => {
  const n = String(Math.max(1, Math.round(pages)));
  return `${/^8/.test(n) || n === '11' || n === '18' ? 'an' : 'a'} ${bookWords(kind, pages)}`;
};

/**
 * The Length tiles (Short · Medium · Long), each a free page-count patch with a page-stack picture and its reading
 * minutes. The comic's own count joins as its own tile when it is none of the three (a young creator's 12, say), so the
 * picked tile is always one of them.
 */
export const lengthTiles = (shape: Pick<BookShape, 'lengths' | 'pages'>, current?: number): OptionChoice[] =>
  lengthCounts(shape.lengths, current ?? shape.pages).map((n) => ({
    id: `len-${n}`,
    label: pagesWords(n),
    consequence: minutesWords(n),
    visual: { kind: 'pages', count: n },
    action: { type: 'patch', ops: [{ op: 'format', patch: { pageCount: n } }] }
  }));

/**
 * The ops that make this comic the shape's book, only what differs: the format (kind, the picture-book page — each
 * drawing maps it to the page model's nearest shape, prompts.ts pageAspectFor — the reading direction a manga needs,
 * the pages), the kids book's lettering (never over a lettering pick or drawn-in lettering), and the audience when the
 * brief names none. Read to me needs no op: a picture book reads aloud by its kind (readAloudOf), and switching the
 * kind later lets it follow. Empty when it already is that book.
 */
export const applyShapeOps = (doc: Pick<ComicDoc, 'brief' | 'format' | 'letterStyle'>, shape: BookShape): DocOp[] => {
  const ops: DocOp[] = [];
  const f = doc.format;
  const format: Partial<Format> = {};
  if (f.kind !== shape.kind) format.kind = shape.kind;
  if (shape.kind === 'storybook' && f.pageAspect !== shape.aspect) format.pageAspect = shape.aspect;
  if (shape.kind === 'manga' && f.readingDirection !== 'rtl') format.readingDirection = 'rtl';
  if (f.pageCount !== shape.pages) format.pageCount = shape.pages;
  // A kids book lays out like one, unless somebody chose how its pages look.
  if (f.layoutFamily && hasStartingFamily(f)) {
    const next = defaultLayoutFormat(shape.kind, true);
    if (next.layoutFamily !== f.layoutFamily || next.layoutVariety !== f.layoutVariety) Object.assign(format, next);
  }
  if (Object.keys(format).length) ops.push({ op: 'format', patch: format });
  const ls = doc.letterStyle ?? DEFAULT_LETTERING;
  // A Pro look ('kids') travels as a LetteringPresetId at runtime (lettering/style.ts); shapeLettering returns it only
  // once Pro looks may be written, so the receipt's Redo can always write this back.
  const look = shape.lettering as LetteringPresetId;
  if (ls.auto !== false && f.lettering !== 'in_art' && ls.presetId !== look) {
    ops.push({ op: 'letter_style', patch: { presetId: look, auto: true, keepOverrides: true } });
  }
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
  if (shape && !shape.settled && shapeOpen(doc)) {
    return `BOOK: ${bookWords(shape.kind, shape.pages)} for ${BOOK_SHAPES[shape.audience].forWhom}; the studio sets it up free this turn and says so. Don't repeat it or ask about length.`;
  }
  const a = briefAudienceOf(doc);
  if (a !== 'littleKids' && a !== 'kids') return '';
  return `BOOK: ${bookWords(doc.format.kind, doc.format.pageCount)} for ${BOOK_SHAPES[a].forWhom}, about ${BOOK_SHAPES[a].wordsPerPage} words a page; never ask about length.`;
};
