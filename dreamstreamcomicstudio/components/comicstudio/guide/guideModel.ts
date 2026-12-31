// The first-comic coach's model (docs/features/first-comic-coach.md; fn-coach). Pure: the sentence for where the comic
// stands (read from SH-A's stage facts, shared/comic/stage.ts, never a strip of its own) and the one-time tip that is due
// now. The studio (useCoach), the in-studio guide, the Gallery and the QA scene all read it, so they always say the same
// words.
//
// Words: one plain sentence per stage, the same for every voice except a young creator's (the young voice, or a young
// creator in any voice they picked, as the stage strip words it), which reads them through KID-1's plainCopy
// (KID_WORDS: "panel" becomes "picture"). The Director's own lines are KID-1's studioLine on the
// server; these are the studio's own client strings, worded the way KID-1 words every other one.
//
// One line of help at most, and never a second answer to "what now?":
//   - nothing in the row while the chat is on screen: the reply's own buttons and the strip say the next step;
//   - nothing at all while something waits for the person in the conversation: an open question, a live Picked card, the
//     Book card, an open approval, a plan of work to approve or resume (chipPolicy's isBlockingCard, plus the live Picked
//     card, which holds no chips but is still a choice on screen), looks to pick, a top-up;
//   - nothing at all while a drawn page has changed (the strip says to redraw it), and nothing in the row while the step
//     is one it has no sentence for (the cover, a failed page, why publishing is paused, the Director planning).
// Tips never show in a young or simple voice or for a young creator (Simple start shows the sentence only). Two of them
// have their moment inside the page editor, so they show there (inEditor).

import { isBlockingCard } from '../../../shared/comic/chipPolicy';
import type { Card, ComicDoc } from '../../../shared/comic/doc';
import { COMIC_STAGES, STAGE_LABEL, STAGE_PLACE, coverNext, pageStanding, stageView, type ComicStage, type PictureStanding, type StageFacts, type StageNextKey, type StagePlace } from '../../../shared/comic/stage';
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
 * (the coach is done), or the strip's next step is one the coach has no sentence for (the cover, a failed page, why
 * publishing is paused, the Director planning), where its stage's sentence would be a second answer. What waits on the
 * person comes first, as in the strip: an open approval or a plan of work to approve is "Approve once and your pages
 * draw" whatever the stage. So do pages on their way, a first drawing or a redraw.
 */
export function coachStepOf(facts: StageFacts): CoachStep | null {
  if (all(facts) || facts.next === 'follow_planning') return null;
  if (facts.next === 'review_estimate' || facts.next === 'review_work_plan') return 'approve';
  // While they draw, they draw: "tap a panel to fix it" comes when the pages have stopped moving.
  if (facts.next === 'watch_drawing') return 'drawing';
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
      if (facts.drawn > 0) return 'fix';
      return facts.next === 'draw_pages' ? 'approve' : null;
    default:
      return facts.next === 'publish' && !coverNext(facts) ? 'publish' : null;
  }
}

/** A step's sentence in this voice (a young creator reads everyday words). */
export const coachSentence = (step: CoachStep, voice: Voice): string => plainCopy(COACH_SENTENCES[step], voice);

// ── Tips ─────────────────────────────────────────────────────────────────────

export interface CoachTipSpec {
  id: CoachTipId;
  /** The in-studio guide's name for it. */
  title: string;
  text: string;
  /**
   * Its moment is inside the page editor, which covers the studio (a full-screen dialog): it shows in the editor's own
   * hint slot, at the editor's layer, never in the coach row underneath. Keep its words short: the slot is one line, two
   * on a phone.
   */
  inEditor?: true;
}

/** The four one-time tips, by id (COACH_TIP_IDS holds the order the guide lists them in). */
export const COACH_TIPS: Readonly<Record<CoachTipId, CoachTipSpec>> = {
  first_page: { id: 'first_page', title: 'One panel at a time', text: 'Fixing a panel draws only that panel again, not the page.', inEditor: true },
  first_balloon: { id: 'first_balloon', title: 'Balloons', text: 'Tap a balloon to change its words, or drag it to move it.', inEditor: true },
  first_read: { id: 'first_read', title: 'Reading', text: 'Read shows your comic the way readers will see it.' },
  first_publish: { id: 'first_publish', title: 'Sharing', text: 'Share puts it out when you’re ready. Readers can read it, never change it.' }
};

/** A tip's words in this voice. */
export const tipText = (id: CoachTipId, voice: Voice): string => plainCopy(COACH_TIPS[id].text, voice);

/** The tip shows inside the page editor (its hint slot), not in the coach row. */
export const tipInEditor = (id: CoachTipId | null | undefined): boolean => !!id && COACH_TIPS[id].inEditor === true;

/** What the studio shows besides the doc, for the moments that are about the screen (the page editor, the reader). */
export interface TipMoment {
  facts: StageFacts;
  doc: ComicDoc;
  /** The page open in the page editor, if any: only the editor's own tips are due while it is open. */
  editorPageId?: string | null;
}

const NO_PICTURE_TO_FIX: ReadonlySet<PictureStanding> = new Set<PictureStanding>(['empty', 'planned', 'drawing', 'redrawing', 'failed', 'withheld']);

/** The page open in the editor, if it has a picture to fix that is not being drawn now. */
const picturedPage = (doc: ComicDoc, pageId: string | null | undefined): ComicDoc['pages'][number] | null => {
  if (!pageId) return null;
  const page = (Array.isArray(doc?.pages) ? doc.pages : []).find((p) => p?.id === pageId);
  if (!page) return null;
  return NO_PICTURE_TO_FIX.has(pageStanding(doc, page)) ? null : page;
};

/** Whether a tip's moment has come. */
export function tipDue(id: CoachTipId, m: TipMoment): boolean {
  const { facts } = m;
  switch (id) {
    case 'first_page':
      return !!picturedPage(m.doc, m.editorPageId);
    case 'first_balloon':
      return !!picturedPage(m.doc, m.editorPageId)?.balloons?.length;
    case 'first_read':
      // Once the drawing run is over, so the reader shows every page it drew.
      return facts.drawn > 0 && facts.drawing === 0 && (facts.redrawing ?? 0) === 0;
    case 'first_publish':
      return coachStepOf(facts) === 'publish';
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

/** The coach row's tips, in the order they come. */
export const ROW_TIPS: readonly CoachTipId[] = COACH_TIP_IDS.filter((id) => !tipInEditor(id));

/**
 * The page editor's tips, in the order they come: balloons first, because on touch the editor's own hint is about balloons
 * and its Got it settles the tip that is due with it (board/PageEditor.tsx), so the tip about a panel is never settled
 * unseen.
 */
export const EDITOR_TIPS: readonly CoachTipId[] = ['first_balloon', 'first_page'];

/** The first tip whose moment has come and that this account has not seen: the editor's own while it is open, else the row's. */
export function nextCoachTip(m: TipMoment, seen: readonly CoachTipId[] = []): CoachTipId | null {
  return (m.editorPageId ? EDITOR_TIPS : ROW_TIPS).find((id) => !seen.includes(id) && tipDue(id, m)) ?? null;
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
  /**
   * The chat is on screen, alone or beside the board: the strip and the reply's own buttons already say the next step, so
   * the row says nothing and the work keeps its room. (The page editor covers the chat too, so its tips still come.)
   */
  chatShown?: boolean;
}

export interface CoachView {
  /** The row's step and sentence, or null (no row). */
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
 * handmade book (the Book bench walks its own steps), nothing once the comic is published, nothing while something waits
 * for the person in the conversation (coachWaits) and nothing while a drawn page has changed (the strip's step is to
 * redraw it). The row is also silent while the chat is on screen. Tips only in the balanced and detailed voices and never
 * for a young creator (a young or simple first comic starts from KID-4's Simple start, where the sentence is enough), and
 * never with the reader open.
 */
export function coachView(input: CoachInput): CoachView {
  const { facts, doc, editorPageId } = input;
  if (!input.firstComic || input.prefs?.off || !facts || !doc || doc.handmade) return NONE;
  if (all(facts) || facts.outOfDate > 0 || coachWaits(facts, doc)) return NONE;
  const voice = coachVoiceOf(input.voice, input.young);
  const step = input.chatShown ? null : coachStepOf(facts);
  const tipsOn = voice !== 'young' && voice !== 'simple' && !input.readerOpen;
  const tip = tipsOn && (step || editorPageId) ? nextCoachTip({ facts, doc, editorPageId }, input.prefs?.seen ?? []) : null;
  if (!step && !tip) return NONE;
  return { step, sentence: step && coachSentence(step, voice), tip };
}

/** The prefs after a tip is seen (Got it, Esc, or the thing it is about used). */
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

/** The strip's own ticks and current step (stageView), so the guide never marks another one. */
export const guideStages = (facts: StageFacts | null, voice: Voice): GuideStage[] => {
  const view = facts && stageView(facts);
  return COMIC_STAGES.map((stage, i) => ({
    stage,
    label: STAGE_LABEL[stage],
    sentence: coachSentence(STAGE_GUIDE_STEP[stage], voice),
    place: STAGE_PLACE[stage],
    current: !!view && view.steps[i].current && !view.complete,
    done: !!view && view.steps[i].done
  }));
};
