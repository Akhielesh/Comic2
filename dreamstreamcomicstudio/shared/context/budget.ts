// What fills a model's context, in tokens. Pure arithmetic over estimates: the page draws it, and both the page and
// the server decide with it when older turns are summed up. An estimate counts characters; the provider's own count of
// the last turn corrects it (correctionOf), because models split words differently.

import { COMPACT_AT } from './limits.js';

/** What one picture takes, about (the same figure the hold of a turn uses). */
export const PICTURE_TOKENS = 1_000;
/** The wrapping of one message: its role and its separators. */
const MESSAGE_TOKENS = 4;
/** One page of ordinary text, about 500 words. */
export const TOKENS_PER_PAGE = 650;
/** Before the first answer nobody has measured these yet: what an ordinary turn carries besides the conversation. */
export const USUAL_INSTRUCTION_TOKENS = 4_500;
export const USUAL_TOOL_TOKENS = 3_500;
/** What the engine lets an answer take, thinking aside (CHAT_MAX_OUTPUT_TOKENS). */
export const USUAL_ANSWER_TOKENS = 8_192;
/** Auto may pick any of its models: the size all of them have. */
export const AUTO_CONTEXT_LENGTH = 128_000;

/** Tokens in a text: about four Latin characters each, one Chinese, Japanese or Korean one, two of any other script. */
export const textTokens = (text: string): number => {
  let latin = 0;
  let wide = 0;
  let other = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 0x250) latin += 1;
    else if ((code >= 0x2e80 && code <= 0x9fff) || (code >= 0xac00 && code <= 0xd7af) || (code >= 0xf900 && code <= 0xfaff)) wide += 1;
    else other += 1;
  }
  return Math.ceil(latin / 4 + wide + other / 2);
};

export type ContextContent = string | readonly ({ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } })[];
export interface ContextMessage {
  role: 'user' | 'assistant' | 'system' | 'tool';
  content: ContextContent;
}

/** The words of a message, its pictures left out. */
export const wordsOf = (content: unknown): string =>
  typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content.map((part) => (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string' ? (part as { text: string }).text : '')).filter(Boolean).join('\n')
      : '';

export const picturesOf = (content: unknown): number =>
  Array.isArray(content) ? content.filter((part) => (part as { type?: unknown } | null)?.type === 'image_url').length : 0;

/** A message's size: its words, and its pictures apart (they are files, not conversation). */
export const messageTokens = (message: { content?: unknown }): { words: number; files: number } => ({
  words: textTokens(wordsOf(message.content)) + MESSAGE_TOKENS,
  files: picturesOf(message.content) * PICTURE_TOKENS
});

export interface ContextParts {
  /** What DreamStream tells the model about how to answer, and the person's own chat instructions. */
  instructions: number;
  /** The tools on offer this turn. */
  tools: number;
  /** What the app remembers about the person, their workspace and connected items. */
  memory: number;
  /** The summary of earlier messages. */
  summary: number;
  /** The conversation sent word for word. */
  messages: number;
  /** Pictures and files. */
  files: number;
}
export type ContextPartId = keyof ContextParts;
export const CONTEXT_PART_IDS: readonly ContextPartId[] = ['messages', 'summary', 'files', 'instructions', 'tools', 'memory'];

export const sumParts = (parts: ContextParts): number =>
  parts.instructions + parts.tools + parts.memory + parts.summary + parts.messages + parts.files;

/**
 * How far the character estimate is off for this model: the provider's count over ours, pictures taken out of both.
 * 1 when there is nothing to learn from. Bounded, so one odd report never hides or invents half a conversation.
 */
export const correctionOf = (estimated: ContextParts, reportedTokens: number | undefined): number => {
  const words = sumParts(estimated) - estimated.files;
  if (!reportedTokens || !Number.isFinite(reportedTokens) || words < 200) return 1;
  const factor = (reportedTokens - estimated.files) / words;
  return Number.isFinite(factor) && factor > 0 ? Math.min(2, Math.max(0.6, factor)) : 1;
};

export interface ContextBudget {
  /** The model's whole context, in tokens. */
  size: number;
  /** Kept free for the answer. */
  answer: number;
  /** What a question and everything sent with it may fill: `size` without `answer`. */
  room: number;
  parts: ContextParts;
  used: number;
  /** `used` of `room`: above 1 it does not fit. */
  fraction: number;
  left: number;
  state: 'ok' | 'near' | 'over';
}

/** The answer's share: what the engine allows it, but never more than a quarter of a small model. */
export const answerReserve = (size: number, answerTokens = USUAL_ANSWER_TOKENS): number =>
  Math.max(256, Math.min(answerTokens, Math.floor(size / 4)));

export const contextBudget = (input: { size: number; parts: ContextParts; answerTokens?: number; correction?: number }): ContextBudget => {
  const size = Math.max(1, Math.floor(input.size));
  const answer = answerReserve(size, input.answerTokens);
  const room = Math.max(1, size - answer);
  const by = input.correction ?? 1;
  const at = (n: number) => Math.round(Math.max(0, n) * by);
  const parts: ContextParts = {
    instructions: at(input.parts.instructions),
    tools: at(input.parts.tools),
    memory: at(input.parts.memory),
    summary: at(input.parts.summary),
    messages: at(input.parts.messages),
    files: Math.round(Math.max(0, input.parts.files))
  };
  const used = sumParts(parts);
  const fraction = used / room;
  return { size, answer, room, parts, used, fraction, left: Math.max(0, room - used), state: fraction > 1 ? 'over' : fraction >= COMPACT_AT ? 'near' : 'ok' };
};

/** "about 40 pages of text": what a number of tokens is in everyday terms. */
export const pagesOf = (tokens: number): string => {
  const pages = tokens / TOKENS_PER_PAGE;
  if (pages < 1) return 'less than a page of text';
  const round = pages < 10 ? Math.round(pages) : pages < 100 ? Math.round(pages / 5) * 5 : pages < 1_000 ? Math.round(pages / 50) * 50 : Math.round(pages / 100) * 100;
  return round === 1 ? 'about a page of text' : `about ${round.toLocaleString('en-US')} pages of text`;
};

/** Whole percent of the room in use. Never 0 while something is in it, never 100 before it is full. */
export const percentFull = (fraction: number): number => {
  if (!(fraction > 0)) return 0;
  if (fraction >= 1) return 100;
  return Math.min(99, Math.max(1, Math.round(fraction * 100)));
};
