// Chat's model picker and the "Describe your goal" suggester printed the catalog's price on every model row
// ("$20.00/M out", "$0.039/img") to everyone, people on DreamStream's included usage among them. They now read the
// Models workspace's words (components/models/priceWords.ts chatModelPriceText): a multiple of one named model, a
// share per image, or "Free". Dollars stay for an account no usage limit applies to. Synthetic catalog; no requests.
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CatalogModel } from '../../services/modelCatalog';
import type { AllowanceStatus } from '../../services/usageAllowance';
import type { ModelSuggestion } from '../../services/chatSuggest';

const usage = vi.hoisted(() => ({ status: null as AllowanceStatus | null }));
const catalog = vi.hoisted(() => ({ models: [] as CatalogModel[] }));
vi.mock('../usage/useUsageAllowance', () => ({ useUsageAllowance: () => usage.status }));
vi.mock('../../services/modelCatalog', async (original) => ({
  ...(await original<typeof import('../../services/modelCatalog')>()),
  fetchModelCatalog: async () => ({ models: catalog.models, count: catalog.models.length, total: catalog.models.length, fetchedAt: null, degraded: false })
}));
vi.mock('../../services/modelSpeed', async (original) => ({
  ...(await original<typeof import('../../services/modelSpeed')>()),
  fetchModelSpeed: async () => ({})
}));
vi.mock('../../services/chatSuggest', async (original) => ({
  ...(await original<typeof import('../../services/chatSuggest')>()),
  recommendModels: (_goal: string, models: CatalogModel[]): ModelSuggestion[] => models.slice(0, 3).map((model) => ({ model, score: 1, reasons: ['Fits the goal'] }) as ModelSuggestion)
}));

const { ChatModelPicker } = await import('./ChatModelPicker');
const { ChatModelSuggester } = await import('./ChatModelSuggester');

const model = (id: string, name: string, input: number, output: number, patch: Partial<CatalogModel> = {}): CatalogModel => ({
  id, name, source: 'openrouter', createdAt: 1, inputModalities: ['text'], outputModalities: ['text'], supportedParameters: ['tools'],
  pricing: { promptPerToken: input / 1e6, completionPerToken: output / 1e6, imagePerImage: 0, requestFlat: 0 },
  pricingKnown: true, pricingOrigin: 'provider', catalogOrigin: 'live', isFree: false, costClass: 'paid',
  supportsImageOutput: false, supportsImageInput: false, supportsJsonOutput: true, roles: ['text-brain'], costBand: 'low', drawbacks: [], possibilities: [],
  ...patch
});
const MODELS = [
  model('openai/fixture-cheap', 'Fixture Cheap', 0.1, 0.4),
  model('anthropic/fixture-mid', 'Fixture Mid', 1, 4),
  model('google/fixture-dear', 'Fixture Dear', 5, 20)
];
const GOVERNED: AllowanceStatus = {
  enabled: true, governed: true, pctUsed: 20, pctLeft: 80, exhausted: false, crossed: [], resetsAt: null,
  friendlyUnits: { standardPages: 90, draftPages: 200, pctPerStandardPage: 1.2, label: 'about 90 standard comic pages left' },
  usePlatformAllowance: true, byokFallbackMode: 'ask', byokAvailable: false
};
const ADMIN: AllowanceStatus = { ...GOVERNED, governed: false, pctUsed: 0, pctLeft: 100, friendlyUnits: null };
const MONEY = /\$|¢|\bUSD\b/;

afterEach(() => { cleanup(); usage.status = null; });

const openPicker = async () => {
  catalog.models = MODELS;
  render(<ChatModelPicker selectedModelId={null} onSelect={vi.fn()} onSelectAuto={vi.fn()} onClose={vi.fn()} />);
  await screen.findByText('Fixture Dear');
};
const suggest = () => {
  render(<ChatModelSuggester models={MODELS} onStart={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: /Describe your goal/ }));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'draft a short story' } });
  fireEvent.click(screen.getByRole('button', { name: /Suggest models/ }));
};

describe("Chat's model prices for people on the included usage", () => {
  it('the picker names one comparison model and shows multiples of it, never dollars', async () => {
    usage.status = GOVERNED;
    await openPicker();
    expect(screen.getByText('Prices are compared with Fixture Mid.')).toBeInTheDocument();
    expect(screen.getByText('about 5×')).toBeInTheDocument();
    expect(screen.getByText('Baseline')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(MONEY);
  });

  it('a usage status not read yet counts as governed', async () => {
    usage.status = null;
    await openPicker();
    expect(screen.getByText('about 0.1×')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(MONEY);
  });

  it('the suggester does the same', () => {
    usage.status = GOVERNED;
    suggest();
    expect(screen.getByText('Prices are compared with Fixture Mid.')).toBeInTheDocument();
    expect(screen.getByText('about 5×')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(MONEY);
  });

  it('an account no usage limit applies to keeps the dollar labels', async () => {
    usage.status = ADMIN;
    await openPicker();
    expect(screen.getByText('$20.00/M out')).toBeInTheDocument();
    expect(screen.queryByText(/Prices are compared with/)).not.toBeInTheDocument();
    cleanup();
    suggest();
    expect(screen.getByText('$20.00/M out')).toBeInTheDocument();
  });
});
