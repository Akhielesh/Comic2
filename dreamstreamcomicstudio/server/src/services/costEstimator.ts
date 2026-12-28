import type { TokenEstimateRequest, TokenEstimateResponse, TokenBreakdownLine } from '../../../shared/types/billing.js';
import { CT_USD, DEFAULT_MARKUP, resolveModelPricing } from './pricingCatalog.js';
import { hasFreeSuffix } from '../../../shared/pricing.js';
import { getImageModel, imagePriceUsd } from '../../../shared/comic/models.js';
import { liveImageModelId } from '../../../shared/imageModelLifecycle.js';

const estimateTokensFromText = (text?: string) => {
  if (!text) return 0;
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.ceil(words * 1.33);
};

const collectStrings = (value: unknown, bucket: string[] = []): string[] => {
  if (typeof value === 'string' && value.trim()) {
    bucket.push(value);
    return bucket;
  }
  if (Array.isArray(value)) {
    value.forEach((entry) => collectStrings(entry, bucket));
    return bucket;
  }
  if (value && typeof value === 'object') {
    Object.values(value).forEach((entry) => collectStrings(entry, bucket));
  }
  return bucket;
};

const toCt = (usd: number) => Math.max(0, Math.ceil(usd / CT_USD));

const resolveNumber = (value: unknown, fallback = 0) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const normalizeModelId = (model: string) => {
  const trimmed = model.trim();
  if (trimmed.startsWith('models/')) {
    return trimmed.slice('models/'.length);
  }
  return trimmed;
};

const resolveResolution = (request: TokenEstimateRequest): '1K' | '2K' | '4K' | undefined => {
  if (request.resolution) return request.resolution;
  const metadataResolution = (request.metadata as Record<string, unknown> | undefined)?.resolution;
  if (typeof metadataResolution !== 'string') return undefined;
  const normalized = metadataResolution.trim().toUpperCase();
  if (normalized === '1K' || normalized === '2K' || normalized === '4K') {
    return normalized;
  }
  return undefined;
};

const resolveImageUnitPriceUsd = (request: TokenEstimateRequest, basePrice: number) => {
  if (!basePrice) return 0;
  // The catalog's row holds one price per model. Where the registry lists the size asked for, a bigger picture is never
  // priced under it (4K costs more than twice 2K), thinking included. A name the vendor shut down is priced as the model
  // that draws in its place.
  const resolution = resolveResolution(request);
  const spec = resolution ? getImageModel(liveImageModelId(normalizeModelId(request.model)).id) : undefined;
  return resolution && typeof spec?.priceUsd[resolution] === 'number' ? Math.max(basePrice, imagePriceUsd(spec, resolution)) : basePrice;
};

export const buildEstimateFromRequestBody = (
  provider: TokenEstimateRequest['provider'],
  model: string,
  operation: string,
  body: unknown,
  explicit?: Partial<TokenEstimateRequest>
): TokenEstimateRequest => {
  const strings = collectStrings(body);
  const aggregateText = strings.join('\n');
  const roughInputTokens = estimateTokensFromText(aggregateText.slice(0, 8_000));
  const roughOutputTokens = Math.max(80, Math.ceil(roughInputTokens * 0.6));

  const isImageOperation = operation.includes('image') || operation.includes('panel') || operation.includes('cover');
  const imageUnits = explicit?.imageUnits ?? (isImageOperation ? 1 : 0);

  return {
    provider,
    model,
    operation,
    inputTokens: resolveNumber(explicit?.inputTokens, roughInputTokens),
    outputTokens: resolveNumber(explicit?.outputTokens, roughOutputTokens),
    imageUnits,
    resolution: explicit?.resolution,
    otherBillableUnits: resolveNumber(explicit?.otherBillableUnits, 0),
    otherBillableUnitPriceUsd: resolveNumber(explicit?.otherBillableUnitPriceUsd, 0),
    projectId: explicit?.projectId,
    comicId: explicit?.comicId,
    stage: explicit?.stage,
    byok: explicit?.byok === true,
    metadata: explicit?.metadata
  };
};

export const estimateCharge = async (
  request: TokenEstimateRequest,
  options?: { markup?: number }
): Promise<TokenEstimateResponse> => {
  const markup = Number.isFinite(options?.markup) ? Number(options?.markup) : DEFAULT_MARKUP;
  const pricing = await resolveModelPricing(request.provider, request.model);

  // Hard guarantee behind the "Free" label: a verified-free model is NEVER billed.
  // That means a `:free` variant (free on the provider's side), or a model that is
  // $0 on every pricing axis. We short-circuit to a zero charge regardless of what
  // the pricing snapshot table happens to contain, so a stale/wrong snapshot can't
  // charge a user for a model the catalog advertises as free.
  const verifiedFree =
    hasFreeSuffix(request.model) ||
    (pricing.inputPer1kUsd === 0 && pricing.outputPer1kUsd === 0 && (pricing.imagePerOutputUsd ?? 0) === 0);
  if (verifiedFree) {
    return {
      currency: 'USD',
      ctPerUsd: Math.round(1 / CT_USD),
      markup,
      estimatedProviderCostUsd: 0,
      estimatedBillableUsd: 0,
      estimatedCt: 0,
      lines: [],
      modelPricing: {
        provider: pricing.provider,
        model: pricing.model,
        inputPer1kUsd: pricing.inputPer1kUsd,
        outputPer1kUsd: pricing.outputPer1kUsd,
        imagePerOutputUsd: pricing.imagePerOutputUsd,
        source: pricing.source,
        confidence: pricing.confidence,
        status: pricing.status,
        effectiveFrom: pricing.effectiveFrom
      }
    };
  }

  const inputTokens = resolveNumber(request.inputTokens, 0);
  const outputTokens = resolveNumber(request.outputTokens, 0);
  const imageUnits = resolveNumber(request.imageUnits, 0);
  const otherUnits = resolveNumber(request.otherBillableUnits, 0);
  const otherUnitPrice = resolveNumber(request.otherBillableUnitPriceUsd, 0);
  const imageUnitPriceUsd = resolveImageUnitPriceUsd(request, pricing.imagePerOutputUsd);

  const lines: TokenBreakdownLine[] = [];

  const addLine = (kind: TokenBreakdownLine['kind'], quantity: number, unitPriceUsd: number) => {
    if (!quantity || !unitPriceUsd) return;
    const providerCostUsd = quantity * unitPriceUsd;
    const billableUsd = providerCostUsd * markup;
    lines.push({
      kind,
      quantity,
      unitPriceUsd,
      providerCostUsd,
      billableUsd,
      ct: toCt(billableUsd)
    });
  };

  addLine('input_tokens', inputTokens / 1000, pricing.inputPer1kUsd);
  addLine('output_tokens', outputTokens / 1000, pricing.outputPer1kUsd);
  addLine('image_units', imageUnits, imageUnitPriceUsd);
  addLine('other_billable', otherUnits, otherUnitPrice);

  const estimatedProviderCostUsd = lines.reduce((sum, line) => sum + line.providerCostUsd, 0);
  const estimatedBillableUsd = lines.reduce((sum, line) => sum + line.billableUsd, 0);

  return {
    currency: 'USD',
    ctPerUsd: Math.round(1 / CT_USD),
    markup,
    estimatedProviderCostUsd: Number(estimatedProviderCostUsd.toFixed(6)),
    estimatedBillableUsd: Number(estimatedBillableUsd.toFixed(6)),
    estimatedCt: toCt(estimatedBillableUsd),
    lines,
    modelPricing: {
      provider: pricing.provider,
      model: pricing.model,
      inputPer1kUsd: pricing.inputPer1kUsd,
      outputPer1kUsd: pricing.outputPer1kUsd,
      imagePerOutputUsd: pricing.imagePerOutputUsd,
      source: pricing.source,
      confidence: pricing.confidence,
      status: pricing.status,
      effectiveFrom: pricing.effectiveFrom
    }
  };
};

export type UsagePayload = {
  promptTokens?: number;
  candidatesTokens?: number;
  totalTokens?: number;
  estimatedTokens?: number;
  /** Real provider cost in USD when reported (e.g. OpenRouter usage.cost). Overrides the token estimate. */
  providerCostUsd?: number;
  /**
   * The cost the provider DID report when only some calls of a multi-call turn reported one (see
   * ai/usage.ts MeteredUsage). Not exact, so it never overrides the token estimate — it is a floor.
   */
  partialProviderCostUsd?: number;
};

export const buildSettleEstimateFromUsage = async (
  seed: TokenEstimateRequest,
  usage?: UsagePayload,
  options?: { markup?: number; imageUnits?: number }
): Promise<TokenEstimateResponse> => {
  const promptTokens = resolveNumber(usage?.promptTokens, 0);
  const candidatesTokens = resolveNumber(usage?.candidatesTokens, 0);
  const totalTokens = resolveNumber(usage?.totalTokens, 0);
  const estimatedTokens = resolveNumber(usage?.estimatedTokens, 0);

  const inputTokens = promptTokens || Math.ceil((totalTokens || estimatedTokens) * 0.4);
  const outputTokens = candidatesTokens || Math.max(0, (totalTokens || estimatedTokens) - inputTokens);

  const estimate = await estimateCharge(
    {
      ...seed,
      inputTokens,
      outputTokens,
      imageUnits: resolveNumber(options?.imageUnits, seed.imageUnits || 0)
    },
    options
  );

  // When the provider reports a real cost (e.g. OpenRouter usage.cost), trust it
  // over the token-derived estimate so the settled (and comic) cost is exact.
  // This holds even when the seed (the final served model) is `:free`: a chat turn's usage sums
  // every call it made, and a paid tool round, a paid retry or the per-request web plugin can sit
  // in front of a free final answer. A genuinely free call reports $0, and with no positive
  // reported cost the token path above still charges a `:free` model nothing.
  const realProviderCostUsd = resolveNumber(usage?.providerCostUsd, 0);
  if (realProviderCostUsd > 0) {
    const billableUsd = Number((realProviderCostUsd * estimate.markup).toFixed(6));
    return {
      ...estimate,
      estimatedProviderCostUsd: Number(realProviderCostUsd.toFixed(6)),
      estimatedBillableUsd: billableUsd,
      estimatedCt: Math.max(0, Math.round(billableUsd * estimate.ctPerUsd))
    };
  }

  // Only part of the turn reported a cost (e.g. paid tool rounds, then a final stream cut before
  // its usage chunk): the summed tokens are priced at the final served model above, which can be
  // a `:free` or cheap model — far below what the reporting calls already cost. Never settle below
  // the part the provider did report.
  const partialProviderCostUsd = resolveNumber(usage?.partialProviderCostUsd, 0);
  if (partialProviderCostUsd > estimate.estimatedProviderCostUsd) {
    const billableUsd = Number((partialProviderCostUsd * estimate.markup).toFixed(6));
    return {
      ...estimate,
      estimatedProviderCostUsd: Number(partialProviderCostUsd.toFixed(6)),
      estimatedBillableUsd: billableUsd,
      estimatedCt: Math.max(0, Math.round(billableUsd * estimate.ctPerUsd))
    };
  }

  return estimate;
};
