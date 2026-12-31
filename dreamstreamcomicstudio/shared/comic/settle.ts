// Settled cards (PROGRAM3 SETTLE-0 + SETTLE-SRV; settle.md §5; lead decision D3, CHANGED).
//
// What an old chat card turns into once the conversation has moved on. Pure: a function of the stored doc, plus this
// tab's message on its way, so a reload, a second tab and another device all agree, and legacy docs need no migration
// (an unanswered option card the chat moved past simply disappears).
//
// D3 (the owner: users "should not be able to view/edit those options once the chat has moved forward"): a settled card
// has NO controls and NO "Show details". It collapses to one line of words (summaryOf). A settled renders or media card
// adds one plain link to where the pictures live (the board or Assets) and mounts no image. There is no details model.
//
// Card states (§5.1): open = a question or approval the user can answer now; live = a current view that may carry
// actions; settled = the one summary line. A card settles once the conversation has MOVED ON past it (Q-SETTLE): a
// committed user message comes after its message, this tab's message is sending, or a later assistant message starts a
// new turn (an action's result, a job's outcome, the progress message a tap posts; movesOn). A message background work
// posted (Msg.runAt) for work that was already running when the card was asked passes it only if it asks something
// itself: a render finishing never folds the view the director showed while it drew. A question (options, conflict) has
// its own, stricter rule (questions.ts): it also closes on "Not now", on anything else the person does, and when newer
// work finishes under it; a closed one is one quiet line. An info-only notice message (a history budget notice, an
// archive eviction) is not an ask and moves nothing on. Exceptions: an open gate, a running render (on the latest renders card that
// includes it), a running publish and a waiting "wait and retry" stay live however old they are. Live views (plan,
// cast, renders, …) also settle when a newer card of the same kind arrives (kindKeyOf). Suggested looks nobody picked
// settle to nothing at all, and so does a Book card once a newer price replaced it (isHiddenSettle). CARD_SETTLE_RULES
// names the rule of every card type; settle.turns.test.ts fails when a card type has none.
//
// Two facts the live doc forgets are stamped on the card by the server with `message_patch` (≤ about 120 bytes each):
// a gate's outcome (`closed`, jobs.ts commitGate and session.ts's expiry, through gateStampOps) and a book card's counts
// (`counts`, withPlanCounts where a plan or breakdown card is posted). shared/comic/doc.ts is frozen in S2, so the
// stamped shapes are typed here and read through guards; normalizeCards keeps gate, plan and breakdown cards exactly as
// stored, so the extra fields survive a load.

import { normalizeReleaseLook, releaseLookWords } from './release/look.js';
import type { BookAutoPart, Card, ClientAction, ComicDoc, ConflictCard, Gate, Msg, RenderTarget, WorkPlanCard, WorkPlanCardClosed } from './doc.js';
import { getRender, PAGE_DESIGN_IDS } from './doc.js';
import { designEntry } from './composition/designs.js';
import type { DocOp } from './ops.js';
import { stampsHold } from './structure/stamp.js';
import { structureNoteKey } from './structure/card.js';
import { editionProgress } from './i18n.js';
import { languageSpec } from './languages.js';
import { languageName } from '../appLanguage.js';
import { newestLooks } from './keptLook.js';
import { getImageModel } from './models.js';
import { getStylePreset } from './stylePresets.js';
import { progressState } from './renderOutcome.js';
import { castPageShown } from './finish.js';
import { closingWords } from './closing.js';
import { hasRead, lookName } from './style/traits.js';
import { sourceWords } from './style/sourceWords.js';
import { styleCheckPlanEnded, styleRestWaits } from './style/check.js';
import { nextIssueCardLabel } from './release/set.js';
import { isAnsweredQuestion, isAskingOptions, isNewTurn, isPickedCard, isQuestionCard, openQuestionOf, questionRule, QUESTION_CLOSED_WORDS, type QuestionClose, type QuestionRule } from './questions.js';

export { isPickedCard, isQuestionCard } from './questions.js';

// ── Flags ────────────────────────────────────────────────────────────────────

/** Rollout stage of settled cards (PROGRAM3 D6): 'off' is the kill switch, 'admins' shows them to admins only. */
export type SettledCardsStage = 'off' | 'admins' | 'all';

/**
 * Everyone (R00: old questions close for every creator, not only admins). Admins
 * had it first in S2. A code constant, not an env var: 'off' is the kill switch (one commit and a redeploy). The client
 * reads `studio.caps.admin` only for the 'admins' stage, so capabilities.ts is untouched.
 */
export const SETTLED_CARDS: SettledCardsStage = 'all';

/** Whether settled cards apply for this viewer at a stage. */
export const settledCardsOn = (admin: boolean | null | undefined, stage: SettledCardsStage = SETTLED_CARDS): boolean =>
  stage === 'all' || (stage === 'admins' && admin === true);

/**
 * settle.md §8 D7 (accept "Noir ink, please" as picking "Noir ink": a courtesy suffix only, never a fuzzy guess) has no
 * recommended default and no PROGRAM3 §6 entry, so it stays off until the owner decides.
 */
export const SETTLE_COURTESY_MATCH: boolean = false;

// ── Terms ────────────────────────────────────────────────────────────────────

type OptionsCard = Extract<Card, { type: 'options' }>;
type GateCard = Extract<Card, { type: 'gate' }>;
type BookCard = Extract<Card, { type: 'plan' | 'breakdown' }>;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isCard = (v: unknown): v is Card => isObject(v) && typeof v.type === 'string';
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/**
 * This tab's message on its way (useStudio's pending bubble, studioReducer PendingUserMessage): only a 'sending' one
 * passes the cards before it. `card` is the option card it answers, when the client named one.
 */
export interface SettlePending {
  text: string;
  status: 'sending' | 'failed';
  card?: { id: string; choiceIds?: string[]; custom?: string; reopened?: boolean };
}

export interface SettleOptions {
  pending?: SettlePending | null;
  /** The director is working (studio.busy): a translation card stays live while its editions are still being written. */
  working?: boolean;
  /**
   * 'user': a card is moved past only by a later user message (the server's answer rule, isPassed). The director's
   * history reads outcomes this way, so a question the creator may answer now in free text never reads "no option
   * picked" there while the server still takes the next message as its answer. Default: any message that movesOn.
   */
  passedBy?: 'user';
  /** The newest message when this visit began: a published comic's questions up to then are over (questions.ts). */
  visitFrom?: number;
}

export type SettleState = 'open' | 'live' | 'settled';

/**
 * Why a card settled:
 * - options: 'picked' (a choice; this tab's answer too), 'answered' (a typed answer), 'skipped' (passed unanswered);
 * - conflict: 'resolved' (every item answered), 'left' (passed with items unresolved: the creator's edit stands);
 * - gate: 'closed' (closed or replaced; summaryOf reads the stamp); a gate's own breakdown: 'folded' into that line;
 * - work_plan: 'closed' (done, not now, ended), or 'folded' into the newer card when a newer price replaced it;
 * - live views: 'newer' (a newer card of the same kind), 'passed'; style_presets also 'picked';
 * - publish: 'done' (published or declined).
 */
export type SettleOutcome = 'picked' | 'answered' | 'skipped' | 'resolved' | 'left' | 'closed' | 'folded' | 'newer' | 'passed' | 'done';

export interface CardSettle {
  state: SettleState;
  outcome?: SettleOutcome;
  /** Settled by this tab's sending message, before the server has it. */
  pending?: true;
  /** options: the picked choice ids, or the typed answer ('answered'). */
  picked?: string[];
  /** A question that closed without an answer: why (questions.ts). */
  closed?: QuestionClose;
}

const OPEN: CardSettle = Object.freeze({ state: 'open' }) as CardSettle;
const LIVE: CardSettle = Object.freeze({ state: 'live' }) as CardSettle;
const settled = (outcome: SettleOutcome, extra: Partial<CardSettle> = {}): CardSettle => ({ state: 'settled', outcome, ...extra });

const conversationOf = (doc: ComicDoc | null | undefined): Msg[] => (Array.isArray(doc?.conversation) ? doc!.conversation : []);
const cardsOf = (m: Msg | undefined): Card[] => (Array.isArray(m?.cards) ? (m!.cards as Card[]) : []);

/** Index of the last committed user message, or -1. */
const lastUserIndex = (conv: readonly Msg[]): number => {
  for (let i = conv.length - 1; i >= 0; i -= 1) if (conv[i]?.role === 'user') return i;
  return -1;
};

const sending = (opts: SettleOptions | undefined): SettlePending | null =>
  opts?.pending && opts.pending.status === 'sending' && typeof opts.pending.text === 'string' ? opts.pending : null;

/** A committed user message comes after message `msgIndex` (the server's view: the message being routed is not in yet). */
const passedCommitted = (conv: readonly Msg[], msgIndex: number): boolean => msgIndex < lastUserIndex(conv);

/**
 * The server's answer rule (§5.1, director.ts answerByRef / recordOptionAnswer): a committed user message comes after
 * the card's message, or this tab's message is sending. A typed answer still records on a question a later assistant
 * turn moved past (it is the most recent unanswered question since the creator's last message), so this stays keyed on
 * user messages; what the chat SHOWS follows movesOn (settleWith).
 */
export const isPassed = (doc: ComicDoc | null | undefined, msgIndex: number, opts: SettleOptions = {}): boolean =>
  passedCommitted(conversationOf(doc), msgIndex) || !!sending(opts);

/**
 * A tap on a closed question's line may bring it back: it was never answered and what it asks about still stands. A
 * conflict only until the person's next message, as the server takes its answers (isPassed); an options card any time,
 * since its answer goes as a message that names the question.
 */
export const canReopen = (doc: ComicDoc | null | undefined, msgIndex: number, card: Card, settle: CardSettle | null | undefined): boolean =>
  settle?.state === 'settled' && !!settle.closed && settle.closed !== 'gone' && !settle.pending && (card.type === 'options' ? card.choices?.length > 0 : card.type === 'conflict' && msgIndex >= 0 && !isPassed(doc, msgIndex));

/** When the background work that posted this assistant message started (Msg.runAt), or null for any other message. */
export const runStartOf = (m: Msg | null | undefined): number | null =>
  isObject(m) && m.role === 'assistant' && typeof m.runAt === 'number' && Number.isFinite(m.runAt) ? m.runAt : null;

/**
 * The message asks the creator something new: a question with choices, a conflict, an approval or suggested looks. A
 * background message that asks moves the chat on like any other turn; one that only reports does not (movesOn).
 */
export const carriesAsk = (m: Msg | null | undefined): boolean =>
  cardsOf(m ?? undefined).some(
    (c) => isCard(c) && ((isAskingOptions(c)) || c.type === 'conflict' || c.type === 'gate' || c.type === 'style_presets' || c.type === 'draft_offer' || c.type === 'work_plan')
  );

/**
 * Whether a message moves the conversation on past the cards before it (Q-SETTLE): any user message, and any assistant
 * message that is a new turn — it offers next steps, or carries a card other than an info-only notice, or says
 * something with no card at all. An info-only notice message (only `notice` cards without fixes, no next steps: a
 * history budget notice, an archive eviction, a refused stub's note) is not an ask and moves nothing on, so it never
 * closes a question the creator is about to answer. An empty message moves nothing on.
 *
 * With `past` (the message whose cards are judged): a message background work posted (Msg.runAt) for work that started
 * before `past` was posted does not move past it unless it asks something itself (carriesAsk). A render finishing, a
 * late progress message or a translation's result never folds a view the director showed while that work ran; the
 * progress and result of something the creator started after the card (a tap) still do. This is the views' rule: a
 * question is over by its own rule (questions.ts), where finished work does close it.
 */
export const movesOn = (m: Msg | null | undefined, past?: Pick<Msg, 'at'> | null): boolean => {
  if (!isNewTurn(m)) return false;
  const runAt = runStartOf(m);
  if (runAt === null || !past || typeof past.at !== 'number' || !Number.isFinite(past.at)) return true;
  return runAt >= past.at || carriesAsk(m);
};

/**
 * For every message, whether a later message moves the conversation on past it (movesOn(later, it)); one backward pass.
 * With passedBy 'user', only a later user message counts (isPassed).
 */
const movedOnList = (conv: readonly Msg[], passedBy?: 'user'): boolean[] => {
  const out = new Array<boolean>(conv.length).fill(false);
  // Over the messages after i: a move that counts for any card; and the latest start among background moves.
  let plain = false;
  let background = false;
  let latestRun = -Infinity;
  for (let i = conv.length - 1; i >= 0; i -= 1) {
    const at = conv[i]?.at;
    out[i] = plain || (background && (typeof at !== 'number' || !Number.isFinite(at) || latestRun >= at));
    const m = conv[i];
    if (passedBy === 'user') {
      if (m?.role === 'user') plain = true;
      continue;
    }
    if (!isNewTurn(m)) continue;
    const runAt = runStartOf(m);
    if (runAt === null || carriesAsk(m)) plain = true;
    else {
      background = true;
      latestRun = Math.max(latestRun, runAt);
    }
  }
  return out;
};

const ownerKey = (owner: unknown): string => {
  if (!isObject(owner)) return '?';
  return `${str(owner.kind)}:${str(owner.id)}`;
};
const targetKey = (target: unknown): string => (isObject(target) ? `${str(target.kind)}:${str(target.id)}` : '?');

/**
 * The kind key of a live view (§5.1): a card is `latest` when no later card has the same key. null for cards that do
 * not settle on "newer" (questions, gates, notices, publish, outages, a gate's own breakdown, unknown types).
 */
export const kindKeyOf = (card: Card | null | undefined): string | null => {
  if (!isCard(card)) return null;
  switch (card.type) {
    case 'plan':
    case 'handmade_plan':
      return 'book';
    case 'breakdown':
      return card.gateId ? null : 'book';
    case 'style_choice':
    case 'cast':
    case 'recap':
    case 'style_presets':
    case 'share':
    case 'renders':
    case 'finishing':
    case 'look':
    case 'style_check':
    case 'review':
      return card.type;
    case 'refs':
      return `refs:${ownerKey(card.owner)}`;
    case 'versions':
      return `versions:${targetKey(card.target)}`;
    case 'translation':
      return `translation:${(Array.isArray(card.languages) ? card.languages.filter((l) => typeof l === 'string') : []).slice().sort().join(',')}`;
    case 'structure_change':
      return card.state === 'staged' ? 'structure_change' : null;
    case 'variations':
      return `variations:${str(card.pageId)}`;
    case 'history':
      return `history:${str((card as { view?: unknown }).view)}`;
    case 'options':
      // Picked for you: a newer card about the same thing replaces the older one (one live card per `about`).
      return isPickedCard(card) && str(card.about) ? `picked:${str(card.about)}` : null;
    default:
      return null;
  }
};

/** What a card offers: a question to answer, an approval that spends, a live view of the comic, or a status line. */
export type SettleRuleKind = 'question' | 'approval' | 'view' | 'status';

export interface CardSettleRule {
  kind: SettleRuleKind;
  /** When it settles, in words (the rule settleWith applies). */
  settles: string;
  /** When it stays live although the conversation moved past it, and why (absent: never). */
  staysLive?: string;
}

/**
 * The settle rule of every card type the doc can store (Q-SETTLE), in words. Typed by `Card['type']`, so a new card type
 * does not compile without one (nor without a case in settleWith, whose switch ends in a `never` check).
 * settle.turns.test.ts runs every type through the tap / typed reply / later turn / reload sequences and checks that
 * exactly the types that declare `staysLive` stay live under their condition.
 */
export const CARD_SETTLE_RULES: Readonly<Record<Card['type'], CardSettleRule>> = {
  options: { kind: 'question', settles: 'answered (a tap or a matching typed answer), “Not now”, or over (questions.ts); one quiet line that a tap reopens' },
  conflict: { kind: 'question', settles: 'every item resolved, “Not now”, or over (questions.ts): the creator’s version stands' },
  style_presets: { kind: 'question', settles: 'a look picked (stamped), a newer suggestion, or moved past; nothing picked hides it' },
  draft_offer: { kind: 'question', settles: 'Draft or Not now chosen (stamped), or moved past; nothing chosen hides it' },
  gate: {
    kind: 'approval',
    settles: 'its gate closes, is replaced, superseded or expires (stamped); a stale Approve is never mounted',
    staysLive: 'while doc.gate is this open gate: the one live approval, and no typed reply approves a spend'
  },
  publish: { kind: 'approval', settles: 'published, declined or failed, or moved past while pending', staysLive: 'while the publish runs' },
  work_plan: {
    kind: 'approval',
    settles: 'declined, ended or done (stamped): one line; replaced by a fresh card or no longer the comic’s plan: nothing at all',
    staysLive: 'while doc.workPlan is its plan and offered, running or paused: the one Approve, then the run’s stepper'
  },
  breakdown: { kind: 'view', settles: 'a newer plan view, or moved past; a gate’s own breakdown folds into the gate', staysLive: 'a gate’s own breakdown, while its gate is open' },
  plan: { kind: 'view', settles: 'a newer plan view, or moved past (approving posts the drawing’s message)' },
  style_choice: { kind: 'view', settles: 'a newer look card, the person’s next message, or drawing starts (a pick posts nothing: the card marks it)' },
  cast: { kind: 'view', settles: 'a newer cast card, or moved past (drawing sheets posts its progress)' },
  recap: { kind: 'view', settles: 'a newer recap, or moved past (a change is sent as a message)' },
  renders: { kind: 'view', settles: 'a newer card for the same pictures, or moved past once nothing it shows is drawing', staysLive: 'the latest card that includes a picture still drawing' },
  versions: { kind: 'view', settles: 'a newer card for the same picture, or moved past' },
  refs: { kind: 'view', settles: 'a newer card for the same owner, or moved past' },
  translation: { kind: 'view', settles: 'a newer card for the same languages, or moved past', staysLive: 'the latest card for its languages while the director writes an edition' },
  history: { kind: 'view', settles: 'a newer card of the same view, or moved past' },
  share: { kind: 'view', settles: 'a newer share card, or moved past' },
  research: { kind: 'status', settles: 'moved past' },
  notice: { kind: 'status', settles: 'moved past; a taken fix retires its alternatives (NoticeCard)' },
  model_outage: { kind: 'status', settles: 'moved past', staysLive: 'while its “Wait and retry” is waiting (stored on the card)' },
  credit: { kind: 'status', settles: 'moved past (a new message, or the run its “Draw” button starts)' },
  handmade_plan: { kind: 'view', settles: 'a newer plan view, or moved past (the storyboard stays on the bench)' },
  finishing: { kind: 'view', settles: 'Skip (stamped), a newer “While it draws” card, the premiere, or moved past; its line says what the book has' },
  look: { kind: 'view', settles: 'a newer Look card, or moved past (the Look panel keeps the live one; its line names the look)' },
  source_note: { kind: 'status', settles: 'moved past (a closest look tapped applies at once; its line keeps the reason)' },
  structure_change: { kind: 'status', settles: 'moved past (its Undo stays on the card and on the receipt)', staysLive: 'while it is the newest proposal and its pages are as it shows them' },
  variations: { kind: 'view', settles: 'a newer card for the same page, or moved past' },
  review: { kind: 'view', settles: 'a newer review, or the person’s next message (a line whose fault is gone leaves it by itself)' },
  ideas: { kind: 'status', settles: 'moved past (Not now keeps an idea away until its pages change)' },
  layout_change: { kind: 'status', settles: 'moved past (its Undo stays on the card while the pages are as it left them; its line names the pages)' },
  release_look: { kind: 'status', settles: 'moved past (its Undo stays while the comic still has the look it made; its line names the look)' },
  next_issue: { kind: 'status', settles: 'moved past (its one free tap starts the next issue or makes the series; its line says which)' },
  collection: { kind: 'status', settles: 'moved past (its one free tap makes the collection and opens it; its line names the stories)' },
  change: { kind: 'status', settles: 'moved past (its Before/After, Back and Try another stay while the page still shows that take; its line names the panel)' },
  style_check: {
    kind: 'question',
    settles: 'Keep going (page 1 kept), page 1 drawn again and passing with nothing left waiting, End plan, a newer Style check, or moved past once decided',
    staysLive: 'while page 1’s miss waits on a choice (style.pilot is this page’s miss), or page 1 passed and the rest still waits for Keep going'
  }
};

// ── Matching an answer to a card's choices (moved from director.ts normalizeAnswer / pickedChoices) ─────────────

/** Lower-case, whitespace collapsed (director.ts normalizeAnswer). */
export const normalizeAnswer = (s: string): string => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();

// "…, please" / "… thanks!" / "…!" — one courtesy word and closing punctuation at the very end (D7, behind the flag).
const COURTESY_SUFFIX_RE = /(?:[\s,;:–—-]*\b(?:please|pls|plz|thanks|thank you|thx|ty)\b)?[\s!.…]*$/u;

const choiceText = (c: unknown): { id: string; reply: string; label: string } | null =>
  isObject(c) && typeof c.id === 'string' ? { id: c.id, reply: normalizeAnswer(str(c.reply) || str(c.label)), label: normalizeAnswer(str(c.label)) } : null;

const exactChoices = (card: OptionsCard, want: string): string[] => {
  if (!want) return [];
  const choices = (Array.isArray(card.choices) ? card.choices : []).map(choiceText).filter((c): c is NonNullable<typeof c> => !!c);
  const byText = (s: string) => choices.find((c) => c.reply === s || c.label === s);
  const one = byText(want);
  if (one) return [one.id];
  // "2" is the second choice, as the card numbers them. Never where a choice has a number of its own ("8 pages").
  const nth = /^#?([1-9])[.)]?$/.exec(want);
  if (nth && Number(nth[1]) <= choices.length && !choices.some((c) => /\d/.test(c.label))) return [choices[Number(nth[1]) - 1].id];
  if (!card.multi) return [];
  // A multi-select card sends its picks as "A, B and C" (OptionsCard.joinChoices).
  const parts = want.split(/\s*,\s*|\s+and\s+/).filter(Boolean);
  const ids = parts.map((p) => byText(p)?.id);
  return parts.length > 1 && ids.every((id): id is string => !!id) ? [...new Set(ids)] : [];
};

/**
 * The choice ids the user's text picks on an options card (none when it is free text). Exact after lower-casing and
 * collapsing whitespace; a multi-select card also takes "A, B and C". With the courtesy match on (D7,
 * SETTLE_COURTESY_MATCH), a choice followed only by "please", "thanks", "!" or "." picks it too — never a fuzzy guess.
 */
export function matchChoices(card: OptionsCard, userText: string, opts: { courtesy?: boolean } = {}): string[] {
  if (!isCard(card) || card.type !== 'options') return [];
  const want = normalizeAnswer(userText);
  const exact = exactChoices(card, want);
  if (exact.length || !(opts.courtesy ?? SETTLE_COURTESY_MATCH)) return exact;
  const trimmed = want.replace(COURTESY_SUFFIX_RE, '').trim();
  return trimmed && trimmed !== want ? exactChoices(card, trimmed) : [];
}

const answeredOf = (card: OptionsCard): string[] => (Array.isArray(card.answered) ? card.answered.filter((a): a is string => typeof a === 'string' && !!a) : []);

// ── The settle rule ─────────────────────────────────────────────────────────

interface PendingAnswer {
  msgIndex: number;
  cardId: string;
  ids: string[];
  custom: boolean;
}

/** Everything the per-card rule needs, computed once per doc revision (O(messages × cards)). */
interface SettleContext {
  doc: ComicDoc;
  conv: Msg[];
  lastUser: number;
  /** Per message: a later message moved the conversation on past it (movesOn with that message; movedOnList). */
  movedOn: boolean[];
  pending: SettlePending | null;
  /** The option card this tab's sending message answers, as the server would record it. */
  answer: PendingAnswer | null;
  /** Last position of each kind key: [message index, card index]. */
  last: Map<string, [number, number]>;
  /**
   * Last renders card that includes each target (targetKey): [message index, card index]. A busy target keeps only
   * THAT card live; an older card whose page a newer run is redrawing stays settled ("· 1 being redrawn").
   */
  lastRender: Map<string, [number, number]>;
  working: boolean;
  /** Why an unanswered question is over (questions.ts), or null while it is open. */
  over: QuestionRule;
}

/** What a reopened question's answer says in the chat: the question first, since other talk has come between. */
export const reopenedReply = (question: string, reply: string): string => {
  const about = clip(question.replace(/[\s?!.…]+$/u, ''), 90);
  return about ? `About “${about}”: ${reply.trim()}` : reply.trim();
};

/** A typed answer is the message itself; a reopened question's may carry the question before it (reopenedReply). */
export const answerIsMessage = (text: string, custom: string, question: string, reopened?: boolean): boolean => {
  const said = normalizeAnswer(text);
  const want = normalizeAnswer(custom);
  return !!want && (said === want || (reopened === true && said === normalizeAnswer(reopenedReply(question, custom))));
};

/**
 * The card a sending message answers, the way the server records it (director.ts recordOptionAnswer): the card the
 * client named, when it is not passed and the answer fits it; otherwise the most recent unanswered, not-passed options
 * card whose choices the text matches.
 */
const pendingAnswerOf = (conv: Msg[], lastUser: number, pending: SettlePending | null): PendingAnswer | null => {
  if (!pending) return null;
  const ref = isObject(pending.card) && typeof pending.card.id === 'string' ? pending.card : null;
  if (ref) {
    for (let i = conv.length - 1; i >= 0; i -= 1) {
      const m = conv[i];
      if (m?.role !== 'assistant') continue;
      const card = cardsOf(m).find((c): c is OptionsCard => isCard(c) && c.type === 'options' && c.id === ref.id);
      if (!card) continue;
      // A Picked card is answered by pick_option, never by a message.
      if (isPickedCard(card)) return null;
      // A passed or answered card is kept as it is (answerByRef 'kept'): nothing is recorded, no other card is guessed.
      // A question the person reopened takes its answer however far back it is.
      if ((i <= lastUser && ref.reopened !== true) || answeredOf(card).length) return null;
      const ids = [...new Set(Array.isArray(ref.choiceIds) ? ref.choiceIds.filter((id): id is string => typeof id === 'string') : [])];
      if (ids.length) {
        const known = ids.every((id) => (card.choices || []).some((c) => isObject(c) && c.id === id));
        return known && (card.multi || ids.length === 1) ? { msgIndex: i, cardId: card.id, ids, custom: false } : null;
      }
      const custom = str(ref.custom).replace(/\s+/g, ' ').trim();
      if (!card.allowCustom || !answerIsMessage(pending.text, custom, str(card.question), ref.reopened)) return null;
      return { msgIndex: i, cardId: card.id, ids: [custom], custom: true };
    }
    // The named card is gone: the server matches the text alone (below).
  }
  for (let i = conv.length - 1; i > lastUser; i -= 1) {
    const m = conv[i];
    if (m?.role !== 'assistant') continue;
    for (const card of cardsOf(m)) {
      if (!isCard(card) || card.type !== 'options' || isPickedCard(card) || answeredOf(card).length) continue;
      const ids = matchChoices(card, pending.text);
      if (ids.length) return { msgIndex: i, cardId: card.id, ids, custom: false };
    }
  }
  return null;
};

const contextOf = (doc: ComicDoc, opts: SettleOptions = {}): SettleContext => {
  const conv = conversationOf(doc);
  const lastUser = lastUserIndex(conv);
  const pending = sending(opts);
  const last = new Map<string, [number, number]>();
  const lastRender = new Map<string, [number, number]>();
  const over = questionRule(doc, { sending: !!pending, ...(opts.passedBy ? { passedBy: opts.passedBy } : {}), ...(opts.visitFrom !== undefined ? { visitFrom: opts.visitFrom } : {}) });
  conv.forEach((m, i) => cardsOf(m).forEach((c, j) => {
    const key = kindKeyOf(c);
    if (key) last.set(key, [i, j]);
    if (isCard(c) && c.type === 'renders' && Array.isArray(c.targets)) {
      for (const t of c.targets) if (isObject(t)) lastRender.set(targetKey(t), [i, j]);
    }
  }));
  return { doc, conv, lastUser, movedOn: movedOnList(conv, opts.passedBy), pending, answer: pendingAnswerOf(conv, lastUser, pending), last, lastRender, working: opts.working === true, over };
};

const isBusy = (doc: ComicDoc, target: RenderTarget): boolean => {
  try {
    const status = getRender(doc, target)?.status;
    return status === 'queued' || status === 'rendering';
  } catch {
    return false;
  }
};

const translationRunning = (doc: ComicDoc, languages: unknown): boolean => {
  if (!Array.isArray(languages)) return false;
  try {
    return languages.some((lang) => typeof lang === 'string' && !!languageSpec(lang) && (() => {
      const p = editionProgress(doc, lang);
      return p.done < p.total;
    })());
  } catch {
    return false;
  }
};

const gateOpen = (doc: ComicDoc, gateId: unknown): boolean => !!doc.gate && doc.gate.id === gateId && doc.gate.status === 'open';

/** Whether pages, characters or the cover started drawing after this message (a run that was already going doesn't count). */
const drewAfter = (ctx: SettleContext, msgIndex: number): boolean => {
  const asked = ctx.conv[msgIndex]?.at ?? 0;
  return ctx.conv.some(
    (m, i) =>
      i > msgIndex &&
      !(typeof m.runAt === 'number' && m.runAt < asked) &&
      cardsOf(m).some((c) => isCard(c) && c.type === 'renders' && Array.isArray(c.targets) && c.targets.some((t) => isObject(t) && t.kind !== 'style_option'))
  );
};

function settleWith(ctx: SettleContext, msgIndex: number, cardIndex: number, card: Card): CardSettle {
  const { doc } = ctx;
  // Moved past by the stored conversation: a later user message or a later assistant turn (movesOn).
  const movedOn = ctx.movedOn[msgIndex] === true;
  const passed = movedOn || !!ctx.pending;
  const key = kindKeyOf(card);
  const at = key ? ctx.last.get(key) : undefined;
  const latest = !at || (at[0] === msgIndex && at[1] === cardIndex);
  const view = (): CardSettle => (!latest ? settled('newer') : passed ? settled('passed') : LIVE);
  // An unanswered question: open, or over and why (questions.ts). `pending`: only this tab's sending message closed it.
  const questionState = (outcome: 'skipped' | 'left'): CardSettle => {
    if (!isQuestionCard(card)) return OPEN;
    const closed = ctx.over(msgIndex, cardIndex, card);
    if (!closed) return OPEN;
    return settled(outcome, { closed, ...(closed === 'sent' && !(msgIndex < ctx.lastUser) ? { pending: true as const } : {}) });
  };
  switch (card.type) {
    case 'options': {
      if (isPickedCard(card)) {
        // Live (tappable) until the chat moves on or a newer card about the same thing replaces it; then one line.
        const picked = typeof card.picked === 'string' && card.picked ? [card.picked] : [];
        if (!latest || passed) return picked.length ? settled('picked', { picked, ...(!latest || movedOn ? {} : { pending: true }) }) : settled('skipped');
        return LIVE;
      }
      const answered = answeredOf(card);
      if (answered.length) {
        const ids = new Set((card.choices || []).filter(isObject).map((c) => c.id));
        return settled(answered.every((a) => ids.has(a)) ? 'picked' : 'answered', { picked: answered });
      }
      // This tab's message on its way answers this card (the server records it the same way): picked, even when a
      // later assistant turn had already moved past the question.
      const a = ctx.pending ? ctx.answer : null;
      if (a && a.msgIndex === msgIndex && a.cardId === card.id) return settled(a.custom ? 'answered' : 'picked', { pending: true, picked: a.ids });
      // A card with nothing to choose never asked anything: gone once passed, as before.
      if (!isAskingOptions(card)) return movedOn ? settled('skipped') : ctx.pending ? settled('skipped', { pending: true }) : OPEN;
      return questionState('skipped');
    }
    case 'conflict':
      return isAnsweredQuestion(card) ? settled('resolved') : questionState('left');
    case 'draft_offer':
      // Answered (stamped by the server): "You asked for a full draft" / "Not now". Passed unanswered: it disappears.
      if (card.answer === 'draft' || card.answer === 'not_now') return settled('picked', { picked: [card.answer] });
      if (movedOn) return settled('skipped');
      if (ctx.pending) return settled('skipped', { pending: true });
      return OPEN;
    case 'gate':
      // An open gate never settles on passed: it is the one live approval (the redesign's Approval bar mirrors it).
      return gateOpen(doc, card.gateId) ? OPEN : settled('closed');
    case 'work_plan': {
      // Like a gate: the comic's current plan never settles on passed. Offered: its Approve is open; running or paused:
      // its stepper is live. Anything else (replaced, declined, done, or another plan now) is one settled line.
      const plan = doc.workPlan;
      if (!card.closed && plan && plan.id === card.planId) {
        if (plan.status === 'proposed') return OPEN;
        if (plan.status === 'running' || plan.status === 'paused') return LIVE;
      }
      // Replaced, it is folded into the newer card: the chat shows one price, not the line of an old one above it.
      return settled(workPlanEnd(card, doc) === 'replaced' ? 'folded' : 'closed');
    }
    case 'breakdown':
      if (card.gateId) return gateOpen(doc, card.gateId) ? LIVE : settled('folded');
      return view();
    case 'renders': {
      const targets = Array.isArray(card.targets) ? card.targets : [];
      // A running render shows its progress until it finishes, however old its message is — but only on the latest
      // renders card that includes the busy target: "Redraw page 1" never brings every earlier card with page 1 back.
      const ownRun = (t: unknown): boolean => {
        if (!isObject(t) || !isBusy(doc, t as RenderTarget)) return false;
        const at = ctx.lastRender.get(targetKey(t));
        return !!at && at[0] === msgIndex && at[1] === cardIndex;
      };
      if (targets.some(ownRun)) return LIVE;
      return view();
    }
    case 'style_presets':
      // A pick marks the card, which stays as long as it would have (another look is one tap away); then one line.
      if (typeof card.picked === 'string' && card.picked) return latest && !passed ? LIVE : settled('picked');
      return view();
    case 'style_choice':
      // The looks stay open to compare, whatever the studio says after them, until the person's next message or until
      // drawing starts (their look is decided then, chosen or not).
      if (!latest) return settled('newer');
      return ctx.pending || ctx.lastUser > msgIndex || drewAfter(ctx, msgIndex) ? settled('passed') : LIVE;
    case 'review':
      // Its own buttons post what they did (a panel drawn again): the rest of the list stays open to work through.
      if (!latest) return settled('newer');
      return ctx.pending || ctx.lastUser > msgIndex ? settled('passed') : LIVE;
    case 'finishing':
      // "While it draws": Skip settles it at once; so does the premiere (the book is finished). Otherwise a live view.
      if (card.skipped === true) return settled('skipped');
      if (typeof doc.book?.premieredAt === 'number') return settled('done');
      return view();
    case 'translation':
      // Only the latest card for these languages stays live while the director writes an edition; an older card for
      // an edition that never finished (failed, abandoned) stays settled.
      if (latest && ctx.working && translationRunning(doc, card.languages)) return LIVE;
      return view();
    case 'publish':
      if (card.status === 'done' || card.status === 'declined') return settled('done');
      // A publish that is running shows its progress until it ends, however old (like a running render).
      if (card.status === 'running') return LIVE;
      return passed ? settled('passed') : LIVE;
    case 'model_outage':
      // A waiting "Wait and retry" (on the card itself, so every tab agrees) keeps its card, and "Don't retry", live.
      if (card.wait?.state === 'waiting') return LIVE;
      return passed ? settled('passed') : LIVE;
    case 'plan':
    case 'handmade_plan':
    case 'cast':
    case 'recap':
    case 'refs':
    case 'versions':
    case 'share':
    case 'history':
    case 'look':
      return view();
    case 'style_check': {
      // Page 1 missed the drawings and the rest of the run waits on the person: the newest Style check stays open
      // whatever the chat says next, until they choose. Keep going stamps 'kept'. Page 1 drawn again closer and passing
      // reads 'pass': the card stays open while its rest still waits (Keep going draws it), else it is done. A plan of
      // work that ended (End plan) closes it: nothing more runs from it.
      const pilot = doc.style?.pilot;
      const mine = !!pilot && pilot.pageId === card.pageId;
      if (mine && pilot.verdict === 'kept') return settled('picked', { picked: ['keep'] });
      const ended = styleCheckPlanEnded(doc, card);
      if (mine && pilot.verdict === 'pass') return latest && !ended && styleRestWaits(doc, card, pilot.at) ? OPEN : settled('done');
      if (mine && pilot.verdict === 'miss' && ended) return settled('closed');
      if (mine && pilot.verdict === 'miss' && latest) return OPEN;
      return view();
    }
    case 'structure_change':
      // A proposal waits for its answer while the pages are still the ones it shows.
      if (card.state === 'staged' && doc.settings?.notes?.snoozed?.[structureNoteKey(card.id)]) return settled('passed');
      if (card.state === 'staged' && latest && stampsHold(doc, card.stamps)) return LIVE;
      return passed ? settled('passed') : LIVE;
    case 'variations':
      return view();
    case 'ideas':
    case 'notice':
    case 'research':
    case 'credit':
    case 'source_note':
    case 'layout_change':
    case 'release_look':
    case 'next_issue':
    case 'collection':
    case 'change':
      return passed ? settled('passed') : LIVE;
    default: {
      // Every card type the doc can store has a rule above: a new one does not compile until it gets one here (and in
      // CARD_SETTLE_RULES). A type this build does not know (a newer server) settles once passed.
      const unknown: never = card;
      void unknown;
      return passed ? settled('passed') : LIVE;
    }
  }
}

const positionOf = (conv: Msg[], msgIndex: number, card: Card): number => {
  const cards = cardsOf(conv[msgIndex]);
  const same = cards.indexOf(card);
  if (same >= 0) return same;
  return cards.findIndex((c) => isCard(c) && c.type === card.type && (c as { id?: unknown }).id === (card as { id?: unknown }).id);
};

/** How one card reads now (§5.2). `msgIndex` is its message's index in doc.conversation. */
export function cardSettle(doc: ComicDoc, msgIndex: number, card: Card, opts: SettleOptions = {}): CardSettle {
  if (!isCard(card)) return settled('passed');
  const ctx = contextOf(doc, opts);
  return settleWith(ctx, msgIndex, positionOf(ctx.conv, msgIndex, card), card);
}

/** Settle states by message and card id (settleKey); built once per doc revision. */
export type SettleIndex = ReadonlyMap<string, CardSettle>;

export const settleKey = (msgId: string, cardId: string): string => `${msgId}\u0000${cardId}`;

/** Every card's settle state in one pass (ConversationPane memoises it per revision). */
export function buildSettleIndex(doc: ComicDoc, opts: SettleOptions = {}): SettleIndex {
  const out = new Map<string, CardSettle>();
  if (!doc) return out;
  const ctx = contextOf(doc, opts);
  ctx.conv.forEach((m, i) => {
    if (!m || typeof m.id !== 'string') return;
    cardsOf(m).forEach((card, j) => {
      if (!isCard(card) || typeof (card as { id?: unknown }).id !== 'string') return;
      out.set(settleKey(m.id, (card as { id: string }).id), settleWith(ctx, i, j, card));
    });
  });
  return out;
}

/** The settle state of a card in an index (undefined when the card is not in the doc the index was built from). */
export const settleOf = (index: SettleIndex, msg: Pick<Msg, 'id'>, card: Pick<Card, 'id'>): CardSettle | undefined => index.get(settleKey(msg.id, card.id));

/**
 * A question of the Director's is open now (questions.ts openQuestionOf): the message queue holds on it (messageQueue.ts).
 * This tab's message on its way closes it: it is an answer, or the person moving on. `visitFrom`: when this visit began.
 */
export function isOpenQuestion(doc: ComicDoc | null | undefined, pending?: SettlePending | null, visitFrom?: number): boolean {
  if (sending({ pending })) return false;
  return !!openQuestionOf(doc, visitFrom !== undefined ? { visitFrom } : {});
}

// ── Server stamps (the two facts the live doc forgets) ───────────────────────────────────────

/** How a gate closed. 'replaced': a newer gate took its place; 'superseded': a newer action made it moot. */
export type GateClosedStatus = 'approved' | 'declined' | 'nothing_to_draw' | 'replaced' | 'expired' | 'superseded';
export const GATE_CLOSED_STATUSES: readonly GateClosedStatus[] = ['approved', 'declined', 'nothing_to_draw', 'replaced', 'expired', 'superseded'];

/** The outcome stamped on a gate card when it closes (≤ about 120 bytes). The price is only kept for an approval. */
export interface GateClosed {
  status: GateClosedStatus;
  /** Who closed it: only the creator's own Approve and "Not now" are 'user'; a system close never reads "Not now". */
  by: 'user' | 'system';
  /** The approved quote (charged USD) and what it drew. */
  usd?: number;
  imageCount?: number;
  model?: string;
  at: number;
}

/** A gate card as the server stamps it (doc.ts stays untouched: the stamp is read through isGateClosed). */
export type GateCardStamped = GateCard & { closed?: GateClosed };

/** The page plan's size when a plan or breakdown card was posted. */
export interface PlanCounts {
  pages: number;
  panels: number;
}

/** A plan or breakdown card as posted with its counts. */
export type BookCardCounted = BookCard & { counts?: PlanCounts };

/** Longest model name kept on a stamp (the stamp stays ≈ 120 bytes). */
export const GATE_STAMP_MODEL_CHARS = 24;

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 100_000;

export const isGateClosed = (v: unknown): v is GateClosed =>
  isObject(v) &&
  (GATE_CLOSED_STATUSES as readonly unknown[]).includes(v.status) &&
  (v.by === 'user' || v.by === 'system') &&
  typeof v.at === 'number' && Number.isFinite(v.at) &&
  (v.usd === undefined || (typeof v.usd === 'number' && Number.isFinite(v.usd) && v.usd >= 0)) &&
  (v.imageCount === undefined || isCount(v.imageCount)) &&
  (v.model === undefined || typeof v.model === 'string');

export const isPlanCounts = (v: unknown): v is PlanCounts => isObject(v) && isCount(v.pages) && isCount(v.panels);

/** The stamped outcome of a gate card, when it is well-formed. */
export const gateClosedOf = (card: Card | null | undefined): GateClosed | undefined => {
  const closed = isCard(card) && card.type === 'gate' ? (card as GateCardStamped).closed : undefined;
  return isGateClosed(closed) ? closed : undefined;
};

/** The stamped counts of a plan or breakdown card, when they are well-formed. */
export const planCountsOf = (card: Card | null | undefined): PlanCounts | undefined => {
  const counts = isCard(card) && (card.type === 'plan' || card.type === 'breakdown') ? (card as BookCardCounted).counts : undefined;
  return isPlanCounts(counts) ? counts : undefined;
};

/** Every page of the book has a picture. */
const bookIsDrawn = (doc: ComicDoc): boolean => Array.isArray(doc.pages) && doc.pages.length > 0 && doc.pages.every((p) => !!p?.render?.asset?.path);

/** The stamp for a gate closing now. */
export function gateClosedFor(gate: Pick<Gate, 'estimateUsd' | 'imageCount' | 'model'>, status: GateClosedStatus, by: 'user' | 'system', at: number): GateClosed {
  if (status !== 'approved') return { status, by, at };
  const usd = Number.isFinite(gate.estimateUsd) && gate.estimateUsd > 0 ? Math.round(gate.estimateUsd * 10_000) / 10_000 : 0;
  const model = str(gate.model).trim().slice(0, GATE_STAMP_MODEL_CHARS);
  return { status, by, usd, ...(isCount(gate.imageCount) ? { imageCount: gate.imageCount } : {}), ...(model ? { model } : {}), at };
}

/**
 * `message_patch` ops that write `closed` on every card of gate `gateId` — or, with null, clear it (the approval was put
 * back: it never ran). [] when no message shows that gate, or nothing would change.
 */
export function gateStampOps(doc: ComicDoc, gateId: string, closed: GateClosed | null): DocOp[] {
  const ops: DocOp[] = [];
  for (const m of conversationOf(doc)) {
    const cards = cardsOf(m);
    if (!cards.some((c) => isCard(c) && c.type === 'gate' && c.gateId === gateId)) continue;
    let changed = false;
    const next = cards.map((c) => {
      if (!isCard(c) || c.type !== 'gate' || c.gateId !== gateId) return c;
      const stamped = c as GateCardStamped;
      if (closed === null) {
        if (stamped.closed === undefined) return c;
        changed = true;
        const { closed: _drop, ...rest } = stamped;
        return rest as Card;
      }
      if (JSON.stringify(stamped.closed) === JSON.stringify(closed)) return c;
      changed = true;
      return { ...stamped, closed } as Card;
    });
    if (changed) ops.push({ op: 'message_patch', id: m.id, patch: { cards: next } });
  }
  return ops;
}

/** The plan's size for a book card (its pages, or the whole book). */
export function planCountsFor(doc: ComicDoc, pageIds?: readonly string[]): PlanCounts {
  const all = Array.isArray(doc?.pages) ? doc.pages : [];
  const ids = pageIds?.length ? new Set(pageIds) : null;
  const pages = ids ? all.filter((p) => ids.has(p.id)) : all;
  return { pages: pages.length, panels: pages.reduce((n, p) => n + (Array.isArray(p.panels) ? p.panels.length : 0), 0) };
}

/** A plan or breakdown card with its counts stamped at creation (§5.6). */
export function withPlanCounts<C extends BookCard>(card: C, doc: ComicDoc): C & { counts: PlanCounts } {
  const pageIds = card.type === 'breakdown' ? card.pageIds : undefined;
  return { ...card, counts: planCountsFor(doc, pageIds) };
}

// ── Summary (words only) ─────────────────────────────────────────────────────

/**
 * How a summary words a price for this viewer: the client's conversation/cost.ts useCostFormat() and the server's
 * costText.ts costFormatter() both fit. Governed users read a share of their usage, never `$` or `¢`. Without one, a
 * summary names no amount at all.
 */
export interface SettleCost {
  readonly governed: boolean;
  approx(usd: number): string;
}

/** The one plain link a settled renders or media card keeps: where the pictures live (changes nothing). */
export interface SettledLink {
  label: string;
  client: ClientAction;
}

export interface SettledSummary {
  /** The line, words only. Empty for a folded card. */
  text: string;
  /** 'done': ✓ (picked, approved, published); 'quiet': muted (skipped, closed, replaced); 'plain': the card's own icon. */
  tone: 'done' | 'quiet' | 'plain';
  link?: SettledLink;
  /** A gate's own breakdown: folded into the gate's line, nothing renders. */
  folded?: true;
  /** A question that is over: the question itself, after what became of it. */
  about?: string;
}

/** A settled card that shows nothing: a gate's own breakdown, an offer nobody answered, looks nobody picked. (A replaced
 *  Book card shows nothing either; its words below are only for a list that asks what became of it.) */
const HIDDEN: SettledSummary = Object.freeze({ text: '', tone: 'quiet', folded: true }) as SettledSummary;

/**
 * Whether a settled card renders nothing at all (Q-SETTLE): what is folded into another card (a gate's own breakdown, a
 * Book card that a newer price replaced), an offer to draft the comic the conversation moved past, and suggested looks
 * nobody picked. Everything else that settles keeps its one line, a question that closed without an answer included
 * (`closed` says why). MessageItem skips the card's slot entirely.
 */
export const isHiddenSettle = (card: Card | null | undefined, settle: CardSettle | null | undefined): boolean => {
  if (!settle || settle.state !== 'settled') return false;
  if (settle.outcome === 'folded') return true;
  if (!isCard(card)) return false;
  if (card.type === 'options' || card.type === 'draft_offer') return settle.outcome === 'skipped' && !settle.closed;
  if (card.type === 'style_presets') return settle.outcome !== 'picked';
  return false;
};

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
/** At most `max` characters, cut at a word when one ends near the limit ("…asleep…", not "…asleep b…"). */
const clip = (s: string, max: number): string => {
  const t = s.replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:–—-]+$/u, '')}…`;
};
/** "a", "a and b", "a, b and c" (the chat's live renders card reads the same words through this one). */
export const listWords = (items: readonly string[]): string =>
  items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
const names = (items: string[], max: number): string =>
  items.length > max ? `${items.slice(0, max).join(', ')} +${items.length - max}` : items.join(', ');

const choiceLabel = (card: OptionsCard, id: string): string => {
  const c = (card.choices || []).find((x) => isObject(x) && x.id === id);
  return clip(str(c?.label) || id, 40);
};

const pageNumber = (doc: ComicDoc, pageId: unknown): number | null => {
  const p = Array.isArray(doc.pages) ? doc.pages.find((x) => x.id === pageId) : undefined;
  return p && typeof p.n === 'number' ? p.n : null;
};

const targetWords = (doc: ComicDoc, target: unknown): string => {
  if (!isObject(target)) return 'this picture';
  switch (target.kind) {
    case 'page': {
      const n = pageNumber(doc, target.id);
      return n === null ? 'a page' : `page ${n}`;
    }
    case 'cover':
      return 'the cover';
    case 'sheet': {
      const c = (doc.cast || []).find((x) => x.id === target.id);
      return c ? `${c.name}’s picture` : 'a character picture';
    }
    case 'place': {
      const p = (doc.places || []).find((x) => x.id === target.id);
      return p ? p.name : 'a place';
    }
    case 'style_option':
      return 'a look';
    default:
      return 'this picture';
  }
};

const BOARD_LINK: SettledLink = { label: 'Open the pages', client: { type: 'open_tab', tab: 'pages' } };
/** The media tab is labelled "Assets" (components/comicstudio/timeline/index.ts registers it). */
const ASSETS_LINK: SettledLink = { label: 'Open Assets', client: { type: 'open_tab', tab: 'media' } };

/** Where a target's pictures live: the page itself, or the board tab that shows them (the cover lives with the pages). */
const targetLink = (doc: ComicDoc, target: unknown): SettledLink => {
  if (isObject(target) && target.kind === 'page' && typeof target.id === 'string' && pageNumber(doc, target.id) !== null) {
    return { label: `Open page ${pageNumber(doc, target.id)}`, client: { type: 'open_page', pageId: target.id } };
  }
  if (isObject(target) && target.kind === 'cover') return BOARD_LINK;
  if (isObject(target) && target.kind === 'sheet') return { label: 'Open the cast', client: { type: 'open_tab', tab: 'cast' } };
  if (isObject(target) && target.kind === 'style_option') return { label: 'See the looks', client: { type: 'open_tab', tab: 'style' } };
  return ASSETS_LINK;
};

/** A gate's outcome: its stamp, or what the current doc.gate still says, or 'legacy' (replaced before stamps). */
const gateOutcome = (card: GateCard, doc: ComicDoc): GateClosed | { status: 'declined'; by?: undefined } | 'legacy' => {
  const stamp = gateClosedOf(card);
  if (stamp) return stamp;
  const g = doc.gate;
  if (g && g.id === card.gateId && g.status !== 'open') {
    if (g.status === 'approved') return gateClosedFor(g, 'approved', 'user', g.createdAt || 0);
    if (g.closedReason === 'nothing_to_draw') return { status: 'nothing_to_draw', by: 'system', at: g.createdAt || 0 };
    // An unstamped decline: who said no is not known, so it never reads as the user's "Not now".
    return { status: 'declined' };
  }
  return 'legacy';
};

function gateSummary(card: GateCard, doc: ComicDoc, cost?: SettleCost | null): SettledSummary {
  const out = gateOutcome(card, doc);
  if (out === 'legacy') return { text: 'An earlier approval', tone: 'quiet' };
  switch (out.status) {
    case 'approved': {
      const parts = ['Approved'];
      if (cost && typeof out.usd === 'number') parts.push(cost.approx(out.usd));
      if (typeof out.imageCount === 'number' && out.imageCount > 0) parts.push(plural(out.imageCount, 'picture'));
      return { text: parts.join(' · '), tone: 'done' };
    }
    case 'declined':
      return { text: out.by === 'user' ? 'Not now · nothing spent' : 'Closed · nothing spent', tone: 'quiet' };
    case 'nothing_to_draw':
      return { text: 'Nothing left to draw · nothing spent', tone: 'quiet' };
    case 'replaced':
      return { text: 'Closed · a newer price replaced it', tone: 'quiet' };
    case 'superseded':
      return { text: 'Closed · a newer request covered it', tone: 'quiet' };
    case 'expired':
      return { text: 'Closed after a day · nothing spent', tone: 'quiet' };
    default:
      return { text: 'An earlier approval', tone: 'quiet' };
  }
}

/** "6 pages", "the cover", "2 character pictures", … for a set of render targets. */
const targetTally = (targets: readonly RenderTarget[]): string[] => {
  const n = (kind: RenderTarget['kind']) => targets.filter((t) => t.kind === kind).length;
  return [
    n('page') ? plural(n('page'), 'page') : '',
    n('cover') ? 'the cover' : '',
    n('sheet') ? plural(n('sheet'), 'character picture') : '',
    n('place') ? plural(n('place'), 'place') : '',
    n('style_option') ? plural(n('style_option'), 'look') : ''
  ].filter(Boolean);
};

function rendersSummary(card: Extract<Card, { type: 'renders' }>, doc: ComicDoc): SettledSummary {
  const targets = (Array.isArray(card.targets) ? card.targets : []).filter(isObject) as RenderTarget[];
  const since = typeof card.since === 'number' && Number.isFinite(card.since) ? card.since : undefined;
  // The same rule as the live card (renderOutcome.ts): only a picture this run drew, and the owner can see, is "drawn".
  const drawn: RenderTarget[] = [];
  const busy: RenderTarget[] = [];
  let withheld = 0;
  let kept = 0;
  let missed = 0;
  for (const t of targets) {
    let state: ReturnType<typeof progressState>;
    try {
      state = progressState(getRender(doc, t), since);
    } catch {
      state = 'idle';
    }
    if (state === 'drawn') drawn.push(t);
    else if (state === 'withheld') withheld += 1;
    else if (state === 'kept') kept += 1;
    // A newer run is drawing it now (this card settled): never "didn't finish".
    else if (state === 'queued' || state === 'drawing') busy.push(t);
    // Failed, never started, put back by Stop, or gone.
    else missed += 1;
  }
  const drew = targetTally(drawn);
  const redrawn = busy.length ? `${busy.length} being redrawn` : '';
  const shown = [withheld ? `${withheld} withheld` : '', kept ? `${kept} kept ${kept === 1 ? 'an earlier picture' : 'earlier pictures'}` : ''];
  const text = drew.length
    ? [`Drew ${listWords(drew)}`, ...shown, missed ? `${missed} didn’t finish` : '', redrawn].filter(Boolean).join(' · ')
    : busy.length
      ? [`Being redrawn: ${listWords(targetTally(busy))}`, ...shown, missed ? `${missed} didn’t finish` : ''].filter(Boolean).join(' · ')
      : ['Nothing was drawn', ...shown].filter(Boolean).join(' · ');
  const kinds = new Set(targets.map((t) => t.kind));
  const link =
    targets.length === 1 ? targetLink(doc, targets[0])
    : kinds.size === 1 && kinds.has('sheet') ? targetLink(doc, targets[0])
    : kinds.size === 1 && kinds.has('style_option') ? targetLink(doc, targets[0])
    : BOARD_LINK;
  return { text, tone: 'plain', link };
}

type PublishMode = Extract<Card, { type: 'publish' }>['mode'];

/** A publish card's line by mode: done; failed; and nothing changed (declined, or passed while pending). */
const PUBLISH_WORDS: Record<PublishMode, { done: string; failed: string; kept: string }> = {
  publish: { done: 'Published', failed: 'Didn’t publish', kept: 'Not published' },
  update: { done: 'Updated', failed: 'Didn’t update', kept: 'Kept the published version' },
  unpublish: { done: 'Unpublished', failed: 'Didn’t unpublish', kept: 'Still published' },
  regenerate: { done: 'New link made', failed: 'Didn’t make a new link', kept: 'Kept the current link' }
};

/** A storyboard card in one line ("Storyboard · 15 pages · every one of 1,812 words"): its settled summary everywhere. */
export const handmadePlanSummary = (card: { pages?: unknown; words?: unknown }): string => {
  const pages = typeof card.pages === 'number' && card.pages > 0 ? card.pages : 0;
  const words = typeof card.words === 'number' && card.words > 0 ? card.words : 0;
  return `Storyboard${pages ? ` · ${plural(pages, 'page')}` : ''}${words ? ` · every one of ${words.toLocaleString('en-US')} words` : ''}`;
};

/** How a plan of work ended, from its card's stamp, else the comic's plan when it is this one. */
export const workPlanEnd = (card: WorkPlanCard, doc: Pick<ComicDoc, 'workPlan'>): WorkPlanCardClosed => {
  if (card.closed) return card.closed;
  const plan = doc.workPlan;
  if (plan && plan.id === card.planId && (plan.status === 'declined' || plan.status === 'done')) return plan.status;
  return 'replaced';
};

/**
 * What the book has now from the "While it draws" card, in its words: the title when it is one of the card's ideas,
 * then the title page, Meet the cast, The End, the back cover and the inside-cover line. Read from the doc, so an Undo
 * or a change on the Pages tab shows here too. A part a new comic starts with by itself is not a pick: only one the
 * person switched (it left the automatic list) counts.
 */
export const finishingPicks = (card: { titles?: unknown }, doc: Pick<ComicDoc, 'book' | 'reader' | 'brief' | 'cover' | 'cast'>): string[] => {
  const book = doc.book;
  const chosen = (part: BookAutoPart): boolean => !book?.auto?.includes(part);
  const title = str(doc.cover?.title) || str(doc.brief?.title);
  const ideas = Array.isArray(card.titles) ? card.titles.filter((t): t is string => typeof t === 'string') : [];
  return [
    title && ideas.some((t) => normalizeAnswer(t) === normalizeAnswer(title)) ? `“${clip(title, 40)}”` : '',
    book?.titlePage && chosen('titlePage') ? 'title page' : '',
    // Only when the page is in the book: switched on AND someone has a sheet to show (what the reader and exports draw).
    castPageShown(doc) ? 'Meet the cast' : '',
    book?.endPage && chosen('endPage') ? closingWords(doc) : '',
    book?.backCover === 'auto' && chosen('backCover') ? 'back cover' : '',
    str(doc.reader?.dedication) ? 'a dedication' : ''
  ].filter(Boolean);
};

/** "Done · 5 steps" / "Your book · not now" / "Stopped here. What is drawn is kept." A replaced one is not shown (isHiddenSettle). */
const workPlanSummary = (card: WorkPlanCard, doc: ComicDoc): SettledSummary => {
  const steps = Array.isArray(card.steps) ? card.steps.length : 0;
  switch (workPlanEnd(card, doc)) {
    case 'done':
      return { text: `Done${steps ? ` · ${plural(steps, 'step')}` : ''}`, tone: 'done' };
    case 'declined':
      return { text: 'Your book · not now', tone: 'quiet' };
    case 'ended':
      return { text: 'Stopped here. What is drawn is kept.', tone: 'quiet' };
    case 'replaced':
    default:
      return { text: 'A newer price replaced this one', tone: 'quiet' };
  }
};

/** "You moved on · Shall we plan the 16-page layout now?": a question that closed without an answer. */
const closedQuestion = (why: QuestionClose, question: unknown): SettledSummary => {
  const about = clip(str(question), 120);
  return { text: QUESTION_CLOSED_WORDS[why], tone: 'quiet', ...(about ? { about } : {}) };
};

/**
 * The settled card's one line (§5.2, D3): words only, prices through the viewer's `cost` (none without it), and for
 * renders and media cards one plain link to where the pictures live. null while the card is open or live.
 */
export function summaryOf(card: Card, doc: ComicDoc, settle: CardSettle, cost?: SettleCost | null): SettledSummary | null {
  if (!settle || settle.state !== 'settled') return null;
  if (!isCard(card) || !doc) return { text: 'Earlier card', tone: 'quiet' };
  switch (card.type) {
    case 'options': {
      // Nothing was chosen: why it closed and what it asked, one quiet line.
      if (settle.outcome === 'skipped') return settle.closed ? closedQuestion(settle.closed, card.question) : HIDDEN;
      if (isPickedCard(card)) {
        const id = (settle.picked ?? [])[0] ?? card.picked ?? '';
        const label = choiceLabel(card, id);
        return { text: answeredOf(card).includes(id) ? `You picked ${label}` : `Picked for you: ${label}`, tone: 'done' };
      }
      const picked = settle.picked ?? answeredOf(card);
      const asked = clip(str(card.question), 120);
      const line = settle.outcome === 'answered' ? `You answered “${clip(picked.join(' '), 60)}”` : `You chose ${listWords(picked.map((id) => choiceLabel(card, id)))}`;
      return { text: line, tone: 'done', ...(asked ? { about: asked } : {}) };
    }
    case 'draft_offer':
      if (settle.outcome === 'skipped') return HIDDEN;
      return card.answer === 'draft' ? { text: 'You asked the Director for a full draft', tone: 'done' } : { text: 'Not now', tone: 'quiet' };
    case 'conflict': {
      const items = (Array.isArray(card.items) ? card.items : []).filter(isObject);
      const mine = items.filter((i) => i.resolved === 'mine').length;
      const theirs = items.filter((i) => i.resolved === 'theirs').length;
      const left = items.length - mine - theirs;
      if (!mine && !theirs) {
        const about = listWords([...new Set(items.map((i) => str(isObject(i.where) ? i.where.label : '')).filter(Boolean))].slice(0, 2));
        return { text: 'Left as yours', tone: 'quiet', ...(about ? { about } : {}) };
      }
      const parts = [mine ? `kept yours (${mine})` : '', theirs ? `used the director’s (${theirs})` : '', left ? `left as yours (${left})` : ''].filter(Boolean);
      const text = parts.join(' · ');
      return { text: text.charAt(0).toUpperCase() + text.slice(1), tone: 'done' };
    }
    case 'gate':
      return gateSummary(card, doc, cost);
    case 'work_plan':
      return workPlanSummary(card, doc);
    case 'breakdown':
      if (card.gateId) return { text: '', tone: 'plain', folded: true };
    // falls through: a book view
    case 'plan': {
      if (settle.outcome === 'newer') return { text: 'Closed · a newer plan replaced it', tone: 'quiet' };
      const counts = planCountsOf(card);
      // A look at the pages as they were drawn, or an old card about a book that is drawn now, is not a plan.
      if ((card.type === 'breakdown' && card.view === 'status') || (!counts && bookIsDrawn(doc)))
        return { text: `An earlier view of the book${counts ? ` · ${plural(counts.pages, 'page')}` : ''}`, tone: 'plain' };
      return counts
        ? { text: `Page plan · ${plural(counts.pages, 'page')} · ${plural(counts.panels, 'panel')}`, tone: 'plain' }
        : { text: 'An earlier page plan', tone: 'plain' };
    }
    case 'handmade_plan': {
      if (settle.outcome === 'newer') return { text: 'Closed · a newer plan replaced it', tone: 'quiet' };
      return { text: handmadePlanSummary(card), tone: 'plain' };
    }
    case 'style_choice': {
      const style = doc.style;
      const link: SettledLink = { label: 'See the looks', client: { type: 'open_tab', tab: 'style' } };
      if (style?.status === 'locked' && style.name) return { text: `Your book uses ${clip(style.name, 40)}`, tone: 'done', link };
      const n = style ? newestLooks({ style: { ...style, options: Array.isArray(style.options) ? style.options : [] } }).length : 0;
      return { text: n ? plural(n, 'look') : 'Looks', tone: 'plain', link };
    }
    case 'style_presets': {
      const presetName = (id: unknown) => (typeof id === 'string' ? getStylePreset(id)?.name : undefined);
      if (settle.outcome === 'picked') return { text: `You picked ${presetName(card.picked) ?? 'one of these looks'}`, tone: 'done' };
      // Looks nobody picked disappear, like an unanswered question.
      return HIDDEN;
    }
    case 'cast': {
      const ids = Array.isArray(card.characterIds) ? card.characterIds : [];
      const list = ids.map((id) => (doc.cast || []).find((c) => c.id === id)?.name).filter((n): n is string => !!n);
      return { text: list.length ? `Cast: ${names(list, 2)}` : 'Cast', tone: 'plain', link: { label: 'Open the cast', client: { type: 'open_tab', tab: 'cast' } } };
    }
    case 'recap': {
      const pages = Array.isArray(doc.pages) ? doc.pages.length : 0;
      const style = doc.style?.name || getStylePreset(doc.style?.presetId)?.name;
      const cast = Array.isArray(doc.cast) ? doc.cast.length : 0;
      const parts = ['Setup confirmed', pages ? plural(pages, 'page') : '', style ? clip(style, 40) : '', cast ? plural(cast, 'character') : ''].filter(Boolean);
      return { text: parts.join(' · '), tone: 'plain' };
    }
    case 'renders':
      return rendersSummary(card, doc);
    case 'versions': {
      let count = 0;
      try {
        const r = getRender(doc, card.target);
        count = (Array.isArray(r?.history) ? r!.history.length : 0) + (r?.asset ? 1 : 0);
      } catch {
        count = 0;
      }
      const of = targetWords(doc, card.target);
      return { text: count ? `${plural(count, 'version')} of ${of}` : `Versions of ${of}`, tone: 'plain', link: targetLink(doc, card.target) };
    }
    case 'refs': {
      const n = Array.isArray(card.paths) ? card.paths.length : 0;
      const owner = card.owner;
      const who =
        owner?.kind === 'character' ? (doc.cast || []).find((c) => c.id === owner.id)?.name
        : owner?.kind === 'place' ? (doc.places || []).find((p) => p.id === owner.id)?.name
        : owner?.kind === 'style' ? 'the style'
        : undefined;
      return { text: `Added ${plural(n, 'photo')}${who ? ` to ${clip(who, 40)}` : ''}`, tone: 'plain', link: ASSETS_LINK };
    }
    case 'translation': {
      const langs = (Array.isArray(card.languages) ? card.languages : []).filter((l) => typeof l === 'string' && languageSpec(l));
      const list = langs.map((l) => languageName(l));
      let ready = false;
      try {
        ready = langs.length > 0 && langs.every((l) => {
          const p = editionProgress(doc, l);
          return p.done >= p.total;
        });
      } catch {
        ready = false;
      }
      const head = list.length ? `${names(list, 2)} ${list.length === 1 ? 'edition' : 'editions'}` : 'Translation';
      return { text: `${head} · ${ready ? 'ready' : 'not finished'}`, tone: ready ? 'done' : 'plain' };
    }
    case 'research':
      return { text: `Research · ${clip(str(card.query), 120)}`, tone: 'plain' };
    case 'credit': {
      // Words only, never an amount: the line is the same for every viewer.
      const names = (card.keys?.length ? card.keys.map((k) => k.provider) : [card.provider]).map((p) => (p === 'gemini' ? 'Gemini' : 'OpenRouter'));
      const key = `${names.join(' and ')} key${names.length > 1 ? 's' : ''}`;
      // The allowance is never "credit" (a young creator reads this line too).
      if (card.reason === 'short') return { text: card.payer === 'own_key' ? 'Not enough credit · nothing started' : 'Not enough usage left · nothing started', tone: 'quiet' };
      const n = typeof card.notStarted === 'number' && card.notStarted > 0 ? card.notStarted : 0;
      const head =
        card.payer !== 'own_key'
          ? 'Drawing paused'
          : names.length > 1
            ? `Stopped: ${key} can’t draw`
            : card.noQuota
              ? `Stopped: ${key} has no image quota`
              : `Stopped: ${key} out of credit`;
      return { text: n ? `${head} · ${plural(n, 'picture')} not started` : head, tone: 'quiet' };
    }
    case 'publish': {
      // Honest per mode: a declined unpublish leaves the comic published, a declined update keeps the old version.
      const words = PUBLISH_WORDS[card.mode] ?? PUBLISH_WORDS.publish;
      if (card.status === 'done') return { text: words.done, tone: 'done' };
      if (card.status === 'failed') return { text: words.failed, tone: 'quiet' };
      // Declined, or a pending ask the chat moved past: nothing changed.
      return { text: words.kept, tone: 'quiet' };
    }
    case 'share':
      return { text: 'Share link', tone: 'plain' };
    case 'style_check': {
      // Words only, never an amount: what the person chose, or that a newer check replaced it.
      const link: SettledLink = { label: 'See your look', client: { type: 'open_tab', tab: 'style' } };
      if (settle.outcome === 'newer') return { text: 'Closed · a newer Style check replaced it', tone: 'quiet', link };
      if (settle.outcome === 'picked') return { text: 'Style check · you kept page 1 and the rest carried on', tone: 'done', link };
      if (settle.outcome === 'done') return { text: 'Style check · page 1 now matches your drawings', tone: 'done', link };
      if (settle.outcome === 'closed') return { text: 'Style check · closed when the plan of work ended', tone: 'quiet', link };
      return { text: 'Style check · page 1 against your drawings', tone: 'plain', link };
    }
    case 'look': {
      // The look as it stands (the person may have renamed it since), never a trait or an amount.
      const profile = doc.style?.profile;
      const link: SettledLink = { label: 'See your look', client: { type: 'open_tab', tab: 'style' } };
      if (settle.outcome === 'newer') return { text: 'Closed · a newer Look card replaced it', tone: 'quiet', link };
      return hasRead(profile) ? { text: `What I learned · ${clip(lookName(profile), 40)}`, tone: 'plain', link } : { text: 'Your drawings', tone: 'plain', link };
    }
    case 'finishing': {
      // Words only (it is all free): what the book has now, or that it was skipped (the card's Skip, or its Done once
      // something was picked: the same stamp, so the line lists what the book has). One link to where the toggles live.
      const picks = finishingPicks(card, doc);
      if (picks.length) return { text: `Finishing touches · ${picks.join(' · ')}`, tone: 'done', link: BOARD_LINK };
      return { text: settle.outcome === 'skipped' ? 'Finishing touches · skipped' : 'Finishing touches · none yet', tone: 'quiet', link: BOARD_LINK };
    }
    case 'model_outage': {
      const name = getImageModel(card.modelId)?.nickname ?? 'The image model';
      const blocked = card.blockedAction as { type?: unknown; pageIds?: unknown } | undefined;
      const pages = blocked?.type === 'render_pages' && Array.isArray(blocked.pageIds) ? blocked.pageIds.length : 0;
      if (card.wait?.state === 'started') return { text: `${name} was paused · started again once it was back`, tone: 'quiet' };
      return { text: `${name} was paused${pages ? ` · ${plural(pages, 'page')} waited` : ''}`, tone: 'quiet' };
    }
    case 'history': {
      const n = pageNumber(doc, card.pageId);
      const what =
        n !== null ? `page ${n}`
        : card.view === 'compare' ? 'a comparison'
        : card.view === 'confirm' ? 'a restore offer'
        : card.view === 'undo_ai' ? 'undo the last AI change'
        : card.view === 'moment' ? 'an earlier version'
        : '';
      return { text: what ? `History · ${what}` : 'History', tone: 'plain' };
    }
    case 'source_note':
      // The reason, as the card said it (the looks it offered are not repeated).
      return { text: clip(sourceWords(card.code, card.limit).replace(/\s*These have a similar feel:$/, ''), 200), tone: 'quiet', link: { label: 'See your look', client: { type: 'open_tab', tab: 'style' } } };
    case 'next_issue':
      // PUB-2: the series card's one tap, in its own words.
      return { text: card.mode === 'series' ? 'Series · make it a series' : `Series · ${nextIssueCardLabel(card).toLowerCase()}`, tone: 'plain' };
    case 'collection':
      // PUB-3: the collection card: how many stories it offered (titles stay on the card).
      return { text: `Collection · ${card.stories.length} ${card.stories.length === 1 ? 'story' : 'stories'}`, tone: 'plain' };
    case 'release_look': {
      // The look it made, in catalog words (template, preset) and the person's own short lines.
      const words = releaseLookWords(normalizeReleaseLook(card.after));
      return { text: words ? `New release look · ${clip(words, 160)}` : 'Release look', tone: 'plain' };
    }
    case 'structure_change': {
      const link = BOARD_LINK;
      if (card.state === 'done') return { text: clip(str(card.words), 200) || 'Pages changed', tone: 'plain', link };
      const answer = doc.settings?.notes?.snoozed?.[structureNoteKey(card.id)];
      const words = clip(str(card.words), 180) || 'a change to the pages';
      return { text: `${answer === 'approved' ? 'Approved' : answer === 'not_now' ? 'Not now' : 'Proposed'} · ${words}`, tone: answer === 'approved' ? 'plain' : 'quiet', link };
    }
    case 'variations':
      return { text: `${plural(card.takes.length, 'version')} of page ${card.n}`, tone: 'plain', link: BOARD_LINK };
    case 'review': {
      // What it found when it was posted: a count, never "still to do" (some of it may be fixed by now).
      const n = Array.isArray(card.lines) ? card.lines.length : 0;
      return { text: n ? `Review · found ${plural(n, 'thing')}` : 'Review · nothing noted', tone: 'quiet', link: BOARD_LINK };
    }
    case 'ideas':
      return { text: card.ideas.length === 1 ? `Idea · ${clip(str(card.ideas[0]?.title), 180)}` : `${card.ideas.length} ideas for the pages`, tone: 'quiet' };
    case 'layout_change': {
      // The pages it laid out (numbers only; the layouts are on the board), or the book's family when it changed.
      const ns = (Array.isArray(card.changes) ? card.changes : []).map((c) => c?.n).filter((n): n is number => typeof n === 'number');
      const what = ns.length === 1 ? `page ${ns[0]}` : ns.length ? plural(ns.length, 'page') : 'the pages';
      // A page design (LAY-5): the design's catalog label ("As in West of the Glass Hills"), never free text.
      if (card.design && typeof card.design === 'object') {
        const after = card.design.after && PAGE_DESIGN_IDS.includes(card.design.after.id) ? designEntry(card.design.after.id).label : 'Classic';
        return { text: `New page design · ${after}`, tone: 'plain', link: BOARD_LINK };
      }
      return { text: `New layout · ${what}`, tone: 'plain', link: BOARD_LINK };
    }
    case 'change': {
      // A directed take the Director started (VIS-5): which panel, by number; the pictures stay in Versions.
      const page = Array.isArray(doc.pages) ? doc.pages.find((p) => p.id === card.pageId) : undefined;
      const n = page?.panels.find((p) => p.id === card.panelIds?.[0])?.n;
      return { text: page && n ? `Panel ${n} on page ${page.n} redrawn` : 'A panel redrawn', tone: 'plain', link: BOARD_LINK };
    }
    case 'notice': {
      const fixes = Array.isArray(card.fixes) ? card.fixes.length : 0;
      const text = clip(str(card.text), 200) || 'A note';
      return { text: fixes ? `${text} · ${plural(fixes, 'fix', 'fixes')} offered` : text, tone: card.tone === 'success' ? 'done' : 'plain' };
    }
    default:
      return { text: 'Earlier card', tone: 'quiet' };
  }
}

/**
 * The outcome in the model's words, for director.ts cardText (settle.md §5.7, V.8): "no option picked", "answered: Noir
 * ink", "approved", "not now", "closed by the studio", "replaced by a newer plan", or '' while the card is open or live.
 * "no option picked", not "skipped": the next user message may still answer the question in free text ("the noir one").
 * Never an amount: a governed user's director never sees a dollar figure to repeat (director.ts:162).
 */
export function outcomeForModel(card: Card, doc: ComicDoc, settle: CardSettle): string {
  if (!settle || settle.state !== 'settled' || !isCard(card)) return '';
  switch (card.type) {
    case 'options':
      if (isPickedCard(card)) {
        const id = (settle.picked ?? [])[0] ?? card.picked ?? '';
        return id ? `${answeredOf(card).includes(id) ? 'the creator picked' : 'picked for the creator'}: ${choiceLabel(card, id)}` : '';
      }
      if (settle.outcome === 'skipped') {
        if (settle.closed === 'not_now') return 'the creator said not now';
        return settle.closed === 'acted' ? 'the creator moved on without answering' : 'no option picked';
      }
      return `answered: ${(settle.picked ?? []).map((id) => (settle.outcome === 'answered' ? clip(id, 80) : choiceLabel(card, id))).join(', ')}`;
    case 'conflict':
      return settle.outcome === 'resolved' ? 'resolved' : settle.closed === 'not_now' ? 'the creator said not now: their version stands' : 'left as the creator’s';
    case 'style_check':
      // The Director never asks again about a page 1 the creator kept, nor redraws it on its own.
      return settle.outcome === 'picked'
        ? 'the creator kept page 1 as drawn; the rest went on'
        : settle.outcome === 'done'
          ? 'page 1 was drawn closer and now matches the drawings'
          : settle.outcome === 'closed'
            ? 'the creator ended the plan of work; nothing more runs from this check'
            : '';
    case 'finishing': {
      // The Director never offers the finishing touches again once the card is closed (offer_finishing is offered
      // once). Closed with picks (Done) is not a skip: the model reads what the book has now, so it never re-offers
      // titles the creator already chose or contradicts them.
      if (settle.outcome === 'done') return 'the book premiered';
      if (settle.outcome !== 'skipped') return '';
      const picks = finishingPicks(card, doc);
      return picks.length ? `done: ${picks.join(', ')}` : 'skipped: no finishing touches now';
    }
    case 'work_plan': {
      const end = workPlanEnd(card, doc);
      return end === 'done'
        ? 'plan of work finished'
        : end === 'declined'
          ? 'plan of work: not now'
          : end === 'ended'
            ? 'plan of work ended before its last step; nothing more runs'
            : 'plan of work replaced by a fresh card';
    }
    case 'gate': {
      const out = gateOutcome(card, doc);
      if (out === 'legacy') return 'closed earlier';
      switch (out.status) {
        case 'approved':
          return 'approved';
        case 'declined':
          return out.by === 'user' ? 'not now' : 'closed by the studio, nothing spent';
        case 'nothing_to_draw':
          return 'closed: nothing left to draw';
        case 'replaced':
          return 'replaced by a newer approval';
        case 'superseded':
          return 'closed: a newer request covered it';
        case 'expired':
          return 'expired, nothing spent';
        default:
          return 'closed earlier';
      }
    }
    default:
      return settle.outcome === 'newer' ? 'replaced by a newer one' : '';
  }
}
