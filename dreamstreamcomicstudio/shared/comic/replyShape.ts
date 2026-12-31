// One calm reply (docs/features/comic-studio-v4.md § One calm reply): what a reply shows, and in which order.
//
// A reply is its words, one main card, at most one main step and one quiet other, and one quiet line (its receipt).
// Several systems may want a card in the same reply; this is the one table that says who gets it:
//
//   never_hide  something the person must see or answer: a question, an approval, a run that stopped, a refused price,
//               a safety notice. Always shown while it is live, first, in the order of FIRST below.
//   main        a view of the comic or of a result. A reply shows one.
//   fold        a view that is somewhere else already (the Book card, the receipt, a chip). It is shown only when it
//               was asked for or carries something the reply has nowhere else.
//
// CARD_PLACE is typed by Card['type'], so a new card type does not compile without a place. A type this build does not
// know, or a feature card from a registry, is `main`: never folded away by an old table.
//
// Pure, and it only ever hides: no word is changed here. The server shapes a reply once, when it writes it; the chat
// (MessageItem) only leaves out what an older reply repeats (hidesOnScreen), on cards that are still live. The first
// load must stay small: stage.ts and the app shell never import this file.

import type { Card, ComicDoc, NextStep } from './doc.js';
import type { Receipt } from './receipt.js';
import { WHAT_WOULD_YOU_CHANGE } from './chipPolicy.js';
import { sentencesOf } from './voice.js';

export { WHAT_WOULD_YOU_CHANGE };

export type CardPlace = 'never_hide' | 'main' | 'fold';

export const CARD_PLACE: Readonly<Record<Card['type'], CardPlace>> = {
  // Must be seen or answered.
  conflict: 'never_hide',
  options: 'never_hide',
  gate: 'never_hide',
  work_plan: 'never_hide',
  publish: 'never_hide',
  credit: 'never_hide',
  model_outage: 'never_hide',
  style_check: 'never_hide',
  notice: 'never_hide',
  source_note: 'never_hide',
  draft_offer: 'never_hide',
  structure_change: 'never_hide',
  share: 'never_hide',
  // The answer to "what is wrong with my comic?": beside an open Approve too, and the only view of its reply.
  review: 'never_hide',
  // One at a time.
  renders: 'main',
  change: 'main',
  style_choice: 'main',
  style_presets: 'main',
  variations: 'main',
  versions: 'main',
  translation: 'main',
  breakdown: 'main',
  plan: 'main',
  handmade_plan: 'main',
  cast: 'main',
  look: 'main',
  refs: 'main',
  research: 'main',
  history: 'main',
  next_issue: 'main',
  collection: 'main',
  // Somewhere else already.
  recap: 'fold',
  ideas: 'fold',
  finishing: 'fold',
  layout_change: 'fold',
  release_look: 'fold'
};

/** The place of a card's type; a type this build does not know is a main card. */
export const cardPlaceOf = (type: string): CardPlace => (Object.prototype.hasOwnProperty.call(CARD_PLACE, type) ? CARD_PLACE[type as Card['type']] : 'main');

/**
 * Which card leads when several want in: safety and stopped runs, then what waits for an answer, then an Approve, then
 * pictures, then pages, then everything else (0 leads).
 */
const FIRST: Partial<Record<Card['type'], number>> = {
  notice: 0,
  credit: 1,
  model_outage: 1,
  conflict: 2,
  style_check: 3,
  options: 3,
  draft_offer: 3,
  structure_change: 3,
  source_note: 3,
  gate: 4,
  work_plan: 4,
  publish: 4,
  share: 5,
  renders: 6,
  change: 6,
  review: 7,
  style_choice: 7,
  style_presets: 7,
  variations: 8,
  versions: 8,
  translation: 8,
  breakdown: 9,
  plan: 9,
  handmade_plan: 9
};
const LATER = 10;

// ── Words the reply already has ──────────────────────────────────────────────

/** Words as compared: no case, marks, quotes or doubled spaces, so a card and a sentence match when they read the same. */
export const sameWordsKey = (s: unknown): string =>
  typeof s === 'string'
    ? s
        .toLowerCase()
        .replace(/[*_`~#>]+/g, '')
        .replace(/[^\p{L}\p{N}%$€£¥]+/gu, ' ')
        .trim()
    : '';

/** The text says all of `words` already, in one run. */
export const saysAlready = (text: string, words: string): boolean => {
  const want = sameWordsKey(words);
  return !!want && ` ${sameWordsKey(text)} `.includes(` ${want} `);
};

/** The words end with the question the card asks, so the card need not print it again. */
export const endsWithQuestion = (text: string, question: string): boolean => {
  const want = sameWordsKey(question);
  return !!want && ` ${sameWordsKey(text)}`.endsWith(` ${want}`);
};

/** The sentences of a reply without one said twice (the first stays). A few words said again ("No, no, no!") are a way
 *  of talking and stay. */
export const withoutRepeats = (text: string): string => {
  const seen = new Set<string>();
  let out = text;
  for (const s of sentencesOf(text)) {
    const key = sameWordsKey(s);
    if (!key || new Set(key.split(' ')).size < 3) continue;
    if (!seen.has(key)) {
      seen.add(key);
      continue;
    }
    const at = out.lastIndexOf(s);
    if (at > 0) out = `${out.slice(0, at).replace(/[ \t]+$/, '')}${out.slice(at + s.length)}`;
  }
  return out.trim();
};

// ── The Book card ────────────────────────────────────────────────────────────

/** The comic's book is on a Book card (offered, being made or paused), so its pages, look and parts are changed there. */
export const hasBookCard = (doc: Pick<ComicDoc, 'workPlan'> | null | undefined): boolean => {
  const plan = doc?.workPlan;
  return !!plan && plan.kind === 'book' && (plan.status === 'proposed' || plan.status === 'running' || plan.status === 'paused');
};

/** What a Picked for you card decided that the Book card has a tile for. */
const ON_BOOK_CARD: ReadonlySet<string> = new Set(['pages', 'length', 'style', 'look']);

const isInfoNotice = (card: Card): card is Extract<Card, { type: 'notice' }> =>
  card.type === 'notice' && card.tone !== 'warn' && card.tone !== 'error' && !(Array.isArray(card.fixes) && card.fixes.length > 0);

/** The change behind the card can be taken back from the reply's receipt. */
const undoOnReceipt = (receipt: Pick<Receipt, 'items'> | undefined): boolean => !!receipt?.items?.some((i) => i.undoable);

export interface ReplyView {
  doc: Pick<ComicDoc, 'workPlan' | 'book'>;
  /** The card can still be answered, or still shows something current (settle.ts). */
  live(card: Card): boolean;
  /** The reply's words, More included. */
  text: string;
  /** The reply's receipt: a card that holds an Undo folds only when the Undo is here too. */
  receipt?: Pick<Receipt, 'items'>;
  /** Folded views the person asked for by name ("what do you know so far?", "what would you change?"). */
  asked?: ReadonlySet<Card['type']>;
}

/** Where one card goes in one reply: its type's place, read against what this card holds and what the reply says. */
export const placeInReply = (card: Card, view: ReplyView): CardPlace => {
  switch (card.type) {
    case 'options':
      // Picked for you: a choice already made. The Book card has its tile; without one, this card is the way to change it.
      if (card.blocking === false) return hasBookCard(view.doc) && ON_BOOK_CARD.has(card.about ?? '') ? 'fold' : 'never_hide';
      return 'never_hide';
    case 'notice':
      if (!isInfoNotice(card)) return 'never_hide';
      return saysAlready(view.text, card.text) ? 'fold' : 'never_hide';
    case 'breakdown':
      // An approval's own page list belongs to the approval.
      if (card.gateId) return 'never_hide';
      return hasBookCard(view.doc) && !view.asked?.has(card.type) ? 'fold' : 'main';
    case 'plan':
      return hasBookCard(view.doc) && !view.asked?.has(card.type) ? 'fold' : 'main';
    case 'structure_change':
      // A proposal waits for a yes. A change already made is on the receipt with its Undo, else its card stays.
      return card.state === 'staged' || !undoOnReceipt(view.receipt) ? 'never_hide' : 'main';
    case 'layout_change':
    case 'release_look':
      return undoOnReceipt(view.receipt) ? 'fold' : 'main';
    case 'finishing':
      // Title ideas or a back-cover text the person asked for are nowhere else.
      return card.titles?.length || card.blurb ? 'main' : 'fold';
    case 'recap':
    case 'ideas':
      return view.asked?.has(card.type) ? 'main' : 'fold';
    default:
      return cardPlaceOf(card.type);
  }
};

/** A card that waits for the person: while one is live, a reply adds pictures only, no other view beside it. */
const WAITS: ReadonlySet<string> = new Set(['conflict', 'options', 'gate', 'work_plan', 'publish', 'draft_offer', 'style_check']);
const waits = (card: Card): boolean => (WAITS.has(card.type) && !(card.type === 'options' && card.blocking === false)) || (card.type === 'structure_change' && card.state === 'staged');
const ASKED_TO_CHOOSE: ReadonlySet<string> = new Set(['style_presets', 'variations', 'research']);
const isPictures = (card: Card): boolean => card.type === 'renders' || card.type === 'change';

const targetKeys = (card: Card): string[] => (card.type === 'renders' ? (card.targets || []).map((t) => `${t.kind}:${'id' in t ? t.id : ''}`) : []);

const lead = (card: Card, view: ReplyView): number => {
  // An info line with words of its own never leads: it sits under what it is about.
  if (card.type === 'notice' && isInfoNotice(card)) return LATER;
  if (card.type === 'options' && card.blocking === false) return LATER;
  // An approval's own page list comes right with it, in the order it was made.
  if (card.type === 'breakdown' && card.gateId) return FIRST.gate!;
  return FIRST[card.type] ?? LATER;
};

/**
 * What a reply shows (`main`, in the order it shows it) and what it leaves out (`folded`). `main` holds every live
 * never_hide card and at most one main card: none but pictures beside a review of the comic or while something waits for
 * an answer (beside the Book card, also the looks, layouts or findings the person asked for). Several runs started
 * by one reply each keep their own progress card, unless a later card already shows the same pictures.
 */
export const shapeCards = (cards: readonly Card[], view: ReplyView): { main: Card[]; folded: Card[] } => {
  const list = (Array.isArray(cards) ? cards : []).filter((c): c is Card => !!c && typeof c === 'object' && typeof c.type === 'string');
  const place = new Map(list.map((c) => [c, placeInReply(c, view)] as const));
  const order = (a: Card, b: Card) => lead(a, view) - lead(b, view) || list.indexOf(a) - list.indexOf(b);
  const must = list.filter((c) => place.get(c) === 'never_hide' && view.live(c));
  const waiting = must.some(waits);
  // Beside the Book card alone, what the person asked to choose from stays too: looks (the Book card waits in one line
  // until one is picked), layouts, and what was looked up.
  const besideBook = waiting && must.every((c) => !waits(c) || c.type === 'work_plan');
  const reviewed = must.some((c) => c.type === 'review');
  const wanting = list.filter((c) => place.get(c) === 'main' && ((!waiting && !reviewed) || isPictures(c) || (besideBook && ASKED_TO_CHOOSE.has(c.type)))).sort(order);
  const shown = wanting.slice(0, 1);
  if (shown[0]?.type === 'renders') {
    const covered = new Set(targetKeys(shown[0]));
    for (const card of wanting.slice(1)) {
      const keys = targetKeys(card);
      if (!keys.length || keys.every((k) => covered.has(k))) continue;
      shown.push(card);
      keys.forEach((k) => covered.add(k));
    }
  }
  const main = [...must, ...shown].sort(order);
  return { main, folded: list.filter((c) => !main.includes(c)) };
};

/** The one chip a folded view leaves behind, so what it held is a tap away (null: it is somewhere else already). */
export const foldedStep = (card: Card): NextStep | null => {
  switch (card.type) {
    case 'ideas':
      return WHAT_WOULD_YOU_CHANGE;
    case 'breakdown':
    case 'plan':
    case 'layout_change':
      return { label: 'See the pages', client: { type: 'open_tab', tab: 'pages' } };
    case 'cast':
      return { label: 'See the characters', client: { type: 'open_tab', tab: 'cast' } };
    case 'look':
    case 'style_choice':
    case 'style_presets':
      return { label: 'See the look', client: { type: 'open_tab', tab: 'style' } };
    case 'release_look':
      return { label: 'See the cover', client: { type: 'open_tab', tab: 'cover' } };
    default:
      return null;
  }
};

/** Brings the open Book card into view (free: nothing is sent). */
export const SEE_YOUR_BOOK: NextStep = { label: 'See your book', client: { type: 'show_book' } };

/**
 * What the chat leaves out of a reply it did not shape (one written before this table, or by a background message): only
 * an info line whose words the reply already says, and a recap or ideas card beside an open question or Approve. Nothing
 * else is hidden on screen, and never a card that must be seen.
 */
export const hidesOnScreen = (card: Card, view: { text: string; waiting: boolean }): boolean => {
  if (card.type === 'notice') return isInfoNotice(card) && saysAlready(view.text, card.text);
  return (card.type === 'recap' || card.type === 'ideas') && view.waiting;
};
