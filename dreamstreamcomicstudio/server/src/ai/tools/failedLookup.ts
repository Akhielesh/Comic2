import type { ToolExecResult } from './types.js';

/**
 * What a tool returns when its source did not answer. `content` is for the model and may name the reason. `sentence` is
 * for the person: what could not be looked up, in plain words, without the reason and without anything they typed,
 * because the operator's dashboard lists it too. The notice also marks the step as one that did not work (chat.ts), so a
 * figure in the answer is not taken for one this lookup brought. A source that answered with nothing is no failure.
 */
export const failedLookup = (content: string, sentence: string): ToolExecResult => ({
  content,
  notice: { level: 'warn', message: sentence }
});
