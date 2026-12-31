// One chat turn and the room its model has: the size of the model, a long chat folded to it before anything is held or
// sent (contextFold.ts), and the measure the page's context view reads afterwards (contextProbe.ts).

import type { CapabilityNotice } from '../../../apiTypes.js';
import type { AIProviderId, ChatMessage } from './providers/types.js';
import { hasFreeSuffix } from '../../../shared/pricing.js';
import { staticModelsFor } from './providers/staticModels.js';
import { getCatalog } from '../services/modelCatalog.js';
import { conversationRoom, fitNotice, foldNotice, foldToFit, longMessageNotice, toolsThatFit } from './contextFold.js';
import { createContextProbe, type ContextProbe } from './contextProbe.js';
import { answerReserve } from '../../../shared/context/budget.js';

type Sized = { id: string; contextLength?: number };

/** A model's window by id. A routing variant (`maker/model:nitro`) has the window of its base; a `:free` one only its own. */
export const windowIn = (models: readonly Sized[], model: string): number | undefined => {
  const id = model.trim().toLowerCase();
  const find = (wanted: string) => models.find((m) => m.id.toLowerCase() === wanted);
  const colon = id.indexOf(':');
  const size = (find(id) ?? (colon > 0 && !hasFreeSuffix(id) ? find(id.slice(0, colon)) : undefined))?.contextLength;
  return typeof size === 'number' && Number.isFinite(size) && size > 0 ? size : undefined;
};

/** Nobody waits for the catalog on a cold start: without it a chat is fitted once a provider has said it is too long. */
const CATALOG_WAIT_MS = 1_500;

/** The windows of a provider's models, as its catalog has them. Answers undefined for what it does not know. */
export const windowsOf = async (provider: AIProviderId): Promise<(model: string) => number | undefined> => {
  let models: readonly Sized[] = [];
  if (provider === 'openrouter') {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), CATALOG_WAIT_MS);
      timer.unref?.();
    });
    models = (await Promise.race([getCatalog().catch(() => null), late]))?.models ?? [];
    clearTimeout(timer);
  } else models = staticModelsFor(provider);
  return (model) => windowIn(models, model);
};

export interface TurnContext {
  probe: ContextProbe;
  sizeOf: (model: string) => number | undefined;
  /** The longest answer to ask for, when the usual one would take more than a small model can spare. */
  maxTokens?: number;
}

export interface TurnContextResult {
  context: TurnContext;
  /** The conversation as this model gets it. */
  messages: ChatMessage[];
  /** How many of the tools on offer fit the model. */
  tools: number;
  notices: CapabilityNotice[];
}

export const contextForTurn = async (turn: {
  provider: AIProviderId;
  model: string;
  /**
   * The turn's other models, when nobody picked this one: a long chat then goes whole to the roomiest of them (the
   * engine moves there when the hold covers it). A model the person picked reads what fits it, and they are told.
   */
  others?: readonly string[];
  messages: readonly ChatMessage[];
  tools: readonly { name: string; description?: string; parameters?: unknown }[];
  /** Characters that go along whatever the conversation: instructions, workspace context, attached files. */
  fixedChars: number;
  answerTokens: number;
  webSearch: boolean;
  /** Older messages the request itself had to fold (foldTurn). */
  folded: number;
  /** The question was longer than one message may be. */
  cutQuestion: boolean;
}): Promise<TurnContextResult> => {
  const sizeOf = await windowsOf(turn.provider);
  const planned = sizeOf(turn.model);
  const window = planned && Math.max(planned, ...(turn.others ?? []).map((id) => sizeOf(id) ?? 0));
  let messages = [...turn.messages];
  let tools = turn.tools.length;
  let folded = turn.folded;
  let answerTokens = turn.answerTokens;
  const notices: CapabilityNotice[] = [];
  if (window) {
    answerTokens = answerReserve(window, turn.answerTokens);
    const toolChars = turn.tools.map((t) => JSON.stringify({ name: t.name, description: t.description, parameters: t.parameters }).length);
    tools = toolsThatFit(toolChars, window, turn.fixedChars);
    const beside = turn.fixedChars + toolChars.slice(0, tools).reduce((n, chars) => n + chars, 0);
    const fit = foldToFit(messages, conversationRoom(window, answerTokens, beside));
    messages = fit.messages;
    folded += fit.folded;
    if (fit.folded) notices.push(fitNotice());
  }
  if (!notices.length) {
    const said = foldNotice(turn.folded);
    if (said) notices.push(said);
  }
  if (turn.cutQuestion) notices.push(longMessageNotice());
  const maxTokens = answerTokens < turn.answerTokens ? answerTokens : undefined;
  return { context: { sizeOf, ...(maxTokens ? { maxTokens } : {}), probe: createContextProbe({ sizeOf, answerTokens, folded, webSearch: turn.webSearch }) }, messages, tools, notices };
};
