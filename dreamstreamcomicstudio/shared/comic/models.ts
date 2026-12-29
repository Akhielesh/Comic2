// Image-model capability registry for Comic Studio (v4).
//
// Every image job is routed by CAPABILITY, not by a hard-coded id: the prompt
// compiler reads `refs` caps to decide how many character sheets / places / style
// anchors fit, `aspects`/`resolutions` to validate the request, `text` to decide if
// in-art lettering is safe, and `priceUsd` to estimate spend before anything runs.
// Adding a new model = adding one entry here (or letting the server's live sync from
// OpenRouter's /api/v1/images/models refresh caps for an existing one).
//
// Facts below were verified 2026-10-21 against Google's Gemini API docs + pricing page
// and OpenRouter's live /api/v1/images/models listing, and re-checked 2026-10-22 (models.md §1,
// `factsAsOf` per entry). Prices are provider list prices in USD per output image (before markup).
// Quality grades cite a public board (`gradeSources`) or say "our judgement" — never a guess
// dressed as a fact. Entries are never deleted (a comic may be locked to one); they are hidden
// with `pickable: false`.

import type { AspectRatio, ImageModelLock, LetteringMode, QualityTier, Resolution } from './doc.js';
import type { PriceBook } from './modelLock.js';
import { imageModelRetirement, isShutDown, type ImageModelRetirement } from '../imageModelLifecycle.js';

export type ImageRoute = 'openrouter' | 'gemini';
export type Quality4 = 'none' | 'basic' | 'good' | 'excellent';

export interface ImageModelSpec {
  /** Registry id (stable, ours). */
  id: string;
  label: string;
  /** Friendly name users see. */
  nickname: string;
  vendor: 'google' | 'openai' | 'bfl' | 'bytedance';
  /** Provider-specific model ids per transport. */
  routes: Partial<Record<ImageRoute, string>>;
  lifecycle: 'ga' | 'preview' | 'deprecated' | 'experimental';
  replacement?: string;
  /** Reference-image caps (Gemini docs table). style=0 means style refs are not a distinct class — send as objects. */
  refs: { total: number; characters: number; objects: number; style: number };
  aspects: AspectRatio[];
  /** Shapes added to `aspects` after comics were drawn on this model: what each was drawn at before (pageShape.ts). */
  earlierShapes?: Partial<Record<AspectRatio, AspectRatio>>;
  /** Empty = a legacy fixed-size model with a 1K catalog row. */
  resolutions: Resolution[];
  /** Fixed-size transport with an explicit catalog tier but no resolution request parameter. */
  fixedResolution?: Resolution;
  /** In-image lettering quality. */
  text: Quality4;
  /** How well it composes a full multi-panel comic page in one image. */
  pages: Quality4;
  /** Instruction editing of an existing image passed as reference 1. */
  edit: Quality4;
  priceUsd: Partial<Record<Resolution, number>>;
  /** Typical seconds per image (for progress UI). */
  latencySec: number;
  /** Hard timeout per call. */
  timeoutMs: number;
  /** Request parameters the model rejects — stripped before sending. */
  unsupported?: string[];
  blurb: string;
  // ── models.md §3.3 (2026-10-22) ──
  /** Shown in the picker. Hidden entries stay resolvable for comics locked to them. */
  pickable: boolean;
  /** Transport per route; absent = 'chat' (today's /chat/completions path). 'images' = OpenRouter's Images API. */
  api?: Partial<Record<ImageRoute, 'chat' | 'images'>>;
  /** Models billed per quality level are pinned to the level the boards measured. */
  fixedQuality?: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  /** Image output tokens from the vendor's estimate, used to price token-billed OpenRouter endpoints. */
  outputTokenEstimate?: number;
  /** Known USD/token rates. Endpoints must publish rates at or below these limits. */
  tokenRateCeilings?: { input_image: number; input_text: number; output_image: number };
  /** Charge per reference image sent (USD): the vendor's own figure, or its tokens per image × its input rate where the
   *  entry says "approximate". Absent = unpublished: comic quotes then add REF_ALLOWANCE_USD each (never 0 by assumption). */
  perRefUsd?: number;
  /** What `priceUsd` is: a published per-image price, a vendor tokens-per-image table × token price, derived
   *  from megapixels, or unverified (shown as "price list from {factsAsOf}"). */
  priceBasis: 'per_image' | 'per_token_table' | 'per_megapixel' | 'unverified';
  /** ISO date the prices and caps were last checked against the vendor / OpenRouter. */
  factsAsOf: string;
  /** Where each quality grade comes from (a board + rank, or "our judgement"). */
  gradeSources?: Partial<Record<'text' | 'pages' | 'edit', string>>;
  /** The day it came out (YYYY-MM-DD; the vendor's changelog, else OpenRouter's listing). Orders the picker, ends "New". */
  releasedOn: string;
  /** Thinking the vendor bills on top of the per-image price (Nano Banana 2.1 and 3). */
  thinking?: ImageThinking;
}

export type ThinkingLevel = 'minimal' | 'medium' | 'high';

/**
 * The levels each route takes for Nano Banana 2.1 and 3, and the one it uses when a request names none. They differ:
 * Google draws at 'medium' unless told otherwise and lists no way to turn thinking off; OpenRouter lists no 'medium' at
 * all, starts at 'minimal', and also lists 'none'. A level is only ever sent on a route that lists it.
 */
export const THINKING_LEVELS: Record<ImageRoute, { levels: readonly ThinkingLevel[]; defaultLevel: ThinkingLevel; source: string; readOn: string }> = {
  gemini: { levels: ['minimal', 'medium', 'high'], defaultLevel: 'medium', source: 'ai.google.dev/gemini-api/docs/image-generation', readOn: '2026-12-29' },
  openrouter: { levels: ['minimal', 'high'], defaultLevel: 'minimal', source: 'openrouter.ai/api/v1/models, reasoning.supported_efforts', readOn: '2026-12-29' }
};

/**
 * Nano Banana 2.1 and 3 think before they draw, and the thinking is billed as text output on top of the image (Google's
 * pricing page: "$7.50 (text and thinking)"). Google publishes no thinking tokens per image, so `tokens` is OUR
 * JUDGEMENT: 1,000 is a round figure above the few hundred that Nano Banana Pro's measured price ($0.138 against a
 * $0.1344 list, docs/SOLUTION_LOG.md) leaves room for. It is in every quote, on every route; what a call really used is
 * measured from the answer and is what is charged.
 */
export interface ImageThinking {
  /** The level sent on each route, one THINKING_LEVELS lists for it. A route left out sends none: its own default draws. */
  send: Partial<Record<ImageRoute, ThinkingLevel>>;
  /** Tokens allowed for in a quote, per image. */
  tokens: number;
  /** USD per 1M tokens, to price the allowance and to measure a Google-direct answer. */
  perM: { input: number; text: number; image: number };
}

const NANO_BANANA_RATES = { input: 1.5, text: 7.5, image: 30 } as const;
/** What a quote adds for thinking, provider USD per image (0 for a model that bills none). */
export const thinkingUsd = (spec: Pick<ImageModelSpec, 'thinking'> | undefined): number =>
  spec?.thinking ? Math.round(spec.thinking.tokens * spec.thinking.perM.text) / 1_000_000 : 0;
/** The level to send with a drawing on this route, or undefined to send none. The one place a sender reads it from. */
export const thinkingLevelFor = (spec: Pick<ImageModelSpec, 'thinking'> | undefined, route: ImageRoute): ThinkingLevel | undefined => spec?.thinking?.send[route];

const GEMINI_ASPECTS_FULL: AspectRatio[] = ['1:1', '1:4', '1:8', '2:3', '3:2', '3:4', '4:1', '4:3', '4:5', '5:4', '8:1', '9:16', '16:9', '21:9'];
const GEMINI_ASPECTS_PRO: AspectRatio[] = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9'];
const GPT_IMAGE_ASPECTS: AspectRatio[] = ['1:1', '3:2', '2:3', '4:3', '3:4', '16:9', '9:16', '21:9'];
/** OpenRouter lists 4:5 and 5:4 for GPT Image 2.6 (2026-12-28), so it can draw a comic's 4:5 pages. */
const GPT_IMAGE_26_ASPECTS: AspectRatio[] = [...GPT_IMAGE_ASPECTS, '4:5', '5:4'];

/** OpenRouter's fixed-size 2.6 transport. The OpenAI cost calculator (gptImage26OutputTokens below) gives 1,756 output
 * tokens for a high-quality 1024px square and 1,775 for a 4:5 page, the most any of our shapes takes: the 1K estimate.
 * The per-image number is an output estimate; image/text inputs are billed separately.
 */
const GPT_IMAGE_26_COMMON = {
  vendor: 'openai',
  lifecycle: 'experimental',
  refs: { total: 16, characters: 4, objects: 12, style: 0 },
  aspects: GPT_IMAGE_26_ASPECTS,
  earlierShapes: { '4:5': '3:4', '5:4': '4:3' },
  resolutions: ['1K'],
  fixedResolution: '1K',
  text: 'good',
  pages: 'good',
  edit: 'good',
  priceUsd: { '1K': 0.05325 },
  priceBasis: 'per_token_table',
  outputTokenEstimate: 1775,
  tokenRateCeilings: { input_image: 0.000008, input_text: 0.000005, output_image: 0.00003 },
  fixedQuality: 'high',
  factsAsOf: '2026-12-28',
  releasedOn: '2026-11-04',
  pickable: true,
  api: { openrouter: 'images' },
  timeoutMs: 240_000
} satisfies Omit<ImageModelSpec, 'id' | 'label' | 'nickname' | 'routes' | 'latencySec' | 'blurb'>;

export const IMAGE_MODELS: ImageModelSpec[] = [
  {
    // Google's model page, pricing page and image guide, and OpenRouter's image list, all read 2026-12-28.
    id: 'nano-banana-3',
    label: 'Gemini Nano Banana 3',
    nickname: 'Nano Banana 3',
    vendor: 'google',
    routes: { openrouter: 'google/gemini-nano-banana-3', gemini: 'gemini-nano-banana-3' },
    lifecycle: 'ga',
    refs: { total: 14, characters: 4, objects: 10, style: 0 },
    aspects: GEMINI_ASPECTS_FULL,
    // It also makes 8K ($0.3402). Left out on purpose: no comic page is printed or read that large, and no tier sells it.
    resolutions: ['1K', '2K', '4K'],
    // Too new for the boards we cite: rated level with the model it follows until one lists it.
    text: 'good',
    pages: 'good',
    edit: 'excellent',
    gradeSources: { text: 'our judgement', pages: 'our judgement', edit: 'our judgement' },
    priceUsd: { '1K': 0.0336, '2K': 0.0504, '4K': 0.113 },
    priceBasis: 'per_token_table',
    // Approximate: Google's image guide says each reference is read as 1,120 input tokens, at $1.50 per 1M. Its pricing
    // page gives no figure per image (read 2026-12-29).
    perRefUsd: 0.0017,
    factsAsOf: '2026-12-28',
    releasedOn: '2026-12-08',
    // Google's own default, set on purpose so it can't move under us; OpenRouter lists no 'medium', so its default.
    thinking: { send: { gemini: 'medium', openrouter: 'minimal' }, tokens: 1000, perM: NANO_BANANA_RATES },
    pickable: true,
    api: { openrouter: 'chat', gemini: 'chat' },
    latencySec: 25,
    // Google: a 4K image at the high level can take minutes. We never ask for that level (`thinking.send`).
    timeoutMs: 240_000,
    // Its page: maxOutputTokens is not supported, and temperature and topP are deprecated.
    unsupported: ['seed', 'temperature', 'topP', 'top_p', 'maxOutputTokens', 'max_tokens'],
    blurb: 'The everyday choice: pages up to 4K, and careful edits.'
  },
  {
    id: 'nano-banana-2.1',
    label: 'Gemini Nano Banana 2.1',
    nickname: 'Nano Banana 2.1',
    vendor: 'google',
    routes: { openrouter: 'google/gemini-nano-banana-2.1', gemini: 'gemini-nano-banana-2.1' },
    lifecycle: 'ga',
    refs: { total: 14, characters: 4, objects: 10, style: 0 },
    aspects: GEMINI_ASPECTS_FULL,
    resolutions: ['1K', '2K', '4K'],
    // AA text rendering #5, AA Edit #4, LMArena edit #5 (2026-10-22). Pages: no board measures page composition.
    text: 'good',
    pages: 'good',
    edit: 'excellent',
    gradeSources: { text: 'AA text rendering #5 (2026-10-22)', pages: 'our judgement', edit: 'AA Edit #4 · LMArena edit #5 (2026-10-22)' },
    // Google pricing page: 1120 / 1680 tokens × $30/M. 4K is $0.113 on one Google page and $0.076 on another; we
    // quote the higher (models.md §1.6).
    priceUsd: { '1K': 0.0336, '2K': 0.0504, '4K': 0.113 },
    priceBasis: 'per_token_table',
    // Approximate: the default image size on Google's media resolution page (1,120 tokens) at its $1.50 per 1M input
    // (read 2026-12-29). No figure per image is published.
    perRefUsd: 0.0017,
    factsAsOf: '2026-12-28',
    releasedOn: '2026-10-06',
    // No level is sent: the request stays exactly as it was, and each route draws at its own default.
    thinking: { send: {}, tokens: 1000, perM: NANO_BANANA_RATES },
    pickable: true,
    api: { openrouter: 'chat', gemini: 'chat' },
    latencySec: 20,
    timeoutMs: 150_000,
    unsupported: ['seed', 'temperature'],
    blurb: 'The everyday choice before Nano Banana 3, at the same price.'
  },
  {
    id: 'nano-banana-pro',
    label: 'Gemini 3 Pro Image',
    nickname: 'Nano Banana Pro',
    vendor: 'google',
    routes: { openrouter: 'google/gemini-3-pro-image', gemini: 'gemini-3-pro-image' },
    lifecycle: 'ga',
    refs: { total: 14, characters: 5, objects: 6, style: 3 },
    aspects: GEMINI_ASPECTS_PRO,
    resolutions: ['1K', '2K', '4K'],
    // Ranks below Nano Banana 2.1 on every board in models.md §1.2 (AA text rendering #12 vs #5), so it is no
    // longer rated above it. Its edge is capacity: 5 characters + a separate style-reference class.
    text: 'good',
    pages: 'good',
    edit: 'good',
    gradeSources: { text: 'AA text rendering #12 (2026-10-22)', pages: 'our judgement', edit: 'AA Edit #16 · LMArena edit #13 (2026-10-22)' },
    // Google pricing page: 1120 tokens × $120/M = $0.1344 at 1K and 2K (models.md §1.1 #2); observed
    // $0.134–0.138 (§1.3). The list figure is stored unrounded so a quote never under-reads it (§2.3).
    priceUsd: { '1K': 0.1344, '2K': 0.1344, '4K': 0.24 },
    priceBasis: 'per_token_table',
    perRefUsd: 0.0011, // 560 tokens per reference image [G]
    factsAsOf: '2026-10-22',
    pickable: true,
    api: { openrouter: 'chat', gemini: 'chat' },
    latencySec: 35,
    timeoutMs: 210_000,
    unsupported: ['seed', 'temperature'],
    releasedOn: '2026-05-28',
    blurb: 'For a big cast: one more character per image, plus separate style pictures.'
  },
  {
    id: 'nano-banana-2',
    label: 'Gemini 3.1 Flash Image',
    nickname: 'Nano Banana 2',
    vendor: 'google',
    routes: { openrouter: 'google/gemini-3.1-flash-image', gemini: 'gemini-3.1-flash-image' },
    lifecycle: 'deprecated',
    replacement: 'nano-banana-3',
    refs: { total: 14, characters: 4, objects: 10, style: 0 },
    aspects: GEMINI_ASPECTS_FULL,
    resolutions: ['512', '1K', '2K', '4K'],
    text: 'good',
    pages: 'good',
    edit: 'good',
    gradeSources: { text: 'AA text rendering #11 (2026-10-22)', pages: 'our judgement', edit: 'AA Edit #12 · LMArena edit #14 (2026-10-22)' },
    priceUsd: { '512': 0.045, '1K': 0.067, '2K': 0.101, '4K': 0.151 },
    perRefUsd: 0.0006, // approximate: 1,120 tokens at Google's $0.50 per 1M input (read 2026-12-29)
    priceBasis: 'per_token_table',
    factsAsOf: '2026-10-21',
    pickable: false, // existing comics only
    latencySec: 20,
    timeoutMs: 150_000,
    unsupported: ['seed', 'temperature'],
    releasedOn: '2026-05-28',
    blurb: 'An earlier Google model. Only comics already drawn with it still use it.'
  },
  {
    id: 'nano-banana-lite',
    label: 'Gemini 3.1 Flash Lite Image',
    nickname: 'Nano Banana Lite',
    vendor: 'google',
    routes: { openrouter: 'google/gemini-3.1-flash-lite-image', gemini: 'gemini-3.1-flash-lite-image' },
    lifecycle: 'ga',
    // No character-resemblance support — fine for style swatches, not for cast.
    refs: { total: 14, characters: 0, objects: 14, style: 0 },
    aspects: GEMINI_ASPECTS_FULL,
    resolutions: ['1K'],
    text: 'basic',
    pages: 'basic',
    edit: 'basic',
    gradeSources: { text: 'AA text rendering #14 (2026-10-22)', pages: 'our judgement', edit: 'AA Edit #32 (2026-10-22)' },
    priceUsd: { '1K': 0.0336 },
    perRefUsd: 0.0003, // approximate: 1,120 tokens at Google's $0.25 per 1M input (read 2026-12-29)
    priceBasis: 'per_token_table',
    factsAsOf: '2026-10-21',
    pickable: false, // not used by any default
    latencySec: 10,
    timeoutMs: 90_000,
    unsupported: ['seed', 'temperature'],
    releasedOn: '2026-06-30',
    blurb: 'Fast and cheap, but it cannot keep a character the same from page to page.'
  },
  {
    ...GPT_IMAGE_26_COMMON,
    id: 'gpt-image-2.6-sunburst',
    label: 'OpenAI GPT Image 2.6 Sunburst',
    nickname: 'GPT Image 2.6 Sunburst',
    routes: { openrouter: 'openai/gpt-image-2.6-sunburst' },
    edit: 'excellent',
    gradeSources: { text: 'our judgement', pages: 'our judgement', edit: 'our judgement (OpenAI recommends it for detailed edits)' },
    latencySec: 24,
    blurb: 'Detailed scenes and careful edits from reference pictures. Runs through OpenRouter.'
  },
  {
    ...GPT_IMAGE_26_COMMON,
    id: 'gpt-image-2.6-flare',
    label: 'OpenAI GPT Image 2.6 Flare',
    nickname: 'GPT Image 2.6 Flare',
    routes: { openrouter: 'openai/gpt-image-2.6-flare' },
    gradeSources: { text: 'our judgement', pages: 'our judgement', edit: 'our judgement' },
    latencySec: 15,
    blurb: 'Quicker than Sunburst, for trying ideas on a panel or a page. Runs through OpenRouter.'
  },
  {
    id: 'gpt-image-2.5',
    label: 'OpenAI GPT Image 2.5 Sunburst',
    nickname: 'GPT Image 2.5',
    vendor: 'openai',
    routes: { openrouter: 'openai/gpt-image-2.5-sunburst' },
    lifecycle: 'experimental',
    refs: { total: 16, characters: 4, objects: 12, style: 0 },
    // No 4:5 through OpenRouter (models.md §1.1 #5).
    aspects: GPT_IMAGE_ASPECTS,
    // The transport takes no resolution parameter: output is a fixed size per aspect (1024² / 1024×1536).
    resolutions: [],
    text: 'excellent',
    pages: 'good',
    edit: 'excellent',
    gradeSources: { text: 'AA text rendering #2 (2026-10-22)', pages: 'our judgement', edit: 'AA Edit #1 · LMArena edit #1 (2026-10-22)' },
    // Pinned to quality 'max' — the level the boards measured. $0.2107 per 1024² image in output tokens (OpenAI
    // calculator, matched by AA's $210.72/1k). 2:3 at 1024×1536 is ≈$0.1646 (output only; reference input unpriced).
    // Basis: OpenAI calculator token factor (max = 96) × $30/M output tokens — a token table, not a published
    // per-image price; reference input is unpriced, so totals are estimates (models.md §1.6 #1, §3.5 ex. 3, §3.6 C).
    priceUsd: { '1K': 0.2107 },
    outputTokenEstimate: 7024,
    priceBasis: 'per_token_table',
    fixedQuality: 'max',
    factsAsOf: '2026-10-22',
    // Hidden until the Images-API transport exists and the owner's smoke test (models.md §2.6 D2) passes.
    pickable: false,
    api: { openrouter: 'images' },
    latencySec: 24,
    timeoutMs: 240_000,
    releasedOn: '2026-09-09',
    blurb: 'Quality leader on every public board. Slow, about 6× the price, and no 4:5 pages. Experimental in Comic Studio.'
  },
  {
    id: 'gpt-image-2.5-flare',
    label: 'OpenAI GPT Image 2.5 Flare',
    nickname: 'GPT Image 2.5 Flare',
    vendor: 'openai',
    routes: { openrouter: 'openai/gpt-image-2.5-flare' },
    lifecycle: 'experimental',
    refs: { total: 16, characters: 4, objects: 12, style: 0 },
    aspects: GPT_IMAGE_ASPECTS,
    resolutions: [],
    text: 'excellent',
    pages: 'good',
    edit: 'excellent',
    gradeSources: { text: 'AA text rendering #3 (2026-10-22)', pages: 'our judgement', edit: 'AA Edit #2 · LMArena edit #2 (2026-10-22)' },
    // Same basis as Sunburst: OpenAI calculator, output tokens only; reference input unpriced → totals are estimates.
    priceUsd: { '1K': 0.2107 },
    outputTokenEstimate: 7024,
    priceBasis: 'per_token_table',
    fixedQuality: 'max',
    factsAsOf: '2026-10-22',
    pickable: false, // same gating as Sunburst (D2)
    api: { openrouter: 'images' },
    latencySec: 15,
    timeoutMs: 240_000,
    releasedOn: '2026-09-09',
    blurb: '#2 on every public board and faster than Sunburst (p50 15 s). Same price and limits. Experimental in Comic Studio.'
  },
  {
    id: 'flux-3',
    label: 'FLUX.3 Image',
    nickname: 'FLUX.3',
    vendor: 'bfl',
    routes: { openrouter: 'black-forest-labs/flux-3-image' },
    lifecycle: 'experimental',
    refs: { total: 10, characters: 4, objects: 6, style: 0 },
    aspects: ['21:9', '16:9', '3:2', '4:3', '5:4', '1:1', '4:5', '3:4', '2:3', '9:16'],
    // No 4K: the provider caps output at 4,194,304 px whenever references are sent (models.md §1.4 #16/17, §1.6 #7),
    // and every comic image carries references. nearestResolution snaps a 4K tier request to 2K instead of failing.
    resolutions: ['1K', '2K'],
    text: 'good',
    pages: 'basic',
    edit: 'good',
    gradeSources: { text: 'AA text rendering #10 (2026-10-22)', pages: 'our judgement', edit: 'our judgement (not on an edit board, 2026-10-22)' },
    priceUsd: { '1K': 0.048, '2K': 0.1 },
    priceBasis: 'per_image',
    factsAsOf: '2026-10-22',
    // Removed from the picker (models.md §2.2): unpinnable `latest`, ≤ 4 MP with references, and BFL's service
    // terms allow training on inputs and outputs. The entry stays so any comic drawn with it still resolves.
    pickable: false,
    latencySec: 25,
    timeoutMs: 150_000,
    releasedOn: '2026-10-01',
    blurb: 'Painterly, cinematic frames. Weaker at multi-panel pages. Experimental.'
  },
  {
    id: 'seedream-5-pro',
    label: 'Seedream 5.0 Pro',
    nickname: 'Seedream 5 Pro',
    vendor: 'bytedance',
    routes: { openrouter: 'bytedance-seed/seedream-5-0-pro' },
    lifecycle: 'experimental',
    refs: { total: 10, characters: 4, objects: 6, style: 0 }, // vendor cap 10 (models.md §1.1 #13)
    aspects: ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9'],
    resolutions: ['1K', '2K'],
    text: 'basic',
    pages: 'good',
    edit: 'good',
    gradeSources: { text: 'AA text rendering #17 (2026-10-22)', pages: 'our judgement', edit: 'AA Edit #8 · LMArena multi-image edit #6 (2026-10-22)' },
    // OpenRouter endpoint price: $0.045 at 1K. 2K is omitted until the "high_resolution" variant mapping is verified
    // (quotes for 2K have no number). Hidden until the watermark check (models.md §2.6 D3) passes.
    priceUsd: { '1K': 0.045 },
    priceBasis: 'per_image',
    perRefUsd: 0.003,
    factsAsOf: '2026-10-22',
    pickable: false,
    latencySec: 58,
    timeoutMs: 150_000,
    releasedOn: '2026-08-12',
    blurb: 'Manga and anime looks from several reference pictures. Slow: about a minute an image.'
  },
  {
    id: 'nano-banana-legacy',
    label: 'Gemini 2.5 Flash Image',
    nickname: 'Nano Banana (legacy)',
    vendor: 'google',
    routes: { openrouter: 'google/gemini-2.5-flash-image', gemini: 'gemini-2.5-flash-image' },
    lifecycle: 'deprecated',
    // Shuts down 2027-03-15 (shared/imageModelLifecycle.ts). Google names Lite as the replacement, but Lite cannot hold
    // characters. `replacement` is DISPLAY-ONLY: no code path may resolve a locked id to its replacement (models.md
    // §3.4 item 7.2).
    replacement: 'nano-banana-3',
    refs: { total: 3, characters: 2, objects: 1, style: 0 },
    aspects: GEMINI_ASPECTS_PRO,
    resolutions: [],
    text: 'basic',
    pages: 'basic',
    edit: 'good',
    gradeSources: { text: 'AA text rendering #56 (2026-10-22)', pages: 'our judgement', edit: 'our judgement (AA Edit #53; edits of old projects still work)' },
    priceUsd: { '1K': 0.039 },
    perRefUsd: 0.0007, // approximate, at most: 258 tokens a 768 px tile at Google's $0.30 per 1M input (read 2026-12-29)
    priceBasis: 'per_token_table',
    factsAsOf: '2026-10-21',
    pickable: false, // existing comics only
    latencySec: 12,
    timeoutMs: 90_000,
    releasedOn: '2025-10-02',
    blurb: 'An early Google model (3 reference pictures at most). Only comics already drawn with it still use it.'
  }
];

// ── GPT Image 2.6 output tokens (OpenAI's own cost calculator) ───────────────

export type GptImageQuality = 'low' | 'medium' | 'high' | 'xhigh' | 'max';
const GPT_26_FACTOR: Record<GptImageQuality, number> = { low: 16, medium: 24, high: 48, xhigh: 64, max: 96 };
const GPT_26_MULTIPLIER: Record<GptImageQuality, number> = { low: 4.2, medium: 3.3, high: 1, xhigh: 1, max: 1 };
/** Half to even, as the calculator rounds. */
const roundHalfEven = (n: number): number => {
  const f = Math.floor(n);
  return n - f === 0.5 ? f + (f % 2) : Math.round(n);
};
/**
 * Image output tokens of one GPT Image 2.6 picture, the arithmetic of the calculator on OpenAI's image generation page
 * (read 2026-12-28). Output only: the prompt and any reference pictures are billed on top, by the token.
 */
export const gptImage26OutputTokens = (quality: GptImageQuality, w: number, h: number): number => {
  const long = GPT_26_FACTOR[quality];
  const short = roundHalfEven(long / (Math.max(w, h) / Math.min(w, h)));
  return Math.ceil(Math.ceil((long * short * (2_000_000 + w * h)) / 4_000_000) * GPT_26_MULTIPLIER[quality]);
};
/** The pixels OpenRouter gives a bare aspect ratio: 1:1 is 1024 square, anything else has a 1536 px long edge. */
export const gptImageSize = (aspect: AspectRatio): { w: number; h: number } => {
  const [a, b] = String(aspect).split(':').map(Number);
  if (!(a > 0 && b > 0) || a === b) return { w: 1024, h: 1024 };
  const short = Math.max(16, Math.ceil((1536 * Math.min(a, b)) / Math.max(a, b) / 16) * 16);
  return a > b ? { w: 1536, h: short } : { w: short, h: 1536 };
};

/** Models a user may pick (hidden entries stay resolvable for the comics locked to them). */
export const pickableImageModels = (): ImageModelSpec[] => IMAGE_MODELS.filter((m) => m.pickable);

export const getImageModel = (id?: string): ImageModelSpec | undefined =>
  id ? IMAGE_MODELS.find((m) => m.id === id || Object.values(m.routes).includes(id)) : undefined;

/** The vendor's shutdown on record for a registry model (it may still be ahead), or undefined. */
export const modelRetirement = (spec: ImageModelSpec): ImageModelRetirement | undefined =>
  imageModelRetirement(spec.routes.gemini) ?? imageModelRetirement(spec.routes.openrouter);

/** How long a model carries the "New" mark after it came out. */
export const NEW_MODEL_DAYS = 60;
/** "New" ends by date: nobody has to remember to take it off. */
export const isNewImageModel = (spec: Pick<ImageModelSpec, 'releasedOn'>, now: number = Date.now()): boolean => {
  const out = Date.parse(`${spec.releasedOn}T00:00:00Z`);
  return Number.isFinite(out) && now >= out && now < out + NEW_MODEL_DAYS * 86_400_000;
};
/** Newest first (ties keep the registry's order). */
export const byNewestModel = (a: Pick<ImageModelSpec, 'releasedOn'>, b: Pick<ImageModelSpec, 'releasedOn'>): number => b.releasedOn.localeCompare(a.releasedOn);

// ── The everyday model (the default new comics and new images start on) ──────

/** Models every plan may use, newest first: the same list price, so moving between them never costs more. */
export const EVERYDAY_IMAGE_MODELS: readonly string[] = ['nano-banana-3', 'nano-banana-2.1'];
/** What new comics start on unless the owner's switch (COMIC_DEFAULT_IMAGE_MODEL) says otherwise. */
export const BUILT_IN_DEFAULT_IMAGE_MODEL = 'nano-banana-3';

let defaultModelId: string = BUILT_IN_DEFAULT_IMAGE_MODEL;

/** The model new comics and new images start on. A comic that has been drawn keeps its own (shared/comic/modelLock.ts). */
export const defaultImageModelId = (): string => defaultModelId;

/**
 * Set the default. The server reads COMIC_DEFAULT_IMAGE_MODEL at start (server/src/comic/defaultModel.ts) and tells the
 * client with the price sheet, so both quote and draw on the same model. Only an everyday model that is still served
 * can be the default; anything else (unknown, dearer, shut down) is refused and the built-in one stays.
 */
export const setDefaultImageModel = (id: string | null | undefined, now: number = Date.now()): boolean => {
  const spec = getImageModel(typeof id === 'string' ? id.trim() : undefined);
  const ok = !!spec && EVERYDAY_IMAGE_MODELS.includes(spec.id) && !Object.values(spec.routes).some((r) => isShutDown(r, now));
  defaultModelId = ok ? spec.id : BUILT_IN_DEFAULT_IMAGE_MODEL;
  return ok;
};

/** True for a model every plan may draw with (the default, and the one before it). */
export const isEverydayImageModel = (id: string | undefined): boolean => {
  const spec = getImageModel(id);
  return !!spec && EVERYDAY_IMAGE_MODELS.includes(spec.id);
};
/** The everyday model to step back to when `id` is refused for a key, or undefined (it is already the last one). */
export const previousEverydayModel = (id: string): ImageModelSpec | undefined => {
  const at = EVERYDAY_IMAGE_MODELS.indexOf(id);
  return at < 0 ? undefined : getImageModel(EVERYDAY_IMAGE_MODELS[at + 1]);
};

/**
 * The model to offer in place of `id` on a comic locked to it: the everyday model that followed it, or the named
 * replacement of one its vendor is retiring. Offer only, never a switch: the comic keeps its own model until its owner
 * picks another in the confirm (models.md §3.4). Undefined when there is nothing newer to say.
 */
export const successorOf = (id: string): ImageModelSpec | undefined => {
  const spec = getImageModel(id);
  if (!spec) return undefined;
  const at = EVERYDAY_IMAGE_MODELS.indexOf(spec.id);
  const next = getImageModel(at > 0 ? defaultImageModelId() : at < 0 && (spec.lifecycle === 'deprecated' || modelRetirement(spec)) ? spec.replacement : undefined);
  return next && next.pickable && next.id !== spec.id ? next : undefined;
};

/** Whether to mention that successor unasked: only while it is new, except on a retiring model, whose comic always hears. */
export const newerModelFor = (id: string, now: number = Date.now()): ImageModelSpec | undefined => {
  const next = successorOf(id);
  return next && (!EVERYDAY_IMAGE_MODELS.includes(getImageModel(id)!.id) || isNewImageModel(next, now)) ? next : undefined;
};

// ── Quality tiers ─────────────────────────────────────────────────────────────

export interface TierPreset {
  tier: QualityTier;
  label: string;
  blurb: string;
  model: string;
  pageRes: Resolution;
  sheetRes: Resolution;
  coverModel: string;
  coverRes: Resolution;
  /** Lettering the tier recommends when the user hasn't chosen. */
  lettering: LetteringMode;
}

/**
 * Owner decision 2026-10-22 (models.md §2.1): the Pro tier becomes Nano Banana 2.1 at 4K for pages and the cover
 * (2K sheets) — it ranks above Nano Banana Pro on every board and costs less. Off until the owner's real 4K check
 * (§2.6 D1: cost, pixel size, latency, storage) passes; while off, Pro stays Nano Banana Pro at 2K as today.
 * Flip here only (PROD STEPS); tierPresetsFor() exists so both shapes stay tested.
 */
export const PRO_TIER_4K = false;

// The everyday tiers read the default model each time they are asked, so the owner's switch reaches every quote and draw.
export const tierPresetsFor = (pro4k: boolean): Record<QualityTier, TierPreset> => ({
  draft: {
    tier: 'draft',
    label: 'Draft',
    blurb: 'Quick 1K pages to test the story. Re-render the keepers later.',
    get model() {
      return defaultImageModelId();
    },
    pageRes: '1K',
    sheetRes: '1K',
    get coverModel() {
      return defaultImageModelId();
    },
    coverRes: '1K',
    lettering: 'overlay'
  },
  standard: {
    tier: 'standard',
    label: 'Standard',
    blurb: 'Crisp 2K pages with consistent characters — the sweet spot.',
    get model() {
      return defaultImageModelId();
    },
    pageRes: '2K',
    sheetRes: '2K',
    get coverModel() {
      return defaultImageModelId();
    },
    coverRes: '2K',
    lettering: 'overlay'
  },
  pro: pro4k
    ? {
        tier: 'pro',
        label: 'Pro',
        get blurb() {
          return `${getImageModel(defaultImageModelId())!.nickname} at 4K for pages and the cover (2K character sheets): the same model, the sharpest print size.`;
        },
        get model() {
          return defaultImageModelId();
        },
        pageRes: '4K',
        sheetRes: '2K',
        get coverModel() {
          return defaultImageModelId();
        },
        coverRes: '4K',
        lettering: 'overlay'
      }
    : {
        tier: 'pro',
        label: 'Pro',
        // Honest copy: Pro holds 5 characters and a style-reference class; the boards rank Nano Banana 2.1 above it.
        blurb: 'Nano Banana Pro: holds up to 5 characters per page plus style references, at more than twice the price.',
        model: 'nano-banana-pro',
        pageRes: '2K',
        sheetRes: '2K',
        coverModel: 'nano-banana-pro',
        coverRes: '2K',
        // v5: overlay by default (in_art is an explicit opt-in). Existing docs keep their own format.lettering.
        lettering: 'overlay'
      }
});

export const TIER_PRESETS: Record<QualityTier, TierPreset> = tierPresetsFor(PRO_TIER_4K);

/** Style exploration is always cheap: small swatch boards on the everyday model. */
export const styleOptionModelId = (override?: string): string => (isEverydayImageModel(override) ? getImageModel(override)!.id : defaultImageModelId());
export const STYLE_OPTION_RES: Resolution = '1K';

/**
 * Ship 2 (pro plan §5.2 "ImageJobKind += 'panel'"): 'panel' is one panel of a page redrawn or drawn (fix_panel) — the
 * lock's model at the page tier one step down (PANEL_RES_STEP), with one QC run in the quote. K2a kept it in a separate
 * union until the server's exhaustive map (jobs.ts imageOperation) listed it; K2b folded it in.
 */
export type ImageJobKind = 'style_option' | 'sheet' | 'place' | 'page' | 'edit' | 'cover' | 'panel';
/** Alias kept for K2a's callers (every image job kind, 'panel' included). */
export type AnyImageJobKind = ImageJobKind;
export const PANEL_JOB_KIND = 'panel' as const;
/** A panel draws one resolution step below its page (2K → 1K, 4K → 2K; 1K and 512 stay). */
export const PANEL_RES_STEP: Readonly<Record<Resolution, Resolution>> = { '512': '512', '1K': '1K', '2K': '1K', '4K': '2K' };

export interface ResolvedImageJob {
  spec: ImageModelSpec;
  resolution: Resolution;
}

export const nearestResolution = (spec: ImageModelSpec, want: Resolution): Resolution => {
  if (spec.fixedResolution) return spec.fixedResolution;
  if (!spec.resolutions.length) return want;
  if (spec.resolutions.includes(want)) return want;
  const order: Resolution[] = ['512', '1K', '2K', '4K'];
  const wantIdx = order.indexOf(want);
  return spec.resolutions.reduce((best, r) =>
    Math.abs(order.indexOf(r) - wantIdx) < Math.abs(order.indexOf(best) - wantIdx) ? r : best
  );
};

/**
 * Which model + resolution a job runs on for a tier (an explicit override wins when it is usable).
 * With a lock (models.md §3.4 item 1) the spec is the locked model for EVERY kind, style swatches included;
 * the tier and the override only pick the resolution. A lock whose id the registry no longer knows falls
 * through to the unlocked resolution — the server's invariant (spec.id === doc.imageModel.modelId) then
 * refuses the job with MODEL_LOCKED before any provider call, so nothing is ever drawn on another model.
 */
export const resolveImageJob = (kind: AnyImageJobKind, tier: QualityTier, override?: string, lock?: ImageModelLock): ResolvedImageJob => {
  const preset = TIER_PRESETS[tier] || TIER_PRESETS.standard;
  const overrideSpec = getImageModel(override);
  const locked = lock ? getImageModel(lock.modelId) : undefined;
  if (locked) {
    const want: Resolution =
      kind === 'style_option'
        ? STYLE_OPTION_RES
        : kind === 'cover'
          ? preset.coverRes
          : kind === 'page' || kind === 'edit'
            ? preset.pageRes
            : kind === 'panel'
              ? PANEL_RES_STEP[preset.pageRes]
              : preset.sheetRes;
    return { spec: locked, resolution: nearestResolution(locked, want) };
  }
  if (kind === 'panel') {
    // Ship 2: the page's model (as a page job resolves it) one resolution step down.
    const spec = overrideSpec || getImageModel(preset.model)!;
    return { spec, resolution: nearestResolution(spec, PANEL_RES_STEP[preset.pageRes]) };
  }
  if (kind === 'style_option') {
    // A comic moved to the other everyday model (jobs.ts: its key was refused the newest) tests styles on that one too.
    const spec = getImageModel(styleOptionModelId(override))!;
    return { spec, resolution: nearestResolution(spec, STYLE_OPTION_RES) };
  }
  if (kind === 'cover') {
    const spec = overrideSpec || getImageModel(preset.coverModel)!;
    return { spec, resolution: nearestResolution(spec, preset.coverRes) };
  }
  const spec = overrideSpec || getImageModel(preset.model)!;
  const want = kind === 'page' || kind === 'edit' ? preset.pageRes : preset.sheetRes;
  return { spec, resolution: nearestResolution(spec, want) };
};

/** Closest supported aspect ratio to the requested one (by numeric ratio). */
export const nearestAspect = (spec: ImageModelSpec, want: AspectRatio): AspectRatio => {
  if (spec.aspects.includes(want)) return want;
  const value = (a: string) => {
    const [w, h] = a.split(':').map(Number);
    return w / h;
  };
  const target = Math.log(value(want));
  return spec.aspects.reduce((best, a) =>
    Math.abs(Math.log(value(a)) - target) < Math.abs(Math.log(value(best)) - target) ? a : best
  );
};

// ── Cost ─────────────────────────────────────────────────────────────────────

/** DreamStream's platform markup over provider cost (matches server pricingCatalog DEFAULT_MARKUP). */
export const PLATFORM_MARKUP = 1.3;
/** Vision QC pass per page (Flash-class model, one image in, small JSON out). */
export const QC_USD_PER_PAGE = 0.003;
/**
 * Handmade Books: the page check also reads the child's cover (the style board as "the artist's own drawing") — one
 * more image in the same vision call, about 1,100 input tokens on the reading model: about $0.0005 a checked page.
 */
export const HANDMADE_QC_EXTRA_USD = 0.0005;
/**
 * The longer page check on a directed redraw (owner decision 15; docs/features/direct.md § What was followed): a panel
 * redraw that drew the person's Panel sheet picks always runs the v2 check (acting per character and each panel's
 * framing), about 150–250 more output tokens on the reading model: about $0.0013 inside that redraw's quote.
 */
export const DIRECTED_CHECK_EXTRA_USD = 0.0013;
/** Writer/director text spend for planning a page (strong model). */
export const PLAN_USD_PER_PAGE = 0.012;
/** Writer call that proposes style directions when render_style_options has none (provider cost; P2-AMEND —
 *  single source for jobs.ts and the StylePanel quote). */
export const STYLE_DIRECTIONS_USD = 0.015;
/** The style-directions writer line as quoted to this user (markup unless BYOK), rounded like estimateJobs. */
export const styleDirectionsUsd = (byok = false): number => Math.round(STYLE_DIRECTIONS_USD * (byok ? 1 : PLATFORM_MARKUP) * 10000) / 10000;

/** The registry's price of one image: the vendor's per-image price plus the thinking billed on top of it. */
export const imagePriceUsd = (spec: ImageModelSpec, resolution: Resolution): number => {
  const direct = spec.priceUsd[resolution];
  if (typeof direct === 'number') return Math.round((direct + thinkingUsd(spec)) * 1_000_000) / 1_000_000;
  const values = Object.values(spec.priceUsd).filter((v): v is number => typeof v === 'number');
  return values.length ? Math.round((Math.max(...values) + thinkingUsd(spec)) * 1_000_000) / 1_000_000 : 0.1;
};

/**
 * What one reference picture is taken to cost while its maker publishes no price for it (GPT Image: input tokens at $8
 * per 1M, with no count per picture). Our judgement (pro plan §7, §9), not a price.
 */
export const REF_ALLOWANCE_USD = 0.004;

/**
 * About how many reference pictures each kind of drawing sends, for a quote that has no drawing to count yet. OUR
 * JUDGEMENT, from what prompts.ts attaches: a page sends two or three character sheets, the style picture, the page
 * before and its place; a cover the same cast and one drawn page; a sheet the person's photo and the style picture; an
 * edit the page and its cast; a panel its crop, its page and its cast. A style test sends none unless the person added
 * their own. Never more than the model takes (expectedRefs).
 */
const EXPECTED_REFS: Record<AnyImageJobKind, number> = { page: 5, cover: 5, sheet: 2, place: 1, edit: 3, panel: 4, style_option: 0 };
export const expectedRefs = (spec: Pick<ImageModelSpec, 'refs'>, kind: AnyImageJobKind): number => Math.min(EXPECTED_REFS[kind] ?? 0, Math.max(0, spec.refs.total));

/** What `count` reference pictures cost on `spec`: its price for one, else the allowance. Provider USD. */
export const referencesUsd = (spec: Pick<ImageModelSpec, 'perRefUsd'>, count: number): number => {
  const each = typeof spec.perRefUsd === 'number' && Number.isFinite(spec.perRefUsd) ? spec.perRefUsd : REF_ALLOWANCE_USD;
  return count > 0 ? Math.round(each * count * 1_000_000) / 1_000_000 : 0;
};

/** The registry's price of one comic drawing of this kind: the image, its thinking and the references it usually sends. */
export const imageJobUsd = (spec: ImageModelSpec, resolution: Resolution, kind: AnyImageJobKind): number =>
  Math.round((imagePriceUsd(spec, resolution) + referencesUsd(spec, expectedRefs(spec, kind))) * 10_000) / 10_000;

export interface SpendEstimate {
  usd: number;
  imageCount: number;
  model: string;
  lines: { label: string; count: number; usd: number }[];
}

/**
 * One image's provider price, with the references a drawing of this kind usually sends: the book's unit (live list or
 * observed median, never under the list; shared/comic/priceBook.ts) when a book is given and has a number, else the
 * registry's dated list.
 */
export const jobUnitUsd = (spec: ImageModelSpec, resolution: Resolution, kind: AnyImageJobKind, prices?: PriceBook): number => {
  if (prices) {
    let unit: number | null = null;
    try {
      unit = prices.unit(spec.id, resolution, kind).usd;
    } catch {
      unit = null;
    }
    if (typeof unit === 'number' && Number.isFinite(unit) && unit >= 0) return unit;
  }
  return imageJobUsd(spec, resolution, kind);
};

/** QC per checked image: the book's figure when given, else the constant. */
export const jobQcUsd = (prices?: Pick<PriceBook, 'qcUsd'>): number => (prices && Number.isFinite(prices.qcUsd) ? prices.qcUsd : QC_USD_PER_PAGE);

/**
 * The one image quote (docs/features/pricing.md): Σ (unit + one QC for page, edit and panel jobs) × count ×
 * PLATFORM_MARKUP unless BYOK, on the comic's lock / tier / override. `prices` is the user's PriceBook (the server's
 * per request, the client's from the price sheet): without it, the registry's dated list — byte for byte the old quote.
 */
export const estimateJobs = (
  jobs: { kind: AnyImageJobKind; count: number; label?: string }[],
  tier: QualityTier,
  /** `qcExtraUsd`: added to each checked image's QC (a handmade book's check reads its cover too: handmadeQcExtraUsd). */
  opts: { override?: string; byok?: boolean; lock?: ImageModelLock; prices?: PriceBook; qcExtraUsd?: number } = {}
): SpendEstimate => {
  const markup = opts.byok ? 1 : PLATFORM_MARKUP;
  const lines = jobs
    .filter((j) => j.count > 0)
    .map((j) => {
      const { spec, resolution } = resolveImageJob(j.kind, tier, opts.override, opts.lock);
      // Page, edit and (Ship 2) panel jobs carry one QC run each.
      const extra = typeof opts.qcExtraUsd === 'number' && Number.isFinite(opts.qcExtraUsd) && opts.qcExtraUsd > 0 ? opts.qcExtraUsd : 0;
      const per = jobUnitUsd(spec, resolution, j.kind, opts.prices) + (j.kind === 'page' || j.kind === 'edit' || j.kind === 'panel' ? jobQcUsd(opts.prices) + extra : 0);
      return {
        label: j.label || j.kind,
        count: j.count,
        usd: Math.round(per * j.count * markup * 10000) / 10000,
        model: spec.nickname
      };
    });
  const usd = Math.round(lines.reduce((s, l) => s + l.usd, 0) * 10000) / 10000;
  const imageCount = lines.reduce((s, l) => s + l.count, 0);
  const primary = lines.find((l) => l.label.includes('page')) || lines[0];
  return {
    usd,
    imageCount,
    model: (primary as { model?: string } | undefined)?.model || resolveImageJob('page', tier, opts.override, opts.lock).spec.nickname,
    lines: lines.map(({ label, count, usd: u }) => ({ label, count, usd: u }))
  };
};

// ── Reading a handmade book (text-priced; docs/features/handmade-books.md § Read) ──

/** The tokens one image costs a text model before any word (provider rules as documented; never under them). */
export const LEGACY_IMAGE_TOKENS = 1100;

/**
 * Input tokens of one w×h image for `model`. Gemini tiles an image in 768 px squares at 258 tokens each, with the high
 * media-resolution floor of 1120; Claude counts w·h/750 after fitting 1568 px and 1.15 MP; GPT counts 170 per 512 px
 * tile plus 85 after fitting 2048 and a 768 short side. Unknown models: the old flat 1100.
 */
export const imageTokensFor = (model: string, w: number, h: number): number => {
  if (!(w > 0 && h > 0) || !Number.isFinite(w) || !Number.isFinite(h)) return LEGACY_IMAGE_TOKENS;
  const id = (model || '').toLowerCase();
  if (id.includes('gemini')) {
    if (w <= 384 && h <= 384) return 258;
    return Math.max(1120, Math.ceil(w / 768) * Math.ceil(h / 768) * 258);
  }
  if (id.includes('claude') || id.startsWith('anthropic/')) {
    let s = Math.min(1, 1568 / Math.max(w, h));
    s = Math.min(s, Math.sqrt(1_150_000 / (w * h)));
    return Math.ceil((w * s * (h * s)) / 750);
  }
  if (id.includes('gpt') || id.startsWith('openai/')) {
    const f1 = Math.min(1, 2048 / Math.max(w, h));
    const f2 = Math.min(1, 768 / Math.min(w * f1, h * f1));
    return 85 + 170 * Math.ceil((w * f1 * f2) / 512) * Math.ceil((h * f1 * f2) / 512);
  }
  return LEGACY_IMAGE_TOKENS;
};

/**
 * Provider prices (USD per 1M tokens) of the reading model: the dearest model of the vision role's chain, so a quote
 * is never short. server/src/comic/textModels.ts lists the same figures (a test locks them).
 */
export const HANDMADE_READ_PRICES_PER_M = { input: 0.825, output: 4.125 } as const;
/** The reading model a quote sizes images for when the caller names none (the vision role's first choice). */
export const READING_MODEL_DEFAULT = 'google/gemini-3.8-flash';
/** The words around each call (instructions, schema). */
export const READ_PROMPT_TOKENS = 900;
/** What a page's reading writes on average (a dense handwritten page with its boxes), and its hard cap. */
export const PAGE_READ_OUT_TOKENS = 2800;
export const PAGE_READ_MAX_TOKENS = 6000;
/** The cover's reading (title, by-line box, figures, objects, an alt). */
export const COVER_READ_OUT_TOKENS = 1200;
export const COVER_READ_MAX_TOKENS = 3000;
/** The second look at unclear lines: one stacked strip image. */
export const STRIP_READ_IMAGE = { w: 1400, h: 1560 } as const;
export const STRIP_READ_OUT_TOKENS = 700;
export const STRIP_READ_MAX_TOKENS = 2000;
/** Lines one strip re-read looks at again, at most. */
export const STRIP_LINES_MAX = 12;
/** The order call: each page's first and last 30 words in, a ranked successor list out. */
export const ORDER_IN_TOKENS_PER_PAGE = 90;
export const ORDER_OUT_TOKENS_PER_PAGE = 60;
export const ORDER_MAX_TOKENS = 3000;

/** What one read has to do. Sizes are the flats' (the 2048 px text flat a page is read from). */
export interface HandmadeReadWork {
  pages: { w: number; h: number }[];
  cover?: { w: number; h: number } | null;
  /** The second look at unclear lines (asked for whenever a page is read). */
  strips: boolean;
  /** Story pages the order call orders (0 or 1: no call). */
  orderPages: number;
}

const readCallUsd = (inTokens: number, outTokens: number): number =>
  (inTokens * HANDMADE_READ_PRICES_PER_M.input + outTokens * HANDMADE_READ_PRICES_PER_M.output) / 1_000_000;

/**
 * The one quote of a read (the Read button, the server's gate and its re-check): provider cost of each call on the
 * reading model, × PLATFORM_MARKUP unless BYOK, rounded per line like estimateJobs. imageCount is 0 (no image is drawn).
 */
export const estimateHandmadeRead = (work: HandmadeReadWork, opts: { byok?: boolean; model?: string } = {}): SpendEstimate => {
  const model = opts.model || READING_MODEL_DEFAULT;
  const markup = opts.byok ? 1 : PLATFORM_MARKUP;
  const r4 = (v: number) => Math.round(v * markup * 10000) / 10000;
  const lines: SpendEstimate['lines'] = [];
  if (work.cover) lines.push({ label: 'Read the cover', count: 1, usd: r4(readCallUsd(imageTokensFor(model, work.cover.w, work.cover.h) + READ_PROMPT_TOKENS, COVER_READ_OUT_TOKENS)) });
  if (work.pages.length) {
    const usd = work.pages.reduce((sum, p) => sum + readCallUsd(imageTokensFor(model, p.w, p.h) + READ_PROMPT_TOKENS, PAGE_READ_OUT_TOKENS), 0);
    lines.push({ label: work.pages.length === 1 ? 'Read 1 page' : `Read ${work.pages.length} pages`, count: work.pages.length, usd: r4(usd) });
  }
  if (work.strips && work.pages.length) {
    lines.push({ label: 'Look again at unclear lines', count: 1, usd: r4(readCallUsd(imageTokensFor(model, STRIP_READ_IMAGE.w, STRIP_READ_IMAGE.h) + READ_PROMPT_TOKENS / 2, STRIP_READ_OUT_TOKENS)) });
  }
  if (work.orderPages > 1) {
    lines.push({ label: 'Put the pages in order', count: 1, usd: r4(readCallUsd(READ_PROMPT_TOKENS / 2 + work.orderPages * ORDER_IN_TOKENS_PER_PAGE, work.orderPages * ORDER_OUT_TOKENS_PER_PAGE + 150)) });
  }
  const usd = Math.round(lines.reduce((s, l) => s + l.usd, 0) * 10000) / 10000;
  return { usd, imageCount: 0, model: 'the reading model', lines };
};

// ── A handmade book's storyboard (text-priced; docs/features/handmade-books.md § Storyboard) ──

/**
 * Provider prices (USD per 1M tokens) of the storyboard's planner: the dearest model of the writer role's chain, so a
 * quote is never short. server/src/comic/textModels.ts lists the same figures (a test locks them).
 */
export const VERBATIM_PLAN_PRICES_PER_M = { input: 2, output: 10 } as const;
/** The instructions, the cast and the schema around each part. */
export const VERBATIM_PROMPT_TOKENS = 2400;
/** Each word of the book as the planner reads it (its segment ids, counts and the words themselves). */
export const VERBATIM_IN_TOKENS_PER_WORD = 5;
/** What the planner writes for a page (spans and drawn descriptions, never the words), with its thinking. */
export const VERBATIM_OUT_TOKENS_PER_PAGE = 560;
/** A part's reply cap (thinking included). */
export const VERBATIM_MAX_TOKENS = 9000;

/**
 * The one quote of a storyboard (its button, the server's gate and its re-check): the planner reading `words` words in
 * `parts` parts and arranging `pages` pages, provider cost × PLATFORM_MARKUP unless BYOK. A rare repair round is not in
 * the quote: the balance check before the storyboard starts asks for twice it (room for one repair a part, as for the
 * page plan), and what the calls cost settles to actuals.
 */
export const estimateVerbatimPlan = (words: number, pages: number, opts: { byok?: boolean; parts?: number } = {}): SpendEstimate => {
  const markup = opts.byok ? 1 : PLATFORM_MARKUP;
  const parts = Math.max(1, Math.floor(opts.parts ?? 1));
  const inTokens = parts * VERBATIM_PROMPT_TOKENS + Math.max(0, words) * VERBATIM_IN_TOKENS_PER_WORD;
  const outTokens = Math.max(1, pages) * VERBATIM_OUT_TOKENS_PER_PAGE + parts * 200;
  const usd = Math.round(((inTokens * VERBATIM_PLAN_PRICES_PER_M.input + outTokens * VERBATIM_PLAN_PRICES_PER_M.output) / 1_000_000) * markup * 10000) / 10000;
  return { usd, imageCount: 0, model: 'the story planner', lines: [{ label: pages === 1 ? 'Storyboard, 1 page' : `Storyboard, ${pages} pages`, count: 1, usd }] };
};

/** "≈ $0.42" style display (two decimals, at least $0.01 when non-zero). */
export const formatUsd = (usd: number): string => {
  if (!Number.isFinite(usd) || usd <= 0) return '$0.00';
  if (usd < 0.01) return '<$0.01';
  return `$${usd.toFixed(2)}`;
};

/** Per-page display price for a tier (with markup unless BYOK). */
// ── Aspect checks (one definition for the server check, the badges and the library) ──

/** |ln(actual w/h) − ln(target)| tolerance. */
export const ASPECT_TOLERANCE = 0.03;
const ASPECTS: AspectRatio[] = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9', '1:4', '4:1', '1:8', '8:1'];
/** '4:5' → 0.8 */
export const aspectRatioOf = (a: AspectRatio): number => {
  const [w, h] = String(a).split(':').map(Number);
  return w > 0 && h > 0 ? w / h : 1;
};
/** Unknown dimensions ⇒ true (never flag what we cannot measure). */
export const aspectMatches = (want: AspectRatio, w?: number, h?: number, tol = ASPECT_TOLERANCE): boolean => {
  if (!w || !h || !Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return true;
  return Math.abs(Math.log(w / h) - Math.log(aspectRatioOf(want))) <= tol;
};
/** Nearest known ratio for a size (old assets, badges: "came back 1:1"). */
export const aspectFromSize = (w: number, h: number): AspectRatio => {
  if (!(w > 0) || !(h > 0)) return '1:1';
  const target = Math.log(w / h);
  return ASPECTS.reduce((best, a) =>
    Math.abs(Math.log(aspectRatioOf(a)) - target) < Math.abs(Math.log(aspectRatioOf(best)) - target) ? a : best
  );
};

// ── Platform / safety cost constants ──

/** relayout_balloons {useVision:true} quote (one vision call; QC-priced). */
export const RELAYOUT_VISION_USD = QC_USD_PER_PAGE;
/** Platform-paid safety check estimates (never billed to the user; for logs/admin cost tiles). */
export const SAFETY_CHECK_USD = 0.0012; // ≤768 px image check
export const SAFETY_TEXT_USD = 0.0002; // text classifier, short input
/** Platform-owned library spend (no markup): image + analysis per asset. 0.15 when the model is unknown. */
export const libraryAssetCostUsd = (modelId: string, res: Resolution): number => {
  const spec = getImageModel(modelId);
  return spec ? Math.round((imagePriceUsd(spec, res) + QC_USD_PER_PAGE) * 10000) / 10000 : 0.15;
};

export const tierPagePrice = (tier: QualityTier, byok = false): number => {
  const { spec, resolution } = resolveImageJob('page', tier);
  return (imageJobUsd(spec, resolution, 'page') + QC_USD_PER_PAGE) * (byok ? 1 : PLATFORM_MARKUP);
};

/** Ship 2: per-panel display price for a tier (one panel one resolution step down + its QC; markup unless BYOK). */
export const tierPanelPrice = (tier: QualityTier, byok = false): number => {
  const { spec, resolution } = resolveImageJob('panel', tier);
  return (imageJobUsd(spec, resolution, 'panel') + QC_USD_PER_PAGE) * (byok ? 1 : PLATFORM_MARKUP);
};
