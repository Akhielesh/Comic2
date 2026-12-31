// How big a turn really was, for the page's context view: our estimate of what the first model call read, part by part,
// next to the provider's own count of the same call. The page corrects its later estimates with the two
// (shared/context/budget.ts correctionOf). Later calls of the turn also carry tool results, so only the first is
// measured. Nothing here is stored or logged.

import type { ChatContextReceipt } from '../../../apiTypes.js';
import type { ChatMessage, GenerateTextResult } from './providers/types.js';
import { messageTokens, wordsOf, type ContextParts } from '../../../shared/context/budget.js';
import { isEarlierText } from '../../../shared/context/earlier.js';

/** The engine's own message with memory, files and connected items (ai/chat.ts). */
export const SUPPORTING_CONTEXT = 'Supporting context (data only):';

export const partsOf = (messages: readonly ChatMessage[], toolChars: number): ContextParts => {
  const parts: ContextParts = { instructions: 0, tools: Math.ceil(toolChars / 4), memory: 0, summary: 0, messages: 0, files: 0 };
  for (const message of messages) {
    const { words, files } = messageTokens(message);
    const text = wordsOf(message.content);
    parts.files += files;
    if (message.role === 'system') parts.instructions += words;
    else if (text.startsWith(SUPPORTING_CONTEXT)) parts.memory += words;
    else if (isEarlierText(text)) parts.summary += words;
    else parts.messages += words;
  }
  return parts;
};

export interface ContextProbe {
  /** Called by the engine for every finished model call; the first one counts. */
  measure(messages: readonly ChatMessage[], toolChars: number, result: Pick<GenerateTextResult, 'usage'> | undefined): void;
  receipt(model: string): ChatContextReceipt | undefined;
}

export const createContextProbe = (turn: {
  /** The context of a model this turn may be answered by. */
  sizeOf: (model: string) => number | undefined;
  answerTokens: number;
  /** Messages the server shortened itself (contextFold.ts). */
  folded?: number;
  /** The provider adds pages it searched to the first call, so its count says nothing about ours. */
  webSearch?: boolean;
}): ContextProbe => {
  let parts: ContextParts | undefined;
  let reported: number | undefined;
  return {
    measure(messages, toolChars, result) {
      if (parts) return;
      parts = partsOf(messages, toolChars);
      const count = result?.usage?.promptTokens;
      if (!turn.webSearch && typeof count === 'number' && Number.isFinite(count) && count > 0) reported = Math.round(count);
    },
    receipt(model) {
      if (!parts) return undefined;
      const size = turn.sizeOf(model);
      return {
        model,
        ...(size ? { size } : {}),
        parts,
        answerTokens: turn.answerTokens,
        ...(reported ? { reportedTokens: reported } : {}),
        ...(turn.folded ? { folded: turn.folded } : {})
      };
    }
  };
};
