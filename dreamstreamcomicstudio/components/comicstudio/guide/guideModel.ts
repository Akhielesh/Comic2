// The first-comic coach's model (docs/features/first-comic-coach.md; fn-coach). Pure: the sentence for where the comic
// stands (read from SH-A's stage facts, shared/comic/stage.ts, never a strip of its own), the one-time tip that is due
// now, and where a tip sits on screen. The studio (useCoach), the in-studio guide, the Gallery and the QA scene all
// read it, so they always say the same words.
//
// Words: one plain sentence per stage, the same for every voice except a young creator's (the young voice, or a young
// creator in any voice they picked, as the stage strip words it), which reads them through KID-1's plainCopy
// (KID_WORDS: "panel" becomes "picture"). The Director's own lines are KID-1's studioLine on the
// server; these are the studio's own client strings, worded the way KID-1 words every other one.
//
// The coach says nothing at all while something waits for the person in the conversation: an open question, a live Picked
// card, the Book card, an open approval, a plan of work to approve or resume (chipPolicy's isBlockingCard, plus the live
// Picked card, which holds no chips but is still a choice on screen), looks to pick, a top-up. The card there says what
// to do, and one voice is enough. Tips also never show in a young or simple voice or for a young creator (Simple start
// shows the sentence only). The balloon tip's moment is inside the page editor, so it shows there (inEditor).

import { isBlockingCard } from '../../../shared/comic/chipPolicy';
import type { Card, ComicDoc } from '../../../shared/comic/doc';
import { COMIC_STAGES, STAGE_LABEL, STAGE_PLACE, pageStanding, type ComicStage, type StageFacts, type StageNextKey, type StagePlace } from '../../../shared/comic/stage';
import { plainCopy, type Voice } from '../../../shared/comic/voice';
import { COACH_TIP_IDS, type CoachTipId, type ComicCoachPrefs } from '../../../services/comicVoicePrefs';

export { COACH_TIP_IDS, type CoachTipId } from '../../../services/comicVoicePrefs';

/** Where a first comic stands, in the coach's terms (finer than the five stages where the next step differs). */
export type CoachStep = 'story' | 'style' | 'planning' | 'plan' | 'approve' | 'drawing' | 'fix' | 'publish';

/** One plain sentence per step (balanced wording; a young creator reads it through plainCopy). */
export const COACH_SENTENCES: Readonly<Record<CoachStep, string>> = {
  story: 'Tell the Director your idea. A sentence or two is plenty.',
  style: 'Pick a look for your pictures. Nothing is drawn yet.',
  planning: 'The Director plans your pages next. Nothing is drawn yet.',
  plan: 'Read your plan. Nothing is drawn yet.',
  approve: 'Approve once and your pages draw.',
  drawing: 'Your pages are drawing. Keep talking while they do.',
  fix: 'Tap a panel to fix just that part.',
  publish: 'Read it through, then share it when you’re ready.'
};

/** The step the in-studio guide names for each of the five stages (its "how a comic gets made" list). */
export const STAGE_GUIDE_STEP: Readonly<Record<ComicStage, CoachStep>> = {
  story: 'story',
  style: 'style',
  plan: 'plan',
  draw: 'approve',
  publish: 'publish'
};

const all = (facts: StageFacts): boolean => facts.done.length === COMIC_STAGES.length;

/**
 * The coach's step for these stage facts, or null when the coach has nothing to say: the comic is drawn and published
 * (the coach is done). What waits on the person comes first, as in the strip: an open approval or a plan of work to
 * approve is "Approve once and your pages draw" whatever the stage.
 */
export function coachStepOf(facts: StageFacts): CoachStep | null {
  if (all(facts)) return null;
  if (facts.next === 'review_estimate' || facts.next === 'review_work_plan') return 'approve';
  switch (facts.stage) {
    case 'story':
      return 'story';
    case 'style':
      return 'style';
    case 'plan':
      // A page added to a book that is already drawn (the plan is behind again): the drawn pages are what the person
      // works on, never "Nothing is drawn yet".
      if (facts.drawn > 0) return 'fix';
      return facts.planned > 0 ? 'plan' : 'planning';
    case 'draw':
      // While they draw, they draw: "tap a panel to fix it" comes when the pages have stopped moving.
      if (facts.drawing > 0) return 'drawing';
      return facts.drawn > 0 ? 'fix' : 'approve';
    default:
      return 'publish';
  }
}

/** A step's sentence in this voice (a young creator reads everyday words). */
export const coachSentence = (step: CoachStep, voice: Voice): string => plainCopy(COACH_SENTENCES[step], voice);

// ── Tips ─────────────────────────────────────────────────────────────────────

/** The control a tip points at on tablet and desktop (null: it docks in the coach's row, as on every phone). */
export type TipAnchor = 'read' | 'share' | null;

export interface CoachTipSpec {
  id: CoachTipId;
  /** The in-studio guide's name for it. */
  title: string;
  text: string;
  anchor: TipAnchor;
  /**
   * Its moment is inside the page editor, which covers the studio (a full-screen dialog): it shows in the editor's own
   * hint slot, at the editor's layer, never in the coach row underneath.
   */
  inEditor?: true;
}

/** The four one-time tips, in the order they come. */
export const COACH_TIPS: Readonly<Record<CoachTipId, CoachTipSpec>> = {
  // The row above it already says what to do ("Tap a panel to fix just that part."); the tip says what happens then.
  first_page: { id: 'first_page', title: 'Your first page', text: 'Fixing a panel draws only that panel again. The rest of the page stays as it is.', anchor: null },
  first_balloon: { id: 'first_balloon', title: 'Balloons', text: 'Tap a balloon to change its words, or drag it to move it.', anchor: null, inEditor: true },
  first_read: { id: 'first_read', title: 'Reading', text: 'Read shows your comic the way readers will see it.', anchor: 'read' },
  first_publish: { id: 'first_publish', title: 'Sharing', text: 'Share puts it out when you’re ready. Readers can read it, never change it.', anchor: 'share' }
};

/** A tip's words in this voice. */
export const tipText = (id: CoachTipId, voice: Voice): string => plainCopy(COACH_TIPS[id].text, voice);

/** The tip shows inside the page editor (its hint slot), not in the coach row. */
export const tipInEditor = (id: CoachTipId | null | undefined): boolean => !!id && COACH_TIPS[id].inEditor === true;

/** What the studio shows besides the doc, for the moments that are about the screen (the page editor, the reader). */
export interface TipMoment {
  facts: StageFacts;
  doc: ComicDoc;
  /** The page open in the page editor, if any. */
  editorPageId?: string | null;
  /** The pages are not on screen (the board is closed, or shows another tab): nothing about a page is said yet. */
  pagesHidden?: boolean;
}

const lettered = (doc: ComicDoc, pageId: string | null | undefined): boolean => {
  if (!pageId) return false;
  const page = (Array.isArray(doc?.pages) ? doc.pages : []).find((p) => p?.id === pageId);
  if (!page || !Array.isArray(page.balloons) || !page.balloons.length) return false;
  const standing = pageStanding(doc, page);
  return standing !== 'empty' && standing !== 'planned' && standing !== 'drawing' && standing !== 'failed' && standing !== 'withheld';
};

/** Whether a tip's moment has come. */
export function tipDue(id: CoachTipId, m: TipMoment): boolean {
  const { facts } = m;
  switch (id) {
    case 'first_page':
      return facts.drawn > 0 && facts.drawing === 0 && !m.pagesHidden;
    case 'first_balloon':
      return lettered(m.doc, m.editorPageId);
    case 'first_read':
      // Once the drawing run is over, so the reader shows every page it drew.
      return facts.drawn > 0 && facts.drawing === 0 && (facts.redrawing ?? 0) === 0;
    case 'first_publish':
      return facts.stage === 'publish' && !all(facts) && !facts.paused;
    default:
      return false;
  }
}

/** The last message's cards, if the last message is the Director's (once the person writes, the chat has moved on). */
const liveCards = (doc: Pick<ComicDoc, 'conversation'>): Card[] => {
  const conv = Array.isArray(doc?.conversation) ? doc.conversation : [];
  const last = conv[conv.length - 1];
  return last && last.role === 'assistant' && Array.isArray(last.cards) ? last.cards : [];
};

/** A Picked-for-you card still on screen (its tiles can still change the pick). */
const livePicked = (card: Card): boolean => card.type === 'options' && card.blocking === false && !(Array.isArray(card.answered) && card.answered.length);

/**
 * The conversation holds the person (chipPolicy's blocking rule): an open question, a live Picked card, the Book card,
 * an open approval or an unapproved plan of work.
 */
export function coachQuiet(doc: Pick<ComicDoc, 'gate' | 'workPlan' | 'conversation'>): boolean {
  if (doc?.gate?.status === 'open') return true;
  if (doc?.workPlan?.status === 'proposed') return true;
  return liveCards(doc).some((card) => isBlockingCard(card, doc) || livePicked(card));
}

/** Next steps that are an answer, a yes or a choice the conversation is waiting for. */
const WAITING_NEXT: ReadonlySet<StageNextKey> = new Set<StageNextKey>(['review_estimate', 'review_work_plan', 'resume_work_plan', 'answer_director', 'top_up', 'resume_draft', 'pick_look']);

/** Something waits for the person in the conversation: the coach keeps quiet, its sentence and its tips. */
export const coachWaits = (facts: Pick<StageFacts, 'next'>, doc: Pick<ComicDoc, 'gate' | 'workPlan' | 'conversation'>): boolean => WAITING_NEXT.has(facts.next) || coachQuiet(doc);

/** The first tip whose moment has come and that this account has not seen, in COACH_TIP_IDS order. */
export function nextCoachTip(m: TipMoment, seen: readonly CoachTipId[] = []): CoachTipId | null {
  for (const id of COACH_TIP_IDS) if (!seen.includes(id) && tipDue(id, m)) return id;
  return null;
}

// ── The coach as a whole ─────────────────────────────────────────────────────

export interface CoachInput {
  /** caps.firstComic. */
  firstComic: boolean;
  prefs: ComicCoachPrefs | undefined;
  voice: Voice;
  /**
   * A young creator (an under-13 account, or a young age said in this comic: youngPersonIn, the stage strip's own
   * `young`): whatever voice they picked, the coach words it in everyday words, as the strip above it does, and shows
   * no tips (a young creator's comic starts from Simple start, where the sentence is enough).
   */
  young?: boolean;
  facts: StageFacts | null;
  doc: ComicDoc | null;
  editorPageId?: string | null;
  /** The reader covers the studio: no tip. */
  readerOpen?: boolean;
  /** TipMoment.pagesHidden. */
  pagesHidden?: boolean;
  /**
   * A phone with the chat on screen: the header's own next step and the reply's buttons already say what the coach would,
   * so it says nothing and the conversation keeps the room.
   */
  phoneChat?: boolean;
}

export interface CoachView {
  /** The trail line's step and sentence, or null (no line). */
  step: CoachStep | null;
  sentence: string | null;
  /** The tip due now, or null. */
  tip: CoachTipId | null;
}

const NONE: CoachView = Object.freeze({ step: null, sentence: null, tip: null }) as CoachView;

/** The voice the coach's words follow: a young creator's are everyday words whatever voice they picked (coachView). */
export const coachVoiceOf = (voice: Voice, young: boolean | undefined): Voice => (young ? 'young' : voice);

/**
 * What the coach shows now. Nothing unless this is a first comic and the person has not skipped it, nothing on a
 * handmade book (the Book bench walks its own steps), nothing in a phone's chat (its header and the reply's buttons say the
 * next step), nothing once the comic is published and nothing while something
 * waits for the person in the conversation (coachWaits). Tips only in the balanced and detailed voices and never for a
 * young creator (a young or simple first comic starts from KID-4's Simple start, where the sentence is enough), and
 * never with the reader open.
 */
export function coachView(input: CoachInput): CoachView {
  const { facts, doc } = input;
  if (!input.firstComic || input.prefs?.off || input.phoneChat || !facts || !doc || doc.handmade) return NONE;
  const step = coachStepOf(facts);
  if (!step || coachWaits(facts, doc)) return NONE;
  const voice = coachVoiceOf(input.voice, input.young);
  const sentence = coachSentence(step, voice);
  const tipsOn = voice !== 'young' && voice !== 'simple' && !input.readerOpen;
  const tip = tipsOn ? nextCoachTip({ facts, doc, editorPageId: input.editorPageId, pagesHidden: input.pagesHidden }, input.prefs?.seen ?? []) : null;
  return { step, sentence, tip };
}

/** The prefs after a tip is seen (Got it, its close mark, Esc). */
export const withTipSeen = (prefs: ComicCoachPrefs | undefined, id: CoachTipId): ComicCoachPrefs => ({
  ...prefs,
  seen: COACH_TIP_IDS.filter((t) => t === id || !!prefs?.seen?.includes(t))
});

/** The guide's list: each stage, its sentence, where it is worked, and whether the comic is there now. */
export interface GuideStage {
  stage: ComicStage;
  label: string;
  sentence: string;
  place: StagePlace;
  current: boolean;
  done: boolean;
}

export const guideStages = (facts: StageFacts | null, voice: Voice): GuideStage[] =>
  COMIC_STAGES.map((stage) => ({
    stage,
    label: STAGE_LABEL[stage],
    sentence: coachSentence(STAGE_GUIDE_STEP[stage], voice),
    place: STAGE_PLACE[stage],
    current: !!facts && facts.stage === stage && !all(facts),
    done: !!facts && facts.done.includes(stage)
  }));

// ── Where a tip sits ─────────────────────────────────────────────────────────

export interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

export type TipPlacement = { mode: 'inline' } | { mode: 'anchored'; top: number; left: number; side: 'below' | 'above'; arrowX: number };

/** The tip card's width where it anchors (it never grows past the viewport less its margins). */
export const TIP_WIDTH = 320;
const GAP = 8;
const EDGE = 8;
const ARROW_EDGE = 16;

const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n));

/**
 * Where a tip sits. Phones, a tip with no control and a control that is not on screen: in the coach's own row under the
 * header ('inline'), where it covers nothing (never the composer, never the board's Draw or Redraw). Otherwise below
 * its control (above when there is no room below), its end edge aligned with the control's and kept 8 px inside the
 * viewport, with the arrow over the control's middle.
 */
export function placeTip(input: { anchor: Box | null; viewport: { width: number; height: number }; size: { width: number; height: number }; phone: boolean }): TipPlacement {
  const { anchor, viewport, phone } = input;
  if (phone || !anchor || anchor.width <= 0 || anchor.height <= 0) return { mode: 'inline' };
  const right = anchor.left + anchor.width;
  const bottom = anchor.top + anchor.height;
  if (bottom <= 0 || anchor.top >= viewport.height || right <= 0 || anchor.left >= viewport.width) return { mode: 'inline' };
  const width = Math.min(input.size.width > 0 ? input.size.width : TIP_WIDTH, Math.max(0, viewport.width - 2 * EDGE));
  const height = input.size.height > 0 ? input.size.height : 96;
  const below = bottom + GAP;
  const above = anchor.top - GAP - height;
  const fitsBelow = below + height <= viewport.height - EDGE;
  const side: 'below' | 'above' = fitsBelow || above < EDGE ? 'below' : 'above';
  const top = side === 'below' ? below : above;
  const left = clamp(right - width, EDGE, Math.max(EDGE, viewport.width - width - EDGE));
  const arrowX = clamp(anchor.left + anchor.width / 2 - left, ARROW_EDGE, Math.max(ARROW_EDGE, width - ARROW_EDGE));
  return { mode: 'anchored', top: Math.round(top), left: Math.round(left), side, arrowX: Math.round(arrowX) };
}

/** The selector of a tip's control (the header's Read, the Share button). */
export const ANCHOR_SELECTOR: Readonly<Record<Exclude<TipAnchor, null>, string>> = {
  read: '[data-action="read"]',
  share: '[data-coach-anchor="share"]'
};
