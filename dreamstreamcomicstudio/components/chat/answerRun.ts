// What an answer that is on its way, was cut or has finished leaves on its turn. Pure: turns go in, turns and facts
// about them come out (AIChatPlatform.tsx runs the answers; useOneAnswer.ts runs one outside a chat).
import type { AgentActivityStep, ChatReasoningLevel } from '../../apiTypes';
import {
  shownVariantIndex, type ChatSession, type ChatTurn, type ChatTurnInterruption, type ChatTurnVariant, type PendingAnswer
} from '../../services/chatStorage';
import { INTERRUPTED_COPY, type ChatTurnFailure } from '../../services/chatErrors';
import { versionOf } from '../../services/chatMerge';
import type { TurnLive } from '../../services/chatStreams';
import type { ChatFinalReceipt } from '../../shared/chatStream';
import { isConnectorToolName, stoppedTurnMarker } from './connectorPrivacy';

/** What "Continue" sends: a message like any other, there to read in the chat. */
export const CONTINUE_MESSAGE = 'Continue from where you stopped.';

/** A card that shows something found or made, not the live trace of the work. */
const isFinding = (a: { type: string }): boolean => a.type !== 'agent_activity' && a.type !== 'swarm_trace';

/** Whether an answer that ended early leaves something worth keeping: words, cards or pictures. */
export const hasFindings = (turn: Pick<ChatTurn, 'content' | 'artifacts' | 'images'>): boolean =>
  Boolean(turn.content.trim() || turn.images?.length || turn.artifacts?.some(isFinding));

/** "(Shown as cards: weather, map.)" for an answer without words, so the next turn knows what was there; '' without cards. */
export const cardsLine = (turn: Pick<ChatTurn, 'artifacts' | 'images'>): string => {
  const kinds = new Set((turn.artifacts ?? []).filter(isFinding).map((a) => a.type.replace(/_/g, ' ')));
  if (turn.images?.length) kinds.add('pictures');
  return kinds.size ? `(Shown as cards: ${Array.from(kinds).join(', ')}.)` : '';
};

/** The run a chat's newest answer is being written by, when it is. */
export const pendingAnswerOf = (s: Pick<ChatSession, 'turns'>): PendingAnswer | undefined => {
  for (let i = s.turns.length - 1; i >= 0; i -= 1) if (s.turns[i].pendingAnswer) return s.turns[i].pendingAnswer;
  return undefined;
};

/** The server ends a run after at most ten minutes alone and keeps its answer for fifteen more (server/src/ai/turnLog.ts). */
const PICK_UP_WITHIN_MS = 25 * 60_000;
export const mayStillBeKept = (pending: Pick<PendingAnswer, 'startedAt'> | undefined, now = Date.now()): boolean =>
  Boolean(pending && now - pending.startedAt < PICK_UP_WITHIN_MS);

/**
 * A question whose run is over, however it ended (`runId`: only when it was this run). When that run set out stays, so a
 * copy on another device that still waits for it is told (services/chatMerge.ts).
 */
export const withoutPending = (t: ChatTurn, runId?: string): ChatTurn => {
  if (!t.pendingAnswer || (runId && t.pendingAnswer.runId !== runId)) return t;
  const { pendingAnswer: over, ...rest } = t;
  return { ...rest, lastRunAt: Math.max(over.startedAt, t.lastRunAt ?? 0) };
};

/** The turns with `run` marked on the question its answer belongs to: the last one before the answer's own turn. */
export const withPending = (turns: ChatTurn[], run: PendingAnswer): ChatTurn[] => {
  const at = turns.findIndex((t) => t.id === run.turnId);
  let question = -1;
  turns.forEach((t, i) => {
    if (t.role === 'user' && (at < 0 || i < at)) question = i;
  });
  return turns.map((t, i) => (i === question ? { ...t, pendingAnswer: run } : withoutPending(t)));
};

/** A run of the answer `turnId` (a new answer without one), known to the server by an id of its own. */
export const newRun = (turnId: string = crypto.randomUUID()): PendingAnswer => ({ turnId, runId: crypto.randomUUID(), startedAt: Date.now() });

// ── The turn an answer leaves ───────────────────────────────────────────────────────────────

// When a turn ends — finishes, errors, or is STOPPED — any LIVE trace card must stop
// showing "working…": settle still-running/pending work to a terminal state so the
// `swarm_trace` and `agent_activity` cards never spin forever after the answer is done
// or the run was aborted. (On a clean finish the trace is usually replaced by the
// server's final artifacts anyway; this guards the abort/error paths that keep it.)
export const settleLiveTrace = <T extends { type: string; data: unknown }>(artifacts?: T[]): T[] | undefined =>
  artifacts?.map((a) => {
    if (a.type === 'swarm_trace') {
      const d = (a.data || {}) as { agents?: { status?: string }[] };
      if (!Array.isArray(d.agents)) return a;
      return { ...a, data: { ...d, agents: d.agents.map((g) => (g?.status === 'running' || g?.status === 'pending' ? { ...g, status: 'done' } : g)) } } as T;
    }
    if (a.type === 'agent_activity') {
      const d = (a.data || {}) as { steps?: { status?: string }[]; done?: boolean };
      const steps = Array.isArray(d.steps) ? d.steps.map((s) => (s?.status === 'running' ? { ...s, status: 'done' } : s)) : d.steps;
      return { ...a, data: { ...d, steps, done: true } } as T;
    }
    return a;
  });

/** The steps a cut-off turn keeps: settled, and without what a connected account was asked or answered. */
const settledSteps = (steps: AgentActivityStep[] | undefined): AgentActivityStep[] | undefined =>
  steps?.length
    ? steps.map((step) => {
        const settled: AgentActivityStep = step.status === 'running' ? { ...step, status: 'done' } : step;
        return isConnectorToolName(step.tool) ? { tool: settled.tool, status: settled.status, round: settled.round, id: settled.id } : settled;
      })
    : undefined;

/**
 * The assistant turn a generation leaves when it ended early with whatever had arrived: its partial answer stays and
 * is sent back as history, so it keeps a connected-content marker when the stream's `meta` said the turn may carry
 * connected content, or its live steps show a connector tool (connectorPrivacy.ts stoppedTurnMarker). Anything still
 * running on it is settled.
 */
export const toCutTurn = (turn: ChatTurn, metaConnectorPrivacy = false): ChatTurn => ({
  ...turn,
  ...stoppedTurnMarker({
    metaConnectorPrivacy,
    artifacts: [...(turn.artifacts ?? []), ...(turn.activity?.length ? [{ type: 'agent_activity', data: { steps: turn.activity } }] : [])]
  }),
  artifacts: settleLiveTrace(turn.artifacts),
  activity: settledSteps(turn.activity)
});

/**
 * Words that arrived before the person stopped them, or before the line broke, keep the name of the model that was
 * writing: the server had not reported it yet.
 */
export const signWords = (turn: ChatTurn, live: Pick<TurnLive, 'model' | 'modelName' | 'attempts' | 'phaseAt'> | undefined): ChatTurn => {
  if (!turn.content.trim() || !live?.model) return turn;
  const reported = live.attempts ?? [];
  const mine = { model: live.model, ...(live.modelName ? { modelName: live.modelName } : {}), provider: '', ok: false, ms: Math.max(0, Date.now() - live.phaseAt) };
  return { ...turn, model: live.model, attempts: reported.some((a) => a.ok) ? reported : [...reported, mine] };
};

/** The answer a regenerate set out from, when it got nowhere: that version shows again, and stays the answer. */
const keptVersion = (turn: ChatTurn): ChatTurn | null => {
  if (turn.content.trim()) return null;
  const shown = turn.variants?.[shownVariantIndex(turn)];
  return shown && !shown.error ? applyVariant(turn, shown) : null;
};

/**
 * A regenerate that ended early with some words: they are a version of their own, after the ones that were there, so the
 * answer it set out from stays one step back.
 */
const besideEarlier = (turn: ChatTurn): ChatTurn => {
  const earlier = turn.variants;
  // The version on screen already is these words (a chat opened again): nothing new to keep.
  if (!earlier?.length || earlier[shownVariantIndex(turn)]?.content === turn.content) return turn;
  return { ...turn, variants: [...earlier, { ...versionOf(turn), createdAt: Date.now() }], activeVariant: earlier.length };
};

/**
 * The version a run just added to `turn` (it had `had` before), known by the run that wrote it. The same run may have left
 * one before, cut short here or finished on another device: this one takes its place.
 */
export const signVersion = (turn: ChatTurn, runId: string, had: number): ChatTurn => {
  const all = turn.variants ?? [];
  if (all.length <= had) return turn;
  const signed: ChatTurnVariant = { ...all[all.length - 1], runId };
  const rest = all.slice(0, -1);
  const before = rest.findIndex((v) => v.runId === runId);
  return before < 0
    ? { ...turn, variants: [...rest, signed] }
    : { ...turn, variants: rest.map((v, i) => (i === before ? signed : v)), activeVariant: before };
};

/** An answer the server does not have any more is not offered again, on any version (ChatTurnInterruption.runId). */
export const notKept = (turn: ChatTurn, runId: string): ChatTurn => {
  const strip = <T extends Pick<ChatTurnVariant, 'interrupted'>>(v: T): T => {
    if (v.interrupted?.runId !== runId) return v;
    const { runId: _gone, ...interrupted } = v.interrupted;
    return { ...v, interrupted };
  };
  const own = strip(turn);
  return own.variants?.some((v) => v.interrupted?.runId === runId) ? { ...own, variants: own.variants.map(strip) } : own;
};

/**
 * The turn the person STOPPED: what had arrived, and the fact that they stopped it. A regenerate stopped before a word
 * leaves the version it set out from, as if it had not been asked for.
 */
export const toStoppedTurn = (turn: ChatTurn, metaConnectorPrivacy = false): ChatTurn =>
  keptVersion(turn) ?? besideEarlier({ ...toCutTurn(turn, metaConnectorPrivacy), stopped: true });

/** Every word had arrived and only the receipt was lost: a whole answer, with nothing to say about it. */
export const toWholeTurn = (turn: ChatTurn, facts: Pick<ChatTurn, 'model' | 'durationMs'>, metaConnectorPrivacy = false): ChatTurn =>
  besideEarlier({ ...toCutTurn(turn, metaConnectorPrivacy), ...facts });

/**
 * The turn a failed generation leaves. The cause is data for its card (TurnNotice.tsx FailureNotice), never words in
 * the answer. With some words or cards already here the turn stays an answer (and history); with nothing it is an
 * error turn, which keeps it out of the history and lets older app versions show it as failed. A failed regenerate
 * keeps the version it set out from, with the card under it.
 */
export const toFailedTurn = (turn: ChatTurn, failure: ChatTurnFailure, metaConnectorPrivacy = false): ChatTurn => {
  if (turn.content.trim()) return besideEarlier({ ...toCutTurn(turn, metaConnectorPrivacy), failure });
  const kept = keptVersion(turn);
  if (kept) return { ...kept, failure };
  // Its cards came before the failure: they stay, and only the words are missing.
  if (hasFindings(turn)) return { ...toCutTurn(turn, metaConnectorPrivacy), failure, reasoning: undefined };
  return {
    ...turn,
    artifacts: settleLiveTrace(turn.artifacts),
    activity: undefined,
    content: '',
    failure,
    error: true,
    reasoning: undefined,
    durationMs: undefined
  };
};

/**
 * The assistant turn a connected-data refusal leaves (connectorPrivacy.ts connectedDataNoticeOf): the
 * server's copy as a calm notice, with what the attempt had started cleared. Never an error turn.
 */
export const toNoticeTurn = (
  turn: ChatTurn,
  notice: { kind: NonNullable<ChatTurn['notice']>['kind']; message: string }
): ChatTurn => ({
  ...turn,
  artifacts: settleLiveTrace(turn.artifacts),
  activity: undefined,
  content: notice.message,
  notice: { kind: notice.kind },
  error: undefined,
  reasoning: undefined,
  durationMs: undefined
});

/**
 * The assistant turn a reply that ended without a new answer leaves, after the server took it
 * (services/chatErrors.ts interruptedNoticeOf; chatStorage.ts ChatTurnInterruption):
 *  - a regenerate: the version that was shown comes back (still the answer, still history), with a
 *    short note under it, so the person never loses a good answer behind a paid Retry;
 *  - a first answer: the calm card with Retry. Marked `error` too, so it stays out of the history and
 *    an older app version renders it as a failed turn instead of breaking on a kind it doesn't know.
 */
export const toInterruptedTurn = (
  turn: ChatTurn,
  cut: { kind: ChatTurnInterruption['kind']; message: string; lightRetry?: boolean; runId?: string },
  metaConnectorPrivacy = false
): ChatTurn => {
  const interrupted: ChatTurnInterruption = { kind: cut.kind, ...(cut.lightRetry ? { lightRetry: true } : {}), ...(cut.runId ? { runId: cut.runId } : {}) };
  if (turn.content.trim()) return besideEarlier({ ...toCutTurn(turn, metaConnectorPrivacy), interrupted: { ...interrupted, partial: true } });
  const kept = keptVersion(turn);
  if (kept) return { ...kept, interrupted: { ...interrupted, ...(kept.interrupted?.partial ? { partial: true } : {}) } };
  // Cards that came before the cut are real: they stay, and the note says the rest did not come.
  if (hasFindings(turn)) return { ...toCutTurn(turn, metaConnectorPrivacy), interrupted: { ...interrupted, partial: true }, reasoning: undefined };
  return {
    ...turn,
    artifacts: settleLiveTrace(turn.artifacts),
    activity: undefined,
    content: cut.message,
    error: true,
    interrupted,
    notice: undefined,
    reasoning: undefined,
    durationMs: undefined
  };
};

/** What only the last run left on a turn: gone when another version is shown or a new run starts. */
export const CLEARED = {
  notice: undefined,
  interrupted: undefined,
  stopped: undefined,
  failure: undefined,
  activity: undefined
} satisfies Partial<ChatTurn>;

// Project a stored variant's fields onto the visible assistant turn (used when
// finalizing a new answer and when the user flips between regenerated versions).
export const applyVariant = (turn: ChatTurn, v: ChatTurnVariant): ChatTurn => ({
  ...turn,
  content: v.content,
  model: v.model,
  requestedModel: v.requestedModel,
  reasoningLevel: v.reasoningLevel,
  webSearch: v.webSearch,
  reasoning: v.reasoning,
  citations: v.citations,
  toolEvents: v.toolEvents,
  images: v.images,
  artifacts: v.artifacts,
  notices: v.notices,
  durationMs: v.durationMs,
  error: v.error,
  connectorData: v.connectorData,
  followUps: v.followUps,
  attempts: v.attempts,
  finishReason: v.finishReason,
  partial: v.partial,
  openTasks: v.openTasks,
  gathered: v.gathered,
  ...CLEARED,
  // One that ended early still says so when it is shown again.
  stopped: v.stopped,
  interrupted: v.interrupted,
  failure: v.failure
});

/** What a finished generation returns (a chat, swarm or recipe reply). */
export type AnswerPayload = {
  text?: string;
  model?: string;
  requestedModel?: string;
  reasoningLevel?: ChatReasoningLevel;
  webSearch?: boolean;
  reasoning?: string;
  citations?: ChatTurnVariant['citations'];
  toolEvents?: ChatTurnVariant['toolEvents'];
  images?: ChatTurnVariant['images'];
  artifacts?: ChatTurnVariant['artifacts'];
  notices?: ChatTurnVariant['notices'];
  connectorData?: boolean;
} & ChatFinalReceipt;

/**
 * The turn a finished generation leaves: the answer becomes a new version, shown as the active one.
 * The server's `connectorData` mark is kept on that version (and so on the turn), so the answer goes
 * back marked in every later request (toRequestMessage). A generation that finished with nothing at all to show is not
 * an answer: the turn says so instead.
 */
export const withAnswer = (t: ChatTurn, res: AnswerPayload, durationMs: number, now = Date.now()): ChatTurn => {
  // How an answer ended, and who answered instead, have their own lines here; the notices older clients read would
  // say both twice.
  const unfinished = res.finishReason && res.finishReason !== 'stop' ? res.finishReason : undefined;
  const ownLine = res.partial === true || Boolean(unfinished);
  const switched = res.attempts?.some((a) => !a.ok) === true;
  const notices = res.notices?.filter((n) => !(ownLine && n.tool === 'answer_end') && !(switched && n.tool === 'model_switched'));
  const content = res.text || t.content || '';
  if (!content.trim() && !res.artifacts?.length && !res.images?.length && !res.notices?.length) {
    return toInterruptedTurn(t, { kind: 'no-answer', message: INTERRUPTED_COPY['no-answer'] });
  }
  const variant: ChatTurnVariant = {
    content,
    model: res.model,
    requestedModel: res.requestedModel,
    reasoningLevel: res.reasoningLevel,
    webSearch: res.webSearch,
    reasoning: res.reasoning,
    citations: res.citations,
    toolEvents: res.toolEvents,
    images: res.images,
    artifacts: settleLiveTrace(res.artifacts),
    notices: notices?.length ? notices : undefined,
    durationMs,
    createdAt: now,
    ...(res.attempts?.length ? { attempts: res.attempts } : {}),
    ...(unfinished ? { finishReason: unfinished } : {}),
    ...(res.partial === true ? { partial: true } : {}),
    ...(res.openTasks?.length ? { openTasks: res.openTasks } : {}),
    ...(res.gathered?.length ? { gathered: res.gathered } : {}),
    ...(res.connectorData === true ? { connectorData: true } : {})
  };
  const variants = [...(t.variants || []), variant];
  return { ...applyVariant(t, variant), variants, activeVariant: variants.length - 1 };
};

// ── The copy worth saving, and a chat as it was left ────────────────────────────────────────

/** An assistant turn a run started and has put nothing on yet. */
export const isBlankRun = (t: ChatTurn): boolean =>
  t.role === 'assistant' && !t.content && !t.artifacts?.length && !t.images?.length && !t.notices?.length &&
  !t.error && !t.notice && !t.interrupted && !t.failure && !t.stopped && typeof t.durationMs !== 'number';

/**
 * The copy of a chat worth saving while an answer is on its way: what has arrived so far, but no answer that has
 * nothing on it yet (a page closed then would leave an empty bubble for good), and a regenerated answer's earlier
 * version in its place until the new one is there.
 */
export const savableSession = (chat: ChatSession): ChatSession => {
  // "Send when I am back online" lives with this page: a saved copy never sends by itself.
  const s = chat.turns.some((t) => t.failure?.waiting)
    ? { ...chat, turns: chat.turns.map((t) => (t.failure?.waiting ? { ...t, failure: { ...t.failure, waiting: undefined } } : t)) }
    : chat;
  const running = pendingAnswerOf(s);
  if (!s.turns.some((t) => isBlankRun(t) || t.id === running?.turnId)) return s;
  return {
    ...s,
    turns: s.turns.flatMap((t) => {
      const blank = isBlankRun(t);
      if (!blank && t.id !== running?.turnId) return [t];
      const shown = t.variants?.[shownVariantIndex(t)];
      if (shown) return [applyVariant(t, shown)];
      return blank ? [] : [toCutTurn(t, running?.connectorPrivacy)];
    })
  };
};

/**
 * A chat as it was left, with nothing running: an answer that never got anything (its page closed on it) says so and
 * offers Retry, one that was cut keeps what had arrived and says the rest did not come, and steps still marked as
 * running are settled. Skipped for a chat still being answered; one the server may still be answering, or still keep
 * the answer of, is left for the view to pick up.
 */
export const settleLoadedTurns = (s: ChatSession): ChatSession => {
  const pending = pendingAnswerOf(s);
  if (mayStillBeKept(pending)) return s;
  if (!pending && !s.turns.some((t) => isBlankRun(t) || t.activity?.some((step) => step.status === 'running'))) return s;
  const lost = { kind: 'connection-lost' as const, message: INTERRUPTED_COPY['connection-lost'] };
  return {
    ...s,
    turns: s.turns.map((raw) => {
      const t = withoutPending(raw);
      if (isBlankRun(t)) return toInterruptedTurn(t, lost);
      if (t.id === pending?.turnId && typeof t.durationMs !== 'number' && !t.error && !t.notice) return toInterruptedTurn(t, lost, pending.connectorPrivacy);
      // A new version was on its way: the earlier one is still the answer, and the note says so.
      if (t.id === pending?.turnId && t.variants?.length && !t.error && !t.notice) return { ...t, interrupted: { kind: 'connection-lost' } };
      return t.activity ? { ...t, activity: settledSteps(t.activity) } : t;
    })
  };
};
