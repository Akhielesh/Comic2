// Who finishes a chat turn when the service itself fails: not a model that is busy (ai/chatChain.ts tries the next
// one), but a provider that is down, that turned DreamStream's key down, or that has no paid room left on it.
//
// A stand-in writes the answer from what is already there, without tools: a turn's tools, and its way of calling them,
// were made for the first service. The route decides who may stand in, on whose purse and with which content
// (routes/chat.ts standInFor); this file decides when, what is sent, and what the reply says about it.

import type { CapabilityNotice } from '../../../apiTypes.js';
import type { ChatFailureCode } from '../../../shared/chatStream.js';
import { MISSED_WORDS } from '../../../shared/modelHealth.js';
import { providerLabel } from '../../../shared/providers.js';
import { partialResultOf, type TaggedError } from './providers/errors.js';
import { formatToolResult } from './tools/jsonToolProtocol.js';
import { SOURCE_NOTICE_TOOL } from './turnSource.js';
import type { AIProviderId, ChatMessage, GenerateTextResult } from './providers/types.js';

export interface StandIn {
  provider: AIProviderId;
  apiKey: string;
  model: string;
  /** OpenRouter's own routing list for this request. */
  models?: string[];
  /** Asked with the person's own key. */
  own: boolean;
  /** Free models only: nothing paid may take over. */
  free?: true;
  /** The chat may hold something from a connected account: OpenRouter then asks only services that keep nothing. */
  privateData?: true;
  /** How many tokens it reads, when that is known. */
  contextLength?: number;
  /** What one token costs, for a service that reports no cost of its own. */
  price?: { promptPerToken: number; completionPerToken: number };
}

/** What the engine knows when it asks for one. */
export interface StandInNeed {
  code: ChatFailureCode;
  /** A tool of this turn has already run: its results are in the conversation. */
  gathered: boolean;
  /** Something of this turn was already billed, if only a reply that led nowhere: the turn cannot start over for free. */
  spent: boolean;
  /** The conversation now holds something from a connected account. */
  connected: boolean;
}

/** The answer a stand-in is reckoned to write, for what it may cost (the size the turn's own hold assumes). */
const STAND_IN_OUTPUT_TOKENS = 2_048;

/** A failure of the service, which another service can fix. One that follows the person or the message is none. */
export const wantsStandIn = (code: ChatFailureCode, own: boolean): boolean => {
  switch (code) {
    // A person's own refused key, or their own limit, is theirs to see and to fix.
    case 'KEY_INVALID':
      return !own;
    case 'PLATFORM_CAPPED':
    case 'MODEL_DOWN':
    case 'MODEL_TIMEOUT':
    case 'MODEL_OVERLOADED':
    case 'RATE_LIMITED':
    case 'MODEL_UNAVAILABLE':
      return true;
    default:
      return false;
  }
};

/**
 * Nothing answers at this service: it could not be reached, or a second of its models in a row had a fault. Its other
 * models would only cost the person the same wait again.
 */
export const serviceIsDown = (error: unknown, code: ChatFailureCode, faultsBefore: number): boolean => {
  if (code !== 'MODEL_DOWN' || partialResultOf(error)) return false;
  const answered = (error as TaggedError | null)?.vendorStatus !== undefined || /\bfailed:\s*\d{3}\b/.test(String((error as Error | null)?.message ?? ''));
  return !answered || faultsBefore > 0;
};

const NO_TOOLS_NOW = [
  'No tools are available for this answer: you cannot search, open a page, draw a card or read an account, whatever is said above.',
  'Answer from what is in this conversation and from what you know.',
  'Never state a live price, score, time, availability or headline that is not written in this conversation.',
  'If the answer needs something that was not looked up, say in one short line what it was.'
].join(' ');

/**
 * The same conversation for a service that gets no tools: what was looked up stays, as text, and the rules about tools
 * go. `toolRules` are the exact blocks the system prompt was given for them.
 */
export const withoutToolUse = (messages: readonly ChatMessage[], toolRules: readonly string[]): ChatMessage[] => {
  const names = new Map<string, string>();
  const out: ChatMessage[] = [];
  messages.forEach((m, at) => {
    if (at === 0 && m.role === 'system' && typeof m.content === 'string') {
      const rules = toolRules.reduce((text, block) => (block ? text.replace(block, () => '') : text), m.content);
      out.push({ role: 'system', content: `${rules}\n\n${NO_TOOLS_NOW}` });
    } else if (m.role === 'tool') {
      out.push({ role: 'user', content: formatToolResult(names.get(m.tool_call_id || '') || 'tool', typeof m.content === 'string' ? m.content : '') });
    } else if (m.tool_calls?.length) {
      // The words beside a call are only "let me look that up"; its results follow.
      for (const call of m.tool_calls) names.set(call.id, call.function.name);
    } else {
      out.push(m);
    }
  });
  return out;
};

/** What one more call of a stand-in may cost, at its list price. */
export const standInCallUsd = (price: NonNullable<StandIn['price']>, sentTokens: number): number =>
  sentTokens * price.promptPerToken + STAND_IN_OUTPUT_TOKENS * price.completionPerToken;

/** The reply with the cost of its tokens at the list price, when the service reported none. */
export const withListPrice = (reply: GenerateTextResult, price: StandIn['price'], sentChars: number): GenerateTextResult => {
  if (!price || reply.usage?.costUsd !== undefined) return reply;
  const promptTokens = reply.usage?.promptTokens ?? Math.ceil(sentChars / 4);
  const completionTokens = reply.usage?.completionTokens ?? Math.ceil(((reply.text || '').length + (reply.reasoning || '').length) / 4);
  return {
    ...reply,
    usage: {
      ...reply.usage,
      promptTokens,
      completionTokens,
      costUsd: promptTokens * price.promptPerToken + completionTokens * price.completionPerToken
    }
  };
};

/** The line under an answer a stand-in wrote. */
export const standInNotice = (
  p: { standIn: StandIn; from: string; code: ChatFailureCode; answeredBy: string; hadTools: boolean; gathered: boolean },
  nameOf: (model: string) => string | undefined = () => undefined
): CapabilityNotice => {
  const who = nameOf(p.answeredBy) || p.answeredBy;
  const looked = !p.hadTools ? '' : p.gathered ? ' It wrote this from what had been found so far.' : ' It could not look anything up.';
  const at = new Date().toISOString();
  if (p.standIn.free) {
    return {
      tool: SOURCE_NOTICE_TOOL,
      level: 'info',
      message: `DreamStream's shared key has no room for paid models right now, so ${who}, a free model, answered.${looked}`,
      fix: 'Try the other model again later, or add your own key in Settings, API keys.',
      at
    };
  }
  const missed = p.code === 'KEY_INVALID' || p.code === 'PLATFORM_CAPPED' ? 'is not answering DreamStream right now' : MISSED_WORDS[p.code];
  const purse = p.standIn.own ? ` on your own ${providerLabel(p.standIn.provider)} key` : '';
  return {
    tool: SOURCE_NOTICE_TOOL,
    level: 'info',
    message: `${providerLabel(p.from)} ${missed}, so ${who} answered through ${providerLabel(p.standIn.provider)}${purse}.${looked}`,
    ...(looked ? { fix: 'Try again in a while for an answer with live lookups.' } : {}),
    at
  };
};
