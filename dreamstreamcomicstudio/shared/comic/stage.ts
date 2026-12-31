// Where a comic stands (SH-A): one of five stages, how far along the stage is, and the one next step. Pure and
// server-safe, so the studio (from the full doc) and every list (from the small summary the server stores on save,
// workspaceActivity.ts) read the same words.
//
// The order follows the real flow, not the board's tabs: the Director's rule is "idea → style → plan_pages → pages"
// (server/src/comic/director.ts) and "Draft it for me" sets the look before it plans (directorDraft.ts), so a look
// comes before the plan. Each stage has its own done flag and the current stage is the first one not done, so a
// hands-on comic that planned first reads "Style" with Plan already ticked, and nothing ever claims a stage early.
//
// "Drawn" means there is a picture. A page changed after it was drawn is drawn and changed, so a book with twelve
// pictures reads "12 pages drawn · 12 changed", never "0 of 12", and what is left of it goes in this order: redraw the
// changed pages, make the cover, read and publish.
//
// The next step only navigates (a board tab, the approval or the draft in the conversation, the composer, or the Share
// sheet). It never carries an action, so it can never start anything that spends.
//
// What waits on the person (attention.ts needsYouOf: an approval, a question from the Director, the page plan's OK, a
// look to pick) is the next step whatever the stage, so the strip, the stage map, My comics' card and the side panel's
// "Needs you" row all name the one step the Director is waiting on. A finished or published comic is never asked to
// answer an old question: its next step is its own (questions.ts).
//
// A handmade book (docs/features/handmade-books.md) is made on the Book bench, not by telling the Director an idea or
// planning on the Pages tab: until its pages are all drawn, its own next step is the bench's step (Photos, Read, Check,
// Cast & look, Storyboard, Draw; handmade/step.ts benchStepOf, the step the bench opens on), in the bench's words, and it
// opens the bench. What waits on the person still comes first, and its storyboard waiting is the bench's to review.

import { isPageStale, type ComicDoc, type Page, type RenderState } from './doc.js';
import { needsYouOf } from './attention.js';
import type { CreditPayer } from './credit.js';
import { bookOfferStands } from './finish.js';
import { progressState } from './renderOutcome.js';
import { canServeToOwner } from './safety.js';
import { benchStepOf } from './handmade/step.js';
import { looksAsked } from './keptLook.js';

export const COMIC_STAGES = ['story', 'style', 'plan', 'draw', 'publish'] as const;
export type ComicStage = (typeof COMIC_STAGES)[number];

/**
 * Where a step is worked: a board tab, the open approval or the Director's draft (both in the conversation), the
 * composer (the conversation, ready to type), the Share sheet, or a handmade book's Book bench (it opens on its step).
 */
export type StagePlace = 'story' | 'style' | 'pages' | 'read' | 'approval' | 'draft' | 'composer' | 'share' | 'bench';

/** What each stage is called, everywhere it is named: what the person has when it is done. */
export const STAGE_LABEL: Readonly<Record<ComicStage, string>> = { story: 'Story', style: 'Look', plan: 'Pages', draw: 'Draw', publish: 'Publish' };

/** The board tab each stage is worked in (boardNavigation.tsx BOARD_TABS). */
export const STAGE_PLACE: Readonly<Record<ComicStage, Extract<StagePlace, 'story' | 'style' | 'pages' | 'read'>>> = {
  story: 'story',
  style: 'style',
  plan: 'pages',
  draw: 'pages',
  publish: 'read'
};

export const STAGE_NEXT_KEYS = [
  'review_estimate',
  'answer_director',
  'resume_draft',
  'tell_story',
  'choose_look',
  'pick_look',
  'follow_planning',
  'plan_pages',
  'plan_rest',
  'review_plan',
  'watch_drawing',
  'review_withheld',
  'review_failed',
  'draw_pages',
  'draw_rest',
  'publish',
  'update_published',
  'see_paused',
  'read',
  // Added after the first stored summaries: a key that ran out of credit (attention.ts 'credit').
  'top_up',
  // Added with Handmade Books: a handmade book's own steps, each on the Book bench (benchStepOf).
  'add_photos',
  'read_book',
  'check_words',
  'see_cast',
  'make_storyboard',
  'review_storyboard',
  'draw_book',
  // Added with the plan of work: a plan offered in the conversation, waiting for its one Approve (attention.ts 'approval').
  'review_work_plan',
  // A plan of work paused (Stop, a restart, the budget, a step that did not finish): its card carries Resume and End plan.
  'resume_work_plan'
] as const;
export type StageNextKey = (typeof STAGE_NEXT_KEYS)[number];

/**
 * The facts a stage is read from: counts and keys only (no text, prices, prompts or paths), small enough for the
 * private listing summary. `done` lists the finished stages in stage order.
 */
export interface StageFacts {
  v: 1;
  stage: ComicStage;
  done: ComicStage[];
  /** Pages in the book. */
  pages: number;
  /** Pages with a plan (panels) or a picture. */
  planned: number;
  /** Pages with a picture the owner can be served (the Draw boundary). */
  drawn: number;
  /**
   * Drawn pages whose picture is ready and matches its script (boardModel pageProgress): the ones with nothing left to
   * redraw. Never the count of drawn pages (that is `drawn`): a changed page still has its picture.
   */
  current: number;
  /** Drawn pages whose picture no longer matches its script (the words' "· 1 changed"). */
  outOfDate: number;
  /** Pages queued or drawing without a picture yet. */
  drawing: number;
  /** Pages whose only picture is withheld by the content check. */
  withheld: number;
  /** Pages whose drawing failed and that have no picture. */
  failed: number;
  /**
   * Drawn pages being drawn again (queued or drawing over a picture the owner can be served): drawn, not current. Absent
   * in summaries written before it (read as 0).
   */
  redrawing?: number;
  /** Drawn pages whose redraw failed (the earlier picture still stands): drawn, not current. Absent before it (0). */
  redrawFailed?: number;
  /** Drawn looks waiting to be picked (the look is not set yet). */
  looks: number;
  /** The publication is paused by moderation: sharing is off until it is reviewed. */
  paused: boolean;
  next: StageNextKey;
  /**
   * Every page is drawn and the cover is missing: once no page is left to redraw, the step reads "Make the cover" instead
   * of "Read and publish". Set while the comic is not published and the person has not said it has no cover. Words only: the done stages, the counts
   * and the step's key stay what they are (an older app rejects a summary whose key it does not know). Absent before it.
   */
  cover?: 'todo';
  /**
   * top_up only: who pays for the run the live credit card stopped (credit.ts CreditPayer), so the step names what that
   * card offers: a top-up or a key switch is an own key's alone. Absent in summaries written before it.
   */
  payer?: CreditPayer;
  /**
   * top_up only, and only in the studio's own facts (StageOptions.young): a young creator is reading, so the step reads
   * their words. Never stored (the server's summary never sets it, readStageFacts drops it): nothing is kept as an age.
   */
  young?: true;
}

export interface StageStep {
  stage: ComicStage;
  label: string;
  done: boolean;
  current: boolean;
  /** Where the stage is worked. */
  place: StagePlace;
}

export interface StageView {
  /** The stage the person is at: the facts' own, or Look while drawn looks wait to be picked. */
  stage: ComicStage;
  /** Every stage is done: the comic is drawn and published. */
  complete: boolean;
  steps: StageStep[];
  /** "Drawing", "Pages changed", "Cover left", "Ready to publish", "Publishing paused", "Published". */
  word: string;
  /** "6 of 12 pages drawn". */
  progress: string;
  next: { key: StageNextKey; label: string; place: StagePlace };
  /** "Drawing · 6 of 12 pages drawn" (lists). */
  summary: string;
  /** "Drawing · 6 of 12 pages drawn · Next: draw the rest" (the studio's status line). */
  line: string;
}

/** What a list shows for a comic whose stored summary predates stages (or is unreadable). Never a guessed stage. */
export const STAGE_UNKNOWN = 'Open to see';

// ── From the doc ─────────────────────────────────────────────────────────────

const text = (v: unknown): boolean => typeof v === 'string' && v.trim().length > 0;
const list = <T>(v: T[] | undefined | null): T[] => (Array.isArray(v) ? v : []);

type PagePicture = 'drawn' | 'drawing' | 'withheld' | 'failed' | 'none';

/** Where one page stands. A redraw in flight, or one that failed, still has the earlier picture on the page. */
export const pagePicture = (render: RenderState | undefined): PagePicture => {
  const state = progressState(render);
  if (state === 'drawn') return 'drawn';
  if (state === 'withheld') return 'withheld';
  const servable = !!render?.asset && canServeToOwner(render.asset);
  if (state === 'drawing' || state === 'queued') return servable ? 'drawn' : 'drawing';
  if (state === 'failed') return servable ? 'drawn' : render?.asset ? 'withheld' : 'failed';
  return 'none';
};

/** Only the cover is left: not published, no cover picture and none on its way, and the person wants one. */
const coverLeft = (doc: ComicDoc): boolean => {
  if (doc?.book?.cover === 'none' || doc?.handmade) return false;
  if (doc?.publication?.status === 'live' || doc?.publication?.status === 'suspended') return false;
  const picture = pagePicture(doc?.cover?.render);
  return picture !== 'drawn' && picture !== 'drawing';
};

const plannedPage = (page: Page | undefined): boolean => list(page?.panels).length > 0 || !!page?.render?.asset;

/**
 * Where one picture stands, as the stage counts it: `current` is the board's "ready", with nothing left to redraw;
 * `out_of_date`, `redrawing` (a redraw in flight) and `redraw_failed` keep an earlier picture the owner can be served, so
 * they count as drawn but not current; `drawing`, `withheld` and `failed` have no picture to show; `planned` and `empty`
 * were never drawn.
 */
export type PictureStanding = 'current' | 'out_of_date' | 'redrawing' | 'redraw_failed' | 'drawing' | 'withheld' | 'failed' | 'planned' | 'empty';

/** A picture's standing. `outOfDate`: its script changed since it was drawn (pages: isPageStale); `planned`: it has a plan. */
export const pictureStanding = (render: RenderState | undefined, outOfDate = false, planned = false): PictureStanding => {
  const picture = pagePicture(render);
  if (picture === 'drawn') {
    const status = render?.status;
    if (status === 'stale' || (status === 'ready' && outOfDate)) return 'out_of_date';
    if (status === 'ready') return 'current';
    return status === 'failed' ? 'redraw_failed' : 'redrawing';
  }
  if (picture !== 'none') return picture;
  return planned ? 'planned' : 'empty';
};

/** One page's standing (older pages without panels or a render read as far as their fields go). */
export const pageStanding = (doc: ComicDoc, page: Page): PictureStanding => {
  const ready = page?.render?.status === 'ready';
  return pictureStanding(page?.render, ready && isPageStale(doc, page), plannedPage(page));
};

/**
 * The live publication is behind the studio: a page or the cover was drawn after the last publish. One rule for the
 * strip's "Publish your changes" and the Director's "Update the published version" chip (server/src/comic/jobs.ts).
 */
export const publicationBehind = (doc: ComicDoc): boolean => {
  const pub = doc?.publication;
  if (!pub || pub.status !== 'live') return false;
  const at = pub.publishedAt || 0;
  const newer = (r: RenderState | undefined) => !!r && r.status === 'ready' && (r.updatedAt || 0) > at;
  return list(doc.pages).some((p) => newer(p?.render)) || newer(doc.cover?.render);
};

export interface StageOptions {
  /**
   * The server's own answer, when the studio has it (the owner's publication view compares lettering, text,
   * languages and rating too): true also asks to publish the changes. Lists have no such view and read the render rule.
   */
  behind?: boolean;
  /**
   * The studio's reader is a young creator (an under-13 account, or a young age said in this comic: voiceDoc.ts
   * youngPersonIn), so the credit step reads "Ask a grown-up for more" (owner decision #3). Lists have no such reader.
   */
  young?: boolean;
  /**
   * The pages are being written right now (the studio's own live word: the doc does not say). A book on offer waits for
   * them, so there is nothing to say yes to yet: the step is to follow the writing.
   */
  planning?: boolean;
}

/** The stage facts of a doc. Never throws: an older or partial doc reads as far as its fields go. */
export function stageFacts(doc: ComicDoc, options: StageOptions = {}): StageFacts {
  const pages = list(doc?.pages);
  let planned = 0;
  let drawn = 0;
  let current = 0;
  let outOfDate = 0;
  let drawing = 0;
  let withheld = 0;
  let failed = 0;
  let redrawing = 0;
  let redrawFailed = 0;
  for (const page of pages) {
    if (plannedPage(page)) planned += 1;
    // The board's "ready" (boardModel pageVisualStatus) is current: ready and matching its script; stale is out of date.
    const standing = pageStanding(doc, page);
    if (standing === 'current' || standing === 'out_of_date' || standing === 'redrawing' || standing === 'redraw_failed') {
      drawn += 1;
      if (standing === 'current') current += 1;
      else if (standing === 'out_of_date') outOfDate += 1;
      else if (standing === 'redrawing') redrawing += 1;
      else redrawFailed += 1;
    } else if (standing === 'drawing') drawing += 1;
    else if (standing === 'withheld') withheld += 1;
    else if (standing === 'failed') failed += 1;
  }
  const looks = list(doc?.style?.options).filter((o) => progressState(o?.render) === 'drawn').length;
  const attempted = drawn + drawing + withheld + failed > 0;
  const planStatus = doc?.planStatus;
  const paused = doc?.publication?.status === 'suspended';
  const needs = needsYouOf(doc);
  const waiting = needs?.why ?? null;

  const isDone: Record<ComicStage, boolean> = {
    story: text(doc?.brief?.premise) || text(doc?.brief?.logline) || text(doc?.source?.script) || pages.length > 0,
    // Drawn looks waiting to be compared mean the look is being chosen again, even over a drafted spec (propose_styles
    // after set_style); once a page is drawn, the look it was drawn in stands.
    style: (text(doc?.style?.spec) && !(waiting === 'style' && looks > 0)) || drawn > 0,
    plan: pages.length > 0 && planned === pages.length && (planStatus === 'approved' || attempted),
    draw: pages.length > 0 && drawn === pages.length,
    publish: doc?.publication?.status === 'live'
  };
  const done = COMIC_STAGES.filter((s) => isDone[s]);
  const stage = COMIC_STAGES.find((s) => !isDone[s]) ?? 'publish';
  const complete = done.length === COMIC_STAGES.length;

  const next = ((): StageNextKey => {
    // Waits come first, whatever the stage: an open approval, and the Director planning a draft (changes made meanwhile
    // are kept, but the plan about to land is the next thing to look at).
    if (doc?.gate?.status === 'open') return 'review_estimate';
    if (options.planning) return 'follow_planning';
    // A plan of work waiting for its one Approve: its card in the conversation is the approval (never the Pages tab,
    // whose buttons would spend outside the plan). A book whose pages are all drawn waits on nothing (finish.ts).
    // While drawn looks wait to be compared, its card waits for them too (workPlan.ts offerWaits): the look comes first.
    if (doc && bookOfferStands(doc)) return looks > 0 && doc.workPlan?.kind === 'book' && looksAsked(doc) ? 'pick_look' : 'review_work_plan';
    if (doc?.directorDraft?.status === 'planning') return 'follow_planning';
    // An interrupted draft is resumed from its own control only while it has no pages yet; with pages the person
    // carries on from the plan, so the stage's own step leads. A handmade book's draft is its storyboard, made on the
    // bench (Drafting mode only opens the bench for it): the bench's own step leads instead (below).
    if (doc?.directorDraft?.status === 'interrupted' && !pages.length && !doc.handmade) return 'resume_draft';
    // The rest of what waits on the person, in needsYouOf's order (the approval is the gate or the plan of work above).
    if (waiting === 'question') return 'answer_director';
    // A drawing run stopped because a key ran out: the credit card in the conversation says what to do.
    if (waiting === 'credit') return 'top_up';
    // A paused plan of work: nothing more of it runs until Resume (or End plan) on its card, which stays live while it is
    // paused. Not "needs you" in lists (attention.ts: the person paused it, or a restart did, and nothing is asked of
    // them), but the studio's next step goes to that card rather than to a tab whose buttons would spend outside it.
    if (doc?.workPlan?.status === 'paused') return 'resume_work_plan';
    // A handmade book's storyboard is reviewed on the bench (its Storyboard step), never approved on the Pages tab.
    if (waiting === 'plan') return doc?.handmade ? benchNext(doc.handmade, pages) : 'review_plan';
    if (waiting === 'style') return looks > 0 ? 'pick_look' : 'choose_look';
    // A redraw running or failed over a drawn page leads in Draw and in Publish too: the book is not as drawn as it reads.
    if (stage === 'draw' || stage === 'publish') {
      if (drawing + redrawing > 0) return 'watch_drawing';
      if (withheld) return 'review_withheld';
      if (failed + redrawFailed > 0) return 'review_failed';
    }
    // A handmade book until it is all drawn: the bench's own step, where the bench opens.
    if (doc?.handmade && stage !== 'publish') return benchNext(doc.handmade, pages);
    switch (stage) {
      case 'story':
        return 'tell_story';
      case 'style':
        return looks > 0 ? 'pick_look' : 'choose_look';
      case 'plan':
        if (!pages.length) return 'plan_pages';
        return planned < pages.length ? 'plan_rest' : 'review_plan';
      case 'draw':
        // A running plan of work draws the pages still to come: there is nothing to start.
        if (doc?.workPlan?.status === 'running' && list(doc.workPlan.steps).some((s) => s?.kind === 'pages' && s.status !== 'done')) return 'watch_drawing';
        return drawn ? 'draw_rest' : 'draw_pages';
      default:
        // A paused publication cannot be shared again until it is reviewed: the step says why, it never offers to publish.
        if (!complete) return paused ? 'see_paused' : 'publish';
        return publicationBehind(doc) || options.behind === true ? 'update_published' : 'read';
    }
  })();
  const payer = next === 'top_up' ? creditPayerOf(doc, needs?.key) : undefined;
  const young = next === 'top_up' && options.young === true;
  return {
    v: 1,
    stage,
    done,
    pages: pages.length,
    planned,
    drawn,
    current,
    outOfDate,
    drawing,
    withheld,
    failed,
    redrawing,
    redrawFailed,
    looks,
    paused,
    next,
    ...(isDone.draw && coverLeft(doc) ? { cover: 'todo' as const } : {}),
    ...(payer ? { payer } : {}),
    ...(young ? { young: true as const } : {})
  };
}

/**
 * A stored summary of a published comic that still leads with the Director's question (saved before questions closed by
 * themselves, questions.ts): the finished comic's own step instead. Anything else is returned as it is.
 */
export function withoutOldQuestion(facts: StageFacts): StageFacts {
  if (facts.next !== 'answer_director' || facts.done.length !== COMIC_STAGES.length) return facts;
  return { ...facts, next: (facts.redrawing ?? 0) > 0 ? 'watch_drawing' : (facts.redrawFailed ?? 0) > 0 ? 'review_failed' : 'read' };
}

/** Who pays on the live credit card needsYouOf names (`card:<message id>:<card id>`), when it says. */
const creditPayerOf = (doc: ComicDoc, key: string | undefined): CreditPayer | undefined => {
  if (!key?.startsWith('card:')) return undefined;
  const rest = key.slice(5);
  const cut = rest.lastIndexOf(':');
  if (cut <= 0) return undefined;
  const msgId = rest.slice(0, cut);
  const cardId = rest.slice(cut + 1);
  const msg = list(doc?.conversation).find((m) => m?.id === msgId);
  const card = list(msg?.cards).find((c) => c?.type === 'credit' && (c as { id?: string }).id === cardId);
  return card && card.type === 'credit' ? payerOf(card.payer) : undefined;
};

const payerOf = (v: unknown): CreditPayer | undefined => (v === 'own_key' || v === 'allowance' ? v : undefined);

/** A handmade book's next step: the bench step it is at (benchStepOf), named for what that step asks of the family. */
const benchNext = (book: NonNullable<ComicDoc['handmade']>, pages: Page[]): StageNextKey => {
  switch (benchStepOf(book, pages)) {
    case 'photos':
      return list(book.photos).length ? 'read_book' : 'add_photos';
    case 'read':
      return 'read_book';
    case 'check':
      return 'check_words';
    case 'cast':
      return 'see_cast';
    case 'storyboard':
      return book.status === 'planned' ? 'review_storyboard' : 'make_storyboard';
    default:
      return 'draw_book';
  }
};

// ── From a stored summary ────────────────────────────────────────────────────

const STAGE_SET: ReadonlySet<string> = new Set(COMIC_STAGES);
const NEXT_SET: ReadonlySet<string> = new Set(STAGE_NEXT_KEYS);
const BEFORE_PUBLISH: readonly ComicStage[] = ['story', 'style', 'plan', 'draw'];
/**
 * The stages each next step belongs to. What waits on the person (an approval, a question, the plan's OK, a look to pick,
 * the Director planning or its interrupted draft) belongs to any stage; a redraw running or failed leads in Publish too;
 * a handmade book's bench steps lead in any stage before Publish (a premise typed to the Director, or a look, can tick a
 * stage before the bench gets there).
 */
const NEXT_STAGES: Readonly<Partial<Record<StageNextKey, readonly ComicStage[]>>> = {
  tell_story: ['story'],
  plan_pages: ['plan'],
  plan_rest: ['plan'],
  watch_drawing: ['draw', 'publish'],
  review_withheld: ['draw'],
  review_failed: ['draw', 'publish'],
  draw_pages: ['draw'],
  draw_rest: ['draw'],
  publish: ['publish'],
  update_published: ['publish'],
  see_paused: ['publish'],
  read: ['publish'],
  add_photos: BEFORE_PUBLISH,
  read_book: BEFORE_PUBLISH,
  check_words: BEFORE_PUBLISH,
  see_cast: BEFORE_PUBLISH,
  make_storyboard: BEFORE_PUBLISH,
  review_storyboard: BEFORE_PUBLISH,
  draw_book: BEFORE_PUBLISH
};
/** Far above any book (DOC_LIMITS.pages); a larger stored count is not ours. */
const COUNT_MAX = 10_000;
const count = (v: unknown): number | null => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= COUNT_MAX ? v : null);
/** A count added after the first summaries: absent reads 0, present must be a count. */
const laterCount = (v: unknown): number | null => (v === undefined ? 0 : count(v));

/**
 * Stored stage facts, validated, or null. Anything unexpected reads as null, so a list shows STAGE_UNKNOWN rather than a
 * wrong stage: an unknown stage or step, a count out of range, a current stage that is not the first one not done, a done
 * flag the counts contradict (Draw done with a page undrawn), or a next step from another stage.
 */
export function readStageFacts(value: unknown): StageFacts | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (raw.v !== 1 || typeof raw.stage !== 'string' || !STAGE_SET.has(raw.stage)) return null;
  if (typeof raw.next !== 'string' || !NEXT_SET.has(raw.next)) return null;
  if (!Array.isArray(raw.done) || !raw.done.every((s) => typeof s === 'string' && STAGE_SET.has(s))) return null;
  const doneSet = new Set(raw.done as string[]);
  const done = COMIC_STAGES.filter((s) => doneSet.has(s));
  if (done.length !== raw.done.length) return null; // a repeated stage
  const pages = count(raw.pages);
  const planned = count(raw.planned);
  const drawn = count(raw.drawn);
  const current = count(raw.current);
  const outOfDate = count(raw.outOfDate);
  const drawing = count(raw.drawing);
  const withheld = count(raw.withheld);
  const failed = count(raw.failed);
  const redrawing = laterCount(raw.redrawing);
  const redrawFailed = laterCount(raw.redrawFailed);
  const looks = count(raw.looks);
  if (pages === null || planned === null || drawn === null || current === null || outOfDate === null || drawing === null || withheld === null || failed === null || looks === null) return null;
  if (redrawing === null || redrawFailed === null) return null;
  if (typeof raw.paused !== 'boolean') return null;
  const paused = raw.paused;
  if (planned > pages || drawn + drawing + withheld + failed > pages || current + outOfDate + redrawing + redrawFailed > drawn) return null;
  // The done flags the counts decide.
  if (doneSet.has('draw') !== (pages > 0 && drawn === pages)) return null;
  if (doneSet.has('plan') && (pages === 0 || planned < pages)) return null;
  if (!doneSet.has('story') && pages > 0) return null;
  if (!doneSet.has('style') && drawn > 0) return null;
  if (paused && doneSet.has('publish')) return null; // a live publication is not paused
  const stage = raw.stage as ComicStage;
  const expected = COMIC_STAGES.find((s) => !doneSet.has(s)) ?? 'publish';
  if (stage !== expected) return null;
  const next = raw.next as StageNextKey;
  const nextStages = NEXT_STAGES[next];
  if (nextStages && !nextStages.includes(stage)) return null;
  // In Publish (every page drawn) only a redraw can be running or failed.
  if (stage === 'publish' && ((next === 'watch_drawing' && !redrawing) || (next === 'review_failed' && !redrawFailed))) return null;
  const complete = done.length === COMIC_STAGES.length;
  if (((next === 'publish' || next === 'see_paused') && complete) || ((next === 'read' || next === 'update_published') && !complete)) return null;
  if ((next === 'publish' && paused) || (next === 'see_paused' && !paused)) return null;
  if ((next === 'review_withheld' && !withheld) || (next === 'review_failed' && !failed && !redrawFailed) || (next === 'pick_look' && !looks)) return null;
  if (next === 'resume_draft' && pages > 0) return null;
  // Who pays only ever rides the credit step; anything else there is dropped, never a reason to distrust the counts.
  const payer = next === 'top_up' ? payerOf(raw.payer) : undefined;
  // The missing cover is words only: a value this version does not know is dropped, and never rejects the counts.
  const cover = raw.cover === 'todo' ? { cover: 'todo' as const } : {};
  return { v: 1, stage, done, pages, planned, drawn, current, outOfDate, drawing, withheld, failed, redrawing, redrawFailed, looks, paused, next, ...cover, ...(payer ? { payer } : {}) };
}

// ── Words ────────────────────────────────────────────────────────────────────

const plural = (n: number, word: string, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;

const NEXT_PLACE: Readonly<Record<StageNextKey, StagePlace>> = {
  review_estimate: 'approval',
  // The plan of work's card carries data-approval-open while it is offered or paused (WorkPlanCard), so reveal('approval')
  // finds it.
  review_work_plan: 'approval',
  resume_work_plan: 'approval',
  // The question is the newest message in the conversation, just above the message box.
  answer_director: 'composer',
  // The credit card (top up, switch key, draw what fits) is the newest card in the conversation.
  top_up: 'composer',
  resume_draft: 'draft',
  tell_story: 'composer',
  choose_look: 'style',
  pick_look: 'style',
  follow_planning: 'draft',
  plan_pages: 'pages',
  plan_rest: 'pages',
  review_plan: 'pages',
  watch_drawing: 'pages',
  review_withheld: 'pages',
  review_failed: 'pages',
  draw_pages: 'pages',
  draw_rest: 'pages',
  publish: 'read',
  // The Director's "Update the published version" chip opens the Share sheet too (jobs.ts nextStepsFor).
  update_published: 'share',
  see_paused: 'share',
  read: 'read',
  add_photos: 'bench',
  read_book: 'bench',
  check_words: 'bench',
  see_cast: 'bench',
  make_storyboard: 'bench',
  review_storyboard: 'bench',
  draw_book: 'bench'
};

/**
 * The credit step's words, by who pays and who reads (one rule for the strip, the side panel and My comics): a top-up
 * or a key switch is an own key's alone; a young creator on the allowance asks a grown-up (owner decision #3); anyone
 * else on DreamStream's allowance, or a summary that does not say, is taken to the card, which names their ways on.
 * Never a price.
 */
export const creditStepLabel = (payer: CreditPayer | undefined, young = false): string => {
  if (payer === 'own_key') return 'Top up or switch key';
  if (young) return 'Ask a grown-up for more';
  return 'See how to keep drawing';
};

/**
 * The step before publishing is redrawing: every page has a picture, and some changed after it was drawn. It comes before
 * the cover, so the book is whole before anything is made on top of it. Words and place only: the step's key stays
 * `publish` (an older app, or a stored summary, knows no other).
 */
export const pagesChanged = (facts: StageFacts): boolean => facts.next === 'publish' && facts.outOfDate > 0;

/** The step before publishing is the cover: every page is drawn and none is left to redraw, and the cover is not drawn. */
export const coverNext = (facts: StageFacts): boolean => facts.next === 'publish' && facts.cover === 'todo' && !pagesChanged(facts);

const nextPlace = (facts: StageFacts): StagePlace => (pagesChanged(facts) || coverNext(facts) ? 'pages' : NEXT_PLACE[facts.next]);

const nextLabel = (facts: StageFacts): string => {
  if (pagesChanged(facts)) return facts.outOfDate === 1 ? 'Redraw the changed page' : 'Redraw the changed pages';
  if (coverNext(facts)) return 'Make the cover';
  switch (facts.next) {
    case 'review_estimate':
      return 'Check the price';
    case 'review_work_plan':
      return 'See your book';
    case 'resume_work_plan':
      return 'Resume your comic';
    case 'answer_director':
      return 'Answer the Director';
    case 'top_up':
      return creditStepLabel(facts.payer, facts.young === true);
    case 'resume_draft':
      return 'Resume the draft';
    case 'tell_story':
      return 'Tell the Director your idea';
    case 'choose_look':
      return 'Choose a look';
    case 'pick_look':
      return 'Pick a look';
    case 'follow_planning':
      return 'Follow the Director';
    case 'plan_pages':
      return 'Plan the pages';
    case 'plan_rest':
      return 'Plan the rest';
    case 'review_plan':
      return 'Review the plan';
    case 'watch_drawing':
      return 'Watch the pages draw';
    case 'review_withheld':
      return `Review ${plural(facts.withheld, 'withheld page')}`;
    case 'review_failed':
      // A redraw that failed keeps its earlier picture: it is a failed redraw, not a failed page.
      return facts.failed ? `Review ${plural(facts.failed + (facts.redrawFailed ?? 0), 'failed page')}` : `Review ${plural(facts.redrawFailed ?? 0, 'failed redraw')}`;
    case 'draw_pages':
      return 'Draw the pages';
    case 'draw_rest':
      // Drawn pages that changed are drawn again with it: then it is more than the rest.
      return facts.outOfDate + (facts.redrawFailed ?? 0) > 0 ? 'Draw the pages' : 'Draw the rest';
    case 'publish':
      return 'Read and publish';
    case 'update_published':
      return 'Publish your changes';
    case 'see_paused':
      return 'See why it is paused';
    case 'read':
      return 'Read your comic';
    // A handmade book's bench steps, in the bench's words.
    case 'add_photos':
      return 'Add the book’s pages';
    case 'read_book':
      return 'Read the book';
    case 'check_words':
      return 'Check the words';
    case 'see_cast':
      return 'See the cast and look';
    case 'make_storyboard':
      return 'Make the storyboard';
    case 'review_storyboard':
      return 'Review the storyboard';
    case 'draw_book':
      // The bench draws page 1 first and offers the rest once it is drawn (handmade_draw).
      return facts.drawn ? 'Draw the rest' : 'Draw page 1 first';
  }
};

/**
 * "6 of 12 pages drawn", "All 12 pages drawn", "12 pages drawn · 12 changed", "7 of 12 pages drawn · 1 changed · 3
 * redrawing": the pages with a picture, then what is left to do to them. "All" only when there is nothing left. The
 * reader counts the same way (ComicReaderView drawnLabel), and so does the Board tab.
 */
const drawnWords = (facts: StageFacts): string => {
  const base =
    facts.drawn < facts.pages
      ? `${facts.drawn} of ${plural(facts.pages, 'page')} drawn`
      : facts.current === facts.pages && facts.pages > 1
        ? `All ${facts.pages} pages drawn`
        : `${plural(facts.pages, 'page')} drawn`;
  return [base, ...notCurrentWords(facts)].join(' · ');
};

/** What is left to do to drawn pages: "1 changed", "3 redrawing", "1 redraw failed" (none when every picture is current). */
export const notCurrentWords = (facts: StageFacts): string[] =>
  [
    facts.outOfDate ? `${facts.outOfDate} changed` : '',
    facts.redrawing ? `${facts.redrawing} redrawing` : '',
    facts.redrawFailed ? `${facts.redrawFailed} ${facts.redrawFailed === 1 ? 'redraw' : 'redraws'} failed` : ''
  ].filter(Boolean);

/** Where a handmade book's words stand while its story is still on the bench (Story and Style read these, not "No story yet"). */
const BENCH_PROGRESS: Readonly<Partial<Record<StageNextKey, string>>> = {
  add_photos: 'No photos yet',
  read_book: 'Not read yet',
  check_words: 'Words to check',
  see_cast: 'Words checked'
};

const progressWords = (facts: StageFacts, stage: ComicStage): string => {
  if (facts.next === 'follow_planning') return 'The Director is planning';
  const bench = BENCH_PROGRESS[facts.next];
  if (bench && (stage === 'story' || stage === 'style')) return bench;
  switch (stage) {
    case 'story':
      // True whatever else is done (a look picked first, a cast): only the story is missing.
      return 'No story yet';
    case 'style':
      return facts.looks > 0 ? `${plural(facts.looks, 'look')} to compare` : 'Not chosen yet';
    case 'plan':
      if (!facts.pages) return 'No pages planned yet';
      return facts.planned < facts.pages ? `${facts.planned} of ${plural(facts.pages, 'page')} planned` : `${plural(facts.pages, 'page')} planned`;
    default:
      return drawnWords(facts);
  }
};

const WORD: Readonly<Record<ComicStage, string>> = { story: 'Story', style: 'Look', plan: 'Pages', draw: 'Drawing', publish: 'Ready to publish' };

/**
 * The one word for where the comic stands. In Publish it is what is left, in the order it is done: a run that is drawing,
 * the pages that changed, the cover, and only then "Ready to publish" (whatever else waits on the person meanwhile).
 */
const wordOf = (facts: StageFacts, stage: ComicStage, complete: boolean): string => {
  if (complete) return 'Published';
  if (stage !== 'publish') return WORD[stage];
  if (facts.paused) return 'Publishing paused';
  if ((facts.redrawing ?? 0) > 0) return WORD.draw;
  if (facts.outOfDate > 0) return facts.outOfDate === 1 ? 'Page changed' : 'Pages changed';
  return facts.cover === 'todo' ? 'Cover left' : WORD.publish;
};

/**
 * The stage the person is at. Drawn looks waiting to be picked put them at Look, even over a set look or a drawn page: the
 * step asks for the pick, so nothing on the screen says the look is done. Read here, never stored: the facts stay as they
 * are.
 */
const stageAt = (facts: StageFacts, complete: boolean): ComicStage => (facts.next === 'pick_look' && facts.looks > 0 && !complete ? 'style' : facts.stage);

/** "Plan the pages" → "plan the pages", after "Next: " (the strip, the panel, My comics' cards). */
export const lowerFirst = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);

/** The words and places for a set of stage facts (from a doc or a stored summary: the same facts read the same). */
export function stageView(facts: StageFacts): StageView {
  const done = new Set(facts.done);
  const complete = COMIC_STAGES.every((s) => done.has(s));
  const at = stageAt(facts, complete);
  if (at !== facts.stage) done.delete(at);
  const steps = COMIC_STAGES.map((stage) => ({ stage, label: STAGE_LABEL[stage], done: done.has(stage), current: stage === at, place: STAGE_PLACE[stage] }));
  const word = wordOf(facts, at, complete);
  const progress = progressWords(facts, at);
  const label = nextLabel(facts);
  const summary = `${word} · ${progress}`;
  return {
    stage: at,
    complete,
    steps,
    word,
    progress,
    next: { key: facts.next, label, place: nextPlace(facts) },
    summary,
    line: `${summary} · Next: ${lowerFirst(label)}`
  };
}

/** The doc's stage, in words. */
export const comicStage = (doc: ComicDoc, options?: StageOptions): StageView => stageView(stageFacts(doc, options));

/** A list's one line for stored facts: "Drawing · 6 of 12 pages drawn", or STAGE_UNKNOWN when none are readable. */
export const stageSummaryOf = (stored: unknown): string => {
  const facts = readStageFacts(stored);
  return facts ? stageView(facts).summary : STAGE_UNKNOWN;
};
