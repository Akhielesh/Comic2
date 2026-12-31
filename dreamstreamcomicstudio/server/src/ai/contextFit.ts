// Making a conversation fit what a model can read.
//
// A chat grows with every message, a tool round adds thousands of characters, and models read very different amounts.
// Sent as it is, one message too many fails the whole turn. So before a call the engine measures what it is about to
// send and, when that is too much, leaves out the parts that matter least, in this order: old tool results are
// shortened, then long old messages, then the oldest messages go, with a line in their place that says so. The system
// prompt, the first question, the newest messages and the message being answered are never dropped.
//
// Pure. Sizes are characters (about four to a token, the measure the usage hold is sized with).

import type { ChatMessage } from './providers/types.js';
import { shortenSpotlit } from './tools/spotlight.js';
import { isEarlierText } from '../../../shared/context/earlier.js';

/** An image part counts as about 1,000 tokens, whatever the length of its data. */
export const IMAGE_PART_CHARS = 4_000;
const CHARS_PER_TOKEN = 4;
/** Room kept for what an estimate of four characters to a token gets wrong. */
const MARGIN = 0.92;

const contentChars = (content: ChatMessage['content']): number =>
  typeof content === 'string'
    ? content.length
    : Array.isArray(content)
      ? content.reduce((sum, part) => sum + ('text' in part ? part.text.length : IMAGE_PART_CHARS), 0)
      : 0;

const oneMessageChars = (m: ChatMessage): number =>
  contentChars(m.content) + (m.tool_calls || []).reduce((sum, c) => sum + c.function.name.length + (c.function.arguments || '').length, 0);

/** Characters a provider call actually sends: system prompt, history, tool results. */
export const messageChars = (messages: readonly ChatMessage[]): number => messages.reduce((sum, m) => sum + oneMessageChars(m), 0);

/** Characters of messages a model can take, after its answer and the tool definitions that ride along. */
export const roomFor = (contextTokens: number, answerTokens: number, besideChars = 0): number =>
  // A window smaller than the answer budget still has to leave the model something to read.
  Math.max(Math.floor(contextTokens / 4), Math.floor(contextTokens * MARGIN) - answerTokens) * CHARS_PER_TOKEN - besideChars;

const OLD_RESULT_CHARS = 1_500;
const NEW_RESULT_CHARS = 4_000;
const OLD_MESSAGE_CHARS = 1_600;
const RECORD_CHARS = 6_000;
/** The newest messages of the conversation, never dropped. */
const KEEP_NEWEST = 6;

const isToolResult = (m: ChatMessage): boolean => m.role === 'tool' || (m.role === 'user' && typeof m.content === 'string' && m.content.startsWith('TOOL_RESULT ('));

const shortMessage = (m: ChatMessage, max: number): ChatMessage => {
  if (contentChars(m.content) <= max) return m;
  if (typeof m.content === 'string') return { ...m, content: shortenSpotlit(m.content, max) };
  const words = m.content.map((part) => ('text' in part ? part.text : '[picture left out]')).join('\n');
  return { ...m, content: shortenSpotlit(words, max) };
};

export interface Fitted {
  messages: ChatMessage[];
  /** Messages of the chat that were left out. */
  dropped: number;
  /** Messages of the chat (not tool results) that were shortened. */
  shortened: number;
  /** Tool results that were shortened. */
  results: number;
  /** False when even the shortest form is over: the parts that are never cut are too long on their own. */
  fits: boolean;
}

/**
 * The conversation in at most `room` characters. `historyStart` is where the chat itself begins in `messages` (after the
 * system prompt and the supporting context); everything after the last question of the chat belongs to this turn's tools.
 */
export const fitMessages = (messages: readonly ChatMessage[], room: number, historyStart = 1): Fitted => {
  const list = [...messages];
  const out: Fitted = { messages: list, dropped: 0, shortened: 0, results: 0, fits: true };
  let total = messageChars(list);
  const change = (i: number, next: ChatMessage): boolean => {
    const saved = oneMessageChars(list[i]) - oneMessageChars(next);
    if (saved <= 0) return false;
    list[i] = next;
    total -= saved;
    return true;
  };
  if (total <= room) return out;

  // The question being answered: the last one the person wrote (a tool result can be a user message too).
  let question = lastChatMessage(list);
  while (question > historyStart && list[question].role !== 'user') question -= 1;

  // 1. Results of earlier tool rounds, oldest first, then the newest round's.
  const results = list.map((m, i) => (isToolResult(m) ? i : -1)).filter((i) => i >= 0);
  const newestRound = results.filter((i) => i > lastAssistant(list));
  for (const [indexes, max] of [
    [results.filter((i) => !newestRound.includes(i)), OLD_RESULT_CHARS],
    [newestRound, NEW_RESULT_CHARS]
  ] as const) {
    for (const i of indexes) {
      if (total <= room) return out;
      if (change(i, { ...list[i], content: shortenSpotlit(String(list[i].content), max) })) out.results += 1;
    }
  }

  // 2. Long messages of the chat before the question, oldest first (a pasted document, an old answer, a picture).
  for (let i = historyStart; i < question && total > room; i += 1) {
    // The record of the older messages (contextFold.ts) stands for many of them, so it keeps more.
    const most = isEarlierText(list[i].content) ? RECORD_CHARS : OLD_MESSAGE_CHARS;
    if (!isToolResult(list[i]) && change(i, shortMessage(list[i], most))) out.shortened += 1;
  }

  // 3. The oldest messages, except the first question and the newest few.
  const firstQuestion = list.findIndex((m, i) => i >= historyStart && m.role === 'user');
  const gone = new Set<number>();
  for (let i = historyStart; i <= question - KEEP_NEWEST && total > room; i += 1) {
    if (i === firstQuestion) continue;
    gone.add(i);
    total -= oneMessageChars(list[i]);
  }
  if (gone.size) {
    const first = Math.min(...gone);
    out.dropped = gone.size;
    out.messages = list.flatMap((m, i) =>
      i === first ? [{ role: 'user' as const, content: droppedLine(gone.size) }] : gone.has(i) ? [] : [m]
    );
  }
  out.fits = total <= room;
  return out;
};

/** A fact in place of what is missing, so the model does not answer as if it had read it. */
const droppedLine = (count: number): string =>
  `[${count} earlier ${count === 1 ? 'message was' : 'messages were'} left out here because the chat is longer than you can read. If the answer depends on them, say so and ask.]`;

/** The last message that is part of the chat itself: this turn's own tool calls and results come after it. */
const lastChatMessage = (list: readonly ChatMessage[]): number => {
  const firstCall = list.findIndex((m, i) => i > 0 && (isToolResult(m) || Boolean(m.tool_calls?.length)));
  return firstCall === -1 ? list.length - 1 : firstCall - 1;
};

const lastAssistant = (list: readonly ChatMessage[]): number => {
  for (let i = list.length - 1; i >= 0; i -= 1) if (list[i].role === 'assistant') return i;
  return -1;
};
