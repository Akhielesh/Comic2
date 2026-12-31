// Client API for the recipe library (the native goose-recipe port). Thin wrappers
// over /api/recipes using the shared apiClient. The server is the source of truth and
// re-sanitizes everything; these helpers just type the round-trips.

import { get, post, del, postStream } from './apiClient';
import { answerOf, followTurn, type ChatStreamResponse, type TurnStreamHandlers } from './turnStream';
import { CHAT_STREAM_HEADER, CHAT_STREAM_V2, type ChatFinalReceipt } from '../shared/chatStream';
import type { RecipeCardArtifact, ChatArtifact, ChatClientContext, ChatCitation, ChatToolEvent, ChatToolImage, CapabilityNotice, ChatRequestMessage } from '../apiTypes';

/** A stored recipe as returned by the API (recipe fields + storage metadata). */
export interface StoredRecipe extends RecipeCardArtifact {
  slug?: string;
  isPublic?: boolean;
  updatedAt?: string;
}

export interface RecipeLibrary {
  builtins: StoredRecipe[];
  custom: StoredRecipe[];
  /** The person's own recipes could not be read: `custom` is empty, not their library. */
  customFailed?: boolean;
}

export const listRecipes = (): Promise<RecipeLibrary> => get<RecipeLibrary>('/api/recipes');

export const getRecipe = (slug: string): Promise<{ recipe: StoredRecipe }> =>
  get<{ recipe: StoredRecipe }>(`/api/recipes/${encodeURIComponent(slug)}`);

export const saveRecipe = (recipe: RecipeCardArtifact, isPublic = false): Promise<{ recipe: StoredRecipe }> =>
  post<{ recipe: RecipeCardArtifact; isPublic: boolean }, { recipe: StoredRecipe }>('/api/recipes', { recipe, isPublic });

export const deleteRecipe = (slug: string): Promise<{ deleted: boolean }> =>
  del<{ deleted: boolean }>(`/api/recipes/${encodeURIComponent(slug)}`);

export interface ValidateResult {
  valid: boolean;
  recipe?: RecipeCardArtifact;
  missing?: string[];
  errors?: string[];
}

export const validateRecipe = (recipe: RecipeCardArtifact, values?: Record<string, unknown>): Promise<ValidateResult> =>
  post<{ recipe: RecipeCardArtifact; values?: Record<string, unknown> }, ValidateResult>('/api/recipes/validate', { recipe, values });

export interface RunRecipeRequest {
  recipeId?: string;
  recipe?: RecipeCardArtifact;
  values?: Record<string, unknown>;
  /** A placeholder message is required by the chat pipeline; defaults are added below. */
  messages?: ChatRequestMessage[];
  model?: string;
  source?: string;
  systemPrompt?: string;
  /** The memory in `systemPrompt` was distilled from connected-account content (ChatRequest.memoryConnected). */
  memoryConnected?: boolean;
  clientContext?: ChatClientContext;
  /** This run's own random id: its answer is kept for a while, so a dropped connection picks it up (ChatRequest.runId). */
  runId?: string;
}

/**
 * Run a recipe and return the raw SSE Response to stream (shared/chatStream.ts, version 2, plus `trace`).
 * Adds a placeholder user message so prepareChat accepts it.
 */
export const runRecipeStream = (req: RunRecipeRequest, signal?: AbortSignal): Promise<Response> => {
  const body: RunRecipeRequest = {
    ...req,
    // A run's cards are drawn like a chat's, and a board card saves itself (components/chat/artifacts/LiveBoardCard).
    clientContext: { ...req.clientContext, savesBoards: true },
    messages: req.messages && req.messages.length ? req.messages : [{ role: 'user', content: `Run recipe ${req.recipeId || req.recipe?.title || ''}`.trim() }]
  };
  return postStream<RunRecipeRequest>('/api/recipes/run', body, { signal, headers: { [CHAT_STREAM_HEADER]: CHAT_STREAM_V2 } });
};

export interface DistillResult {
  score?: number;
  justification?: string;
  learnings: string[];
  proposedRecipe?: RecipeCardArtifact;
}

export interface RecipeRunOutcome extends ChatFinalReceipt {
  text: string;
  model?: string;
  citations?: ChatCitation[];
  toolEvents?: ChatToolEvent[];
  images?: ChatToolImage[];
  notices?: CapabilityNotice[];
  artifacts?: ChatArtifact[];
  structured?: unknown;
  activities?: string[];
  /** Connected-account content entered this run's reply (the server marked it; echo it on the turn). */
  connectorData?: boolean;
}

/** What a run came to, in the recipe's own shape: `words` stand in for a final that carries none. */
export const recipeOutcomeOf = (final: ChatStreamResponse & { structured?: unknown; activities?: string[] }, words = ''): RecipeRunOutcome => ({
  text: typeof final.text === 'string' && final.text ? final.text : words,
  model: final.model,
  citations: final.citations,
  toolEvents: final.toolEvents,
  images: final.images,
  notices: final.notices,
  artifacts: final.artifacts,
  structured: final.structured,
  activities: final.activities,
  ...(final.finishReason ? { finishReason: final.finishReason } : {}),
  ...(final.partial ? { partial: final.partial } : {}),
  ...(final.connectorData === true ? { connectorData: true } : {})
});

/**
 * Run a recipe and follow it to its end (services/turnStream.ts): `onDelta` streams text as it arrives; `onTrace`
 * receives live swarm progress. A run that ends without an answer throws, with its cause as data
 * (services/chatErrors.ts classifyChatFailure, interruptedNoticeOf): it never ends in an empty result.
 */
export const runRecipe = async (
  req: RunRecipeRequest,
  handlers: TurnStreamHandlers = {},
  signal?: AbortSignal
): Promise<RecipeRunOutcome> => {
  let words = '';
  const turn = await followTurn(
    () => runRecipeStream(req, signal),
    {
      ...handlers,
      signal,
      onDelta: (chunk) => { words += chunk; handlers.onDelta?.(chunk); },
      onReset: () => { words = ''; handlers.onReset?.(); },
      onResumed: () => { words = ''; handlers.onResumed?.(); }
    },
    { runId: req.runId, failedWords: 'The recipe failed.' }
  );
  // The server never had it: what went wrong on the way says more than "connection lost".
  if (!turn.accepted && !turn.final && !turn.error && turn.cause) throw turn.cause;
  return recipeOutcomeOf(answerOf(turn), words);
};

/** Reflect on a completed run → score + learnings + a proposed reusable recipe. */
export const distillRun = (goal: string, transcript: string, model?: string): Promise<DistillResult> =>
  post<{ goal: string; transcript: string; messages: { role: 'user'; content: string }[]; model?: string }, DistillResult>(
    '/api/recipes/distill',
    { goal, transcript, messages: [{ role: 'user', content: goal }], model }
  );
