// OpenRouter provider — the single upstream for text + image generation.
//
// Text:  POST /chat/completions (OpenAI-compatible).
// Image: POST /chat/completions with `modalities: ["image","text"]`; generated
//        images come back in choices[0].message.images[] as data URLs.
// Models: GET /models (public catalog; auth optional).
//
// NOTE: This module is written against OpenRouter's documented API but cannot be
// runtime-verified inside the build sandbox (no outbound network to openrouter.ai).
// Validate end-to-end with a real OPENROUTER_API_KEY in a networked environment.

import {
  OPENROUTER_BASE_URL,
  OPENROUTER_APP_URL,
  OPENROUTER_APP_TITLE,
  OPENROUTER_REQUEST_TIMEOUT_MS,
  REASONING_EFFORT
} from '../../config.js';
import { withRetry } from '../utils.js';
import { TurnStoppedError, followAbort, throwIfStopped } from '../abort.js';
import { reasoningBudget } from '../reasoning.js';
import { modelTimeoutError, makeProviderError, partialResultOf, retryAfterSeconds, withPartialResult } from './errors.js';
import { watchStream } from './streamWatch.js';
import { markSharedKeyCapped } from '../providerCircuit.js';
import { coerceJson, coerceJsonOrNull } from '../jsonCoerce.js';
import { classifyModel, hasFreeSuffix } from '../../../../shared/pricing.js';
import { connectorPrivacyActive, noteConnectorEgress } from '../privacy/scope.js';
import { isFreeModelId, messagesCarryConnectorData } from '../privacy/connectorData.js';
import {
  connectedDataCapacityError,
  dataPolicyUnavailableError,
  isCapacityFailure,
  isDataPolicyUnavailable,
  routeForConnectorData,
  withDataCollectionDenied,
  zeroPricedModelLookup,
  type FreeModelPredicate
} from '../privacy/openrouterPolicy.js';
import { logger } from '../../lib/logger.js';
import { redactSecrets } from '../../lib/redact.js';
import { PROVIDER_REGISTRY } from '../../../../shared/providers.js';
import { copyWords } from '../../../../shared/citations.js';
import type { ChatCitation } from '../../../../apiTypes.js';
import { createToolCallStream, withCallIds } from './toolCallStream.js';
import type {
  AIProvider,
  CatalogModel,
  GenerateImageRequest,
  GenerateImageResult,
  GenerateTextRequest,
  GenerateTextResult,
  MessagePart,
  ProviderContext,
  ProviderUsage
} from './types.js';

const JSON_REPAIR_INSTRUCTION =
  'Your previous reply was not valid JSON. Reply again with ONLY valid, minified JSON that matches the requested structure — no prose, no explanation, no markdown code fences.';

// Reasoning/thinking model families (id-based), kept in sync with the client capability index.
const REASONING_MODEL_RE = /(?:^|[/:_-])(?:o1|o3|o4-mini|r1|qwq|deepseek-r1?|magistral|phi-4-reasoning|grok-3-mini)(?:[:_-]|$)|reasoning|thinking/i;

// The bounded thinking budget lives in ai/reasoning.ts (shared with the Anthropic adapter and
// comic/llm.ts); it is re-exported here for the callers that import it from this module.
export { reasoningBudget };

const buildHeaders = (ctx?: ProviderContext): Record<string, string> => {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'HTTP-Referer': OPENROUTER_APP_URL,
    'X-Title': OPENROUTER_APP_TITLE
  };
  if (ctx?.apiKey) headers['Authorization'] = `Bearer ${ctx.apiKey}`;
  return headers;
};

/**
 * Calls made with a person's own key (ctx.byok) go only to OpenRouter's registry address; an
 * OPENROUTER_BASE_URL override applies to platform and key-free calls only.
 */
const OWN_KEY_BASE_URL = PROVIDER_REGISTRY.openrouter.baseUrl;
const baseFor = (ctx?: ProviderContext): string => (ctx?.byok ? OWN_KEY_BASE_URL : OPENROUTER_BASE_URL);

/**
 * An OpenRouter failure as a tagged error (a user-safe sentence, a code and the vendor's status).
 * A capacity error on the PLATFORM key also opens the shared-key circuit breaker, so the next chat
 * turn is planned on free models instead of hammering the capped key. A person's own capped key must
 * never downgrade everyone else.
 */
const openRouterError = (status: number, log: string, ctx?: ProviderContext, retryAfter?: string | null) => {
  const err = makeProviderError(status, log, { byok: Boolean(ctx?.byok), retryAfterSec: retryAfterSeconds(retryAfter) });
  if (err.publicCode === 'PROVIDER_CAPACITY' && ctx && !ctx.byok) markSharedKeyCapped();
  return err;
};

const openRouterFetch = async <T = any>(
  path: string,
  /**
   * `signal`: the chat turn's stop (ai/abort.ts). A stopped turn sends no request; one already sent
   * finishes (cancelling a buffered call saves nothing at the vendor and would lose its usage).
   */
  init: { method?: string; body?: string; signal?: AbortSignal },
  timeoutMs: number,
  ctx?: ProviderContext
): Promise<T> => {
  throwIfStopped(init.signal);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${baseFor(ctx)}${path}`, {
      method: init.method || 'GET',
      headers: buildHeaders(ctx),
      body: init.body,
      signal: controller.signal,
      // A redirect could carry the Authorization header somewhere else: refuse it.
      redirect: 'error'
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      // The original text stays as the log message (and keeps the message-based retriable detection
      // working); the raw provider JSON never reaches the user.
      throw openRouterError(
        res.status,
        `OpenRouter ${path} failed: ${res.status} ${res.statusText} ${redactSecrets(errBody).slice(0, 500)}`,
        ctx,
        res.headers?.get?.('retry-after')
      );
    }
    return (await res.json()) as T;
  } catch (err) {
    if (init.signal?.aborted) throw new TurnStoppedError();
    // Map our own timeout abort (a bare DOMException "This operation was aborted") to an
    // actionable message instead of leaking that opaque string all the way to the user.
    if (controller.signal.aborted) {
      throw modelTimeoutError(timeoutMs);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
};

const parseUsage = (data: any): ProviderUsage => {
  const usage = data?.usage || {};
  return {
    promptTokens: typeof usage.prompt_tokens === 'number' ? usage.prompt_tokens : undefined,
    completionTokens: typeof usage.completion_tokens === 'number' ? usage.completion_tokens : undefined,
    totalTokens: typeof usage.total_tokens === 'number' ? usage.total_tokens : undefined,
    costUsd: typeof usage.cost === 'number' ? usage.cost : undefined
  };
};

/** OpenRouter content can be a plain string or an array of parts. Flatten to text. */
const extractText = (content: unknown): string => {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part: any) => (part && typeof part.text === 'string' ? part.text : ''))
      .join('')
      .trim();
  }
  return '';
};

/** Extract tool calls the model requested (OpenAI `message.tool_calls`). */
const extractToolCalls = (data: any) => {
  const calls = data?.choices?.[0]?.message?.tool_calls;
  if (!Array.isArray(calls) || calls.length === 0) return undefined;
  const out = calls
    .map((c: any) => ({
      id: String(c?.id || ''),
      name: String(c?.function?.name || ''),
      arguments:
        typeof c?.function?.arguments === 'string'
          ? c.function.arguments
          : JSON.stringify(c?.function?.arguments || {})
    }))
    .filter((c: { name: string }) => Boolean(c.name));
  return out.length ? withCallIds(out) : undefined;
};

/** Extract the reasoning/thinking trace from a chat message, if the model exposed one. */
const extractReasoning = (data: any): string | undefined => {
  const message = data?.choices?.[0]?.message;
  const reasoning = message?.reasoning;
  if (typeof reasoning === 'string' && reasoning.trim()) return reasoning.trim();
  // Some models return structured reasoning_details[] with `text` fields.
  const details = message?.reasoning_details;
  if (Array.isArray(details)) {
    const joined = details
      .map((d: any) => (d && typeof d.text === 'string' ? d.text : ''))
      .filter(Boolean)
      .join('\n')
      .trim();
    if (joined) return joined;
  }
  return undefined;
};

/** Pull web-search citations (OpenRouter `web` plugin annotations) from a chat message. */
const extractCitations = (data: any): ChatCitation[] | undefined => {
  const annotations = data?.choices?.[0]?.message?.annotations;
  if (!Array.isArray(annotations)) return undefined;
  const out: ChatCitation[] = [];
  const seen = new Set<string>();
  const readAt = new Date().toISOString();
  for (const ann of annotations) {
    const cite = ann?.url_citation || (ann?.type === 'url_citation' ? ann : undefined);
    const url = cite?.url;
    if (typeof url === 'string' && url && !seen.has(url)) {
      seen.add(url);
      // `content` is the search's own excerpt of the page.
      const snippet = typeof cite?.content === 'string' ? copyWords(cite.content) : '';
      out.push({ url, title: typeof cite?.title === 'string' ? cite.title : undefined, ...(snippet ? { snippet, readAt } : {}) });
    }
  }
  return out.length ? out : undefined;
};

/** Pull generated image data URLs from an OpenRouter chat response. */
const extractImages = (data: any): string[] => {
  const message = data?.choices?.[0]?.message;
  const urls: string[] = [];
  // Preferred: message.images[] = [{ type:'image_url', image_url:{ url } }]
  const images = message?.images;
  if (Array.isArray(images)) {
    for (const img of images) {
      const url = img?.image_url?.url || img?.url;
      if (typeof url === 'string' && url) urls.push(url);
    }
  }
  // Fallback: image parts embedded in message.content[]
  if (urls.length === 0 && Array.isArray(message?.content)) {
    for (const part of message.content) {
      const url = part?.image_url?.url;
      if (typeof url === 'string' && url) urls.push(url);
    }
  }
  return urls;
};

const num = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const normalizeCatalogModel = (raw: any): CatalogModel => {
  const id: string = String(raw?.id || '');
  const pricing = raw?.pricing || {};
  const promptPerToken = num(pricing.prompt);
  const completionPerToken = num(pricing.completion);
  const imagePerImage = num(pricing.image);
  const requestFlat = num(pricing.request);
  const inputModalities: string[] = Array.isArray(raw?.architecture?.input_modalities)
    ? raw.architecture.input_modalities
    : [];
  const outputModalities: string[] = Array.isArray(raw?.architecture?.output_modalities)
    ? raw.architecture.output_modalities
    : [];
  const supportedParameters: string[] = Array.isArray(raw?.supported_parameters)
    ? raw.supported_parameters
    : [];
  const supportsImageOutput = outputModalities.includes('image');
  // Did the upstream actually report pricing? `num()` coerces missing fields to 0,
  // which would otherwise read as "all axes free" → a false "Free" label. We only
  // trust an all-zero classification when at least one pricing field was present.
  const reportedPrices = ['prompt', 'completion', 'image', 'request']
    .map((k) => pricing[k]).filter((v) => v !== undefined && v !== null && v !== '');
  const pricingReported = reportedPrices.length > 0 && reportedPrices.every((v) => Number.isFinite(Number(v)) && Number(v) >= 0);
  // `isFree` is the strict classification from shared/pricing: a model whose id
  // ends `:free` OR whose four pricing axes are all zero. Token-billed image
  // models (imagePerImage=0 but completionPerToken>0) are NOT free — those bill
  // the caller's key per call. costClass exposes the full 4-way truth to the UI.
  let cls = classifyModel({
    modelId: id,
    pricing: { promptPerToken, completionPerToken, imagePerImage, requestFlat },
    supportsImageOutput
  });
  // Conservative guard: never advertise a model as free purely because its pricing
  // is unknown. Without reported pricing (and absent a `:free` id) treat it as paid,
  // so users are never billed under a wrong "Free" label.
  if (cls === 'free_verified' && !pricingReported && !hasFreeSuffix(id)) {
    cls = 'paid';
  }
  const isFree = cls === 'free_verified';

  return {
    id,
    name: String(raw?.name || id),
    source: 'openrouter',
    pricingKnown: pricingReported || hasFreeSuffix(id),
    pricingOrigin: pricingReported || hasFreeSuffix(id) ? 'provider' : 'unknown',
    description: typeof raw?.description === 'string' ? raw.description : undefined,
    contextLength: typeof raw?.context_length === 'number' ? raw.context_length : undefined,
    createdAt: typeof raw?.created === 'number' ? raw.created : undefined,
    inputModalities,
    outputModalities,
    supportedParameters,
    pricing: { promptPerToken, completionPerToken, imagePerImage, requestFlat },
    isFree,
    costClass: cls,
    supportsImageOutput,
    supportsImageInput: inputModalities.includes('image'),
    supportsJsonOutput:
      supportedParameters.includes('response_format') || supportedParameters.includes('structured_outputs')
  };
};

/**
 * A text request may say explicitly that it carries connected-account content
 * (`GenerateTextRequest.dataCollection`); otherwise the connected-account privacy scope of the turn
 * decides (ai/privacy/scope.ts). Either way the body gets `provider.data_collection: 'deny'` and no
 * free model takes it (ai/privacy/openrouterPolicy.ts, which quotes OpenRouter's documented semantics).
 * The alias is kept for callers that imported it; the field now lives on GenerateTextRequest.
 */
export type ConnectorPrivacyTextRequest = GenerateTextRequest;

const deniesDataCollection = (req: GenerateTextRequest): boolean => req.dataCollection === 'deny' || connectorPrivacyActive();

/** A catalog lookup never holds a connector request longer than this; the `:free` rule still applies. */
const CATALOG_FREE_LOOKUP_TIMEOUT_MS = 1_500;

/**
 * "Free" for a request that carries connector content: a `:free` id, or a model the live catalog
 * prices at $0 (`costClass: 'free_verified'`, the pickers' own rule, ai/autoRouter.ts) through the
 * lookup the chat routes register (privacy/openrouterPolicy.ts registerZeroPricedModelLookup). Read
 * only for such requests: plain requests never touch the catalog. When the catalog cannot be read in
 * time, the `:free` rule alone applies and the request still denies data collection.
 */
const freeModelPredicate = async (req: GenerateTextRequest): Promise<FreeModelPredicate> => {
  const lookup = zeroPricedModelLookup();
  if (!lookup) return isFreeModelId;
  const ids = [req.model, req.fallbackModel, ...(req.models || [])].filter((m): m is string => typeof m === 'string' && !!m.trim());
  try {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const zeroPriced = await Promise.race([
      lookup(ids),
      new Promise<ReadonlySet<string>>((resolve) => {
        timer = setTimeout(() => resolve(new Set()), CATALOG_FREE_LOOKUP_TIMEOUT_MS);
      })
    ]).finally(() => clearTimeout(timer));
    return (model) => isFreeModelId(model) || zeroPriced.has(String(model || '').trim().toLowerCase());
  } catch {
    return isFreeModelId;
  }
};

/** Connector content: drop free models (or refuse a free-only request) before anything is sent. */
const routeForPrivacy = async (req: GenerateTextRequest): Promise<GenerateTextRequest> => {
  if (!deniesDataCollection(req)) return req;
  const route = routeForConnectorData(req, await freeModelPredicate(req));
  if ('error' in route) throw route.error;
  if (route.swappedFrom) {
    logger.info('connector_privacy_free_model_skipped', { from: route.swappedFrom, to: route.req.model });
  }
  return route.req;
};

/**
 * A connector request that failed is reported honestly: no private endpoint could serve it, or the
 * shared service is at capacity (without the generic "switch to a free model" advice, which this
 * conversation cannot follow). Never a free retry.
 */
const privacyFailure = (req: GenerateTextRequest, err: unknown): unknown => {
  if (!deniesDataCollection(req)) return err;
  if (isDataPolicyUnavailable(err)) return dataPolicyUnavailableError(err);
  if (isCapacityFailure(err)) return connectedDataCapacityError(err);
  return err;
};

const buildBaseBody = (req: GenerateTextRequest): Record<string, unknown> => {
  const baseBody: Record<string, unknown> = {
    model: req.model,
    usage: { include: true }
  };
  // Server-side fallback chain: OpenRouter routes to the first available model in this
  // ordered list, skipping any that 404 (retired) or 429 (rate-limited) — which is what
  // makes the chat resilient to free models being dead/throttled. Capped at 3 by the API.
  if (req.models && req.models.length > 1) {
    baseBody.models = Array.from(new Set(req.models)).slice(0, 3);
  }
  if (typeof req.temperature === 'number') baseBody.temperature = req.temperature;
  if (typeof req.maxTokens === 'number') baseBody.max_tokens = req.maxTokens;
  if (req.jsonSchema) {
    baseBody.response_format = {
      type: 'json_schema',
      json_schema: {
        name: req.jsonSchema.name,
        strict: req.jsonSchema.strict ?? true,
        schema: req.jsonSchema.schema
      }
    };
  } else if (req.jsonMode) {
    baseBody.response_format = { type: 'json_object' };
  }

  // Engage step-by-step reasoning on reasoning-capable models, but BOUND the thinking
  // budget so chat stays responsive (see reasoningBudget's module-level comment).
  if (req.reasoningEffort) {
    baseBody.reasoning = { max_tokens: reasoningBudget(req.reasoningEffort) };
  } else if (REASONING_EFFORT !== 'off' && REASONING_MODEL_RE.test(req.model)) {
    baseBody.reasoning = { max_tokens: reasoningBudget(REASONING_EFFORT as 'low' | 'medium' | 'high') };
  }

  // Live web search: OpenRouter's `web` plugin grounds the answer in current results.
  if (req.webSearch) {
    baseBody.plugins = [{ id: 'web', max_results: 5 }];
  }

  // Agentic tools: let the model call our registered functions (DuckDuckGo, etc.).
  if (req.tools && req.tools.length) {
    baseBody.tools = req.tools;
    baseBody.tool_choice = 'auto';
  }

  // Connected-account content (Google Limited Use): only providers that do not collect user data.
  // Every call of such a turn builds its body here — the first call, tool rounds, retries, the
  // fallback model, the JSON repair round and streaming. Other turns are byte-identical.
  if (!deniesDataCollection(req)) return baseBody;
  // Tell the turn's egress probe when this body really carries connector content (the connector
  // context block, a connector tool's call or output): the route marks the reply only then.
  if (messagesCarryConnectorData(req.messages)) noteConnectorEgress();
  return withDataCollectionDenied(baseBody);
};

const generateTextOnce = async (
  req: GenerateTextRequest,
  ctx: ProviderContext
): Promise<GenerateTextResult> => {
  const wantsJson = Boolean(req.jsonSchema || req.jsonMode);
  const timeoutMs = req.timeoutMs ?? OPENROUTER_REQUEST_TIMEOUT_MS;

  const baseBody = buildBaseBody(req);

  const run = async (messages: GenerateTextRequest['messages']) => {
    const data = await openRouterFetch<any>(
      '/chat/completions',
      { method: 'POST', body: JSON.stringify({ ...baseBody, messages }), signal: req.signal },
      timeoutMs,
      ctx
    );
    return { data, text: extractText(data?.choices?.[0]?.message?.content) };
  };

  let { data, text } = await withRetry(() => run(req.messages), req.retries ?? 3, 1500, 'OpenRouter text');

  let json: unknown | undefined;
  if (wantsJson) {
    json = coerceJsonOrNull(text);
    if (json === null) {
      // One corrective round-trip before giving up.
      const repaired = await run([
        ...req.messages,
        { role: 'assistant', content: text },
        { role: 'user', content: JSON_REPAIR_INSTRUCTION }
      ]);
      data = repaired.data;
      text = repaired.text;
      json = coerceJson(text); // throws if still invalid
    }
  }

  return {
    text,
    json,
    model: String(data?.model || req.model),
    usage: parseUsage(data),
    reasoning: extractReasoning(data),
    citations: extractCitations(data),
    toolCalls: extractToolCalls(data),
    ...(data?.choices?.[0]?.finish_reason === 'length' ? { finishReason: 'length' as const } : {}),
    raw: data
  };
};

/**
 * Generate text, retrying on a reliable fallback model when the chosen model is
 * unavailable (404 "No endpoints") or rate-limited (429) — common for free models.
 */
const generateText = async (
  original: GenerateTextRequest,
  ctx: ProviderContext
): Promise<GenerateTextResult> => {
  const req = await routeForPrivacy(original);
  try {
    return await generateTextOnce(req, ctx);
  } catch (err) {
    const msg = String((err as Error)?.message || '');
    const retriable = /\b404\b|\b429\b|no endpoints|rate.?limit/i.test(msg);
    // Under free-only mode we deliberately do NOT retry on a paid fallbackModel —
    // that would defeat the whole point. Surface the error so the route can return
    // a Block + explain response instead of charging the caller's key.
    if (!req.freeOnly && !req.callerSwitches && req.fallbackModel && req.fallbackModel !== req.model && retriable) {
      try {
        return await generateTextOnce({ ...req, model: req.fallbackModel, fallbackModel: undefined }, ctx);
      } catch (fallbackErr) {
        throw privacyFailure(req, fallbackErr);
      }
    }
    throw privacyFailure(req, err);
  }
};

/** Parse the SSE event stream from a streaming /chat/completions call. */
const streamOnce = async (
  req: GenerateTextRequest,
  ctx: ProviderContext,
  onDelta: (delta: { content?: string; reasoning?: string }) => void
): Promise<GenerateTextResult> => {
  // The stream timeout is an IDLE window, not a wall-clock deadline: it resets on every
  // token, so a long answer / code-generation / tool-grounded turn streams to completion
  // instead of being killed at 60s (which surfaced as the dreaded "This operation was
  // aborted" and wiped the half-streamed reply). A separate hard cap guards a stuck upstream.
  const idleMs = req.timeoutMs ?? OPENROUTER_REQUEST_TIMEOUT_MS;
  const controller = new AbortController();

  // Accumulators live outside the try so a mid-stream abort can still return the partial
  // answer that already streamed to the user (rather than throwing it all away).
  let text = '';
  let reasoning = '';
  let model = req.model;
  let usage: ProviderUsage = {};
  let citations: ChatCitation[] | undefined;
  let raw: any = null;
  // OpenRouter's documented mid-stream failure arrives as HTTP 200 carrying a single event
  // with a top-level `error` (and finish_reason:'error'), after which the stream terminates.
  // Capture it so the turn fails instead of silently returning a truncated reply.
  let streamError: { code?: unknown; message?: string } | null = null;
  const toolAcc = createToolCallStream();
  let finishReason: GenerateTextResult['finishReason'];
  let filtered = false;

  const buildResult = (): GenerateTextResult => {
    const toolCalls = toolAcc.calls();
    return {
      text,
      model: String(model || req.model),
      usage,
      reasoning: reasoning || undefined,
      citations,
      toolCalls,
      ...(finishReason ? { finishReason } : {}),
      raw
    };
  };

  // A stopped turn opens no stream. Once it is open, the stop cancels it (the vendor stops
  // generating): what already streamed is returned below so the engine meters it; with nothing
  // yet, TurnStoppedError marked cut in flight (the vendor had the prompt; ai/abort.ts).
  throwIfStopped(req.signal);
  const unlink = followAbort(req.signal, controller);
  const watch = watchStream(controller, { idleMs, firstTokenMs: req.firstTokenMs });
  try {
    const res = await fetch(`${baseFor(ctx)}/chat/completions`, {
      method: 'POST',
      headers: buildHeaders(ctx),
      body: JSON.stringify({ ...buildBaseBody(req), messages: req.messages, stream: true, stream_options: { include_usage: true } }),
      signal: controller.signal,
      redirect: 'error'
    });
    if (!res.ok || !res.body) {
      const errBody = await res.text().catch(() => '');
      throw openRouterError(
        res.status,
        `OpenRouter stream failed: ${res.status} ${res.statusText} ${redactSecrets(errBody).slice(0, 300)}`,
        ctx,
        res.headers?.get?.('retry-after')
      );
    }

    const reader = (res.body as ReadableStream<Uint8Array>).getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    const handle = (payload: string) => {
      if (!payload || payload === '[DONE]') return;
      let chunk: any;
      try { chunk = JSON.parse(payload); } catch { return; }
      raw = chunk;
      if (chunk.model) model = chunk.model;
      if (chunk.usage) usage = parseUsage(chunk);
      const choice = chunk.choices?.[0];
      if (chunk.error || choice?.finish_reason === 'error') {
        streamError = chunk.error || { message: 'stream error' };
      }
      if (choice?.finish_reason === 'length') finishReason = 'length';
      else if (choice?.finish_reason === 'content_filter') filtered = true;
      else if (choice?.finish_reason) finishReason ??= 'stop';
      const delta = choice?.delta;
      if (delta?.content || delta?.reasoning || delta?.tool_calls?.length) watch.token();
      if (delta?.content) { text += delta.content; onDelta({ content: delta.content }); }
      if (typeof delta?.reasoning === 'string' && delta.reasoning) { reasoning += delta.reasoning; onDelta({ reasoning: delta.reasoning }); }
      if (Array.isArray(delta?.tool_calls)) {
        for (const tc of delta.tool_calls) toolAcc.piece(tc);
      }
      const ann = delta?.annotations || choice?.message?.annotations;
      if (Array.isArray(ann)) {
        const cites = extractCitations({ choices: [{ message: { annotations: ann } }] });
        if (cites) citations = cites;
      }
    };

    // eslint-disable-next-line no-constant-condition
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!watch.bytes()) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        const t = line.trim();
        if (t.startsWith('data:')) handle(t.slice(5).trim());
      }
    }
    const tail = buffer.trim();
    if (tail.startsWith('data:')) handle(tail.slice(5).trim());

    // A documented mid-stream error terminates the stream with a 200 — do NOT return the
    // partial text as a success. Keep the "failed: NNN" shape llm.ts statusOf parses, and
    // mark it `streamed` so generateTextStream does not re-run on the fallback model and
    // duplicate the deltas already sent to the user.
    if (streamError) {
      const { code, message } = streamError as { code?: unknown; message?: string };
      const err = openRouterError(
        Number(code) || 502,
        `OpenRouter stream failed: ${Number(code) || 502} ${redactSecrets(String(message || 'stream error')).slice(0, 300)}`,
        ctx
      ) as Error & { streamed?: boolean };
      err.streamed = Boolean(text || toolAcc.size);
      finishReason = 'cut';
      throw withPartialResult(err, buildResult());
    }
    // The model's own safety stop: a refusal, not an empty answer, and words before it are not a whole one.
    if (filtered && !toolAcc.size) {
      throw withPartialResult(openRouterError(400, 'OpenRouter stream failed: 400 content_filter', ctx), buildResult());
    }
    if (watch.expired()) throw watch.error();

    return buildResult();
  } catch (err) {
    if (req.signal?.aborted) {
      // Streamed thinking counts too: the vendor billed it, so the engine meters it like answer text.
      if (text.trim() || reasoning.trim() || toolAcc.size > 0) return buildResult();
      throw new TurnStoppedError({ cutInFlight: true });
    }
    // On our own timeout, keep whatever already streamed (partial answer / partial tool
    // call) rather than failing the whole turn — that's how a pro chat behaves when a
    // stream is interrupted. Only surface an error when nothing at all came through.
    if (watch.expired() || controller.signal.aborted) {
      finishReason = 'cut';
      if (text.trim() || toolAcc.size > 0) return buildResult();
      // Thinking alone was billed too: its size goes along for the meter.
      throw withPartialResult(watch.error(), buildResult());
    }
    // The connection broke part-way: the words that arrived go along, so they are metered and shown.
    if (text.trim() || reasoning.trim() || toolAcc.size > 0) {
      if (partialResultOf(err)) throw err;
      finishReason = 'cut';
      const broken = err instanceof Error ? err : new Error(String(err));
      (broken as Error & { streamed?: boolean }).streamed = Boolean(text || toolAcc.size);
      throw withPartialResult(broken, buildResult());
    }
    throw err;
  } finally {
    watch.clear();
    unlink();
  }
};

const generateTextStream = async (
  original: GenerateTextRequest,
  ctx: ProviderContext,
  onDelta: (delta: { content?: string; reasoning?: string }) => void
): Promise<GenerateTextResult> => {
  const req = await routeForPrivacy(original);
  try {
    return await streamOnce(req, ctx, onDelta);
  } catch (err) {
    const msg = String((err as Error)?.message || '');
    const retriable = /\b404\b|\b429\b|no endpoints|rate.?limit/i.test(msg);
    // Never retry on the fallback model once deltas have already streamed to the user — a
    // mid-stream failure (err.streamed) would replay the whole answer and duplicate output.
    const streamed = Boolean((err as { streamed?: boolean })?.streamed);
    if (!req.freeOnly && !req.callerSwitches && req.fallbackModel && req.fallbackModel !== req.model && retriable && !streamed) {
      try {
        return await streamOnce({ ...req, model: req.fallbackModel, fallbackModel: undefined }, ctx, onDelta);
      } catch (fallbackErr) {
        throw privacyFailure(req, fallbackErr);
      }
    }
    throw privacyFailure(req, err);
  }
};

const generateImage = async (
  req: GenerateImageRequest,
  ctx: ProviderContext
): Promise<GenerateImageResult> => {
  const timeoutMs = req.timeoutMs ?? OPENROUTER_REQUEST_TIMEOUT_MS;
  const promptText = req.negativePrompt ? `${req.prompt}\n\n${req.negativePrompt}` : req.prompt;

  const content: MessagePart[] = [{ type: 'text', text: promptText }];
  for (const url of req.referenceImages || []) {
    if (url) content.push({ type: 'image_url', image_url: { url } });
  }

  const imageBody: Record<string, unknown> = {
    model: req.model,
    messages: [{ role: 'user', content }],
    modalities: ['image', 'text'],
    ...(req.aspectRatio || req.imageSize ? {
      image_config: {
        ...(req.aspectRatio ? { aspect_ratio: req.aspectRatio } : {}),
        ...(req.imageSize ? { image_size: req.imageSize } : {})
      }
    } : {}),
    ...(req.thinkingLevel ? { reasoning: { effort: req.thinkingLevel } } : {}),
    usage: { include: true }
  };
  // An image made inside a connected-account turn (its prompt may quote that content) follows the
  // same data policy as the turn's text calls. Chat's generate_image tool (ai/tools/imageGen.ts) comes here for a
  // person's own OpenRouter key; it calls the Gemini, Ideogram, Pixazo, OpenAI and
  // xAI image APIs directly, outside this policy (docs/DATA_CONNECTORS.md "Known gaps";
  // ai/privacy/providerPolicies.ts CONNECTOR_TURN_OTHER_EGRESS).
  const body = connectorPrivacyActive() ? withDataCollectionDenied(imageBody) : imageBody;

  const data = await withRetry(
    () =>
      openRouterFetch<any>('/chat/completions', { method: 'POST', body: JSON.stringify(body) }, timeoutMs, ctx),
    req.retries ?? 2,
    1500,
    'OpenRouter image'
  );

  const images = extractImages(data);
  if (images.length === 0) {
    throw new Error('OpenRouter returned no image. Confirm the model supports image output.');
  }

  return {
    imageDataUrl: images[0],
    images,
    model: String(data?.model || req.model),
    usage: parseUsage(data),
    raw: data
  };
};

/**
 * Live, authoritative key status from OpenRouter (GET /api/v1/key). Returns the real
 * usage/limit/is_free_tier — the source of truth for the verification + usage display.
 * Never throws: returns null on failure so the UI degrades gracefully.
 */
export const fetchOpenRouterKeyStatus = async (
  apiKey: string,
  timeoutMs = OPENROUTER_REQUEST_TIMEOUT_MS,
  /** Told the HTTP status when OpenRouter answered with an error, so a caller can tell a refused key from an outage. */
  onRefusal?: (status: number) => void
): Promise<Record<string, unknown> | null> => {
  if (!apiKey) return null;
  try {
    const data = await openRouterFetch<any>('/key', { method: 'GET' }, timeoutMs, { apiKey, byok: true });
    const record = data?.data ?? data;
    return record && typeof record === 'object' && !Array.isArray(record) && !('data' in record) && !('error' in record) ? record : null;
  } catch (err) {
    const status = (err as { vendorStatus?: unknown } | null)?.vendorStatus;
    if (typeof status === 'number') onRefusal?.(status);
    return null;
  }
};

/**
 * Live ACCOUNT credits from OpenRouter (GET /api/v1/credits) — distinct from the per-KEY limit
 * reported by /key. A key can carry its own spend cap (e.g. $15) that differs from the account's
 * remaining credits (e.g. $10), so we surface both. Never throws.
 */
export const fetchOpenRouterCredits = async (
  apiKey: string, timeoutMs = OPENROUTER_REQUEST_TIMEOUT_MS
): Promise<{ total: number; usage: number; remaining: number } | null> => {
  if (!apiKey) return null;
  try {
    const data = await openRouterFetch<any>('/credits', { method: 'GET' }, timeoutMs, { apiKey, byok: true });
    const d = (data && typeof data === 'object' && data.data) ? data.data : data;
    const total = d?.total_credits;
    const usage = d?.total_usage;
    if (typeof total !== 'number' || typeof usage !== 'number' || !Number.isFinite(total) || !Number.isFinite(usage) || total < 0 || usage < 0) return null;
    return { total, usage, remaining: total - usage };
  } catch {
    return null;
  }
};

const listModels = async (ctx?: ProviderContext): Promise<CatalogModel[]> => {
  const data = await openRouterFetch<any>('/models', { method: 'GET' }, OPENROUTER_REQUEST_TIMEOUT_MS, ctx);
  const rows: any[] = Array.isArray(data?.data) ? data.data : [];
  return rows.map(normalizeCatalogModel).filter((model) => Boolean(model.id));
};

export const openRouterProvider: AIProvider = {
  id: 'openrouter',
  generateText,
  generateTextStream,
  generateImage,
  listModels
};
