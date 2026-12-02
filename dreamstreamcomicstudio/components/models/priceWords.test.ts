// ux-app-models-dollars-governed: the Models workspace printed "$0.03 / image", "Your provider cost $0.041" and "$x per
// 1M tokens" to everyone. Every price now goes through priceWords with the viewer's display context: a dollar view
// reads exactly as before, anyone else reads a price relative to a named model and, for an image, a share of usage.
import { describe, expect, it } from 'vitest';
import { costLabel, type CatalogModel } from '../../services/modelCatalog';
import type { ModelShowcaseRow } from '../../shared/modelShowcase';
import { DOLLAR_CONTEXT, costContextFromAllowance, type CostDisplayContext } from '../../services/costDisplay';
import type { AllowanceStatus } from '../../services/usageAllowance';
import { IMAGE_PRICE_ANCHOR_ID, chatModelPriceText, imagePriceAnchor, imagePriceText, observedCostText, relativePrice, textPriceAnchor, tokenPriceText } from './priceWords';
import { modelPrice } from './workspaceData';

const governedStatus = (pctPerStandardPage: number | null): AllowanceStatus => ({
  enabled: true, governed: true, pctUsed: 20, pctLeft: 80, exhausted: false, crossed: [], resetsAt: null,
  friendlyUnits: { standardPages: 90, draftPages: 200, pctPerStandardPage, label: 'about 90 standard comic pages left' },
  usePlatformAllowance: true, byokFallbackMode: 'ask', byokAvailable: false
});
const SHARE_KNOWN: CostDisplayContext = costContextFromAllowance(governedStatus(1.2));
const SHARE_UNKNOWN: CostDisplayContext = costContextFromAllowance(null);
const MONEY = /\$|¢|USD/;

const row = (modelId: string, name: string, prices: Array<[string, number]>): ModelShowcaseRow => ({
  modelId, providerModelId: null, name, vendor: 'google', lifecycle: 'ga', studioSupported: true, catalogOnly: false, factsAsOf: '2026-11-01',
  capabilities: { references: 4, resolutions: ['1K', '2K'], aspects: ['4:3'], editing: 'good', lettering: 'good', pageComposition: 'good' },
  listPrices: prices.map(([resolution, usd]) => ({ resolution: resolution as '1K', usd, basis: 'per_image' as const })),
  examples: [], publishedExampleCount: 0, ownExampleCount: 0, sampleState: 'not_recorded', metrics: [], metricState: 'insufficient_data'
});
const textModel = (id: string, name: string, input: number, output: number, patch: Partial<CatalogModel> = {}): CatalogModel => ({
  id, name, source: 'openrouter', createdAt: 1, inputModalities: ['text'], outputModalities: ['text'], supportedParameters: ['tools'],
  pricing: { promptPerToken: input / 1e6, completionPerToken: output / 1e6, imagePerImage: 0, requestFlat: 0 },
  pricingKnown: true, pricingOrigin: 'provider', catalogOrigin: 'live', isFree: false, costClass: 'paid',
  supportsImageOutput: false, supportsImageInput: false, supportsJsonOutput: true, roles: ['text-brain'], costBand: 'low', drawbacks: [], possibilities: [],
  ...patch
});

describe('relativePrice', () => {
  it('words a multiple of a named model, with no currency', () => {
    expect(relativePrice(0.08, 0.02, 'Nano Banana 2.1')).toBe('about 4× Nano Banana 2.1');
    expect(relativePrice(0.03, 0.02, 'Nano Banana 2.1')).toBe('about 1.5× Nano Banana 2.1');
    expect(relativePrice(0.01, 0.02, 'Nano Banana 2.1')).toBe('about 0.5× Nano Banana 2.1');
    expect(relativePrice(0.0201, 0.02, 'Nano Banana 2.1')).toBe('about the same as Nano Banana 2.1');
    expect(relativePrice(2.4, 0.02, 'X')).toBe('about 120× X');
    expect(relativePrice(0.001, 0.02, 'X')).toBe('under 0.1× X');
    expect(relativePrice(0.08, 0.02)).toBe('about 4×');
    expect(relativePrice(0, 0.02, 'X')).toBeNull();
    expect(relativePrice(0.02, 0, 'X')).toBeNull();
    expect(relativePrice(Number.NaN, 0.02, 'X')).toBeNull();
  });
});

describe('image prices', () => {
  const rows = [row('flux-3', 'FLUX.3', [['1K', 0.04]]), row(IMAGE_PRICE_ANCHOR_ID, 'Nano Banana 2.1', [['1K', 0.02], ['2K', 0.05]]), row('pro', 'Nano Banana Pro', [['1K', 0.08]])];

  it('compares with the Standard model when it is priced at the resolution, else the first priced row', () => {
    expect(imagePriceAnchor(rows, '1K')).toEqual({ id: IMAGE_PRICE_ANCHOR_ID, name: 'Nano Banana 2.1', usd: 0.02 });
    expect(imagePriceAnchor([rows[0], rows[2]], '1K')).toEqual({ id: 'flux-3', name: 'FLUX.3', usd: 0.04 });
    expect(imagePriceAnchor(rows, '4K')).toBeNull();
  });

  it('a dollar view reads exactly as before', () => {
    const anchor = imagePriceAnchor(rows, '1K');
    expect(imagePriceText(rows[2], '1K', anchor, DOLLAR_CONTEXT)).toEqual({ text: '$0.08' });
    expect(imagePriceText(rows[0], '2K', anchor, DOLLAR_CONTEXT)).toEqual({ text: 'Not reported' });
    expect(observedCostText(0.041, DOLLAR_CONTEXT)).toBe('$0.041');
    expect(observedCostText(null, DOLLAR_CONTEXT)).toBe('Not reported');
  });

  it('a governed person reads relative words and their share; the baseline says so; nothing has a $', () => {
    const anchor = imagePriceAnchor(rows, '1K');
    const pro = imagePriceText(rows[2], '1K', anchor, SHARE_KNOWN);
    expect(pro.text).toBe('about 4× Nano Banana 2.1');
    expect(pro.share).toMatch(/^(?:≈[\d.]+%|<0\.1%) of your usage$/);
    expect(imagePriceText(rows[1], '1K', anchor, SHARE_KNOWN).text).toBe('Baseline for comparison');
    expect(imagePriceText(rows[0], '2K', anchor, SHARE_KNOWN)).toEqual({ text: 'Not reported' });
    for (const r of rows) expect(JSON.stringify(imagePriceText(r, '1K', anchor, SHARE_KNOWN))).not.toMatch(MONEY);
    // The observed provider spend is hidden, not reworded.
    expect(observedCostText(0.041, SHARE_KNOWN)).toBeNull();
  });

  it('with the share unknown (a guest, a status not loaded) only the relative words show', () => {
    const anchor = imagePriceAnchor(rows, '1K');
    expect(imagePriceText(rows[2], '1K', anchor, SHARE_UNKNOWN)).toEqual({ text: 'about 4× Nano Banana 2.1' });
    expect(imagePriceText(row('free', 'Free model', [['1K', 0]]), '1K', anchor, SHARE_UNKNOWN)).toEqual({ text: 'Free' });
  });
});

describe('text prices', () => {
  const models = [
    textModel('openai/cheap', 'Cheap model', 0.1, 0.4),
    textModel('anthropic/mid', 'Mid model', 1, 4),
    textModel('google/dear', 'Dear model', 5, 20),
    textModel('deepseek/free', 'Free model', 0, 0, { isFree: true, costClass: 'free_verified' }),
    textModel('mistralai/unknown', 'Unknown model', 0, 0, { pricingKnown: false })
  ];

  it('the comparison point is the middle-priced featured model with both prices known', () => {
    expect(textPriceAnchor(models)).toEqual({ key: 'openrouter:anthropic/mid', name: 'Mid model', input: 1, output: 4 });
    expect(textPriceAnchor([models[3], models[4]])).toBeNull();
  });

  it('a dollar view is modelPrice, unchanged', () => {
    const anchor = textPriceAnchor(models);
    for (const m of models) for (const axis of ['input', 'output'] as const) {
      expect(tokenPriceText(m, axis, anchor, DOLLAR_CONTEXT)).toEqual({ text: modelPrice(m, axis), compact: modelPrice(m, axis) });
    }
  });

  it('a governed person reads multiples of the middle model, Free, Not reported and Baseline — never a figure', () => {
    const anchor = textPriceAnchor(models);
    expect(tokenPriceText(models[2], 'output', anchor, SHARE_KNOWN)).toEqual({ text: 'about 5× Mid model', compact: 'about 5×' });
    expect(tokenPriceText(models[0], 'input', anchor, SHARE_KNOWN)).toEqual({ text: 'about 0.1× Mid model', compact: 'about 0.1×' });
    expect(tokenPriceText(models[1], 'input', anchor, SHARE_KNOWN)).toEqual({ text: 'Baseline for comparison', compact: 'Baseline' });
    expect(tokenPriceText(models[3], 'output', anchor, SHARE_KNOWN)).toEqual({ text: 'Free', compact: 'Free' });
    expect(tokenPriceText(models[4], 'output', anchor, SHARE_KNOWN)).toEqual({ text: 'Not reported', compact: 'Not reported' });
    expect(tokenPriceText(models[2], 'output', null, SHARE_KNOWN)).toEqual({ text: 'Paid', compact: 'Paid' });
    for (const m of models) expect(JSON.stringify(tokenPriceText(m, 'output', anchor, SHARE_UNKNOWN))).not.toMatch(MONEY);
  });
});

// Chat's model picker and suggester printed the catalog's costLabel ("$2.00/M out", "$0.039/img") on every row, to
// everyone. A governed person now reads the same words as the Models workspace.
describe("Chat's model rows", () => {
  const models = [
    textModel('openai/cheap', 'Cheap model', 0.1, 0.4),
    textModel('anthropic/mid', 'Mid model', 1, 4),
    textModel('google/dear', 'Dear model', 5, 20),
    textModel('deepseek/free', 'Free model', 0, 0, { isFree: true, costClass: 'free_verified', costBand: 'free' }),
    textModel('mistralai/unknown', 'Unknown model', 0, 0, { pricingKnown: false })
  ];
  const image = textModel('google/pictures', 'Picture model', 0, 0, {
    supportsImageOutput: true, outputModalities: ['image', 'text'], pricing: { promptPerToken: 0, completionPerToken: 0, imagePerImage: 0.039, requestFlat: 0 }
  });
  const anchor = textPriceAnchor(models);

  it('a dollar view keeps costLabel exactly', () => {
    for (const m of [...models, image]) expect(chatModelPriceText(m, anchor, DOLLAR_CONTEXT)).toBe(costLabel(m));
    expect(chatModelPriceText(models[2], anchor, DOLLAR_CONTEXT)).toBe('$20.00/M out');
  });

  it('a governed person reads a multiple, a share per image or plain words — never a figure in dollars', () => {
    expect(chatModelPriceText(models[2], anchor, SHARE_KNOWN)).toBe('about 5×');
    expect(chatModelPriceText(models[1], anchor, SHARE_KNOWN)).toBe('Baseline');
    expect(chatModelPriceText(models[3], anchor, SHARE_KNOWN)).toBe('Free');
    expect(chatModelPriceText(models[4], anchor, SHARE_KNOWN)).toBe('Pricing unavailable');
    expect(chatModelPriceText(models[2], null, SHARE_KNOWN)).toBe('Paid');
    expect(chatModelPriceText(image, anchor, SHARE_KNOWN)).toMatch(/^(?:≈[\d.]+%|<0\.1%)\/img$/);
    expect(chatModelPriceText(image, anchor, SHARE_UNKNOWN)).toBe('Uses your usage');
    for (const ctx of [SHARE_KNOWN, SHARE_UNKNOWN]) for (const m of [...models, image]) expect(chatModelPriceText(m, anchor, ctx)).not.toMatch(MONEY);
  });
});
