// How many next-step chips a reply offers, and when it offers none (docs/features/simple-creation.md § Chips).
// Chips never stack under an open question, an open Approve or a plan of work waiting for its Approve: the card is the
// one thing to answer. What stays beside a card: "What would you change?" beside an Approve (free, it asks), "Read the
// pages" just written, or page 1 in four looks in its place while no look was chosen (never beside the approval that asks
// exactly that: Read the pages keeps the seat), the way back to the plan these pages
// replaced (comic-studio-v4.md § Writing again), and the person's own notes the Director never read (nothing they wrote is
// dropped without a way to send it). Otherwise a reply offers one main step and one quiet
// other, in every voice; a quiet "Make another" and those notes never count toward the cap. Pure; the server runs a
// reply's suggestions through it and the client runs whatever it would show.

import { sayingPins } from './direct/waiting.js';
import { isPageStale, type AssetRef, type Card, type ComicDoc, type NextStep, type Page } from './doc.js';
import { looksWaiting } from './keptLook.js';
import { pageReason, type PageReason } from './pageStep.js';
import { coverOutOfDate } from './pictureFreshness.js';
import { planButtonPassed, writeAgainOf } from './planAsk.js';
import { REVIEW_MY_COMIC } from './reviewAsk.js';
import { UNREAD_CHECK } from './reviewNotes.js';
import { canServeToOwner } from './safety.js';
import { VOICES, voiceProfile, type Voice } from './voice.js';

/** The chips each voice offers: read from the one profile (voiceProfile), never a second copy of the numbers. */
export const CHIP_CAPS: Readonly<Record<Voice, number>> = Object.fromEntries(VOICES.map((v) => [v, voiceProfile(v).chips])) as Record<Voice, number>;

/** The doc state a card's openness reads (the open gate, the plan of work, the kept plan, the looks and the one in use). */
export type ChipDocView = (Pick<ComicDoc, 'gate' | 'workPlan'> & Partial<Pick<ComicDoc, 'keptPlan' | 'style' | 'pages' | 'cover'>>) | null | undefined;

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
    case 'style_choice':
      // Looks drawn (or drawing) and none used yet: choosing one is the next step.
      return !!doc?.style && looksWaiting({ style: doc.style });
    case 'conflict':
      return Array.isArray(card.items) && card.items.some((item) => item && !item.resolved);
    case 'notice': {
      // "Write the pages again as 8 pages": the one thing to answer until it is tapped (or the pages were replaced).
      const again = writeAgainOf(card);
      return !!again && !planButtonPassed(doc ?? {}, again);
    }
    default:
      return false;
  }
};

export interface ChipPolicyInput<T = unknown> {
  voice: Voice;
  /** The reply's cards (pass only the ones still showing live: a settled card blocks nothing). */
  cards?: readonly (Card | null | undefined)[];
  doc?: ChipDocView;
  /** The step a chip runs (the client's chip models); a chip that is a NextStep itself needs none. */
  stepOf?: (chip: T) => NextStep | null | undefined;
}

/** Asks for the Director's own view of the pages (IDEAS_ASK_RE answers it with the ideas card). Free. */
export const WHAT_WOULD_YOU_CHANGE: NextStep = { label: 'What would you change?', say: 'What would you change?' };
const asksForChange = (s: NextStep | null | undefined): boolean => !!s && s.say === WHAT_WOULD_YOU_CHANGE.say && !s.action;

/** "Fix a page": opens the pages (free). The quiet other beside the next step once a run has drawn. */
export const FIX_A_PAGE: NextStep = { label: 'Fix a page', client: { type: 'open_tab', tab: 'pages' } };
/** "Read the pages": the pages just written, a tap away from the Approve that asks to draw them (free). */
export const READ_THE_PAGES: NextStep = { label: 'Read the pages', client: { type: 'open_tab', tab: 'pages' } };
const isReadPagesStep = (s: NextStep | null | undefined): boolean => s?.label === READ_THE_PAGES.label && opensPages(s);
/** A chip that only brings the pages on screen: nothing to offer while they already are. */
export const opensPages = (s: NextStep | null | undefined): boolean => s?.client?.type === 'open_tab' && s.client.tab === 'pages' && !s.action;
const isFixStep = (s: NextStep): boolean => s.label === FIX_A_PAGE.label && s.client?.type === 'open_tab';
/** "Review my comic": what the checks noted when the pages were drawn, answered in the chat for free. */
export { REVIEW_MY_COMIC };
export { UNREAD_CHECK };
const isReviewStep = (s: NextStep): boolean => (s.say ?? s.label) === REVIEW_MY_COMIC.say && !s.action && !s.client;

/** "See page 1 in 4 looks": the page itself in several looks, with its price (a tap opens the approval). Trying a look that
 *  failed again names its own directions, and is another step. */
const isPageLooksStep = (s: NextStep | null | undefined): boolean => s?.action?.type === 'render_style_options' && !!s.action.pageId && (s.action.presetIds?.length ?? 0) > 1;
/** "Make the cover": the book has none yet (jobs.ts nextStepsFor). */
export const MAKE_THE_COVER = 'Make the cover';
/** "Draw the cover again": the cover shows the old title, look or clothes (jobs.ts nextStepsFor). */
export const DRAW_COVER_AGAIN = 'Draw the cover again';
/** "Redraw the changed pages": pages changed since they were drawn. One alone goes by its number ("Redraw page 2"), and with
 *  some held back it says how many it draws. */
export const REDRAW_CHANGED = 'Redraw the changed pages';
/** The same, where part of it can be drawn again on its own: the pages open, and each change has its own price there. */
export const SEE_WHAT_CHANGED: NextStep = { label: 'See what changed', client: { type: 'open_tab', tab: 'pages' } };
const isSeeChangedStep = (s: NextStep): boolean => s.label === SEE_WHAT_CHANGED.label && opensPages(s);
/**
 * One of those whose reason is gone (an Undo, or drawn another way since): an older reply offers it no more, and a
 * tap never pays for a picture that is right. "Try again" after a drawing asks for another take, and stays.
 */
const isDrawnSince = (s: NextStep | null | undefined, doc: ChipDocView): boolean => {
  const { pages, cover } = doc ?? {};
  if (!s || !pages || !cover) return false;
  try {
    // A spot pinned on a page waits there too, though it puts nothing out of date.
    if (isSeeChangedStep(s)) return pages.length > 0 && !pages.some((p) => isPageStale(doc as ComicDoc, p) || sayingPins(p).length > 0);
    if (!s.action) return false;
    // Changed pages come first: a cover drawn before them may be out of date at once, and paid for twice.
    if (s.action.type === 'render_cover' && (s.label === MAKE_THE_COVER || s.label === DRAW_COVER_AGAIN) && pages.some((p) => isPageStale(doc as ComicDoc, p))) return true;
    if (s.label === DRAW_COVER_AGAIN) return s.action.type === 'render_cover' && cover.render.status === 'ready' && !coverOutOfDate(doc as ComicDoc);
    if (s.action.type !== 'render_pages' || s.action.pageIds || s.action.force || !(s.label === REDRAW_CHANGED || /^Redraw (?:page \d+$|\d+ pages(?: \(|$)|1 page \()/.test(s.label))) return false;
    // It draws whatever waits when it is tapped: the one that names a page goes as soon as that is not exactly that page.
    const waiting = pages.filter((p) => p.panels.length > 0 && (p.render.status !== 'ready' || isPageStale(doc as ComicDoc, p)));
    const named = /^Redraw page (\d+)$/.exec(s.label);
    return named ? waiting.length !== 1 || waiting[0].n !== Number(named[1]) : pages.length > 0 && !waiting.length;
  } catch {
    return false;
  }
};
/** The person has chosen a look: page 1 in four looks is not offered any more, also not by an older reply. */
const lookChosen = (doc: ChipDocView): boolean => !!doc?.style && (doc.style.chosen === true || doc.style.status === 'locked');
/** The approval that is open now already asks for this page in several looks: the chip would only ask the same again. */
const looksAsked = (s: NextStep | null | undefined, doc: ChipDocView): boolean => {
  if (doc?.gate?.status !== 'open' || !isPageLooksStep(s)) return false;
  const asked = doc.gate.action;
  const page = s?.action?.type === 'render_style_options' ? s.action.pageId : undefined;
  return asked?.type === 'render_style_options' && !!page && asked.pageId === page;
};

/** "Keep it": the picture just drawn again stays. The chat answers it on this device (nothing is sent, nothing is spent)
 *  and shows the comic's own next step; an app that does not know it sends the words. */
export const KEEP_IT: NextStep = { label: 'Keep it', say: 'Keep it' };
/** A chip that only makes sense while the picture is still being decided on: Try again, or Go back after an edit. */
const isOtherTake = (s: NextStep): boolean => !!s.action && /^(?:try again|go back)$/i.test(s.label.trim());
/** The chips once the picture is decided (kept, or the earlier one is back): the comic's own next steps come up. */
export const stepsOnceDecided = <T,>(chips: readonly T[], stepOf: (chip: T) => NextStep): T[] => {
  const at = chips.findIndex((c) => isKeepStep(stepOf(c)));
  if (at < 0) return [...chips];
  const next = chips[at + 1];
  return chips.filter((_c, i) => i !== at && !(i === at + 1 && isOtherTake(stepOf(next))));
};
export const isKeepStep = (s: NextStep | null | undefined): boolean => !!s && s.label === KEEP_IT.label && (s.say === undefined || s.say === KEEP_IT.say) && !s.action && !s.client;

/** A note the person wrote while the Director was working, waiting to be sent ("Send my note", "Send note 2"). */
export const isOwnNoteStep = (s: NextStep | null | undefined): boolean => !!s && !!s.say && !s.action && /^send (?:my notes?|note \d+)$/i.test(s.label.trim());

/** A quiet chip ("Make another"): it sits at the end of a finished comic's chips and never counts toward the cap. */
export const isQuietStep = (s: NextStep | null | undefined): boolean => !!s && s.client?.type === 'new_comic';

const asStep = (chip: unknown): NextStep | undefined =>
  chip && typeof chip === 'object' && typeof (chip as NextStep).label === 'string' ? (chip as NextStep) : undefined;

/**
 * A chip about the plan that just landed: "Bring back the 12-page plan" (free), or "Update the plan" where the words ask
 * it. They answer the reply's own sentence, so they show beside the Approve that comes with the new pages.
 */
const isPlanStep = (s: NextStep | null | undefined): boolean => s?.action?.type === 'restore_plan' || (s?.action?.type === 'plan_pages' && s.action.replaces === true);

/** The chips a reply may show: under a blocking card only what stays beside it, else the voice's cap (order kept). */
export const chipPolicy = <T>(offered: readonly T[], input: ChipPolicyInput<T>): T[] => {
  if (!Array.isArray(offered) || !offered.length) return [];
  const stepOf = input.stepOf ?? asStep;
  const chosen = lookChosen(input.doc);
  const chips = offered.filter((c) => !(chosen && isPageLooksStep(stepOf(c))) && !looksAsked(stepOf(c), input.doc) && !isDrawnSince(stepOf(c), input.doc));
  const blocking = (input.cards || []).filter((c) => isBlockingCard(c, input.doc));
  if (blocking.length) {
    const approval = blocking.every((c) => c!.type === 'gate' || c!.type === 'work_plan');
    const change = approval ? chips.find((c) => asksForChange(stepOf(c))) : undefined;
    // One seat beside the Approve: page 1 in four looks while no look was chosen, else the pages to read.
    const beside = approval ? (chips.find((c) => isPageLooksStep(stepOf(c))) ?? chips.find((c) => isReadPagesStep(stepOf(c)))) : undefined;
    return chips.filter((c) => c === change || c === beside || isPlanStep(stepOf(c)) || isOwnNoteStep(stepOf(c)));
  }
  const cap = CHIP_CAPS[input.voice] ?? CHIP_CAPS.balanced;
  let counted = 0;
  return chips.filter((chip) => {
    if (isQuietStep(stepOf(chip)) || isOwnNoteStep(stepOf(chip))) return true;
    counted += 1;
    return counted <= cap;
  });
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

/** "Pick a look": the free Look picker on the Style tab, in every voice until a look is chosen. */
export const PICK_A_LOOK: NextStep = { label: 'Pick a look', client: { type: 'open_tab', tab: 'style' }, usd: 0 };
/** "Make another": a new comic (young and simple, once the comic is done). Free. */
export const MAKE_ANOTHER: NextStep = { label: 'Make another', client: { type: 'new_comic' } };
/** "Read it": the reader (a free client step, never words sent to the Director). */
export const READ_IT: NextStep = { label: 'Read it', client: { type: 'open_reader' } };
/** "Share it": opens Share (free), however the chip reached the chat. */
export const SHARE_IT: NextStep = { label: 'Share it', client: { type: 'open_share' } };
/**
 * "Read to me" (fn-readaloud): the book opens reading itself aloud in the device's own voices (free, nothing leaves the
 * device). Young and simple get it on a finished comic; the client drops it where the device has no voice for the comic.
 */
export const READ_TO_ME: NextStep = { label: 'Read to me', client: { type: 'open_reader', immersive: true, readAloud: true } };

/**
 * The done steps in their one order (the done chips below and the premiere's End card both read it): a young creator
 * hears it first (Read to me · Read it); simple reads first (Read it · Read to me). Make another is the quiet last step.
 */
export const doneSteps = (voice: 'young' | 'simple'): readonly NextStep[] =>
  voice === 'young' ? [READ_TO_ME, READ_IT, MAKE_ANOTHER] : [READ_IT, READ_TO_ME, MAKE_ANOTHER];

/** The doc a chip table reads (the live comic; null while none is open). */
export type ChipDocFacts = ComicDoc | null | undefined;

/** Small samples of looks. "See page 1 in 4 looks" is not one: its pictures are the page, so no free picker stands in for it. */
const isStylesStep = (s: NextStep): boolean => (s.action?.type === 'render_style_options' && !s.action.pageId) || /^show me 3 styles$/i.test(s.label.trim());
const isSheetsStep = (s: NextStep): boolean => s.action?.type === 'render_sheets';
/** "Read to me": the reader opening to read aloud (READ_TO_ME, or those words alone). */
export const isReadToMeStep = (s: NextStep | null | undefined): boolean =>
  !!s && ((s.client?.type === 'open_reader' && s.client.readAloud === true) || (!s.client && !s.action && /^read to me$/i.test(s.label.trim())));
const isReadStep = (s: NextStep): boolean => !isReadToMeStep(s) && (s.client?.type === 'open_reader' || /^read it$/i.test(s.label.trim()));
/** The finished comic's own doc-state chips that "Read it · Make another" stand in for (sharing, updating the copy). */
const isDoneStateStep = (s: NextStep): boolean => isFixStep(s) || isReviewStep(s) || isReadStep(s) || isReadToMeStep(s) || s.client?.type === 'open_share' || s.client?.type === 'new_comic';
/** A free studio step that arrived as words only (a reply's legacy text suggestions): it runs as the step, not as a message. */
const knownStep = (s: NextStep): NextStep | undefined =>
  s.action || s.client ? undefined : [PICK_A_LOOK, MAKE_ANOTHER, READ_IT, READ_TO_ME, SHARE_IT].find((k) => k.label.toLowerCase() === s.label.trim().toLowerCase());

const staleOf = (doc: ComicDoc, page: ComicDoc['pages'][number]): boolean => {
  try {
    return isPageStale(doc, page);
  } catch {
    return false;
  }
};

const isHeldBack = (asset: AssetRef | undefined): boolean => !!asset && !canServeToOwner(asset);
const coverStaleOf = (doc: ComicDoc): boolean => {
  try {
    return coverOutOfDate(doc);
  } catch {
    return false;
  }
};

/**
 * The comic is done for now: every page and the cover drawn and up to date. A page the creator changed since it was
 * drawn, a cover still to draw or one that shows the old clothes, look or title is work left, so its chips stay. A book
 * the person wants without a cover waits for none, and an earlier cover they went back to is their choice. A picture the
 * safety check holds back is on show to nobody, so nothing with one in it is finished.
 */
export const comicDone = (doc: ChipDocFacts): boolean =>
  !!doc &&
  Array.isArray(doc.pages) &&
  doc.pages.length > 0 &&
  (doc.book?.cover === 'none' || (doc.cover?.render?.status === 'ready' && !isHeldBack(doc.cover.render.asset) && !coverStaleOf(doc))) &&
  doc.pages.every((p) => !!p && p.render?.status === 'ready' && !!p.render.asset && !isHeldBack(p.render.asset) && !staleOf(doc, p));

/**
 * Why a drawn page is worth a look, from its own stored check (pageStep.ts pageReason), in everyday words. Null when
 * nothing is left to say, when no check read this picture, and for a safety note (told on its own card, never offered as
 * something to fix).
 */
export const pageFault = (doc: ComicDoc, page: Page): PageReason | null => {
  const { qc } = page.render;
  if (!qc || !qc.checkedAt) return null;
  try {
    const reason = pageReason(doc, page);
    return reason && !reason.readOnly ? reason : null;
  } catch {
    return null;
  }
};

/** The quiet other after a drawing run: the review of a finished book whose checks noted something, else "Fix a page". */
export const fixStepOf = (doc: ComicDoc): NextStep => (comicDone(doc) && doc.pages.some((p) => !!pageFault(doc, p)) ? REVIEW_MY_COMIC : FIX_A_PAGE);

/**
 * The chips a voice offers, from the steps the studio worked out: fillers go for everyone; young and simple get
 * "Pick a look" (free) instead of "Show me 3 styles", no character pictures before a plan, and, once the comic is done,
 * Read to me · Read it · Make another (young) or Read it · Read to me · Make another (simple) in place of its sharing
 * chips; the review the turn brought takes the second seat of the simple voice. A step the turn added on a done comic (a
 * retry, a fix, words a tap says) stays first, with Read it after it. `stepOf`/`make` let the client run it over its chip
 * models.
 */
export function voiceChips<T>(items: readonly T[], voice: Voice, doc: ChipDocFacts, stepOf: (t: T) => NextStep, make: (s: NextStep) => T): T[] {
  const kept = (items || [])
    .filter((t) => {
      const s = stepOf(t);
      return !!s && typeof s.label === 'string' && !FILLER_RE.test(s.label.trim()) && !isDrawnSince(s, doc);
    })
    .map((t) => {
      const known = knownStep(stepOf(t));
      return known ? make(known) : t;
    });
  if (voice !== 'young' && voice !== 'simple') return kept;
  if (comicDone(doc)) {
    const read = kept.find((t) => isReadStep(stepOf(t))) ?? make(READ_IT);
    const extras = kept.filter((t) => !isDoneStateStep(stepOf(t)));
    if (extras.length) return [...extras, read];
    // Done: doneSteps' order (Make another is the quiet last chip, outside the cap), with the turn's own Read it kept.
    const review = voice === 'simple' ? kept.find((t) => isReviewStep(stepOf(t))) : undefined;
    return doneSteps(voice).map((s) => (s === READ_IT ? read : s === READ_TO_ME && review ? review : make(s)));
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
