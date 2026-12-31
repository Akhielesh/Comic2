// Anthropic (Claude) provider — native Messages API.
//
// Anthropic does not speak the OpenAI `/chat/completions` shape, so this adapter maps
// our provider-agnostic ChatMessage[] (OpenAI-style: system/user/assistant/tool +
// tool_calls) to/from Anthropic's `/v1/messages` format (top-level `system`, content
// blocks, `tool_use` / `tool_result`). Streaming uses Anthropic's SSE event protocol.
//
// NOTE: written against Anthropic's documented API; not runtime-verified in the build
// sandbox. Validate with a real `sk-ant-` key.
//
// Calls made with a person's own key (ctx.byok) go only to the registry address
// (https://api.anthropic.com/v1, shared/providers.ts), never to an ANTHROPIC_BASE_URL override,
// and never follow a redirect. Failures carry status, vendor code and a redacted detail only
// (errors.ts vendorHttpError).
//
// The request shape follows the model's generation (claudeUsesAdaptiveThinking):
//   - Claude 4.6 and later, and every 5.x model: no temperature (the newest models refuse any
//     non-default sampling with a 400); when the request sets reasoningEffort, generateText sends
//     thinking { type: 'adaptive' } with output_config { effort }. The fixed-budget form is
//     refused by these models.
//   - Older models (Haiku 4.5, Sonnet/Opus 4.5 and before, 3.7): the role temperature as before;
//     with reasoningEffort, generateText sends a bounded budget (thinking { type: 'enabled',
//     budget_tokens }) and no temperature, except once the history holds a tool call, because
//     thinking blocks are not sent back (toAnthropic drops them) and the API asks for them then.
// The stream (Chat) never asks for thinking. A 400 that names one of these settings retries that
// call once with the plain body (no thinking, no effort, no temperature).

import { ANTHROPIC_BASE_URL, ANTHROPIC_REQUEST_TIMEOUT_MS, ANTHROPIC_VERSION } from '../../config.js';
import { withRetry } from '../utils.js';
import { TurnStoppedError, followAbort, throwIfStopped } from '../abort.js';
import { modelTimeoutError, retryAfterSeconds, vendorHttpError, withPartialResult } from './errors.js';
import { watchStream } from './streamWatch.js';
import { withCallIds } from './toolCallStream.js';
import { coerceJson, coerceJsonOrNull } from '../jsonCoerce.js';
import { staticModelsFor } from './staticModels.js';
import { reasoningBudget } from '../reasoning.js';
import { logger } from '../../lib/logger.js';
import { PROVIDER_REGISTRY } from '../../../../shared/providers.js';
import type {
  AIProvider,
  CatalogModel,
  ChatMessage,
  GenerateImageRequest,
  GenerateImageResult,
  GenerateTextRequest,
  GenerateTextResult,
  MessagePart,
  ProviderContext,
  ProviderUsage,
  ToolSpec
} from './types.js';

const DEFAULT_MAX_TOKENS = 4096;
/** Anthropic's smallest accepted thinking budget. */
const MIN_THINKING_BUDGET = 1024;
const OWN_KEY_BASE_URL = PROVIDER_REGISTRY.anthropic.baseUrl;
/** Own-key calls always go to the maker's fixed address; platform calls may use the override. */
const baseFor = (ctx?: ProviderContext): string => (ctx?.byok ? OWN_KEY_BASE_URL : ANTHROPIC_BASE_URL);
const JSON_REPAIR_INSTRUCTION =
  'Your previous reply was not valid JSON. Reply again with ONLY valid, minified JSON that matches the requested structure — no prose, no explanation, no markdown code fences.';

const buildHeaders = (ctx?: ProviderContext): Record<string, string> => {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'anthropic-version': ANTHROPIC_VERSION
  };
  if (ctx?.apiKey) headers['x-api-key'] = ctx.apiKey;
  return headers;
};

const anthropicFetch = async <T = any>(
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
      // A redirect could carry the x-api-key header somewhere else: refuse it.
      redirect: 'error'
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw vendorHttpError('Anthropic', path, res.status, res.statusText, errBody, { byok: Boolean(ctx?.byok) });
    }
    return (await res.json()) as T;
  } catch (err) {
    if (init.signal?.aborted) throw new TurnStoppedError();
    if (controller.signal.aborted) throw modelTimeoutError(timeoutMs);
    throw err;
  } finally {
    clearTimeout(timer);
  }
};

const parseUsage = (usage: any): ProviderUsage => ({
  promptTokens: typeof usage?.input_tokens === 'number' ? usage.input_tokens : undefined,
  completionTokens: typeof usage?.output_tokens === 'number' ? usage.output_tokens : undefined,
  totalTokens:
    typeof usage?.input_tokens === 'number' && typeof usage?.output_tokens === 'number'
      ? usage.input_tokens + usage.output_tokens
      : undefined
});

/** Map a data:/http image URL to an Anthropic image source block. */
const imageSource = (url: string): Record<string, unknown> | null => {
  if (url.startsWith('data:')) {
    const m = /^data:([^;]+);base64,(.*)$/.exec(url);
    if (!m) return null;
    return { type: 'base64', media_type: m[1], data: m[2] };
  }
  if (/^https?:\/\//i.test(url)) return { type: 'url', url };
  return null;
};

const partsToBlocks = (content: string | MessagePart[]): Record<string, unknown>[] => {
  if (typeof content === 'string') return content ? [{ type: 'text', text: content }] : [];
  const blocks: Record<string, unknown>[] = [];
  for (const part of content) {
    if (part.type === 'text' && part.text) blocks.push({ type: 'text', text: part.text });
    else if (part.type === 'image_url') {
      const src = imageSource(part.image_url.url);
      if (src) blocks.push({ type: 'image', source: src });
    }
  }
  return blocks;
};

/** Convert our OpenAI-style messages to Anthropic { system, messages }. Exported for tests. */
export const toAnthropic = (messages: ChatMessage[]): { system?: string; messages: Record<string, unknown>[] } => {
  const systemParts: string[] = [];
  const turns: { role: 'user' | 'assistant'; blocks: Record<string, unknown>[] }[] = [];

  const push = (role: 'user' | 'assistant', blocks: Record<string, unknown>[]) => {
    if (blocks.length === 0) return;
    const last = turns[turns.length - 1];
    if (last && last.role === role) last.blocks.push(...blocks);
    else turns.push({ role, blocks });
  };

  for (const msg of messages) {
    if (msg.role === 'system') {
      const text = typeof msg.content === 'string' ? msg.content : partsToBlocks(msg.content).map((b: any) => b.text || '').join('');
      if (text.trim()) systemParts.push(text);
      continue;
    }
    if (msg.role === 'tool') {
      push('user', [{ type: 'tool_result', tool_use_id: msg.tool_call_id || '', content: typeof msg.content === 'string' ? msg.content : '' }]);
      continue;
    }
    if (msg.role === 'assistant') {
      const blocks = partsToBlocks(msg.content);
      if (Array.isArray(msg.tool_calls)) {
        for (const tc of msg.tool_calls) {
          let input: unknown = {};
          try { input = JSON.parse(tc.function.arguments || '{}'); } catch { input = {}; }
          blocks.push({ type: 'tool_use', id: tc.id, name: tc.function.name, input });
        }
      }
      push('assistant', blocks);
      continue;
    }
    // user
    push('user', partsToBlocks(msg.content));
  }

  // Anthropic requires the first message to be from the user.
  while (turns.length && turns[0].role !== 'user') turns.shift();

  return {
    system: systemParts.length ? systemParts.join('\n\n') : undefined,
    messages: turns.map((t) => ({ role: t.role, content: t.blocks }))
  };
};

const toAnthropicTools = (tools?: ToolSpec[]) =>
  tools && tools.length
    ? tools.map((t) => ({ name: t.function.name, description: t.function.description, input_schema: t.function.parameters }))
    : undefined;

/** The thinking budget for an effort: the shared reasoning budget, never below Anthropic's minimum. */
export const thinkingBudget = (effort: 'low' | 'medium' | 'high'): number => Math.max(MIN_THINKING_BUDGET, reasoningBudget(effort));

/**
 * A Claude model id's generation, from the native forms: claude-<family>-<major>[-<minor>][-<date>]
 * (Claude 4 and later, also with a dot: claude-sonnet-5.5) and claude-<major>[-<minor>]-<family>
 * (Claude 3). A date suffix is not a minor version. Null when the id has neither form.
 */
const claudeVersion = (model: string): { major: number; minor: number } | null => {
  const id = String(model || '').toLowerCase().trim().replace(/^anthropic[/.]/, '');
  const modern = /^claude-[a-z]+-(\d{1,2})(?:[-.](\d{1,2})(?!\d))?(?![\d.])/.exec(id);
  if (modern) return { major: Number(modern[1]), minor: modern[2] ? Number(modern[2]) : 0 };
  const older = /^claude-(\d)(?:[-.](\d))?-[a-z]/.exec(id);
  if (older) return { major: Number(older[1]), minor: older[2] ? Number(older[2]) : 0 };
  return null;
};

/**
 * True for Claude 4.6 and later and every 5.x model (and an id this file cannot read, which is a
 * newer one): adaptive thinking with an effort, and no sampling settings. False for the older
 * models, which take a fixed thinking budget and keep their temperature.
 */
export const claudeUsesAdaptiveThinking = (model: string): boolean => {
  const v = claudeVersion(model);
  if (!v) return true;
  return v.major > 4 || (v.major === 4 && v.minor >= 6);
};

/** Older models that accept the fixed-budget form: Claude 3.7 and every 4.x before 4.6. */
const takesThinkingBudget = (model: string): boolean => {
  const v = claudeVersion(model);
  return Boolean(v) && !claudeUsesAdaptiveThinking(model) && (v!.major >= 4 || (v!.major === 3 && v!.minor >= 7));
};

const hasToolTurn = (messages: ChatMessage[]): boolean =>
  messages.some((m) => m.role === 'tool' || (m.role === 'assistant' && Array.isArray(m.tool_calls) && m.tool_calls.length > 0));

/**
 * The /messages body. `thinking` asks for thinking when the request sets reasoningEffort; `plain`
 * leaves out every optional setting (thinking, effort, temperature): the retry after a refusal.
 */
const buildBody = (req: GenerateTextRequest, opts: { thinking?: boolean; plain?: boolean } = {}): Record<string, unknown> => {
  const { system, messages } = toAnthropic(req.messages);
  const maxTokens = req.maxTokens ?? DEFAULT_MAX_TOKENS;
  const body: Record<string, unknown> = { model: req.model, max_tokens: maxTokens, messages };
  if (system) body.system = system;
  const wantsThinking = Boolean(opts.thinking && req.reasoningEffort && !opts.plain);
  if (claudeUsesAdaptiveThinking(req.model)) {
    // Never temperature/top_p/top_k here: the newest models answer a non-default value with a 400.
    if (wantsThinking) {
      body.thinking = { type: 'adaptive' };
      body.output_config = { effort: req.reasoningEffort };
    }
  } else if (wantsThinking && takesThinkingBudget(req.model) && !hasToolTurn(req.messages)) {
    const budget = thinkingBudget(req.reasoningEffort!);
    body.thinking = { type: 'enabled', budget_tokens: budget };
    // Thinking counts against max_tokens, which must exceed the budget. A caller that sized
    // max_tokens for the visible reply only (comic/llm.ts pads it already) keeps that room.
    if (maxTokens <= budget) body.max_tokens = maxTokens + budget;
    // Anthropic accepts no temperature other than the default while thinking.
  } else if (!opts.plain && typeof req.temperature === 'number') {
    body.temperature = req.temperature;
  }
  const tools = toAnthropicTools(req.tools);
  if (tools) { body.tools = tools; body.tool_choice = { type: 'auto' }; }
  return body;
};

const OPTIONAL_SETTINGS = ['thinking', 'output_config', 'temperature'] as const;
const hasOptionalSettings = (body: Record<string, unknown>): boolean => OPTIONAL_SETTINGS.some((k) => k in body);

/** A 400 that names one of the optional settings: the model refused that part of the request shape. */
const refusedSettings = (err: unknown): boolean => {
  const e = err as { status?: number; vendorStatus?: number; message?: string } | undefined;
  const status = e?.vendorStatus ?? e?.status;
  return status === 400 && /thinking|budget_tokens|effort|output_config|temperature|top_[pk]|sampling/i.test(String(e?.message || ''));
};

const extractTextBlocks = (content: any[]): { text: string; toolCalls?: { id: string; name: string; arguments: string }[]; reasoning?: string } => {
  let text = '';
  let reasoning = '';
  const toolCalls: { id: string; name: string; arguments: string }[] = [];
  for (const block of content || []) {
    if (block?.type === 'text' && typeof block.text === 'string') text += block.text;
    else if (block?.type === 'thinking' && typeof block.thinking === 'string') reasoning += block.thinking;
    else if (block?.type === 'tool_use') {
      toolCalls.push({ id: String(block.id || ''), name: String(block.name || ''), arguments: JSON.stringify(block.input ?? {}) });
    }
  }
  return { text: text.trim(), toolCalls: toolCalls.length ? withCallIds(toolCalls) : undefined, reasoning: reasoning.trim() || undefined };
};

const generateTextOnce = async (req: GenerateTextRequest, ctx: ProviderContext): Promise<GenerateTextResult> => {
  const wantsJson = Boolean(req.jsonSchema || req.jsonMode);
  const timeoutMs = req.timeoutMs ?? ANTHROPIC_REQUEST_TIMEOUT_MS;

  // The shaped body (thinking, effort, temperature) stays on for every round of this call until
  // the vendor refuses one of those settings once; from then on every round sends the plain body.
  let plain = false;
  const send = (body: Record<string, unknown>) =>
    anthropicFetch<any>('/messages', { method: 'POST', body: JSON.stringify(body), signal: req.signal }, timeoutMs, ctx);

  const run = async (messages: ChatMessage[]) => {
    const body = buildBody({ ...req, messages }, { thinking: true, plain });
    let data: any;
    try {
      data = await send(body);
    } catch (err) {
      if (plain || !hasOptionalSettings(body) || !refusedSettings(err)) throw err;
      // One retry of this call with the plain body; the reason stays out of the log (no body).
      plain = true;
      logger.info('anthropic_thinking_retry', { model: req.model });
      data = await send(buildBody({ ...req, messages }, { plain: true }));
    }
    return { data, parsed: extractTextBlocks(data?.content) };
  };

  let { data, parsed } = await withRetry(() => run(req.messages), req.retries ?? 3, 1500, 'Anthropic text');
  let text = parsed.text;

  let json: unknown | undefined;
  if (wantsJson) {
    json = coerceJsonOrNull(text);
    if (json === null) {
      const repaired = await run([...req.messages, { role: 'assistant', content: text }, { role: 'user', content: JSON_REPAIR_INSTRUCTION }]);
      data = repaired.data;
      parsed = repaired.parsed;
      text = parsed.text;
      json = coerceJson(text);
    }
  }

  return {
    text,
    json,
    model: String(data?.model || req.model),
    usage: parseUsage(data?.usage),
    reasoning: parsed.reasoning,
    toolCalls: parsed.toolCalls,
    ...(data?.stop_reason === 'max_tokens' ? { finishReason: 'length' as const } : {}),
    raw: data
  };
};

const generateText = async (req: GenerateTextRequest, ctx: ProviderContext): Promise<GenerateTextResult> => {
  try {
    return await generateTextOnce(req, ctx);
  } catch (err) {
    const msg = String((err as Error)?.message || '');
    const retriable = /\b404\b|\b429\b|\b529\b|overloaded|rate.?limit/i.test(msg);
    if (req.fallbackModel && req.fallbackModel !== req.model && retriable) {
      return await generateTextOnce({ ...req, model: req.fallbackModel, fallbackModel: undefined }, ctx);
    }
    throw err;
  }
};

const generateTextStream = async (
  req: GenerateTextRequest,
  ctx: ProviderContext,
  onDelta: (delta: { content?: string; reasoning?: string }) => void
): Promise<GenerateTextResult> => {
  const idleMs = req.timeoutMs ?? ANTHROPIC_REQUEST_TIMEOUT_MS;
  const controller = new AbortController();
  const own = { byok: Boolean(ctx?.byok) };

  let text = '';
  let reasoning = '';
  let model = req.model;
  let usage: ProviderUsage = {};
  // tool_use blocks stream their JSON input as partial_json deltas, keyed by block index.
  const toolAcc = new Map<number, { id: string; name: string; args: string }>();
  let finishReason: GenerateTextResult['finishReason'];
  let refused = false;
  // A failure after the stream opened arrives as an `error` event on a 200.
  let streamError: { type?: string; message?: string } | null = null;

  const buildResult = (): GenerateTextResult => {
    const toolCalls = withCallIds(
      Array.from(toolAcc.values())
        .filter((t) => t.name)
        .map((t) => ({ id: t.id, name: t.name, arguments: t.args || '{}' }))
    );
    return {
      text,
      model,
      usage,
      reasoning: reasoning || undefined,
      toolCalls: toolCalls.length ? toolCalls : undefined,
      ...(finishReason ? { finishReason } : {})
    };
  };

  // A stopped turn opens no stream. Once it is open, the stop cancels it (the vendor stops
  // generating): what already streamed is returned below so the engine meters it; with nothing
  // yet, TurnStoppedError marked cut in flight (the vendor had the prompt; ai/abort.ts).
  throwIfStopped(req.signal);
  const unlink = followAbort(req.signal, controller);
  const watch = watchStream(controller, { idleMs, firstTokenMs: req.firstTokenMs });
  try {
    // Never thinking here. An older model keeps Chat's temperature; a 4.6+ or 5.x model gets none.
    const res = await fetch(`${baseFor(ctx)}/messages`, {
      method: 'POST',
      headers: buildHeaders(ctx),
      body: JSON.stringify({ ...buildBody(req), stream: true }),
      signal: controller.signal,
      redirect: 'error'
    });
    if (!res.ok || !res.body) {
      const errBody = await res.text().catch(() => '');
      throw vendorHttpError('Anthropic', 'stream', res.status, res.statusText, errBody, {
        ...own,
        retryAfterSec: retryAfterSeconds(res.headers?.get?.('retry-after'))
      });
    }

    const reader = (res.body as ReadableStream<Uint8Array>).getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    const handle = (payload: string) => {
      let evt: any;
      try { evt = JSON.parse(payload); } catch { return; }
      const type = evt?.type;
      if (type === 'content_block_start' || type === 'content_block_delta') watch.token();
      if (type === 'error') streamError = evt.error || { message: 'stream error' };
      if (type === 'message_start' && evt.message?.model) model = evt.message.model;
      if (type === 'message_start' && evt.message?.usage) usage = parseUsage(evt.message.usage);
      if (type === 'content_block_start' && evt.content_block?.type === 'tool_use') {
        toolAcc.set(evt.index ?? 0, { id: String(evt.content_block.id || ''), name: String(evt.content_block.name || ''), args: '' });
      }
      if (type === 'content_block_delta') {
        const d = evt.delta || {};
        if (d.type === 'text_delta' && d.text) { text += d.text; onDelta({ content: d.text }); }
        else if (d.type === 'thinking_delta' && d.thinking) { reasoning += d.thinking; onDelta({ reasoning: d.thinking }); }
        else if (d.type === 'input_json_delta' && typeof d.partial_json === 'string') {
          const cur = toolAcc.get(evt.index ?? 0);
          if (cur) cur.args += d.partial_json;
        }
      }
      const ended = type === 'message_delta' ? evt.delta?.stop_reason : undefined;
      if (ended === 'max_tokens' || ended === 'model_context_window_exceeded') finishReason = 'length';
      else if (ended === 'refusal') refused = true;
      else if (ended) finishReason = 'stop';
      if (type === 'message_delta' && evt.usage) usage = { ...usage, ...parseUsage({ input_tokens: usage.promptTokens, output_tokens: evt.usage.output_tokens }) };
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
    if (streamError) {
      const { type, message } = streamError as { type?: string; message?: string };
      const status = type === 'overloaded_error' ? 529 : type === 'rate_limit_error' ? 429 : type === 'authentication_error' ? 401 : 500;
      throw vendorHttpError('Anthropic', 'stream', status, '', JSON.stringify({ error: { type, message } }), own);
    }
    // The model's own safety stop: words written before it are not a whole answer.
    if (refused && !toolAcc.size) {
      throw vendorHttpError('Anthropic', 'stream', 400, '', JSON.stringify({ error: { type: 'content_policy', message: 'refused' } }), own);
    }
    if (watch.expired()) throw watch.error();
    return buildResult();
  } catch (err) {
    if (req.signal?.aborted) {
      // Streamed thinking counts too: the vendor billed it, so the engine meters it like answer text.
      if (text.trim() || reasoning.trim() || toolAcc.size > 0) return buildResult();
      throw new TurnStoppedError({ cutInFlight: true });
    }
    finishReason = 'cut';
    if (watch.expired() || controller.signal.aborted) {
      if (text.trim() || toolAcc.size > 0) return buildResult();
      throw withPartialResult(watch.error(), buildResult());
    }
    // Broken part-way: the words that arrived go along, so they are metered and shown.
    if (err instanceof Error && (text.trim() || reasoning.trim() || toolAcc.size > 0)) throw withPartialResult(err, buildResult());
    throw err;
  } finally {
    watch.clear();
    unlink();
  }
};

const generateImage = async (): Promise<GenerateImageResult> => {
  throw new Error('Anthropic does not provide an image-generation API. Use an image provider (OpenRouter/NVIDIA/Gemini).');
};

const listModels = async (ctx?: ProviderContext): Promise<CatalogModel[]> => {
  const seed = staticModelsFor('anthropic');
  const seedById = new Map(seed.map((m) => [m.id, m]));
  if (!ctx?.apiKey) return seed;
  try {
    const live = new Map<string, CatalogModel>();
    let after: string | undefined;
    const cursors = new Set<string>();
    do {
      const path = `/models?limit=100${after ? `&after_id=${encodeURIComponent(after)}` : ''}`;
      const data = await anthropicFetch<any>(path, { method: 'GET' }, Math.min(ANTHROPIC_REQUEST_TIMEOUT_MS, 8_000), ctx);
      const rows: any[] = Array.isArray(data?.data) ? data.data : [];
      for (const row of rows) {
        const id = String(row?.id || '').trim();
        if (!id) continue;
        const curated = seedById.get(id);
        const created = row?.created_at ? Math.floor(Date.parse(row.created_at) / 1000) : undefined;
        live.set(id, curated ? { ...curated, catalogOrigin: 'live' } : {
          id,
          name: String(row?.display_name || id),
          source: 'anthropic',
          catalogOrigin: 'live',
          pricingKnown: false,
          pricingOrigin: 'unknown',
          createdAt: Number.isFinite(created) ? created : undefined,
          inputModalities: ['text', 'image'],
          outputModalities: ['text'],
          supportedParameters: ['reasoning'],
          pricing: { promptPerToken: 0, completionPerToken: 0, imagePerImage: 0, requestFlat: 0 },
          isFree: false,
          costClass: 'paid',
          supportsImageOutput: false,
          supportsImageInput: true,
          supportsJsonOutput: true
        });
      }
      if (!data?.has_more) break;
      const next = typeof data?.last_id === 'string' ? data.last_id : rows.at(-1)?.id;
      // Repeated/missing cursors mean an incomplete listing, not a fresh catalog.
      if (!next || cursors.has(next)) throw new Error('Incomplete model listing');
      cursors.add(next);
      after = next;
    } while (cursors.size < 20);
    if (cursors.size >= 20) throw new Error('Model listing exceeded page budget');
    return live.size ? [...live.values()] : seed;
  } catch {
    return seed;
  }
};

export const anthropicProvider: AIProvider = {
  id: 'anthropic',
  generateText,
  generateTextStream,
  generateImage,
  listModels
};
