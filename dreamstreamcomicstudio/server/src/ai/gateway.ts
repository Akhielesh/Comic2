// AI gateway façade + provider registry.
//
// Routes call the gateway instead of a concrete provider so the rest of the server
// never imports a vendor SDK directly. The `PROVIDERS` registry below is the single
// place providers are wired up — each is a drop-in `AIProvider`, so adding a BYOK
// source never touches route code. The canonical provider metadata (labels, base URLs,
// key env vars, links) lives in shared/providers.ts.

import {
  AI_PROVIDER,
  OPENROUTER_API_KEY,
  NVIDIA_API_KEY,
  OPENAI_API_KEY,
  OPENAI_BASE_URL,
  OPENAI_REQUEST_TIMEOUT_MS,
  ANTHROPIC_API_KEY,
  GEMINI_API_KEY,
  GEMINI_OPENAI_BASE_URL,
  GEMINI_REQUEST_TIMEOUT_MS,
  DEEPSEEK_API_KEY,
  DEEPSEEK_BASE_URL,
  DEEPSEEK_REQUEST_TIMEOUT_MS,
  ZAI_API_KEY,
  ZAI_BASE_URL,
  ZAI_REQUEST_TIMEOUT_MS,
  MINIMAX_API_KEY,
  MINIMAX_BASE_URL,
  MINIMAX_REQUEST_TIMEOUT_MS,
  TENCENT_API_KEY,
  TENCENT_BASE_URL,
  TENCENT_REQUEST_TIMEOUT_MS,
  XAI_API_KEY,
  XAI_BASE_URL,
  XAI_REQUEST_TIMEOUT_MS
} from '../config.js';
import { openRouterProvider } from './providers/openrouter.js';
import { nvidiaProvider } from './providers/nvidia.js';
import { anthropicProvider } from './providers/anthropic.js';
import { createOpenAICompatibleProvider } from './providers/openaiCompatible.js';
import { PROVIDER_REGISTRY } from '../../../shared/providers.js';
import type { AIProvider, AIProviderId, ProviderContext } from './providers/types.js';

// Each OpenAI-compatible adapter gets two addresses: `baseUrl` (env-overridable, platform calls
// only) and `ownKeyBaseUrl` (the registry's fixed vendor address, every call made with a person's
// own key). OpenAI alone takes the request's JSON schema as strict structured output; the others
// keep json_object, which every one of them accepts.
const openaiProvider = createOpenAICompatibleProvider({
  id: 'openai', label: 'OpenAI', baseUrl: OPENAI_BASE_URL, ownKeyBaseUrl: PROVIDER_REGISTRY.openai.baseUrl,
  timeoutMs: OPENAI_REQUEST_TIMEOUT_MS, jsonSchemaMode: 'json_schema',
  modelsPath: '/models', supportsReasoningEffort: true, supportsTools: true, supportsImages: true
});
const geminiProvider = createOpenAICompatibleProvider({
  id: 'gemini', label: 'Gemini', baseUrl: GEMINI_OPENAI_BASE_URL, ownKeyBaseUrl: PROVIDER_REGISTRY.gemini.baseUrl,
  timeoutMs: GEMINI_REQUEST_TIMEOUT_MS,
  // supportsReasoningEffort: Gemini 2.5+ thinking models honour reasoning_effort on the
  // OpenAI-compatible endpoint; forwarding it is what caps thinking so the padded
  // max_tokens leaves room for the visible reply on the Gemini-direct route (see llm.ts).
  modelsPath: '/models', supportsReasoningEffort: true, supportsTools: true
});
const deepseekProvider = createOpenAICompatibleProvider({
  id: 'deepseek', label: 'DeepSeek', baseUrl: DEEPSEEK_BASE_URL, ownKeyBaseUrl: PROVIDER_REGISTRY.deepseek.baseUrl,
  timeoutMs: DEEPSEEK_REQUEST_TIMEOUT_MS, modelsPath: '/models', supportsTools: true
});
const zaiProvider = createOpenAICompatibleProvider({
  id: 'zai', label: 'Z.AI', baseUrl: ZAI_BASE_URL, ownKeyBaseUrl: PROVIDER_REGISTRY.zai.baseUrl,
  timeoutMs: ZAI_REQUEST_TIMEOUT_MS, modelsPath: null, supportsTools: true
});
const minimaxProvider = createOpenAICompatibleProvider({
  id: 'minimax', label: 'MiniMax', baseUrl: MINIMAX_BASE_URL, ownKeyBaseUrl: PROVIDER_REGISTRY.minimax.baseUrl,
  timeoutMs: MINIMAX_REQUEST_TIMEOUT_MS, modelsPath: null, supportsTools: true
});
const tencentProvider = createOpenAICompatibleProvider({
  id: 'tencent', label: 'Hunyuan', baseUrl: TENCENT_BASE_URL, ownKeyBaseUrl: PROVIDER_REGISTRY.tencent.baseUrl,
  timeoutMs: TENCENT_REQUEST_TIMEOUT_MS, modelsPath: '/models', supportsTools: true
});
const xaiProvider = createOpenAICompatibleProvider({
  id: 'xai', label: 'xAI', baseUrl: XAI_BASE_URL, ownKeyBaseUrl: PROVIDER_REGISTRY.xai.baseUrl,
  timeoutMs: XAI_REQUEST_TIMEOUT_MS,
  modelsPath: '/models', supportsReasoningEffort: true, supportsTools: true, supportsImages: true
});

/** Registry of available providers, keyed by id. Add new providers here. */
const PROVIDERS: Record<string, AIProvider> = {
  openrouter: openRouterProvider,
  nvidia: nvidiaProvider,
  openai: openaiProvider,
  anthropic: anthropicProvider,
  gemini: geminiProvider,
  deepseek: deepseekProvider,
  zai: zaiProvider,
  minimax: minimaxProvider,
  tencent: tencentProvider,
  xai: xaiProvider
};

/** Platform (non-BYOK) key per provider, used when the user hasn't supplied their own. */
const PLATFORM_KEYS: Partial<Record<AIProviderId, string>> = {
  openrouter: OPENROUTER_API_KEY,
  nvidia: NVIDIA_API_KEY,
  openai: OPENAI_API_KEY,
  anthropic: ANTHROPIC_API_KEY,
  gemini: GEMINI_API_KEY,
  deepseek: DEEPSEEK_API_KEY,
  zai: ZAI_API_KEY,
  minimax: MINIMAX_API_KEY,
  tencent: TENCENT_API_KEY,
  xai: XAI_API_KEY
};

/**
 * The platform key for a provider. An explicitly named provider gets ONLY its own platform key
 * (or '' when the platform has none): the OpenRouter key is never handed to another vendor.
 * Before this rule, a direct provider without its own platform key (openai, anthropic, deepseek,
 * xai, …) received the OpenRouter secret, and the public model catalog sent it to that vendor's
 * /models endpoint on every request. With '' the provider clients fall back to their curated
 * seed list (listModels) or fail auth as before (generation), without leaking a key.
 * No provider id keeps the historical default: the OpenRouter platform key.
 */
export const platformKeyFor = (providerId?: string): string => {
  if (!providerId || providerId.toLowerCase() === 'openrouter') return OPENROUTER_API_KEY;
  return PLATFORM_KEYS[providerId.toLowerCase() as AIProviderId] || '';
};

// Sensible default chat model per DIRECT provider, used by Auto when the user pinned no
// model but their request resolves to that provider (e.g. they only connected an OpenAI
// key). Without this, Auto would hand the provider an OpenRouter slug it doesn't recognise.
// Deliberately conservative, widely-available, tool-capable ids. OpenRouter/NVIDIA keep
// their own existing default logic.
const DEFAULT_TEXT_MODELS: Partial<Record<AIProviderId, string>> = {
  openai: 'gpt-4o-mini',
  anthropic: 'claude-haiku-4-5',
  gemini: 'gemini-2.5-flash',
  deepseek: 'deepseek-chat',
  zai: 'glm-4.6',
  minimax: 'MiniMax-M2',
  tencent: 'hunyuan-turbos-latest',
  xai: 'grok-3-mini'
};

/** The default chat model id for a direct provider (undefined for openrouter/nvidia). */
export const defaultModelForProvider = (providerId?: string): string | undefined =>
  providerId ? DEFAULT_TEXT_MODELS[providerId as AIProviderId] : undefined;

// The platform's implicit default provider is the unified gateway (OpenRouter), or NVIDIA
// when explicitly selected. The direct BYOK providers (openai/anthropic/gemini/…) are chosen
// per-request by source — they must NEVER become the implicit default just because they were
// added to the registry. Without this guard, AI_PROVIDER's default ('gemini') would flip the
// default catalog + generation off OpenRouter the moment a 'gemini' provider was registered.
const DEFAULT_CAPABLE_PROVIDERS = new Set(['openrouter', 'nvidia']);

/** The provider id the platform runs by default (from AI_PROVIDER, fallback openrouter). */
export const defaultProviderId = (): string =>
  DEFAULT_CAPABLE_PROVIDERS.has(AI_PROVIDER) ? AI_PROVIDER : 'openrouter';

/** True when the unified OpenRouter path should handle the default generation flow. */
export const isOpenRouterEnabled = (): boolean => AI_PROVIDER === 'openrouter';

/**
 * Resolve a provider implementation.
 *
 * - Pass an explicit id to target a specific provider.
 * - Omit the id to use the platform's active provider.
 */
export const getProvider = (id?: string): AIProvider =>
  PROVIDERS[(id || defaultProviderId()).toLowerCase()] || openRouterProvider;

/**
 * Resolve the provider context (key + BYOK flag) for a request.
 *
 * - A user-supplied key (BYOK) always wins and bypasses platform billing.
 * - Otherwise the platform key funds the call and the request is metered to credits.
 */
export const resolveProviderContext = (userKey?: string | null, providerId?: string): ProviderContext => {
  const trimmed = (userKey || '').trim();
  // A route that resolved the key itself hands the platform's own key back here (routes/chat.ts resolveChatProvider).
  // It is still the platform's: its limits are nobody's personal key, and they count for model health.
  if (trimmed && trimmed !== platformKeyFor(providerId)) return { apiKey: trimmed, byok: true };
  return { apiKey: platformKeyFor(providerId), byok: false };
};
