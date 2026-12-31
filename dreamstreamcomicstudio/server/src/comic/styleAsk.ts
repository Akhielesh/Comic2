// An ask to SEE drawn looks of this comic (stylepick SC-0): "generate 3 of the best style options", "egernate 3
// styles", "show me some looks", "6 looks". The Director answers it with propose_styles (priced, waits for Approve);
// a WHICH-look question ("which style suits this?") and an ask to browse the free presets ("show me the free styles")
// still get the free presets. Pure and deterministic ($0).
//
// A match needs a look noun (looks, styles, styling, common transpositions such as "styels") AND either a count near
// it (digits, two..ten, "a couple" = 2, "a few" / "several" = 3, "some" = 3 next to a see/draw verb) or a see/draw
// verb (typos such as "genrate" / "egernate" included) with a plural or compound noun ("looks", "style options").
// Never: a which/what question without a count or a drawing verb; a negated ask (a negation up to 3 words before the
// verb or the noun, within one comma-separated part: "don't draw styles yet", but "draw 4 styles, no need to be
// fancy" is an ask); a noun qualified by lettering words ("the balloon styles"; "without text" is not one) or by
// browse words ("the free styles", "the styles in the library"); looks already there ("the 3 looks", "those two looks", "I picked 2 styles",
// "show me your looks"; a drawing verb still makes it an ask: "generate the 5 best styles"); or "look"/"style" used as
// a verb ("make her look older", "style it like noir"). Kept in its own module so intents.ts stays untouched.
//
// Also an ask (the whole message is read; the clearest number wins, wherever it stands):
//  - one page in several looks: "page 1 in 4 styles", "page one four ways", "page 1 in noir, manga and watercolor"
//    (the names are counted). The page is returned, so the looks are drawn on it. "An actual page" is page 1.
//  - pictures to judge a look by: "show me 4 sample images", "a reference image for the style". A picture the person
//    brought ("use this reference image") is never one.
//  - near spellings of look, style, image, sample and reference (one slip in the word).
// Not a count: a number of something else ("4 panels in this style", "4 pages in a noir style").

import { PAGE_LOOKS } from '../../../shared/comic/pageLooks.js';
import { foldAccents } from '../../../shared/comic/style/traits.js';

export interface StyleLooksAsk {
  /** Looks to draw, 2–6. */
  count: number;
  /** The ask named a number outside 2–6 (the tool result says so). */
  clamped: boolean;
  /** The number is the person's own ("4 looks"), not the usual one. */
  counted?: true;
  /** The page they want to see in those looks ("page 1 in 4 looks", "an actual page" = 1). Absent: no page was named. */
  page?: number;
  /** The looks the ask names, in their words ("noir", "manga"), when it names two or more. */
  named?: string[];
}

export const MIN_LOOKS = 2;
export const MAX_LOOKS = 6;
export const DEFAULT_LOOKS = 3;
/** One page in several looks: the set drawn when no number is named. */
export const DEFAULT_PAGE_LOOKS = PAGE_LOOKS;

/** Longer text is cut before matching (the noun scan is linear, this keeps it cheap on a pasted script). */
const MAX_CHARS = 2000;

const NOUN_RE = /^(?:looks?|styles?|styling|artstyles?)$/;
const PLURAL_RE = /^(?:looks|styles|artstyles)$/;
/** "style options", "look ideas", "style boards": a compound noun reads as a set of looks even when singular. */
const COMPOUND_RE = /^(?:options?|directions?|boards?|tests?|ideas?|choices?|variations?)$/;
/** A look noun this close to a lettering word is about lettering ("the balloon styles", "lettering style"). */
const QUALIFIER_RE = /^(?:lettering|letters?|balloons?|bubbles?|fonts?|captions?|sfx|texts?|speech)$/;
const QUALIFIER_SPAN = 3;
/** A look noun this close to a browse word is about the free presets ("the free styles", "styles in the library"). */
const BROWSE_RE = /^(?:presets?|free|library|curated|available|existing|catalog|catalogue)$/;
const BROWSE_SPAN = 3;
/** How far before the noun a count may sit ("generate 3 of the best style options"). */
const COUNT_SPAN = 5;

const GENERATE_RE = /^(?:re)?(?:generate|genrate|generte|genarate|gnerate|egernate|geneate|genreate|generat)$/;
/** Verbs that ask for pictures to be made. A which/what question needs one of these (or a count) to be an ask. */
const DRAW_VERB_RE = /^(?:draw|drawing|make|create|render|paint|illustrate|sketch)$/;
/** Softer see verbs: an ask only with a plural or compound noun and no which/what. */
const SEE_VERB_RE = /^(?:show|see|try|explore)$/;
const WH_RE = /^(?:which|what|whats|what's)$/;
/** How far before a verb or the noun a negation reaches ("don't draw", "do not ever make", "no need to draw"). */
const NEGATION_SPAN = 3;

/** "look"/"looks" after one of these is a verb ("make her look older", "it looks great"). */
const LOOK_SUBJECT_RE = /^(?:it|he|she|they|him|her|them|i|you|we|this|that|to|does|do|doesn't|don't|dont|did|didn't|would|should|could|will|can|can't|cant|might|must|everything|everyone)$/;
/** …or before one of these ("looks like", "look better", "looks good"). */
const LOOK_FOLLOW_RE = /^(?:like|at|into|more|less|better|worse|good|great|nice|fine|ok|okay|bad|right|wrong|off|older|younger|bigger|smaller|similar|same|as|amazing|awesome|cool|weird|strange|odd|cute|scary|real|realistic|perfect|beautiful|lovely|darker|lighter|brighter)$/;
/** "style it like noir": "style" before an object pronoun is a verb. */
const STYLE_OBJECT_RE = /^(?:it|them|him|her|this|that|me|us)$/;
/** A digit after one of these is not a count of looks ("page 2", "panel 3"). */
const NOT_A_COUNT_BEFORE_RE = /^(?:page|pages|panel|panels|chapter|issue|part|p|no|number|#)$/;
/** A number after one of these points at looks already there ("the 3 looks", "those two looks", "I picked 2 styles"). */
const REFERS_BEFORE_RE = /^(?:the|those|these|your|my|our|both|all|picked|chose|chosen|liked|loved|kept|locked|drew|drawn|made|generated|tried)$/;
/** "one of 3 styles", "which of 3 looks": a number after "of" in a pick-one phrase points at looks already there. */
const PICK_OF_RE = /^(?:one|any|none|which|each|either|neither|most)$/;
/** A determiner this close before the noun points at looks already there ("show me your looks", "mix the styles"). */
const DETERMINER_RE = /^(?:the|those|these|your|my|our|both|all)$/;
const DETERMINER_SPAN = 2;

/** A number right before one of these counts something else ("4 panels in this style", "8 pages in a noir look"). */
const COUNTS_OTHER_RE = /^(?:pages?|panels?|chapters?|issues?|comics?|books?|characters?|people|persons?|kids?|friends?|balloons?|bubbles?|captions?|words?|lines?|minutes?|colou?rs?|times?|years?|covers?|endings?|scenes?)$/;

const NUMBER_WORDS: Readonly<Record<string, number>> = {
  two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  thre: 3, foru: 4, fuor: 4, fiev: 5
};

/** "page 1 in 4 ways", "page one four different ways". */
const WAYS_RE = /^(?:ways|wasy|wyas)$/;
/** Pictures to judge a look by, once spelling is put right ("sample images", "reference pictures"). */
const PICTURE_RE = /^(?:images?|pictures?|pics?|samples?)$/;
const SAMPLE_RE = /^(?:samples?|references?|examples?|previews?|tests?)$/;
/** A picture the person already has: "use this reference image", "I uploaded a sample image", "match my sample image". */
const BROUGHT_RE = /^(?:attached|uploaded|upload|uploading|sent|added|add|attach|here|heres|here's|use|using|from|match|matching|copy|follow)$/;
const POINTS_AT_RE = /^(?:my|this|that|these|those|the|your|her|his|their)$/;
/** What a sample picture may be of and still be about the look ("a sample image of page 1", "samples for the style"). */
const SAMPLE_OF_RE = /^(?:pages?|looks?|styles?|artstyles?|comics?|books?|story|this|it|how|what|me|us)$/;
/** "Samples" on its own is about pictures only after one of these ("4 samples", "show me samples"; never "voice samples"). */
const BARE_SAMPLES_RE = /^(?:\d{1,2}|two|three|four|five|six|me|us|some|few|couple|several|more|new|different|art|style|look|page|show|see|draw)$/;
/** Asking for something without a drawing verb ("I want 4 sample images", "can I have a sample image"). */
const WANT_RE = /^(?:want|wanna|need|like|have|get)$/;

/** Looks people name in a word. Two or more after "page 1 in …" are an ask to see that page in each. */
const LOOK_NAME_RE = /^(?:noir|manga|anime|watercolou?rs?|webtoon|cartoon|superhero|heroic|retro|riso|woodcut|linocut|cyberpunk|painterly|claire|franco-belgian|vintage|gothic|surreal|minimalist|chibi|storybook|fantasy|deco|brutalist|sumi-e)$/;
/** Materials: two of them are often one look ("ink and pencil"), so only three or more read as a list of looks. */
const MATERIAL_RE = /^(?:ink|pencil|pastels?|chalk|neon|pop|charcoal|crayon|collage|clay|pixel|sketchy|painted|realistic)$/;
/** "3 friends with different looks" is about the people drawn, not the art. */
const PEOPLE_RE = /^(?:characters?|people|friends?|kids?|girls?|boys?|heroes|hero|cast|faces?|hair|outfits?|clothes)$/;

/** One slip apart (a letter missing, added, changed or two swapped). */
const oneSlip = (a: string, b: string): boolean => {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
  if (a.length === b.length) {
    if (a.slice(i + 1) === b.slice(i + 1)) return true;
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
  }
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
};
/** Real words one slip from a look word: never read as one. */
const OTHER_WORDS = new Set([
  'stale', 'stole', 'stoles', 'styled', 'styler', 'stylus', "style's", 'mage', 'mages', 'imaged', 'simple', 'ample', 'sampled', 'sampler', 'examples',
  'pictured', 'referenced', 'preference', 'preferences'
]);
const NEAR: readonly string[] = ['style', 'styles', 'image', 'images', 'picture', 'pictures', 'sample', 'samples', 'reference', 'references', 'example'];
/** "Look" is one letter from too many words (book, lock, cook), so only its own slips count: "loks", "loooks", "lokos". */
const LOOK_SLIP_RE = /^(?:lo+k+s*|loosk|lokos|olooks?|lookz)$/;

/** "stlying", "tehstyle": the start of the word is enough, except for words that are not about looks at all. */
const STYLE_START_RE = /^(?:the|teh|art)?(?:styl|stly|sytl)[a-z]{0,4}$/;
const NOT_STYLE_RE = /^styl(?:us|ist|ish|i[sz]e|o|e[drt])/;

/** The word as meant: a look, style, picture or sample word with one slip put right; any other word as it is. */
const meant = (w: string): string => {
  if (w === 'look' || w === 'looks' || OTHER_WORDS.has(w)) return w;
  if (LOOK_SLIP_RE.test(w)) return /[sz]$/.test(w) || w === 'lokos' || w === 'loosk' ? 'looks' : 'look';
  if (w.length < 4) return w;
  if (/^art-?styles?$/.test(w)) return w;
  if (STYLE_START_RE.test(w) && !NOT_STYLE_RE.test(w)) return w.endsWith('s') ? 'styles' : /[gn]$/.test(w) ? 'styling' : 'style';
  return NEAR.includes(w) ? w : (NEAR.find((n) => oneSlip(w, n)) ?? w);
};

type Count = { n: number; weak: boolean };
/** One sentence: its words, and for each word whether it sits in a negated comma-separated part, and which part that is. */
type Clause = { words: string[]; off: boolean[]; part: number[] };

const words = (text: string): string[] =>
  text
    .split(/[^a-z0-9'#-]+/)
    .flatMap((w) => (/^(?:sumi-e|franco-belgian)$/.test(w) ? [w] : w.split('-')))
    .map((w) => w.replace(/^'+|'+$/g, ''))
    .filter(Boolean)
    .map(meant);

const isDrawVerb = (ws: string[], k: number): boolean =>
  GENERATE_RE.test(ws[k]) || DRAW_VERB_RE.test(ws[k]) || (ws[k] === 'give' && /^(?:me|us)$/.test(ws[k + 1] ?? ''));

/** A negation word ends at k: don't, never, stop, "do not", "not yet", "no need to". */
const negationAt = (ws: string[], k: number): boolean => {
  const w = ws[k];
  if (/^(?:don't|dont|never|stop)$/.test(w)) return true;
  if (w === 'not') return ws[k - 1] === 'do' || ws[k + 1] === 'yet';
  return w === 'to' && ws[k - 1] === 'need' && ws[k - 2] === 'no';
};

/** A part is negated when a negation sits up to NEGATION_SPAN words before one of its verbs or look nouns. */
const negatedPart = (ws: string[]): boolean =>
  ws.some((w, t) => {
    if (!(NOUN_RE.test(w) || isDrawVerb(ws, t) || SEE_VERB_RE.test(w))) return false;
    for (let k = Math.max(0, t - NEGATION_SPAN); k < t; k += 1) if (negationAt(ws, k)) return true;
    return false;
  });

const clauses = (text: string): Clause[] =>
  text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .split(/[.!?;\n]+/)
    .map((sentence) => {
      const out: Clause = { words: [], off: [], part: [] };
      sentence.split(',').forEach((part, n) => {
        const ws = words(part);
        const off = negatedPart(ws);
        for (const w of ws) {
          out.words.push(w);
          out.off.push(off);
          out.part.push(n);
        }
      });
      return out;
    })
    .filter((c) => c.words.length > 0);

/** The number at j when it counts looks: never a page's own number, never a number of something else. */
const numberAt = ({ words: ws, part }: Clause, j: number): number => {
  const w = ws[j] ?? '';
  if ((part[j - 1] === part[j] && NOT_A_COUNT_BEFORE_RE.test(ws[j - 1] ?? '')) || COUNTS_OTHER_RE.test(ws[j + 1] ?? '')) return 0;
  return /^\d{1,2}$/.test(w) ? Number(w) : NUMBER_WORDS[w] || 0;
};

/**
 * The count before the noun at i, or null. A number that points at looks already there ("the 3 looks") is no count
 * unless the sentence asks to draw (a drawing verb and no which/what: "generate the 5 best styles").
 */
const countBefore = (c: Clause, i: number, drawAsk: boolean): Count | null => {
  const ws = c.words;
  for (let j = i - 1; j >= Math.max(0, i - COUNT_SPAN); j -= 1) {
    const w = ws[j];
    const prev = ws[j - 1] ?? '';
    const n = numberAt(c, j);
    if (n) {
      const refers = REFERS_BEFORE_RE.test(prev) || (prev === 'of' && PICK_OF_RE.test(ws[j - 2] ?? ''));
      return refers && !drawAsk ? null : { n, weak: false };
    }
    if (w === 'couple' && prev === 'a') return { n: 2, weak: false };
    if (w === 'few' && prev === 'a') return { n: 3, weak: false };
    if (w === 'several') return { n: 3, weak: false };
    if (w === 'some') return { n: DEFAULT_LOOKS, weak: true };
  }
  return null;
};

const usedAsVerb = (ws: string[], i: number): boolean => {
  const w = ws[i];
  const prev = ws[i - 1] ?? '';
  const next = ws[i + 1] ?? '';
  if (/^looks?$/.test(w)) return LOOK_SUBJECT_RE.test(prev) || LOOK_FOLLOW_RE.test(next);
  if (/^styles?$/.test(w)) return STYLE_OBJECT_RE.test(next);
  return false;
};

const near = (ws: string[], i: number, span: number, test: (w: string, j: number) => boolean): boolean => {
  for (let j = Math.max(0, i - span); j <= Math.min(ws.length - 1, i + span); j += 1) {
    if (j !== i && test(ws[j], j)) return true;
  }
  return false;
};

/** A lettering word right after "without" / "no" leaves the look alone ("3 looks without text", "no speech bubbles"). */
const qualified = (ws: string[], i: number): boolean =>
  near(ws, i, QUALIFIER_SPAN, (w, j) => QUALIFIER_RE.test(w) && !/^(?:without|no)$/.test(ws[j - 1] ?? '') && !/^(?:without|no)$/.test(ws[j - 2] ?? ''));

/** "the free styles", "the available looks", "styles in the library", "the looks you have" ("feel free to" is not). */
const browsing = (ws: string[], i: number): boolean =>
  near(ws, i, BROWSE_SPAN, (w, j) => (BROWSE_RE.test(w) && !(w === 'free' && ws[j + 1] === 'to')) || (j > i && w === 'you' && ws[j + 1] === 'have'));

const ofPeople = (ws: string[], i: number): boolean => ws.slice(Math.max(0, i - 3), i).some((w) => PEOPLE_RE.test(w));

const determined = (ws: string[], i: number): boolean => {
  for (let j = Math.max(0, i - DETERMINER_SPAN); j < i; j += 1) if (DETERMINER_RE.test(ws[j])) return true;
  return false;
};

/** The page the words at k ("page …") name: "page 1", "page one", "the first page", "an actual page" (= 1). */
const pageAt = ({ words: ws, part }: Clause, k: number): number | undefined => {
  if (!/^pages?$/.test(ws[k])) return undefined;
  // "the first page, four looks": a number after a comma is not the page's.
  const next = part[k + 1] === part[k] ? ws[k + 1].replace(/^#/, '') : '';
  const n = /^\d{1,3}$/.test(next) ? Number(next) : next === 'one' ? 1 : NUMBER_WORDS[next] || 0;
  // "the first page 3 ways" is one page in three ways; "page 4 in 3 ways" names page 4.
  const ways = WAYS_RE.test(ws[k + 2] ?? '') || (/^(?:different|other|new)$/.test(ws[k + 2] ?? '') && WAYS_RE.test(ws[k + 3] ?? ''));
  if (n && !ways) return n;
  const before = ws[k - 1] ?? '';
  if (/^(?:first|opening|actual|real|whole|full|one|finished|complete)$/.test(before)) return 1;
  return before === 'a' && (!next || next === 'in') ? 1 : undefined;
};

/**
 * The page the ask at i is about: the nearest one named in its sentence, unless another request stands between them
 * ("draw page 2 and show me 3 looks" asks for looks, and separately for page 2).
 */
const pageFor = (c: Clause, i: number): number | undefined => {
  const ws = c.words;
  let best: { n: number; far: number } | undefined;
  for (let k = 0; k < ws.length; k += 1) {
    const n = pageAt(c, k);
    if (!n) continue;
    const between = ws.slice(Math.min(i, k) + 1, Math.max(i, k));
    const other = between.some((w, x) => /^(?:then|but)$/.test(w) || ((isDrawVerb(between, x) || w === 'show') && !/^(?:it|that|this)$/.test(between[x + 1] ?? '')));
    if (!other && (!best || Math.abs(i - k) < best.far)) best = { n, far: Math.abs(i - k) };
  }
  return best?.n;
};

/** Two or more looks named after one page ("page 1 in noir, manga and watercolor"), in their words. */
const looksNamed = (c: Clause): { at: number; names: string[] } | null => {
  const ws = c.words;
  const pages = ws.flatMap((_, k) => (pageAt(c, k) ? [k] : []));
  // "Page 1 in noir and page 2 in manga" is two drawings; "in noir, not manga" is one look.
  if (pages.length !== 1 || ws.some((w) => /^(?:not|no|instead|without|or)$/.test(w))) return null;
  const from = ws.findIndex((w, i) => i > pages[0] && /^(?:in|as|with)$/.test(w));
  if (from < 0) return null;
  const names: string[] = [];
  let strong = 0;
  for (let i = from + 1; i < ws.length; i += 1) {
    const isName = LOOK_NAME_RE.test(ws[i]);
    if (!isName && !MATERIAL_RE.test(ws[i])) continue;
    // "Noir ink" is one look: two names side by side without a comma or "and" are one.
    if (names.length && i - 1 > from && c.part[i - 1] === c.part[i] && (LOOK_NAME_RE.test(ws[i - 1]) || MATERIAL_RE.test(ws[i - 1]))) names[names.length - 1] += ` ${ws[i]}`;
    else names.push(ws[i]);
    if (isName) strong += 1;
  }
  return names.length >= 3 || (names.length === 2 && strong >= 2) ? { at: from, names } : null;
};

/** "4 sample images", "a reference picture for the style": pictures asked for, never ones the person brought. */
const sampleAt = (ws: string[], i: number): boolean => {
  if (!PICTURE_RE.test(ws[i])) return false;
  const bare = /^samples?$/.test(ws[i]);
  if (bare ? !BARE_SAMPLES_RE.test(ws[i - 1] ?? '') : !SAMPLE_RE.test(ws[i - 1] ?? '')) return false;
  for (let j = Math.max(0, i - 5); j < i; j += 1) {
    if (BROUGHT_RE.test(ws[j]) || (POINTS_AT_RE.test(ws[j]) && i - j <= 3)) return false;
    // "I have 3 sample images" is theirs; "can I have 3 sample images" asks.
    if (ws[j] === 'have' && /^(?:i|we)$/.test(ws[j - 1] ?? '') && !/^(?:can|could|may|should)$/.test(ws[j - 2] ?? '')) return false;
    // "Draw it like a reference image" copies one; "I would like a reference image" asks.
    if (ws[j] === 'like' && !/^(?:would|i'd|we'd|id|i)$/.test(ws[j - 1] ?? '')) return false;
  }
  const after = ws[i + 1] ?? '';
  if (/^(?:of|for)$/.test(after)) return ws.slice(i + 2, i + 6).some((w) => SAMPLE_OF_RE.test(w));
  return true;
};

/** "page 1 four ways": how many ways, when the word at i is "ways" ("4 ways to end it" is no look). */
const waysAt = (ws: string[], i: number): number => {
  if (!WAYS_RE.test(ws[i]) || ws[i + 1] === 'to') return 0;
  const w = ws[/^(?:different|other|new)$/.test(ws[i - 1] ?? '') ? i - 2 : i - 1] ?? '';
  return /^\d{1,2}$/.test(w) ? Number(w) : NUMBER_WORDS[w] || (w === 'few' ? DEFAULT_LOOKS : 0);
};

const result = (n: number, counted: boolean, page?: number, named: string[] = []): StyleLooksAsk => {
  const count = Math.min(MAX_LOOKS, Math.max(MIN_LOOKS, n));
  return { count, clamped: count !== n, ...(counted ? { counted: true as const } : {}), ...(page ? { page } : {}), ...(named.length > 1 ? { named: named.slice(0, MAX_LOOKS) } : {}) };
};

/** The ask to see N drawn looks in this text, or null. The whole message is read: a number said anywhere beats a default. */
export function styleLooksAsk(text: string): StyleLooksAsk | null {
  if (typeof text !== 'string' || !text.trim()) return null;
  const parts = clauses(text.slice(0, MAX_CHARS));
  const live = (c: Clause, test: (k: number) => boolean) => c.words.some((_, k) => !c.off[k] && test(k));
  const drawVerb = parts.some((c) => live(c, (k) => isDrawVerb(c.words, k)));
  const seeVerb = parts.some((c) => live(c, (k) => SEE_VERB_RE.test(c.words[k])));
  const wants = seeVerb || drawVerb || parts.some((c) => live(c, (k) => WANT_RE.test(c.words[k])));
  // What the message asks for so far: `sure` once a number (or named looks) was said for it.
  let heard: { n: number; sure: boolean; page?: number; named?: string[] } | null = null;
  for (const c of parts) {
    const ws = c.words;
    const wh = ws.some((w) => WH_RE.test(w));
    const drawAsk = !wh && live(c, (k) => isDrawVerb(ws, k));
    const found = (i: number, n: number | null, named?: string[]) => {
      const page = pageFor(c, i);
      const next = { n: n ?? (page ? DEFAULT_PAGE_LOOKS : DEFAULT_LOOKS), sure: n !== null };
      heard = {
        ...(!heard || (next.sure && !heard.sure) ? next : { n: heard.n, sure: heard.sure }),
        ...((heard?.page ?? page) ? { page: heard?.page ?? page } : {}),
        ...((named ?? heard?.named) ? { named: named ?? heard?.named } : {})
      };
    };
    for (let i = 0; i < ws.length; i += 1) {
      if (c.off[i]) continue;
      if (waysAt(ws, i) && pageFor(c, i)) found(i, waysAt(ws, i));
      if (wants && sampleAt(ws, i) && !ws.slice(0, i).some((w) => WH_RE.test(w))) {
        const count = countBefore(c, i, drawAsk);
        found(i, count && !count.weak ? count.n : null);
      }
      if (!NOUN_RE.test(ws[i]) || qualified(ws, i) || browsing(ws, i) || ofPeople(ws, i)) continue;
      const count = countBefore(c, i, drawAsk);
      if (!count && usedAsVerb(ws, i)) continue;
      if (count && !count.weak) {
        found(i, count.n);
        continue;
      }
      // "some" or no count: a verb has to ask for pictures, and looks already there need a drawing verb.
      if (wh || determined(ws, i) ? !drawVerb : !(drawVerb || seeVerb)) continue;
      if (count?.weak || PLURAL_RE.test(ws[i]) || COMPOUND_RE.test(ws[i + 1] ?? '')) found(i, null);
    }
    const named = wh || c.off.some(Boolean) ? null : looksNamed(c);
    if (named) found(named.at, named.names.length, named.names);
  }
  const ask = heard as { n: number; sure: boolean; page?: number; named?: string[] } | null;
  if (!ask) return null;
  // The page may stand in a short sentence of its own: "Show me 4 looks. It must be an actual page."
  const alone = parts.filter((c) => c.words.length <= 8 && !c.words.some((_, k) => c.off[k] || isDrawVerb(c.words, k))).map((c) => c.words.map((_, k) => pageAt(c, k)).find(Boolean));
  return result(ask.n, ask.sure, ask.page ?? alone.find(Boolean), ask.named);
}

/** The tool result that sends an ask to see drawn looks to propose_styles (the free preset tools refuse with it). */
export const drawnLooksRedirect = (ask: StyleLooksAsk): string =>
  `The user asked to see drawn looks${ask.page ? ` of page ${ask.page}` : ''}. Call propose_styles with ${ask.page ? `page ${ask.page} and ` : ''}count ${ask.count} (and presetIds or directions only for looks they named${ask.named ? `: ${ask.named.join(', ')}` : ''}). It shows the price and waits for their Approve.`;

/** What a drawing tool draws, in the words people ask for it. */
const ASKED_FOR: Readonly<Record<'sheets' | 'pages' | 'cover', RegExp>> = {
  sheets: /\b(?:characters?|cast|sheets?|turnarounds?|portraits?|places?|locations?)\b/i,
  pages: /\b(?:pages?|everything|the (?:rest|book|comic)|whole|all of (?:it|them))\b/i,
  cover: /\bcovers?\b/i
};

/**
 * "Generate a sample image for me" asks to see looks and nothing else: character pictures, pages or a cover drawn for it
 * would be paid for unasked. Null when the message asks for that drawing too ("draw page 2 and show me 3 looks"), or
 * names somebody it is about (`names`).
 */
export const looksInstead = (userText: string, draws: 'sheets' | 'pages' | 'cover', names: readonly string[] = []): StyleLooksAsk | null => {
  const ask = styleLooksAsk(userText);
  // "Page 1 in 4 looks" says page, and is still about looks.
  if (!ask || (draws === 'pages' && ask.page)) return ask;
  if (ASKED_FOR[draws].test(userText)) return null;
  const said = userText.toLowerCase();
  return names.some((n) => n.trim() && said.includes(n.trim().toLowerCase())) ? null : ask;
};

// ── The name of a look ──

/** Whether the person's message names this look ("make it noir" names Noir ink). */
export const namesLook = (userText: string, name: string): boolean => {
  const said = foldAccents(userText).toLowerCase();
  return (foldAccents(name).toLowerCase().match(/\p{L}{4,}/gu) ?? []).some((w) => said.includes(w));
};
