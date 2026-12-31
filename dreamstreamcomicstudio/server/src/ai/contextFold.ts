// What the model reads of a long chat. A request carries at most MAX_RECENT_MESSAGES messages word for word. Older ones
// used to be dropped without a word; now they travel as one record in front (shared/context/earlier.ts): the summary
// the page keeps with the chat, or, for a page that has none, an extract made here by code from the messages it sent.
// A model with less room than the chat needs gets more of the older messages in the record (foldToFit). What a turn adds
// while it runs, tool results above all, is fitted call by call in contextFit.ts.
//
// Nothing here calls a model, costs anything or changes the chat the person sees.

import type { CapabilityNotice } from '../../../apiTypes.js';
import type { ChatMessage, MessagePart } from './providers/types.js';
import { messageChars, roomFor } from './contextFit.js';
import { wordsOf } from '../../../shared/context/budget.js';
import { earlierText, isEarlierText, keptText, readEarlierText, type EarlierPart } from '../../../shared/context/earlier.js';
import { condense, cutMiddle } from '../../../shared/context/cut.js';
import { extractSummary, type SaidMessage } from '../../../shared/context/extract.js';
import { KEEP_RECENT_MIN, MAX_COMPACT_CHARS, MAX_PINNED, MAX_PINNED_CHARS, MAX_RECENT_MESSAGES, MAX_SUMMARY_CHARS, SUMMARY_TARGET_CHARS } from '../../../shared/context/limits.js';

const saidOf = (m: ChatMessage): SaidMessage => ({ role: m.role === 'assistant' ? 'assistant' : 'user', text: wordsOf(m.content) });

export interface EarlierSummaryInput {
  text: string;
  turns?: number;
  connectorData?: boolean;
}

/** The summary a page sent with its question, held to its size. Anything else is none. */
export const readContextSummary = (raw: unknown): EarlierSummaryInput | null => {
  const rec = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
  const text = typeof rec?.text === 'string' ? rec.text.trim() : '';
  if (!text) return null;
  const turns = typeof rec?.turns === 'number' && Number.isInteger(rec.turns) && rec.turns > 0 && rec.turns < 1_000_000 ? rec.turns : undefined;
  return { text: cutMiddle(text, MAX_SUMMARY_CHARS), ...(turns ? { turns } : {}), ...(rec?.connectorData === true ? { connectorData: true } : {}) };
};

/** The summary as the answers it stands for, for the checks that look at what a chat carries (ai/privacy). */
export const summaryAsReply = (summary: EarlierSummaryInput): { role: 'assistant'; content: string; connectorData?: true } => ({
  role: 'assistant',
  content: summary.text,
  ...(summary.connectorData ? { connectorData: true } : {})
});

export interface FoldedTurn {
  messages: ChatMessage[];
  /** Messages this request shortened itself, because the page sent more than fit and no summary of them. */
  folded: number;
  /** There is a record in front, so an answer of this chat came before, whatever `messages` shows. */
  earlier: boolean;
}

const recordMessage = (part: EarlierPart, pictures: MessagePart[] = []): ChatMessage => {
  const text = earlierText(part);
  return { role: 'user', content: pictures.length ? [{ type: 'text', text }, ...pictures] : text };
};

/** The messages of a request as the model will read them: the record of what is older, then the newest word for word. */
export const foldTurn = (read: readonly { message: ChatMessage; pinned?: boolean }[], summary: EarlierSummaryInput | null): FoldedTurn => {
  // The newest message is the question itself, whatever it is marked as.
  const isPinned = (r: { pinned?: boolean }, i: number) => r.pinned === true && i < read.length - 1;
  const pinned = read.filter(isPinned).slice(-MAX_PINNED).map((r) => r.message);
  const rest = read.filter((r, i) => !isPinned(r, i)).map((r) => r.message);
  const recent = rest.slice(-MAX_RECENT_MESSAGES);
  const older = rest.slice(0, rest.length - recent.length);
  if (!older.length && !pinned.length && !summary) return { messages: recent, folded: 0, earlier: false };
  const text = older.length ? extractSummary(condense(older.map(saidOf), MAX_COMPACT_CHARS), summary?.text ?? '', summary ? MAX_SUMMARY_CHARS : SUMMARY_TARGET_CHARS) : (summary?.text ?? '');
  const turns = (summary?.turns ?? 0) + older.length;
  const kept = keptText(condense(pinned.map(saidOf), MAX_PINNED_CHARS));
  const pictures = pinned.flatMap((m) => (Array.isArray(m.content) ? m.content.filter((p) => p.type === 'image_url') : []));
  return { messages: [recordMessage({ summary: text, ...(turns ? { turns } : {}), ...(kept ? { kept } : {}) }, pictures), ...recent], folded: older.length, earlier: true };
};

/** The least a record may shrink to, and what a turn may bring from memory and connected items while it runs. */
const SMALLEST_RECORD_CHARS = 1_200;
const LATE_CONTEXT_CHARS = 6_000;

/** Is this the record `foldTurn` puts in front? */
export const isRecord = (m: ChatMessage | undefined): boolean => Boolean(m && isEarlierText(wordsOf(m.content)));

/**
 * Move the oldest messages into the record until the conversation takes at most `room` characters, down to the newest
 * six and then the newest two. What is still too long after that is shortened by the engine (contextFit.ts).
 */
export const foldToFit = (messages: readonly ChatMessage[], room: number): { messages: ChatMessage[]; folded: number } => {
  if (messageChars(messages) <= room) return { messages: [...messages], folded: 0 };
  const had = isRecord(messages[0]) ? messages[0] : undefined;
  const part = had ? readEarlierText(wordsOf(had.content)) : undefined;
  const pictures = had && Array.isArray(had.content) ? had.content.filter((p) => p.type === 'image_url') : [];
  const recent = messages.slice(had ? 1 : 0);
  const recordMax = Math.max(SMALLEST_RECORD_CHARS, Math.min(SUMMARY_TARGET_CHARS, Math.floor(room / 4)));
  // The record's own room is set aside first, so one pass is enough.
  const left = room - recordMax - (part?.kept?.length ?? 0) - messageChars([{ role: 'user', content: pictures }]);
  const older: ChatMessage[] = [];
  for (const keep of [KEEP_RECENT_MIN, 2]) {
    while (recent.length > keep && messageChars(recent) > left) older.push(recent.shift()!);
  }
  if (!older.length && !part) return { messages: [...messages], folded: 0 };
  const summary = extractSummary(condense(older.map(saidOf), MAX_COMPACT_CHARS), part?.summary ?? '', recordMax);
  return { messages: [recordMessage({ ...part, summary, turns: (part?.turns ?? 0) + older.length }, pictures), ...recent], folded: older.length };
};

/** Characters the conversation itself may take in a window of this size, once everything that goes along is in it. */
export const conversationRoom = (windowTokens: number, answerTokens: number, besideChars: number): number =>
  Math.max(4_000, roomFor(windowTokens, answerTokens, besideChars + LATE_CONTEXT_CHARS));

/**
 * How many of the tools on offer a small model is given: they may take a third of what the instructions leave, because
 * it needs the conversation more than the menu. All of them on any model of an ordinary size.
 */
export const toolsThatFit = (toolChars: readonly number[], windowTokens: number, fixedChars: number): number => {
  const most = Math.max(0, windowTokens * 4 - fixedChars) / 3;
  let sum = 0;
  const over = toolChars.findIndex((chars) => (sum += chars) > most);
  return over < 0 ? toolChars.length : over;
};

const notice = (message: string): CapabilityNotice => ({ tool: 'context', level: 'info', message, at: new Date().toISOString() });

/** What a small model did not get word for word, in a sentence for the person. */
export const fitNotice = (): CapabilityNotice =>
  notice('This model has room for only part of the chat, so it read a short record of the older messages. The chat itself is unchanged.');

/** Said once, when a page that keeps no summary first sends more messages than are read whole. */
export const foldNotice = (folded: number): CapabilityNotice | null =>
  folded > 0 && folded <= 2 ? notice('This chat is long, so the first messages are now read as a short record. The chat itself is unchanged.') : null;

/** Said when the question alone is longer than one message may be. */
export const longMessageNotice = (): CapabilityNotice =>
  notice('Your message is very long, so the middle of it was left out. Send it in parts to have all of it read.');
