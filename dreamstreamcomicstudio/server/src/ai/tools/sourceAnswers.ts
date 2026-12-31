// What the small look-up tools say when there is no answer: which of the reasons it was, in plain words, and what to try
// next. The model reads `content`; the person reads the notice and the next steps card.

import { REFRESHABLE_TOOLS, type NextRoute } from '../../../../apiTypes.js';
import type { NextStep } from '../capability/nextRoutes.js';
import { failureKind, failureReason } from './http.js';
import type { ToolExecResult } from './types.js';

const words = (s: string, max: number): string => s.replace(/\s+/g, ' ').trim().slice(0, max).trim();
const webSearch = (about: string): NextRoute => ({ kind: 'send', label: 'Search the web for it', text: `Search the web for ${words(about, 160)}` });
const again = (tool: string | undefined, args: Record<string, unknown> | undefined): NextRoute[] =>
  tool && (REFRESHABLE_TOOLS as readonly string[]).includes(tool) ? [{ kind: 'retry_tool', label: 'Try again now', hint: 'Reads the same source again, here.', tool, args: args ?? {} }] : [];

export interface NoAnswer {
  /** The source, as a subject: "The recipe collection". */
  source: string;
  /** What the person wanted, a verb first: "Find a recipe for lasagne". */
  title: string;
  /** The words a web search would use for it. Left out when a search cannot help. */
  search?: string;
  /** Other real ways, before the web search. */
  routes?: NextRoute[];
  tool?: string;
  args?: Record<string, unknown>;
}

const step = (o: NoAnswer, reason: string, retry: boolean): NextStep => ({
  title: words(o.title, 90),
  reason,
  routes: [...(retry ? again(o.tool, o.args) : []), ...(o.routes ?? []), ...(o.search ? [webSearch(o.search)] : [])]
});

/** The source did not answer. Throws again when the person stopped. */
export const notAnswered = (o: NoAnswer, err: unknown, signal?: AbortSignal): ToolExecResult => {
  if (signal?.aborted) throw err;
  // A page or record that is not there is an answer.
  if (failureKind(err) === 'missing') return notFound(o);
  const nextStep = step(o, `${o.source} did not answer just now.`, true);
  return {
    content: `${o.source} did not answer (${failureReason(err)}). Say so in one line. Do not give its content from memory as if it had been looked up.`,
    failure: 'provider',
    notice: { level: 'warn', message: `${o.source} did not answer just now. Try again in a moment.` },
    ...(nextStep.routes.length ? { nextStep } : {})
  };
};

/** The source answered and has nothing for this. */
export const notFound = (o: NoAnswer, content?: string): ToolExecResult => {
  const nextStep = step(o, `${o.source} has nothing under that name.`, false);
  return { content: content ?? `${o.source} has nothing for this. Say so in one line.`, failure: 'empty', ...(nextStep.routes.length ? { nextStep } : {}) };
};
