// When the Director's question is over. One rule, read by every surface: the card in the chat, the studio's next step,
// the side panel, My comics, notifications and the message queue (settle.ts, attention.ts, stage.ts,
// workspaceActivity.ts and messageQueue.ts all come here).
//
// A question (an options card with choices, or a conflict card) is open only while it is the last thing between the
// person and the Director. It closes when:
//   - they answer it (settle.ts reads the answer; nothing here);
//   - they say "Not now" (stamped on its message: Msg.closedAsks);
//   - they send anything else, or do anything else on the comic: draw, translate, publish, pick a look, edit a page
//     (stamped the same way, because a tap leaves no message);
//   - newer work finishes under it, or the Director asks something newer;
//   - what it asks about is no longer in the comic;
//   - they come back on a later visit to a comic that is already published.
// A closed question is one quiet line of history. It never leads the next step, never puts a comic under "Needs you" and
// never holds the message queue.
//
// Approvals that spend (an estimate, a plan of work), a publish waiting for its OK, a style check and an outage are not
// questions and keep their own rules in settle.ts. Comics saved before the stamp existed need no change: the chat and
// the publish time still say when their questions ended.

import type { Card, ComicDoc, ConflictCard, Msg, RenderState } from './doc.js';
import { comicDone } from './chipPolicy.js';
import type { DocOp } from './ops.js';
import { canServeToOwner } from './safety.js';

type OptionsCard = Extract<Card, { type: 'options' }>;
export type QuestionCard = OptionsCard | ConflictCard;

/** Why a question closed without an answer. */
export type QuestionClose =
  /** They tapped "Not now". */
  | 'not_now'
  /** They sent a message that did not answer it. */
  | 'sent'
  /** They did something else on the comic. */
  | 'acted'
  /** Work finished, or the Director spoke again, under it. */
  | 'work'
  /** The Director asked something newer. */
  | 'newer'
  /** What it asks about is no longer in the comic. */
  | 'gone'
  /** The comic was already published when this visit began. */
  | 'finished';

/** The stamp the server keeps for what leaves no message: "Not now", and anything else the person did. */
export interface QuestionStamp {
  how: 'not_now' | 'acted';
  at: number;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isCard = (v: unknown): v is Card => isObject(v) && typeof v.type === 'string';
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const list = <T>(v: readonly T[] | undefined | null): readonly T[] => (Array.isArray(v) ? v : []);
const cardsOf = (m: Msg | null | undefined): readonly Card[] => list(m?.cards);
const conversationOf = (doc: ComicDoc | null | undefined): readonly Msg[] => list(doc?.conversation);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

// ── Which cards ask ──────────────────────────────────────────────────────────

/** A Picked-for-you card (blocking: false): it reports a choice already made and never holds the chat. */
export const isPickedCard = (card: unknown): card is OptionsCard & { blocking: false } => isCard(card) && card.type === 'options' && (card as OptionsCard).blocking === false;

/** An options card that asks: it has choices and is not a Picked-for-you card. */
export const isAskingOptions = (card: unknown): card is OptionsCard => isCard(card) && card.type === 'options' && Array.isArray(card.choices) && card.choices.length > 0 && !isPickedCard(card);

/** A question the Director asks: an options card with choices, or a conflict card. */
export const isQuestionCard = (card: unknown): card is QuestionCard => isAskingOptions(card) || (isCard(card) && card.type === 'conflict');

/** The person answered it: a choice or typed words on an options card, every item on a conflict card. */
export const isAnsweredQuestion = (card: QuestionCard): boolean =>
  card.type === 'conflict'
    ? list(card.items).every((it) => !isObject(it) || it.resolved === 'mine' || it.resolved === 'theirs')
    : list(card.answered).some((a) => typeof a === 'string' && !!a);

// ── What moves the chat on ───────────────────────────────────────────────────

const hasFixes = (c: Card): boolean => c.type === 'notice' && Array.isArray(c.fixes) && c.fixes.length > 0;
/** The message offers chips, or shows a card other than an info-only notice. */
const showsSomething = (m: Msg): boolean =>
  list(m.nextSteps).length > 0 || list(m.suggestions).length > 0 || cardsOf(m).some((c) => isCard(c) && (c.type !== 'notice' || hasFixes(c)));

/**
 * The message is a new turn by itself: anything the person sent, and any assistant message that offers a next step,
 * shows a card other than an info-only notice, or says something with no card at all. A lone notice (a history budget, an
 * archive eviction) and an empty message are not.
 */
export const isNewTurn = (m: Msg | null | undefined): m is Msg => {
  if (!isObject(m)) return false;
  if (m.role === 'user') return true;
  if (m.role !== 'assistant') return false;
  if (showsSomething(m)) return true;
  return !cardsOf(m).some(isCard) && !!str(m.text).trim();
};

/**
 * Background work says it finished: it offers what to do next, or shows a result. "Drawing 8 pages" (its own progress
 * card), the allowance line a request closes with and a restart's note are not results.
 */
const reportsResult = (m: Msg): boolean =>
  list(m.nextSteps).length > 0 || list(m.suggestions).length > 0 || cardsOf(m).some((c) => isCard(c) && c.type !== 'renders' && c.type !== 'finishing' && (c.type !== 'notice' || hasFixes(c)));

// ── The comic itself ─────────────────────────────────────────────────────────

/** A picture the owner can be shown stands here, also while it is drawn again (the stage's own "drawn", stage.ts). */
const hasPicture = (render: RenderState | undefined): boolean => !!render && render.status !== 'none' && !!render.asset && canServeToOwner(render.asset);

/** Published, with every page drawn: stage.ts's five stages done, read from the doc. */
export const comicPublished = (doc: ComicDoc | null | undefined): boolean =>
  doc?.publication?.status === 'live' && list(doc.pages).length > 0 && list(doc.pages).every((p) => hasPicture(p?.render));

/** Published, or every page and the cover drawn and up to date: nothing left that an old question could hold up. */
export const comicFinished = (doc: ComicDoc | null | undefined): boolean => comicPublished(doc) || comicDone(doc);

/** Everything the question points at in the comic is gone (its pages, lines or characters were removed). */
const subjectGone = (doc: ComicDoc, card: QuestionCard): boolean => {
  const pageOf = (id: unknown) => list(doc.pages).find((p) => p?.id === id);
  if (card.type === 'conflict') {
    const open = list(card.items).filter((it) => isObject(it) && !it.resolved);
    return open.length > 0 && open.every((it) => !!it.where?.pageId && !pageOf(it.where.pageId));
  }
  const standing = card.choices.map((c): boolean | null => {
    const v = isObject(c) && isObject(c.visual) ? c.visual : null;
    switch (v?.kind) {
      case 'balloon':
        return !!pageOf(v.pageId)?.panels?.some((p) => list(p?.lines).some((l) => l?.id === v.lineId));
      case 'spot':
        return !!pageOf(v.pageId);
      case 'cast':
        return list(doc.cast).some((c2) => c2?.id === v.characterId);
      default:
        return null; // not about one thing in the comic
    }
  });
  const bound = standing.filter((s): s is boolean => s !== null);
  return bound.length > 0 && !bound.includes(true);
};

// ── The rule ─────────────────────────────────────────────────────────────────

export interface QuestionOptions {
  /** This tab's message is on its way (it closes every question it does not answer). */
  sending?: boolean;
  /** The newest message when this visit began (its `at`): what a published comic was asked up to then is over. */
  visitFrom?: number;
  /** 'user': only what the person did closes it (the server's own answer rule: their next words may still answer it). */
  passedBy?: 'user';
}

/** The person's own close, stamped on the message, when it is well-formed. */
export const questionStampOf = (msg: Pick<Msg, 'closedAsks'> | null | undefined, cardId: string): QuestionStamp | undefined => {
  const all = msg?.closedAsks;
  if (!isObject(all) || !Object.prototype.hasOwnProperty.call(all, cardId)) return undefined;
  const stamp = all[cardId] as unknown;
  return isObject(stamp) && (stamp.how === 'not_now' || stamp.how === 'acted') && finite(stamp.at) ? { how: stamp.how, at: stamp.at } : undefined;
};

/** Why the unanswered question at a place in the chat is over, or null while it is open. */
export type QuestionRule = (msgIndex: number, cardIndex: number, card: QuestionCard) => QuestionClose | null;

/** The rule over one doc: one pass over the chat, then O(1) per question. */
export function questionRule(doc: ComicDoc, opts: QuestionOptions = {}): QuestionRule {
  const conv = conversationOf(doc);
  // For each message, what first moved the chat on after it.
  const after = new Array<QuestionClose | null>(conv.length).fill(null);
  // Work the person started below it, still running: it closes only what was asked before they started it.
  const startedAfter = new Array<number>(conv.length).fill(-Infinity);
  let next: QuestionClose | null = null;
  let started = -Infinity;
  for (let i = conv.length - 1; i >= 0; i -= 1) {
    after[i] = next;
    startedAfter[i] = started;
    const m = conv[i];
    if (m?.role === 'user') next = 'sent';
    else if (opts.passedBy === 'user' || !isNewTurn(m)) continue;
    else if (!finite(m.runAt) || reportsResult(m)) next = cardsOf(m).some(isQuestionCard) ? 'newer' : 'work';
    else started = Math.max(started, m.runAt);
  }
  const published = comicPublished(doc);
  const publishedAt = doc?.publication?.status === 'live' ? doc.publication.publishedAt : undefined;
  return (msgIndex, cardIndex, card) => {
    const m = conv[msgIndex];
    const stamp = questionStampOf(m, card.id);
    if (stamp) return stamp.how;
    const moved = after[msgIndex] ?? null;
    if (moved) return moved;
    if (opts.passedBy !== 'user') {
      if (finite(m?.at) && startedAfter[msgIndex] >= m.at) return 'acted';
      // One question at a time: the last one a reply asks is the one that stands.
      if (cardsOf(m).slice(cardIndex + 1).some((c) => isQuestionCard(c) && !isAnsweredQuestion(c))) return 'newer';
      if (finite(publishedAt) && finite(m?.at) && publishedAt > m.at) return 'acted';
      if (subjectGone(doc, card)) return 'gone';
      if (published && finite(opts.visitFrom) && finite(m?.at) && m.at <= opts.visitFrom) return 'finished';
    }
    return opts.sending ? 'sent' : null;
  };
}

export interface OpenQuestion {
  msg: Msg;
  card: QuestionCard;
  msgIndex: number;
  cardIndex: number;
}

/** The one question that is open now, or null. A newer one always closes the ones before it, so there is never a second. */
export function openQuestionOf(doc: ComicDoc | null | undefined, opts: QuestionOptions = {}): OpenQuestion | null {
  if (!doc) return null;
  const conv = conversationOf(doc);
  let rule: QuestionRule | null = null;
  for (let i = conv.length - 1; i >= 0; i -= 1) {
    const m = conv[i];
    if (m?.role === 'user') return null;
    const cards = cardsOf(m);
    for (let j = cards.length - 1; j >= 0; j -= 1) {
      const card = cards[j];
      if (!isQuestionCard(card) || isAnsweredQuestion(card)) continue;
      rule ??= questionRule(doc, opts);
      if (rule(i, j, card) === null) return { msg: m, card, msgIndex: i, cardIndex: j };
    }
  }
  return null;
}

/**
 * The ops that close the open question because the person said "Not now" or did something else: one `message_patch`
 * stamp on its message, or [] when nothing is open.
 */
export function questionStampOps(doc: ComicDoc, how: QuestionStamp['how'], at: number, cardId?: string): DocOp[] {
  const open = openQuestionOf(doc);
  if (!open || (cardId !== undefined && open.card.id !== cardId)) return [];
  const stamp: QuestionStamp = { how, at };
  return [{ op: 'message_patch', id: open.msg.id, patch: { closedAsks: { ...(isObject(open.msg.closedAsks) ? open.msg.closedAsks : {}), [open.card.id]: stamp } } }];
}

// ── What the person did ──────────────────────────────────────────────────────

/** Taps that answer a question, only look at something, or stop work: none of them moves the person past a question. */
const NOT_MOVING_ON: ReadonlySet<string> = new Set([
  'close_question', 'pick_option', 'resolve_conflict', 'cancel', 'table_read_stop', 'show_breakdown', 'note_quiet', 'skip_finishing', 'outage_wait'
]);
/** Upkeep a client sends on its own (photos leaving the message box, a page's lettering measured): not something they did. */
const UPKEEP_OPS: ReadonlySet<string> = new Set(['asset_meta', 'last_turn', 'message', 'message_patch', 'spend', 'memory']);

/** Whether this studio action (as the person's own tap or edit) moves them past an open question. */
export const actionMovesOn = (action: { type: string; ops?: unknown } | null | undefined): boolean => {
  if (!action || typeof action.type !== 'string' || NOT_MOVING_ON.has(action.type)) return false;
  if (action.type !== 'patch') return true;
  const ops = list(action.ops as unknown[]);
  return ops.some((op) => isObject(op) && typeof op.op === 'string' && !UPKEEP_OPS.has(op.op) && !(isObject(op.owner) && op.owner.kind === 'inbox'));
};

// ── Words ────────────────────────────────────────────────────────────────────

/** The line a closed question reads, before the question itself. */
export const QUESTION_CLOSED_WORDS: Readonly<Record<QuestionClose, string>> = {
  not_now: 'Not now',
  sent: 'You moved on',
  acted: 'You moved on',
  work: 'The comic moved on',
  newer: 'Replaced by a newer question',
  gone: 'No longer needed',
  finished: 'Closed when the comic was published'
};
