// How many next-step chips a reply offers, and when it offers none (docs/features/simple-creation.md § Chips).
// Chips never stack under an open question, an open Approve or a plan of work waiting for its Approve: the card is the
// one thing to answer. Otherwise the voice caps them (young 2, simple 2, balanced 3, detailed 4). Pure; the server runs
// a reply's suggestions through it and the client runs whatever it would show.

import { isPageStale, type Card, type ComicDoc, type NextStep } from './doc.js';
import { VOICES, voiceProfile, type Voice } from './voice.js';

/** The chips each voice offers: read from the one profile (voiceProfile), never a second copy of the numbers. */
export const CHIP_CAPS: Readonly<Record<Voice, number>> = Object.fromEntries(VOICES.map((v) => [v, voiceProfile(v).chips])) as Record<Voice, number>;

/** The doc state a card's openness reads (the open gate, the plan of work). */
export type ChipDocView = Pick<ComicDoc, 'gate' | 'workPlan'> | null | undefined;

/** A card that waits for the person's answer (its own buttons are the next step). */
export const isBlockingCard = (card: Card | null | undefined, doc: ChipDocView): boolean => {
  if (!card || typeof card !== 'object') return false;
  switch (card.type) {
    case 'options':
      // A Picked-for-you card reports a choice already made: the chips stay.
      if (card.blocking === false) return false;
      return !(Array.isArray(card.answered) && card.answered.length);
    case 'gate':
      return !!doc?.gate && doc.gate.id === card.gateId && doc.gate.status === 'open';
    case 'work_plan':
      return !card.closed && !!doc?.workPlan && doc.workPlan.id === card.planId && doc.workPlan.status === 'proposed';
    case 'draft_offer':
      return !card.answer;
    case 'conflict':
      return Array.isArray(card.items) && card.items.some((item) => item && !item.resolved);
    default:
      return false;
  }
};

export interface ChipPolicyInput {
  voice: Voice;
  /** The reply's cards (pass only the ones still showing live: a settled card blocks nothing). */
  cards?: readonly (Card | null | undefined)[];
  doc?: ChipDocView;
}

/** The chips a reply may show: none under a blocking card, else the voice's cap (order kept). */
export const chipPolicy = <T>(chips: readonly T[], input: ChipPolicyInput): T[] => {
  if (!Array.isArray(chips) || !chips.length) return [];
  if ((input.cards || []).some((c) => isBlockingCard(c, input.doc))) return [];
  return chips.slice(0, CHIP_CAPS[input.voice] ?? CHIP_CAPS.balanced);
};

// ── "You decide" (docs/features/live-agent.md § You decide) ─────────────────

/** The words the "You decide" chip on an open question sends. */
export const YOU_DECIDE = 'You decide';
const YOU_DECIDE_RE = /^\s*(?:you (?:decide|pick|choose)(?: for me)?|surprise me|up to you|(?:just )?pick (?:one|for me)|dealer'?s choice|whatever you (?:think|like))[\s.!]*$/i;
/** A message that hands the choice to the Director (it picks, says what in one clause and carries on). */
export const isYouDecide = (text: unknown): boolean => typeof text === 'string' && text.length <= 40 && YOU_DECIDE_RE.test(text);

/** The questions only the creator can answer (the server's MUST_ASK): their card names which in `about`. */
export const MUST_ASK_ABOUTS: ReadonlySet<string> = new Set(['photo_person', 'contradiction', 'dialogue_target']);

/**
 * An open question offers the "You decide" chip: never on a Picked card (already decided) or a must-ask (the Director
 * may not guess who is in a photo, which edit wins, or who says a line).
 */
export const offersYouDecide = (card: Card | null | undefined): boolean =>
  !!card && card.type === 'options' && card.blocking !== false && !MUST_ASK_ABOUTS.has(typeof card.about === 'string' ? card.about : '');

// ── The chip table per voice (docs/features/simple-creation.md § Chips) ──────

/** Filler chips no voice offers: they spend a turn without moving the comic on. */
const FILLER_RE = /^(?:make it funnier|add a twist on the last page)$/i;

/** "Pick a look": the free Look picker on the Style tab, in place of the paid "Show me 3 styles" (young and simple). */
export const PICK_A_LOOK: NextStep = { label: 'Pick a look', client: { type: 'open_tab', tab: 'style' }, usd: 0 };
/** "Make another": a new comic (young and simple, once the comic is done). Free. */
export const MAKE_ANOTHER: NextStep = { label: 'Make another', client: { type: 'new_comic' } };
/** "Read it": the reader (a free client step, never words sent to the Director). */
export const READ_IT: NextStep = { label: 'Read it', client: { type: 'open_reader' } };

/** The doc a chip table reads (the live comic; null while none is open). */
export type ChipDocFacts = ComicDoc | null | undefined;

const isStylesStep = (s: NextStep): boolean => s.action?.type === 'render_style_options' || /^show me 3 styles$/i.test(s.label.trim());
const isSheetsStep = (s: NextStep): boolean => s.action?.type === 'render_sheets';
const isReadStep = (s: NextStep): boolean => s.client?.type === 'open_reader' || /^read it$/i.test(s.label.trim());
/** The finished comic's own doc-state chips that "Read it · Make another" stand in for (sharing, updating the copy). */
const isDoneStateStep = (s: NextStep): boolean => isReadStep(s) || s.client?.type === 'open_share' || s.client?.type === 'new_comic';
/** A free studio step that arrived as words only (a reply's legacy text suggestions): it runs as the step, not as a message. */
const knownStep = (s: NextStep): NextStep | undefined =>
  s.action || s.client ? undefined : [PICK_A_LOOK, MAKE_ANOTHER, READ_IT].find((k) => k.label.toLowerCase() === s.label.trim().toLowerCase());

const staleOf = (doc: ComicDoc, page: ComicDoc['pages'][number]): boolean => {
  try {
    return isPageStale(doc, page);
  } catch {
    return false;
  }
};

/**
 * The comic is done for now: every page drawn and up to date, and the cover drawn. A page the creator changed since it
 * was drawn (out of date), or a cover still to draw, is work left, so its chips stay.
 */
export const comicDone = (doc: ChipDocFacts): boolean =>
  !!doc &&
  Array.isArray(doc.pages) &&
  doc.pages.length > 0 &&
  doc.cover?.render?.status === 'ready' &&
  doc.pages.every((p) => !!p && p.render?.status === 'ready' && !!p.render.asset && !staleOf(doc, p));

/**
 * The chips a voice offers, from the steps the studio worked out: fillers go for everyone; young and simple get
 * "Pick a look" (free) instead of "Show me 3 styles", no character sheets before a plan, and, once the comic is done,
 * Read it · Make another in place of its sharing chips. A step the turn added on a done comic (a retry, a fix, words a
 * tap says) stays first, with Read it after it. `stepOf`/`make` let the client run it over its chip models.
 */
export function voiceChips<T>(items: readonly T[], voice: Voice, doc: ChipDocFacts, stepOf: (t: T) => NextStep, make: (s: NextStep) => T): T[] {
  const kept = (items || [])
    .filter((t) => {
      const s = stepOf(t);
      return !!s && typeof s.label === 'string' && !FILLER_RE.test(s.label.trim());
    })
    .map((t) => {
      const known = knownStep(stepOf(t));
      return known ? make(known) : t;
    });
  if (voice !== 'young' && voice !== 'simple') return kept;
  if (comicDone(doc)) {
    const read = kept.find((t) => isReadStep(stepOf(t))) ?? make(READ_IT);
    const extras = kept.filter((t) => !isDoneStateStep(stepOf(t)));
    return extras.length ? [...extras, read] : [read, make(MAKE_ANOTHER)];
  }
  const noPlan = (doc?.planStatus ?? 'none') === 'none';
  const out: T[] = [];
  for (const t of kept) {
    const s = stepOf(t);
    if (noPlan && isSheetsStep(s)) continue;
    const next = isStylesStep(s) ? make(PICK_A_LOOK) : t;
    if (!out.some((o) => stepOf(o).label.toLowerCase() === stepOf(next).label.toLowerCase())) out.push(next);
  }
  return out;
}

/** voiceChips over plain NextSteps (the server's nextStepsFor). */
export const voiceSteps = (steps: readonly NextStep[], voice: Voice, doc: ChipDocFacts): NextStep[] => voiceChips(steps, voice, doc, (s) => s, (s) => s);
