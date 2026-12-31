// What the next question of a chat carries, for the model that will answer it: which turns go whole, which are read as
// the summary, how full that makes the model, and which turns to sum up next. Pure: no React, no network, no storage.
// The arithmetic is shared with the server (shared/context); this module reads the chat's own turns.

import type { ChatContextReceipt, ChatContextSummary, ChatRequestMessage } from '../../../apiTypes';
import type { ChatSession, ChatTurn } from '../../../services/chatStorage';
import {
  AUTO_CONTEXT_LENGTH, contextBudget, correctionOf, picturesOf, PICTURE_TOKENS, textTokens, USUAL_INSTRUCTION_TOKENS, USUAL_TOOL_TOKENS, wordsOf, type ContextBudget
} from '../../../shared/context/budget';
import { cardLine, fileLine } from '../../../shared/context/cards';
import { condense, cutMiddle } from '../../../shared/context/cut';
import { COMPACT_AT, KEEP_RECENT_MIN, MAX_COMPACT_CHARS, MAX_COMPACT_MESSAGES, MAX_MESSAGE_CHARS, MAX_RECENT_MESSAGES, WHOLE_BELOW } from '../../../shared/context/limits';
import { pinnedAmong, planHistory, turnsToFold, validSummary, type ChatContextRecord, type ContextMeasure, type ContextSummary, type HistoryPlan } from '../../../shared/context/record';
import { connectorMarkerFor, turnCarriesConnectorData } from '../connectorPrivacy';
import { isHistoryTurn, toRequestMessage, wordsOfTurn } from './requestMessages';

/** What "Compact now" leaves whole: the last two questions and their answers. */
export const KEEP_WHEN_ASKED = 4;
/** A next question of an ordinary length. */
const NEXT_QUESTION_TOKENS = 400;
const MESSAGE_TOKENS = 4;

export interface ModelRoom {
  /** Everything the model can read at once, in tokens. */
  size: number;
  /** Nobody said how big it is (Auto picks per message, or the model list is not here yet): a usual size stands in. */
  assumed: boolean;
}

/**
 * The room of the model a chat's next question goes to. In Auto that model is not known yet, so the chat is measured
 * against the last one that answered, and never against more than a usual one.
 */
export const roomOf = (contextLength: number | undefined, record: ChatContextRecord | undefined): ModelRoom => {
  if (contextLength && contextLength > 0) return { size: contextLength, assumed: false };
  return { size: Math.min(record?.measured?.size ?? AUTO_CONTEXT_LENGTH, AUTO_CONTEXT_LENGTH), assumed: true };
};

const sizes = new WeakMap<ChatTurn, { words: number; files: number }>();

/** A turn's size. Kept per turn object: a stored turn is replaced, never changed. */
export const turnTokens = (turn: ChatTurn): { words: number; files: number } => {
  const known = sizes.get(turn);
  if (known) return known;
  const message = toRequestMessage(turn);
  // The server holds one message to this many characters.
  const size = { words: textTokens(wordsOf(message.content).slice(0, MAX_MESSAGE_CHARS)) + MESSAGE_TOKENS, files: picturesOf(message.content) * PICTURE_TOKENS };
  sizes.set(turn, size);
  return size;
};
const allTokens = (turn: ChatTurn): number => turnTokens(turn).words + turnTokens(turn).files;

export interface ContextReading {
  room: ModelRoom;
  budget: ContextBudget;
  /** The turns a model may read, oldest first. */
  history: ChatTurn[];
  plan: HistoryPlan<ChatTurn>;
  /** The summary that is true of this chat now, whether or not this model needs it. */
  valid: { summary: ContextSummary; covered: number } | null;
}

const budgetOf = (room: ModelRoom, measured: ContextMeasure | undefined, turns: readonly ChatTurn[], summary?: ContextSummary): ContextBudget => {
  let messages = 0;
  let files = 0;
  for (const turn of turns) {
    const t = turnTokens(turn);
    messages += t.words;
    files += t.files;
  }
  return contextBudget({
    size: room.size,
    parts: {
      instructions: measured?.instructions ?? USUAL_INSTRUCTION_TOKENS,
      tools: measured?.tools ?? USUAL_TOOL_TOKENS,
      memory: measured?.memory ?? 0,
      summary: summary ? textTokens(summary.text) : 0,
      messages,
      files
    },
    answerTokens: measured?.answerTokens,
    correction: measured?.correction
  });
};

/** How the chat stands with this model, as its next question would find it. */
export const readContext = (turns: readonly ChatTurn[], record: ChatContextRecord | undefined, room: ModelRoom): ContextReading => {
  const history = turns.filter(isHistoryTurn);
  const plan = planHistory(history, record, (all) => budgetOf(room, record?.measured, all).fraction < WHOLE_BELOW);
  return {
    room,
    history,
    plan,
    valid: validSummary(record, history),
    budget: budgetOf(room, record?.measured, [...plan.pinned, ...plan.recent], plan.summary)
  };
};

/** The conversation of a request: the summary in place of the older turns, the kept ones word for word, the rest whole. */
export const requestHistory = (turns: readonly ChatTurn[], record: ChatContextRecord | undefined, room: ModelRoom): { messages: ChatRequestMessage[]; contextSummary?: ChatContextSummary } => {
  const { plan, budget } = readContext(turns, record, room);
  if (!plan.summary) {
    // No summary yet: the server makes a record of what does not fit, and keeps the marked messages whole in it.
    const newest = budget.fraction >= COMPACT_AT ? KEEP_RECENT_MIN : MAX_RECENT_MESSAGES;
    const pinned = new Set(pinnedAmong(plan.recent.slice(0, -newest), record?.pinned));
    return { messages: plan.recent.map((t) => ({ ...toRequestMessage(t), ...(pinned.has(t) ? { pinned: true as const } : {}) })) };
  }
  const { text, turns: count, connectorData } = plan.summary;
  return {
    messages: [...plan.pinned.map((t) => ({ ...toRequestMessage(t), pinned: true as const })), ...plan.recent.map(toRequestMessage)],
    contextSummary: { text, turns: count, ...(connectorData ? { connectorData: true } : {}) }
  };
};

/** The next question would find the model nearly full, or bring more messages than one request carries whole. */
export const wantsSummary = ({ budget, plan }: ContextReading): boolean =>
  !plan.whole && (plan.recent.length + 1 > MAX_RECENT_MESSAGES || (budget.used + NEXT_QUESTION_TOKENS) / budget.room >= COMPACT_AT);

export interface FoldJob {
  /** The turns to sum up now. */
  turns: ChatTurn[];
  /** Every turn the new summary will cover, with what is covered already. */
  covers: ChatTurn[];
  previous?: ContextSummary;
  /** More is left to sum up after this one. */
  more: boolean;
}

/**
 * What to sum up next. `asked`: the person pressed the button, so all but the newest turns go. `again`: the same turns
 * once more, from the messages themselves. Null when there is nothing old enough.
 */
export const foldJob = (reading: ContextReading, how: 'auto' | 'asked' | 'again'): FoldJob | null => {
  const { history, valid, budget } = reading;
  const from = how === 'again' ? 0 : (valid?.covered ?? 0);
  const rest = history.slice(from);
  const fold = how === 'again'
    ? (valid?.covered ?? 0)
    : how === 'asked' ? turnsToFold(rest, 0, allTokens, KEEP_WHEN_ASKED) : turnsToFold(rest, budget.room, allTokens);
  if (fold <= 0) return null;
  const take = Math.min(fold, MAX_COMPACT_MESSAGES);
  return {
    turns: rest.slice(0, take),
    covers: history.slice(0, from + take),
    ...(how !== 'again' && valid ? { previous: valid.summary } : {}),
    more: take < fold
  };
};

/** The turns as text for a summary: what was said, the files that came along and the cards that were shown. */
export const messagesToSumUp = (turns: readonly ChatTurn[]): ChatRequestMessage[] => {
  const said = turns.map((turn) => ({
    turn,
    text: [
      cutMiddle(wordsOfTurn(turn).trim(), MAX_MESSAGE_CHARS),
      ...(turn.attachments ?? []).filter((a) => a.kind !== 'text').map(fileLine),
      ...(turn.artifacts ?? []).map(cardLine)
    ].filter(Boolean).join('\n')
  }));
  return condense(said, MAX_COMPACT_CHARS).filter((m) => m.text).map(({ turn, text }) => ({ role: turn.role, content: text, ...connectorMarkerFor(turn) }));
};

export const anyConnected = (turns: readonly ChatTurn[]): boolean => turns.some(turnCarriesConnectorData);

/** What an answer said about its own size, kept to measure the next question better. */
export const measureOf = (receipt: ChatContextReceipt): ContextMeasure => {
  const correction = correctionOf(receipt.parts, receipt.reportedTokens);
  return {
    model: receipt.model,
    ...(receipt.size ? { size: receipt.size } : {}),
    instructions: receipt.parts.instructions,
    tools: receipt.parts.tools,
    memory: receipt.parts.memory,
    answerTokens: receipt.answerTokens,
    ...(correction === 1 ? {} : { correction })
  };
};

/** The chat with the measure of the answer it just got. The same chat when the answer brought none. */
export const withReceipt = (session: ChatSession, receipt: ChatContextReceipt | undefined): Pick<ChatSession, 'context'> =>
  receipt ? { context: { ...session.context, measured: measureOf(receipt) } } : {};
