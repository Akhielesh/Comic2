// The one price book (models.md §2.3), shared by the server and the client (docs/features/pricing.md).
//
// `priceBookFromSources` turns a user's price sources — live list prices merged with the registry, that user's
// observed medians, observed vision-QC cost and the observed text rates — into the PriceBook every quote reads:
//   unit price      = max(list + thinking + perRefUsd × refs, observed median), the user's own median (n ≥ 3) before
//                     the platform's; null = no basis at all ("can't price yet"). `refs` left out of a comic quote means
//                     the number a drawing of that kind usually sends (models.ts expectedRefs), so every surface names
//                     one price; a model with no published price per reference uses REF_ALLOWANCE_USD;
//   QC per page     = max(observed median (n ≥ 5), QC_USD_PER_PAGE);
//   text rates      = the constants × max(1, observed factor) (server/src/comic/models/textRates.ts).
// Never under the list price or the constant: the observed figure only ever raises a quote. The markup
// (PLATFORM_MARKUP unless BYOK) is applied by the caller (estimateJobs, redrawQuote) or by `jobQuote()`, never inside
// `unit()`, so `unit()` is always the provider price.
//
// The server builds its book per request from the sources it loads (models/index.ts createPriceBook); the client
// builds the SAME book from the sources the server serves (GET /api/comic/models/prices → services/priceSheet.ts).
// So a Draw button, the Approve card it opens, the run and the credit card name one price.
//
// `basis` strings name dollar amounts: dollar views only (admins, own-key calls). A governed user's copy is worded
// from the numbers through the viewer's cost format, never by printing `basis` or a price `note`.

import type { Resolution } from './doc.js';
import type { CatalogPrice, PriceBasis } from './modelCatalog.js';
import type { PriceBook } from './modelLock.js';
import {
  HANDMADE_READ_PRICES_PER_M,
  PLAN_USD_PER_PAGE,
  PLATFORM_MARKUP,
  QC_USD_PER_PAGE,
  READING_MODEL_DEFAULT,
  REF_ALLOWANCE_USD,
  STYLE_DIRECTIONS_USD,
  defaultImageModelId,
  expectedRefs,
  getImageModel,
  imageTokensFor,
  isEverydayImageModel,
  thinkingUsd,
  type AnyImageJobKind,
  type ImageModelSpec,
  type SpendEstimate
} from './models.js';
import { STYLE_READ_SAMPLES_MAX } from './style/traits.js';

const round4 = (n: number) => Math.round(n * 10000) / 10000;
const isFiniteNumber = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const money = (n: number) => `$${round4(n)}`;

// ── §4.6 exact copy ───────────────────────────────────────────────────────────

/** Per-image price unpublished (billed per token, no vendor table). */
export const PRICE_UNPUBLISHED_COPY = "Price per image isn't published · you'll see the real cost after the first image";
/** OpenRouter publishes no price (empty `pricing[]`, e.g. Krea). */
export const NO_OPENROUTER_PRICE_COPY = "OpenRouter doesn't list a price for this model";

/** The registry's dated price list as catalog prices (the fallback when OpenRouter has nothing). */
export const registryPrices = (spec: ImageModelSpec): Partial<Record<Resolution, CatalogPrice>> => {
  const out: Partial<Record<Resolution, CatalogPrice>> = {};
  const note = `from our price list, ${spec.factsAsOf}`;
  const resolutions = spec.resolutions.length ? spec.resolutions : (['1K'] as Resolution[]);
  for (const r of resolutions) {
    const usd = spec.priceUsd[r];
    if (spec.priceBasis === 'unverified' || !isFiniteNumber(usd)) out[r] = { usd: null, basis: 'registry', note: PRICE_UNPUBLISHED_COPY };
    else out[r] = { usd, basis: 'registry', note };
  }
  return out;
};

// ── Text rates (what planning, style directions and translation really cost) ──

/** The text operations priced from observations (server/src/comic/models/textRates.ts). */
export type TextOpKind = 'plan' | 'style_directions' | 'translate';
export const TEXT_OP_KINDS: readonly TextOpKind[] = ['plan', 'style_directions', 'translate'];

/** Where one text rate came from. */
export interface TextRateBasis {
  source: 'observed' | 'floor';
  /** Observed: how many operations, and whose. */
  n?: number;
  scope?: 'you' | 'platform';
}

/**
 * Provider prices of the text steps, before markup. Each is the constant (or, for translation, the token estimate)
 * times the observed factor what those steps really cost, never below 1.
 */
export interface TextRates {
  /** Writing the page plan, per page. */
  planPerPageUsd: number;
  /** The writer call that proposes style directions when none are named. */
  styleDirectionsUsd: number;
  /** × the translation's token estimate (≥ 1). */
  translateFactor: number;
  basis?: Partial<Record<TextOpKind, TextRateBasis>>;
}

/** The constants: the floor and the fallback. */
export const FLOOR_TEXT_RATES: Readonly<TextRates> = Object.freeze({
  planPerPageUsd: PLAN_USD_PER_PAGE,
  styleDirectionsUsd: STYLE_DIRECTIONS_USD,
  translateFactor: 1
});

/** The floor constant behind each kind (the base an observed factor multiplies). */
export const TEXT_FLOOR_USD: Readonly<Record<Exclude<TextOpKind, 'translate'>, number>> = Object.freeze({
  plan: PLAN_USD_PER_PAGE,
  style_directions: STYLE_DIRECTIONS_USD
});

/** Well-formed text rates, never under the constants (anything missing or malformed reads as the floor). */
export const sanitizeTextRates = (value: unknown): TextRates => {
  const v = (value && typeof value === 'object' ? value : {}) as Partial<TextRates>;
  const atLeast = (x: unknown, floor: number) => (isFiniteNumber(x) && x > floor ? round4(x) : floor);
  const factor = isFiniteNumber(v.translateFactor) && v.translateFactor > 1 ? Math.round(v.translateFactor * 1000) / 1000 : 1;
  const basis: TextRates['basis'] = {};
  for (const kind of TEXT_OP_KINDS) {
    const b = (v.basis as Record<string, TextRateBasis> | undefined)?.[kind];
    if (b && (b.source === 'observed' || b.source === 'floor'))
      basis[kind] = { source: b.source, ...(isFiniteNumber(b.n) ? { n: b.n } : {}), ...(b.scope === 'you' || b.scope === 'platform' ? { scope: b.scope } : {}) };
  }
  return {
    planPerPageUsd: atLeast(v.planPerPageUsd, PLAN_USD_PER_PAGE),
    styleDirectionsUsd: atLeast(v.styleDirectionsUsd, STYLE_DIRECTIONS_USD),
    translateFactor: factor,
    ...(Object.keys(basis).length ? { basis } : {})
  };
};

/** The text rates a book carries (the floor without a book, or a book that has none). */
export const textRatesOf = (prices?: Pick<PriceBook, 'text'> | null): TextRates => (prices?.text ? sanitizeTextRates(prices.text) : FLOOR_TEXT_RATES);

const charged = (providerUsd: number, byok: boolean) => round4(providerUsd * (byok ? 1 : PLATFORM_MARKUP));

/**
 * Writer calls a whole plan can take at most: the pass, its one repair round and one targeted page-count repair (server
 * writer.ts completeStructured mustFix). Every planning quote states this bound (the Director's offer, the work plan's
 * row, the balance check, and the line beside "Draft it for me" / "Draft page plan"), so the bound they state is the
 * real one. A rewrite of chosen pages keeps its pages by id, so it never needs the count repair (REVISION_WRITER_PASSES).
 */
export const PLAN_WRITER_PASSES = 3;

/** Planning `pages` pages as quoted to this user (markup unless BYOK). */
export const planUsd = (pages: number, byok: boolean, prices?: Pick<PriceBook, 'text'> | null): number =>
  charged(textRatesOf(prices).planPerPageUsd * Math.max(1, Math.floor(pages) || 1), byok);

/** The style-directions writer line as quoted to this user (markup unless BYOK). */
export const styleDirectionsQuoteUsd = (byok: boolean, prices?: Pick<PriceBook, 'text'> | null): number => charged(textRatesOf(prices).styleDirectionsUsd, byok);

/**
 * One page re-check (one vision pass, QC-priced: the book's QC per page) as quoted to this user. `extraUsd` is what the
 * comic's own check adds (a handmade book's check reads its cover too: plan.ts handmadeQcExtraUsd), provider USD.
 */
export const recheckQuoteUsd = (byok: boolean, prices?: Pick<PriceBook, 'qcUsd'> | null, extraUsd = 0): number =>
  charged(
    (isFiniteNumber(prices?.qcUsd) && (prices!.qcUsd as number) >= QC_USD_PER_PAGE ? (prices!.qcUsd as number) : QC_USD_PER_PAGE) +
      (isFiniteNumber(extraUsd) && extraUsd > 0 ? extraUsd : 0),
    byok
  );

// ── The style read (docs/features/style-from-drawings.md § What I learned) ──

/** Each drawing is sent at this long edge (never upscaled). */
export const STYLE_READ_LONG_EDGE = 1536;
/** The size a drawing with no known size is priced at (a 3:4 sheet at the long edge: never short). */
export const STYLE_READ_DEFAULT_SIZE = { w: 1152, h: 1536 } as const;
/** The words around the call: instructions, the schema and the measured numbers (fenced as data). */
export const STYLE_READ_PROMPT_TOKENS = 1600;
/** What a read writes on average (medium, finish, up to 8 traits with alternatives and evidence boxes), and its cap. */
export const STYLE_READ_OUT_TOKENS = 1400;
export const STYLE_READ_MAX_TOKENS = 3200;

/** A drawing's size as the read sends it: fitted to STYLE_READ_LONG_EDGE, unknown sizes at the default sheet. */
export const styleReadSizeOf = (w?: number, h?: number): { w: number; h: number } => {
  if (!(isFiniteNumber(w) && isFiniteNumber(h) && w > 0 && h > 0)) return { ...STYLE_READ_DEFAULT_SIZE };
  const s = Math.min(1, STYLE_READ_LONG_EDGE / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
};

/**
 * The one quote of a style read (the Look card's Read button, the plan row, the Draft it for me line, the server's gate
 * and its re-check): one vision call over up to 8 drawings at the reading model's rates (the dearest model of the vision
 * role's chain, as for a handmade book's read), × PLATFORM_MARKUP unless BYOK. imageCount is 0: nothing is drawn.
 * No drawings: $0 and no line.
 */
export const estimateStyleRead = (samples: readonly { w?: number; h?: number }[], opts: { byok?: boolean; model?: string } = {}): SpendEstimate => {
  const sent = samples.slice(0, STYLE_READ_SAMPLES_MAX);
  if (!sent.length) return { usd: 0, imageCount: 0, model: 'the reading model', lines: [] };
  const model = opts.model || READING_MODEL_DEFAULT;
  const inTokens = sent.reduce((sum, s) => {
    const { w, h } = styleReadSizeOf(s.w, s.h);
    return sum + imageTokensFor(model, w, h);
  }, STYLE_READ_PROMPT_TOKENS);
  const provider = (inTokens * HANDMADE_READ_PRICES_PER_M.input + STYLE_READ_OUT_TOKENS * HANDMADE_READ_PRICES_PER_M.output) / 1_000_000;
  const usd = charged(provider, !!opts.byok);
  const label = sent.length === 1 ? 'Learn the style from your drawing' : `Learn the style from your ${sent.length} drawings`;
  return { usd, imageCount: 0, model: 'the reading model', lines: [{ label, count: 1, usd }] };
};

// ── The table read (docs/features/table-read.md) ──

/** The voice model a table read records with unless the server names another (COMIC_TTS_MODEL). */
export const TTS_MODEL_DEFAULT = 'gemini-3.8-flash-tts';
/** The provider bills audio at 25 tokens a second (its price list, 2026-12). */
export const TTS_AUDIO_TOKENS_PER_SECOND = 25;
/** The words around each line (its direction and framing), in tokens. */
export const TTS_PROMPT_TOKENS = 24;
/** Acted lines run longer than plain reading (pauses, whispers drawn out): the quote allows this much more audio. */
export const TTS_SECONDS_MARGIN = 1.25;
/** 2027-01-01 UTC: the 3.8 voice models' launch prices end and the list price applies. */
export const TTS_LIST_PRICE_FROM = Date.UTC(2027, 0, 1);

/**
 * Provider prices of a voice model (USD per 1M tokens: text in, audio out), from the provider's price list (2026-12).
 * The 3.8 models are at half price until TTS_LIST_PRICE_FROM; an unknown model is priced as the dearest.
 */
export const ttsRatesPerM = (model: string = TTS_MODEL_DEFAULT, at: number = Date.now()): { input: number; output: number } => {
  const id = String(model || '').replace(/^google\//, '');
  const launch = at < TTS_LIST_PRICE_FROM;
  if (id === 'gemini-3.8-flash-tts') return launch ? { input: 0.5, output: 9 } : { input: 1, output: 18 };
  if (id === 'gemini-3.8-flash-lite-tts') return launch ? { input: 0.5, output: 6 } : { input: 1, output: 12 };
  if (id === 'gemini-2.5-flash-preview-tts') return { input: 0.5, output: 10 };
  return { input: 1, output: 20 };
};

/** One recorded line's provider cost from what it used (the run settles each line with this). */
export const ttsCallUsd = (model: string, promptTokens: number, audioTokens: number, at: number = Date.now()): number => {
  const r = ttsRatesPerM(model, at);
  return (Math.max(0, promptTokens) * r.input + Math.max(0, audioTokens) * r.output) / 1_000_000;
};

/**
 * The one quote of a table read (the sheet's Approve, Update N lines, Do these lines again, the server's gate and its
 * re-check): each line's words in, its expected audio out (TTS_SECONDS_MARGIN over the reading time), at the voice
 * model's rates, × PLATFORM_MARKUP unless BYOK. imageCount is 0. No lines: $0 and no line.
 */
export const estimateTableRead = (work: readonly { chars: number; seconds: number }[], opts: { byok?: boolean; model?: string; at?: number; redo?: boolean } = {}): SpendEstimate => {
  if (!work.length) return { usd: 0, imageCount: 0, model: 'the voice cast', lines: [] };
  const model = opts.model || TTS_MODEL_DEFAULT;
  const provider = work.reduce(
    (sum, w) => sum + ttsCallUsd(model, Math.ceil(Math.max(0, w.chars) / 4) + TTS_PROMPT_TOKENS, Math.ceil(Math.max(0, w.seconds) * TTS_SECONDS_MARGIN * TTS_AUDIO_TOKENS_PER_SECOND), opts.at),
    0
  );
  const usd = charged(provider, !!opts.byok);
  const n = work.length;
  const label = opts.redo ? (n === 1 ? 'Record 1 line again' : `Record ${n} lines again`) : n === 1 ? 'Record 1 line' : `Record ${n} lines`;
  return { usd, imageCount: 0, model: 'the voice cast', lines: [{ label, count: n, usd }] };
};

// ── PriceBook ────────────────────────────────────────────────────────────────

export const OBSERVED_MIN_N = 3;
export const QC_OBSERVED_MIN_N = 5;
export const OBSERVED_WINDOW = 20;

/** What a quote can price: every comic image job kind, and 'image' for a standalone image (no QC, no observed kind). */
export type PricedKind = AnyImageJobKind | 'image';

export interface PriceBookRow {
  id: string;
  price: Partial<Record<Resolution, CatalogPrice>>;
  perRefUsd: number | null;
  fetchedAt?: { catalog?: string };
  stale?: boolean;
}

export interface ObservedMedian {
  modelId: string;
  kind: string;
  res: Resolution;
  n: number;
  medianUsd: number;
  minUsd: number;
  maxUsd: number;
  scope: 'you' | 'platform';
}

export interface PriceBookSources {
  rows: PriceBookRow[];
  observed?: ObservedMedian[];
  /** Observed vision-QC cost per page (kind 'qc' rows), used when n ≥ QC_OBSERVED_MIN_N and above the constant. */
  qc?: { medianUsd: number; n: number } | null;
  /** Observed text rates (absent = the constants). */
  text?: TextRates | null;
}

/**
 * The basis of a quote as data, next to the text. The text names dollar amounts, so it is for dollar views only
 * (admins, own-key calls); a governed user's copy must be worded from these fields through
 * costFormatterFor(ctx) / formatCostForUser, never by printing `basis` or a price `note`.
 */
export interface QuoteBasis {
  /** Which basis set the number: our observed median, the live list price, the registry's dated list, or none. */
  source: 'observed' | 'list' | 'registry' | 'none';
  /** Observed: how many calls, whose, and their range (provider cost per image). */
  n?: number;
  scope?: 'you' | 'platform';
  minUsd?: number;
  maxUsd?: number;
  /** The list price including thinking and reference cost (what an observed median was compared with, or was used). */
  listUsd?: number;
  /** The allowance for thinking inside `listUsd` (Nano Banana 2.1 and 3; our judgement, models.ts ImageThinking). */
  thinkingUsd?: number;
  /** Registry: the price list's date. */
  factsAsOf?: string;
  /** Live list: when OpenRouter's price was fetched. */
  fetchedAt?: string;
  /** References counted, what they added to the list basis, and whether their price is unpublished (our allowance). */
  refs?: number;
  refsUsd?: number;
  refsUnpriced?: boolean;
}

export interface PriceQuote {
  usd: number | null;
  /** Human-readable basis, e.g. "your last 4 pages: $0.043–$0.054; list $0.0336". Dollar views only. */
  basis: string;
  /** The same basis as data (every view; governed copy is worded from this). */
  basisDetail: QuoteBasis;
  list: { usd: number | null; basis: PriceBasis | 'none'; label: string; note?: string };
  observed?: ObservedMedian;
  /** Reference cost added to the list basis (0 when none; for a standalone image also when unpublished). */
  refsUsd: number;
  /** True when the per-reference price is unpublished: a comic quote then holds our allowance, a standalone image none. */
  refsUnpriced: boolean;
}

/** models.md §2.3 in full for one job: (unit + QC for page, edit and panel jobs) × PLATFORM_MARKUP unless BYOK. */
export interface JobQuote {
  /** What the user is charged (null = no basis: the UI shows no number). */
  usd: number | null;
  /** The provider price of the image (unit), before QC and markup. */
  providerUsd: number | null;
  /** QC added (page, edit and panel jobs only: one QC run each, as estimateJobs counts them). */
  qcUsd: number;
  markup: number;
  /** Dollar views only (see QuoteBasis). */
  basis: string;
  basisDetail: QuoteBasis & { qc?: { usd: number; source: 'observed' | 'default'; n?: number } };
}

export interface SharedPriceBook extends PriceBook {
  /** Any image job kind, Ship 2's 'panel' included: observed medians are matched by the exact kind. */
  quote(modelId: string, res: Resolution, kind: PricedKind, refs?: number): PriceQuote;
  jobQuote(modelId: string, res: Resolution, kind: PricedKind, opts?: { refs?: number; byok?: boolean }): JobQuote;
  /** Observed QC detail when it set the QC figure (above the constant). */
  qcObserved: { medianUsd: number; n: number } | null;
  /** The text rates this book quotes with (the constants when nothing was observed). */
  text: TextRates;
}

const kindNoun = (kind: string, n: number) => {
  const base = kind === 'style_option' ? 'style test' : kind === 'sheet' ? 'character sheet' : kind;
  return n === 1 ? base : `${base}s`;
};

const basisLabel = (p: CatalogPrice, fetchedAt?: string): string => {
  const when = fetchedAt ? `, ${fetchedAt}` : '';
  if (p.basis === 'openrouter_endpoint') return `OpenRouter price${when}`;
  if (p.basis === 'vendor_table') return `vendor token table via OpenRouter${when}`;
  if (p.basis === 'derived_mp') return `OpenRouter per-megapixel price${when}`;
  return p.note && p.note.startsWith('from our price list') ? p.note.replace('from our ', '') : 'price list';
};

/** Kinds a drawn image is checked after (one vision QC each). */
const checkedKind = (kind: PricedKind) => kind === 'page' || kind === 'edit' || kind === 'panel';

/**
 * The PriceBook for one user: rows from the live catalog (already merged with the registry) and that user's
 * observed medians. `unit()` never under-quotes (max of the bases) and says which basis it used; usd null
 * means no basis at all ("can't price yet" — the UI shows no number).
 */
export const priceBookFromSources = (src: PriceBookSources): SharedPriceBook => {
  const rows = new Map((src.rows ?? []).map((r) => [r.id, r] as const));
  const observed = src.observed ?? [];
  const seen = src.qc && src.qc.n >= QC_OBSERVED_MIN_N && isFiniteNumber(src.qc.medianUsd) ? { medianUsd: round4(src.qc.medianUsd), n: src.qc.n } : null;
  // Never under the constant: an observed QC median only ever raises the figure.
  const qc = seen && seen.medianUsd >= QC_USD_PER_PAGE ? seen : null;
  const text = sanitizeTextRates(src.text);

  const quote = (modelId: string, res: Resolution, kind: PricedKind, refs?: number): PriceQuote => {
    const spec = getImageModel(modelId);
    const row = rows.get(spec?.id ?? modelId) ?? rows.get(modelId);
    const counted = refs ?? (spec && kind !== 'image' ? expectedRefs(spec, kind) : 0);
    const sent = Number.isFinite(counted) && counted > 0 ? Math.floor(counted) : 0;

    // 1. List price: live catalog (merged with the registry) → registry → none.
    let list: PriceQuote['list'] = { usd: null, basis: 'none', label: 'no list price' };
    const live = row?.price[res];
    if (live && isFiniteNumber(live.usd)) list = { usd: live.usd, basis: live.basis, label: basisLabel(live, row?.fetchedAt?.catalog), note: live.note };
    else if (spec) {
      const reg = registryPrices(spec)[res];
      if (reg && isFiniteNumber(reg.usd)) list = { usd: reg.usd, basis: 'registry', label: `price list from ${spec.factsAsOf}`, note: reg.note };
      else list = { usd: null, basis: 'none', label: live?.note || reg?.note || PRICE_UNPUBLISHED_COPY };
    } else if (live) list = { usd: null, basis: 'none', label: live.note || NO_OPENROUTER_PRICE_COPY };

    // 2. Reference cost on the list basis only (observed already includes it).
    const published = row?.perRefUsd ?? spec?.perRefUsd ?? null;
    const refsUnpriced = sent > 0 && !isFiniteNumber(published);
    // A standalone image says "plus a little for your references" instead (components/images/ImagePrice.tsx).
    const perRef = isFiniteNumber(published) ? published : kind === 'image' ? 0 : REF_ALLOWANCE_USD;
    const refsUsd = sent > 0 ? round4(perRef * sent) : 0;
    // Thinking is billed on top of the per-image price, so the list alone would under-read.
    const thinking = spec && isFiniteNumber(list.usd) ? thinkingUsd(spec) : 0;
    const listTotal = isFiniteNumber(list.usd) ? round4(list.usd + thinking + refsUsd) : null;

    // 3. Observed median (n ≥ 3), the user's own first.
    const matches = observed.filter((o) => (o.modelId === modelId || o.modelId === spec?.id) && o.kind === kind && o.res === res && o.n >= OBSERVED_MIN_N);
    const obs = matches.find((o) => o.scope === 'you') ?? matches.find((o) => o.scope === 'platform');

    // 4. Never under-quote: the higher basis wins.
    let usd: number | null = listTotal;
    let basis: string;
    const who = obs?.scope === 'platform' ? "DreamStream creators' last" : 'your last';
    const obsText = obs ? `${who} ${obs.n} ${kindNoun(kind, obs.n)}: ${money(obs.minUsd)}–${money(obs.maxUsd)}` : '';
    const usedObserved = Boolean(obs && (listTotal === null || obs.medianUsd >= listTotal));
    if (obs && usedObserved) {
      usd = round4(obs.medianUsd);
      basis = listTotal === null ? obsText : `${obsText}; list ${money(listTotal)}`;
    } else if (listTotal !== null) {
      basis = `${list.label}${thinking ? ` + about ${money(thinking)} for thinking` : ''}${refsUsd ? ` + about ${money(refsUsd)} for ${sent} reference${sent === 1 ? '' : 's'}` : ''}${obs ? ` (${obsText})` : ''}`;
    } else {
      basis = list.label;
    }
    if (refsUnpriced && usd !== null) basis += refsUsd ? ' (our allowance: no reference price is published)' : ' · reference cost unpublished';
    const basisDetail: QuoteBasis = {
      source: usedObserved ? 'observed' : listTotal === null ? 'none' : list.basis === 'registry' ? 'registry' : 'list',
      ...(usedObserved && obs ? { n: obs.n, scope: obs.scope, minUsd: obs.minUsd, maxUsd: obs.maxUsd } : {}),
      ...(listTotal !== null ? { listUsd: listTotal } : {}),
      ...(thinking ? { thinkingUsd: thinking } : {}),
      ...(list.basis === 'registry' && spec ? { factsAsOf: spec.factsAsOf } : {}),
      ...(list.basis !== 'registry' && list.basis !== 'none' && row?.fetchedAt?.catalog ? { fetchedAt: row.fetchedAt.catalog } : {}),
      ...(sent > 0 && usd !== null ? { refs: sent, refsUsd, refsUnpriced } : {})
    };
    return { usd, basis, basisDetail, list, ...(obs ? { observed: obs } : {}), refsUsd, refsUnpriced };
  };

  const qcUsd = qc ? qc.medianUsd : QC_USD_PER_PAGE;
  const jobQuote: SharedPriceBook['jobQuote'] = (modelId, res, kind, opts = {}) => {
    const q = quote(modelId, res, kind, opts.refs);
    const markup = opts.byok ? 1 : PLATFORM_MARKUP;
    const qcAdd = checkedKind(kind) ? qcUsd : 0;
    const qcBasis = qcAdd ? (qc ? ` + QC ${money(qcAdd)} (your last ${qc.n} checks)` : ` + QC ${money(qcAdd)}`) : '';
    return {
      usd: q.usd === null ? null : round4((q.usd + qcAdd) * markup),
      providerUsd: q.usd,
      qcUsd: qcAdd,
      markup,
      basis: `${q.basis}${q.usd === null ? '' : qcBasis}`,
      basisDetail: { ...q.basisDetail, ...(qcAdd ? { qc: { usd: qcAdd, source: qc ? ('observed' as const) : ('default' as const), ...(qc ? { n: qc.n } : {}) } } : {}) }
    };
  };

  return {
    // `refs` stays undefined when the caller has no count: the quote then uses the number that kind usually sends.
    unit: (modelId, res, kind, refs) => {
      const q = quote(modelId, res, kind, refs);
      return { usd: q.usd, basis: q.basis };
    },
    qcUsd,
    qcObserved: qc,
    text,
    quote,
    jobQuote
  };
};

/** A book from the registry's dated price list and the constants only (no I/O). */
export const registryPriceBook = (): SharedPriceBook => priceBookFromSources({ rows: [] });

// ── The price sheet (GET /api/comic/models/prices) ──────────────────────────

/** What the server serves so the client builds the same book: the caller's sources, without notes. */
export interface PriceSheet {
  v: 1;
  /** When the server built it (ms since epoch). */
  at: number;
  sources: PriceBookSources;
  /**
   * The model new comics and new images start on (the server's COMIC_DEFAULT_IMAGE_MODEL). With the prices, because a
   * quote on one default and a drawing on another would be two different prices.
   */
  defaultModel?: string;
}

const BASES = new Set<string>(['openrouter_endpoint', 'vendor_table', 'derived_mp', 'registry']);
const RESOLUTIONS = new Set<string>(['512', '1K', '2K', '4K']);
const MAX_SHEET_ROWS = 200;
const MAX_SHEET_OBSERVED = 2000;

/** The sheet for some sources: prices and bases only (notes stay on the server: they are words, and some name dollars). */
export const priceSheetOf = (sources: PriceBookSources, at: number): PriceSheet => ({
  v: 1,
  at,
  defaultModel: defaultImageModelId(),
  sources: {
    rows: (sources.rows ?? []).map((r) => ({
      id: r.id,
      price: Object.fromEntries(Object.entries(r.price ?? {}).map(([res, p]) => [res, { usd: p?.usd ?? null, basis: p?.basis ?? 'registry' }])) as PriceBookRow['price'],
      perRefUsd: r.perRefUsd ?? null,
      ...(r.fetchedAt?.catalog ? { fetchedAt: { catalog: r.fetchedAt.catalog } } : {}),
      ...(r.stale ? { stale: true } : {})
    })),
    observed: (sources.observed ?? []).map((o) => ({ ...o })),
    qc: sources.qc ? { medianUsd: sources.qc.medianUsd, n: sources.qc.n } : null,
    text: sanitizeTextRates(sources.text)
  }
});

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const finiteOrNull = (v: unknown): number | null => (isFiniteNumber(v) && v >= 0 ? v : null);

/** A well-formed sheet from the wire, or null (anything malformed is dropped: the quote then reads the registry). */
export const sanitizePriceSheet = (value: unknown): PriceSheet | null => {
  if (!isObj(value) || value.v !== 1 || !isFiniteNumber(value.at) || !isObj(value.sources)) return null;
  const src = value.sources;
  const rows: PriceBookRow[] = (Array.isArray(src.rows) ? src.rows : []).slice(0, MAX_SHEET_ROWS).flatMap((r): PriceBookRow[] => {
    if (!isObj(r) || typeof r.id !== 'string' || !r.id) return [];
    const price: PriceBookRow['price'] = {};
    for (const [res, p] of Object.entries(isObj(r.price) ? r.price : {})) {
      if (!RESOLUTIONS.has(res) || !isObj(p)) continue;
      price[res as Resolution] = { usd: finiteOrNull(p.usd), basis: (typeof p.basis === 'string' && BASES.has(p.basis) ? p.basis : 'registry') as PriceBasis };
    }
    const catalogAt = isObj(r.fetchedAt) && typeof r.fetchedAt.catalog === 'string' ? r.fetchedAt.catalog : undefined;
    return [{ id: r.id, price, perRefUsd: finiteOrNull(r.perRefUsd), ...(catalogAt ? { fetchedAt: { catalog: catalogAt } } : {}), ...(r.stale === true ? { stale: true } : {}) }];
  });
  const observed: ObservedMedian[] = (Array.isArray(src.observed) ? src.observed : []).slice(0, MAX_SHEET_OBSERVED).flatMap((o): ObservedMedian[] => {
    if (!isObj(o) || typeof o.modelId !== 'string' || typeof o.kind !== 'string' || typeof o.res !== 'string' || !RESOLUTIONS.has(o.res)) return [];
    const n = o.n;
    const med = o.medianUsd;
    if (!isFiniteNumber(n) || n < 1 || !isFiniteNumber(med) || med < 0) return [];
    const min = isFiniteNumber(o.minUsd) ? o.minUsd : med;
    const max = isFiniteNumber(o.maxUsd) ? o.maxUsd : med;
    return [{ modelId: o.modelId, kind: o.kind, res: o.res as Resolution, n, medianUsd: med, minUsd: min, maxUsd: max, scope: o.scope === 'platform' ? 'platform' : 'you' }];
  });
  const qc = isObj(src.qc) && isFiniteNumber(src.qc.medianUsd) && isFiniteNumber(src.qc.n) ? { medianUsd: src.qc.medianUsd, n: src.qc.n } : null;
  const defaultModel = typeof value.defaultModel === 'string' && isEverydayImageModel(value.defaultModel) ? value.defaultModel : undefined;
  return { v: 1, at: value.at, sources: { rows, observed, qc, text: sanitizeTextRates(src.text) }, ...(defaultModel ? { defaultModel } : {}) };
};
