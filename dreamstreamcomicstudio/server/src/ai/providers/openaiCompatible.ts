// Generic OpenAI-compatible provider factory.
//
// Most modern providers (OpenAI, Google/Gemini via its OpenAI-compatible endpoint,
// DeepSeek, Z.AI/GLM, MiniMax, Tencent Hunyuan, xAI/Grok) speak the exact same
// `/chat/completions` wire protocol as OpenRouter and NVIDIA. Rather than copy the
// NVIDIA provider eight times, this factory produces a complete `AIProvider` from a
// small config (base URL + capabilities + curated catalog seed). Native tool-calling
// and SSE streaming are included, so the new sources behave like first-class providers
// in chat (not just the JSON-protocol fallback path).
//
// NOTE: written against each provider's documented OpenAI-compatible API; like the
// existing OpenRouter/NVIDIA providers it cannot be runtime-verified in the build
// sandbox (no outbound network). Validate end-to-end with a real key per provider.
//
// Calls made with a person's own key (ctx.byok) go only to the maker's registry address
// (shared/providers.ts), never follow a redirect, and fail with vendorHttpError (status,
// vendor code and a redacted, capped detail; never the raw body).

import { withRetry } from '../utils.js';
import { TurnStoppedError, followAbort, throwIfStopped } from '../abort.js';
import { modelTimeoutError, retryAfterSeconds, vendorHttpError, withPartialResult } from './errors.js';
import { watchStream } from './streamWatch.js';
import { coerceJson, coerceJsonOrNull } from '../jsonCoerce.js';
import { staticModelsFor } from './staticModels.js';
import { getProviderDef } from '../../../../shared/providers.js';
import type {
  AIProvider,
  AIProviderId,
  CatalogModel,
  GenerateImageRequest,
  GenerateImageResult,
  GenerateTextRequest,
  GenerateTextResult,
  ProviderContext,
  ProviderUsage
} from './types.js';

const JSON_REPAIR_INSTRUCTION =
  'Your previous reply was not valid JSON. Reply again with ONLY valid, minified JSON that matches the requested structure — no prose, no explanation, no markdown code fences.';

export interface OpenAICompatibleConfig {
  id: AIProviderId;
  /** API base URL (without trailing slash); `/chat/completions` etc. are appended. */
  baseUrl: string;
  timeoutMs: number;
  /** Path that lists models, or null when the provider has no public listing. */
  modelsPath: string | null;
  /** Extra headers some providers require. */
  extraHeaders?: Record<string, string>;
  /** Send `reasoning_effort` to reasoning-capable models (OpenAI / xAI style). */
  supportsReasoningEffort?: boolean;
  /** Pass native function tools (most do; set false to force the JSON-protocol fallback). */
  supportsTools?: boolean;
  /** Attempt OpenAI-style /images/generations for image requests. */
  supportsImages?: boolean;
  /** Human label for error messages. */
  label: string;
  /**
   * The maker's fixed address for calls made with a person's own key (ctx.byok). A *_BASE_URL
   * override (cfg.baseUrl) only ever applies to platform calls, so a stray override can never
   * send someone's key to another host. Defaults to the shared/providers.ts registry entry.
   */
  ownKeyBaseUrl?: string;
  /**
   * How a request's JSON schema is sent: 'json_schema' passes it as structured output
   * ({ type: 'json_schema', json_schema: { name, schema, strict } }, OpenAI); 'json_object'
   * (the default) asks for any JSON object and relies on the prompt plus the repair round.
   */
  jsonSchemaMode?: 'json_object' | 'json_schema';
}

const VISION_HINT = /\b(vl|vlm|vision|multimodal|4o|4\.1|gpt-5|gemini|grok-[24]|claude|glm-4\.5v)\b/i;
const REASONING_HINT = /\b(o1|o3|o4|r1|reasoner|reasoning|thinking|grok-[34].*(mini|reasoning)|glm-4\.[56]|gpt-5)\b/i;

/** OpenAI's structured-output names allow [A-Za-z0-9_-]{1,64}. */
const schemaName = (name: string): string => (String(name || '').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64) || 'response');

export const createOpenAICompatibleProvider = (cfg: OpenAICompatibleConfig): AIProvider => {
  const ownKeyBaseUrl = cfg.ownKeyBaseUrl || getProviderDef(cfg.id)?.baseUrl || cfg.baseUrl;
  /** Own-key calls always go to the maker's fixed address; platform calls may use the override. */
  const baseFor = (ctx?: ProviderContext): string => (ctx?.byok ? ownKeyBaseUrl : cfg.baseUrl);

  const buildHeaders = (ctx?: ProviderContext): Record<string, string> => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(cfg.extraHeaders || {}) };
    if (ctx?.apiKey) headers['Authorization'] = `Bearer ${ctx.apiKey}`;
    return headers;
  };

  const doFetch = async <T = any>(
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
        throw vendorHttpError(cfg.label, path, res.status, res.statusText, errBody, { byok: Boolean(ctx?.byok) });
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

  const parseUsage = (data: any): ProviderUsage => {
    const usage = data?.usage || {};
    return {
      promptTokens: typeof usage.prompt_tokens === 'number' ? usage.prompt_tokens : undefined,
      completionTokens: typeof usage.completion_tokens === 'number' ? usage.completion_tokens : undefined,
      totalTokens: typeof usage.total_tokens === 'number' ? usage.total_tokens : undefined,
      costUsd: typeof usage.cost === 'number' ? usage.cost : undefined
    };
  };

  const extractText = (content: unknown): string => {
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) {
      return content.map((p: any) => (p && typeof p.text === 'string' ? p.text : '')).join('').trim();
    }
    return '';
  };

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
    return out.length ? out : undefined;
  };

  const extractReasoning = (data: any): string | undefined => {
    const message = data?.choices?.[0]?.message;
    const reasoning = message?.reasoning ?? message?.reasoning_content;
    if (typeof reasoning === 'string' && reasoning.trim()) return reasoning.trim();
    return undefined;
  };

  const buildBaseBody = (req: GenerateTextRequest): Record<string, unknown> => {
    const body: Record<string, unknown> = { model: req.model };
    if (typeof req.temperature === 'number') body.temperature = req.temperature;
    if (typeof req.maxTokens === 'number') body.max_tokens = req.maxTokens;
    if (req.jsonSchema && cfg.jsonSchemaMode === 'json_schema') {
      body.response_format = {
        type: 'json_schema',
        json_schema: { name: schemaName(req.jsonSchema.name), schema: req.jsonSchema.schema, strict: req.jsonSchema.strict ?? true }
      };
    } else if (req.jsonSchema || req.jsonMode) {
      body.response_format = { type: 'json_object' };
    }
    if (cfg.supportsReasoningEffort && req.reasoningEffort) body.reasoning_effort = req.reasoningEffort;
    if (cfg.supportsTools !== false && req.tools && req.tools.length) {
      body.tools = req.tools;
      body.tool_choice = 'auto';
    }
    return body;
  };

  const generateTextOnce = async (req: GenerateTextRequest, ctx: ProviderContext): Promise<GenerateTextResult> => {
    const wantsJson = Boolean(req.jsonSchema || req.jsonMode);
    const timeoutMs = req.timeoutMs ?? cfg.timeoutMs;
    const baseBody = buildBaseBody(req);

    const run = async (messages: GenerateTextRequest['messages']) => {
      const data = await doFetch<any>(
        '/chat/completions',
        { method: 'POST', body: JSON.stringify({ ...baseBody, messages }), signal: req.signal },
        timeoutMs,
        ctx
      );
      return { data, text: extractText(data?.choices?.[0]?.message?.content) };
    };

    let { data, text } = await withRetry(() => run(req.messages), req.retries ?? 3, 1500, `${cfg.label} text`);

    let json: unknown | undefined;
    if (wantsJson) {
      json = coerceJsonOrNull(text);
      if (json === null) {
        const repaired = await run([
          ...req.messages,
          { role: 'assistant', content: text },
          { role: 'user', content: JSON_REPAIR_INSTRUCTION }
        ]);
        data = repaired.data;
        text = repaired.text;
        json = coerceJson(text);
      }
    }

    return {
      text,
      json,
      model: String(data?.model || req.model),
      usage: parseUsage(data),
      reasoning: extractReasoning(data),
      toolCalls: extractToolCalls(data),
      ...(data?.choices?.[0]?.finish_reason === 'length' ? { finishReason: 'length' as const } : {}),
      raw: data
    };
  };

  const generateText = async (req: GenerateTextRequest, ctx: ProviderContext): Promise<GenerateTextResult> => {
    try {
      return await generateTextOnce(req, ctx);
    } catch (err) {
      const msg = String((err as Error)?.message || '');
      const retriable = /\b404\b|\b429\b|\b503\b|rate.?limit/i.test(msg);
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
    const idleMs = req.timeoutMs ?? cfg.timeoutMs;
    const controller = new AbortController();
    const own = { byok: Boolean(ctx?.byok) };

    let text = '';
    let reasoning = '';
    let model = req.model;
    let usage: ProviderUsage = {};
    let raw: any = null;
    const toolAcc = new Map<number, { id: string; name: string; args: string }>();
    // Some endpoints (notably Gemini's OpenAI-compat layer) omit `index` on streamed
    // tool_calls and may pack several complete calls into one delta; track the last slot
    // and hand out synthetic keys (far above any real index) so each call gets its own.
    let lastToolKey = -1;
    let synthToolKey = 1_000_000;
    let finishReason: GenerateTextResult['finishReason'];
    let filtered = false;
    // A failure after the stream opened arrives as an `error` object on a 200.
    let streamError: { code?: unknown; status?: unknown; type?: unknown; message?: unknown } | null = null;

    const buildResult = (): GenerateTextResult => {
      const toolCalls = Array.from(toolAcc.values())
        .filter((t) => t.name)
        .map((t, i) => ({ id: t.id || `call_${i}_${t.name}`, name: t.name, arguments: t.args || '{}' }));
      return {
        text,
        model: String(model || req.model),
        usage,
        reasoning: reasoning || undefined,
        toolCalls: toolCalls.length ? toolCalls : undefined,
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
        throw vendorHttpError(cfg.label, 'stream', res.status, res.statusText, errBody, {
          ...own,
          retryAfterSec: retryAfterSeconds(res.headers?.get?.('retry-after'))
        });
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
        if (chunk.error) streamError = typeof chunk.error === 'object' ? chunk.error : { message: chunk.error };
        const choice = chunk.choices?.[0];
        if (choice?.finish_reason === 'length') finishReason = 'length';
        else if (choice?.finish_reason === 'content_filter') filtered = true;
        else if (choice?.finish_reason) finishReason ??= 'stop';
        const delta = choice?.delta;
        if (delta?.content || delta?.reasoning || delta?.reasoning_content || delta?.tool_calls?.length) watch.token();
        if (delta?.content) { text += delta.content; onDelta({ content: delta.content }); }
        const dr = delta?.reasoning ?? delta?.reasoning_content;
        if (typeof dr === 'string' && dr) { reasoning += dr; onDelta({ reasoning: dr }); }
        if (Array.isArray(delta?.tool_calls)) {
          for (const tc of delta.tool_calls) {
            let key: number;
            if (typeof tc.index === 'number') {
              key = tc.index;
            } else {
              // No `index`: start a new slot when the entry looks like the start of a call
              // (has a name, or a new id); otherwise treat it as a continuation fragment of
              // the previous call so split-across-deltas arguments still reassemble.
              const last = toolAcc.get(lastToolKey);
              const startsNew = !last || Boolean(tc.function?.name) || Boolean(tc.id && tc.id !== last.id);
              key = startsNew ? synthToolKey++ : lastToolKey;
            }
            lastToolKey = key;
            const cur = toolAcc.get(key) || { id: '', name: '', args: '' };
            if (tc.id) cur.id = tc.id;
            if (tc.function?.name) cur.name = tc.function.name;
            if (typeof tc.function?.arguments === 'string') cur.args += tc.function.arguments;
            toolAcc.set(key, cur);
          }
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

      if (streamError) {
        const e = streamError as { code?: unknown; status?: unknown; type?: unknown; message?: unknown };
        const status = Number(e.code) || Number(e.status) || (/rate.?limit/i.test(`${e.code} ${e.type}`) ? 429 : 500);
        throw vendorHttpError(cfg.label, 'stream', status, '', JSON.stringify({ error: e }), own);
      }
      if (filtered && !text.trim() && !toolAcc.size) {
        throw vendorHttpError(cfg.label, 'stream', 400, '', JSON.stringify({ error: { code: 'content_filter', message: 'refused' } }), own);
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

  // OpenAI's reference: `response_format` is "unsupported for GPT image models", which always answer in base64.
  const imageRequestBody = (req: GenerateImageRequest, prompt: string) => ({
    model: req.model,
    prompt,
    ...(/^gpt-image-/.test(req.model) ? {} : { response_format: 'b64_json' }),
    ...(req.size ? { size: req.size } : {}),
    ...(req.quality ? { quality: req.quality } : {})
  });

  const generateImage = async (req: GenerateImageRequest, ctx: ProviderContext): Promise<GenerateImageResult> => {
    if (!cfg.supportsImages) {
      throw new Error(`${cfg.label} is configured as a text provider — image generation isn’t available here.`);
    }
    const timeoutMs = req.timeoutMs ?? cfg.timeoutMs;
    const prompt = req.negativePrompt ? `${req.prompt}\n\n${req.negativePrompt}` : req.prompt;
    const data = await withRetry(
      () => doFetch<any>('/images/generations', { method: 'POST', body: JSON.stringify(imageRequestBody(req, prompt)) }, timeoutMs, ctx),
      req.retries ?? 1,
      1500,
      `${cfg.label} image`
    );
    const b64: string | undefined = data?.data?.[0]?.b64_json || data?.data?.[0]?.url || data?.image;
    if (!b64) throw new Error(`${cfg.label} returned no image.`);
    const url = b64.startsWith('http') || b64.startsWith('data:') ? b64 : `data:image/png;base64,${b64}`;
    return { imageDataUrl: url, images: [url], model: String(data?.model || req.model), usage: {}, raw: data };
  };

  // A successful live list is authoritative: never append retired seed IDs to it.
  // The seed provides reference metadata for matching IDs and is an explicit offline fallback.
  const listModels = async (ctx?: ProviderContext): Promise<CatalogModel[]> => {
    const seed = staticModelsFor(cfg.id);
    const seedById = new Map(seed.map((m) => [m.id, m]));
    if (!cfg.modelsPath || !ctx?.apiKey) return seed;
    try {
      const data = await doFetch<any>(cfg.modelsPath, { method: 'GET' }, Math.min(cfg.timeoutMs, 8_000), ctx);
      const rows: any[] = Array.isArray(data?.data) ? data.data : Array.isArray(data) ? data : [];
      const live = new Map<string, CatalogModel>();
      for (const row of rows) {
        // Gemini's compatibility API may return resource names; generation uses the bare ID.
        const id = String(row?.id || row?.name || '').trim().replace(/^models\//, '');
        if (!id) continue;
        const curated = seedById.get(id);
        if (curated) {
          live.set(id, { ...curated, catalogOrigin: 'live' });
          continue;
        }
        live.set(id, {
          id,
          name: String(row?.display_name || row?.name || id),
          source: cfg.id,
          catalogOrigin: 'live',
          pricingKnown: false,
          pricingOrigin: 'unknown',
          description: typeof row?.description === 'string' ? row.description : undefined,
          contextLength: typeof row?.context_length === 'number' ? row.context_length : undefined,
          createdAt: typeof row?.created === 'number' ? row.created : undefined,
          inputModalities: VISION_HINT.test(id) ? ['text', 'image'] : ['text'],
          outputModalities: ['text'],
          supportedParameters: ['response_format'],
          // Listing endpoints do not publish price quotes. Zeros are placeholders only.
          pricing: { promptPerToken: 0, completionPerToken: 0, imagePerImage: 0, requestFlat: 0 },
          isFree: false,
          costClass: 'paid',
          supportsImageOutput: false,
          supportsImageInput: VISION_HINT.test(id),
          supportsJsonOutput: true
        });
      }
      // An empty/malformed response is not evidence that every model was retired.
      return live.size ? [...live.values()] : seed;
    } catch {
      return seed;
    }
  };

  return {
    id: cfg.id,
    generateText,
    generateTextStream,
    generateImage,
    listModels
  };
};
