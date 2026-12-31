// @vitest-environment jsdom
// A model the chat route always refuses (a batch variant, a safety classifier) is in no list a person picks a chat
// model from, and one saved before that no longer holds every message back.
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CatalogModel } from '../../services/modelCatalog';

const server = vi.hoisted(() => ({ models: [] as unknown[] }));
vi.mock('../../services/apiClient', async (original) => ({
  ...(await original<typeof import('../../services/apiClient')>()),
  get: vi.fn(async () => { throw new Error('404'); })
}));
vi.mock('../usage/useUsageAllowance', () => ({ useUsageAllowance: () => null }));
vi.mock('../../services/modelCatalog', async (original) => ({
  ...(await original<typeof import('../../services/modelCatalog')>()),
  fetchModelCatalog: async () => ({ models: server.models, count: server.models.length, total: server.models.length, fetchedAt: null, degraded: false })
}));
vi.mock('../../services/modelSpeed', async (original) => ({ ...(await original<typeof import('../../services/modelSpeed')>()), fetchModelSpeed: async () => ({}) }));
vi.mock('./SystemDashboard', () => ({ SystemDashboard: () => null }));
vi.mock('./ComponentGallery', () => ({ ComponentGallery: () => null }));
vi.mock('./RecipeStudio', () => ({ RecipeStudio: () => null }));
vi.mock('./ToolsDashboard', () => ({ ToolsDashboard: () => null }));
vi.mock('../connectors/ConnectorsPage', () => ({ ConnectorsPage: () => null }));

const { ChatModelPicker } = await import('./ChatModelPicker');
const { ChatSettingsModal } = await import('./ChatSettingsModal');
const { ModelSelectionPanel } = await import('../ModelSelectionPanel');
const { recommendModels } = await import('../../services/chatSuggest');
const { getLockedChatModel, setLockedChatModel } = await import('../../services/appSettings');
const { getModelSelection, getSelectedTextModel, getSelectedTextSource, setSelectedModel } = await import('../../services/modelSelection');
const { classifyChatFailure, failureCopy } = await import('../../services/chatErrors');

const model = (id: string, name: string): CatalogModel => ({
  id, name, source: 'openrouter', createdAt: 1, inputModalities: ['text'], outputModalities: ['text'], supportedParameters: ['tools', 'reasoning'],
  contextLength: 400_000, pricing: { promptPerToken: 1e-6, completionPerToken: 4e-6, imagePerImage: 0, requestFlat: 0 },
  pricingKnown: true, pricingOrigin: 'provider', catalogOrigin: 'live', isFree: false, costClass: 'paid',
  supportsImageOutput: false, supportsImageInput: false, supportsJsonOutput: true, roles: ['text-brain'], costBand: 'low', drawbacks: [], possibilities: []
});
const USUAL = model('vendor/fixture-writer', 'Fixture Writer');
const BATCH = model('vendor/fixture-writer:batch', 'Fixture Writer (batch)');
const GUARD = model('vendor/fixture-guard', 'Fixture Guard');

beforeEach(() => {
  window.localStorage.clear();
  server.models = [BATCH, USUAL, GUARD];
});
afterEach(() => cleanup());

describe('the lists a chat model is picked from', () => {
  const show = async () => {
    render(<ChatModelPicker selectedModelId={BATCH.id} recentIds={[BATCH.id, USUAL.id]} onSelect={vi.fn()} onSelectAuto={vi.fn()} onClose={vi.fn()} />);
    await screen.findByText('Fixture Writer');
  };

  it('the picker leaves them out of Recent and of the whole list, and still offers Auto', async () => {
    await show();
    expect(within(screen.getByRole('heading', { name: 'Recent' }).closest('section') as HTMLElement).getByText('Fixture Writer')).toBeInTheDocument();
    expect(screen.queryByText(/batch/i)).toBeNull();
    expect(screen.queryByText('Fixture Guard')).toBeNull();
    expect(screen.getByRole('button', { name: /^Auto/ })).toBeEnabled();
  });

  it('nor does a search for the exact name find one', async () => {
    await show();
    const search = screen.getByRole('searchbox', { name: 'Search models' });
    fireEvent.change(search, { target: { value: 'fixture writer' } });
    expect(await screen.findByRole('heading', { name: '1 model' })).toBeInTheDocument();
    fireEvent.change(search, { target: { value: 'fixture guard' } });
    await waitFor(() => expect(screen.queryByText('Fixture Guard')).toBeNull());
  });

  it('what suits a need never names one, even when it is all there is', () => {
    expect(recommendModels('debug a react component', [BATCH, GUARD])).toEqual([]);
    expect(recommendModels('debug a react component', [BATCH, USUAL]).map((s) => s.model.id)).toEqual([USUAL.id]);
  });

  it('Settings cannot lock every chat to one', async () => {
    render(<ChatSettingsModal userId="u" initialTab="general" onMemoryChange={() => {}} onAgentsChange={() => {}} onClose={() => {}} />);
    await screen.findByRole('option', { name: 'Fixture Writer' });
    expect(screen.queryByRole('option', { name: 'Fixture Writer (batch)' })).toBeNull();
    expect(screen.queryByRole('option', { name: 'Fixture Guard' })).toBeNull();
  });

  it('the text default, which answers chats on Auto, is not offered one either', async () => {
    render(<ModelSelectionPanel />);
    const slots = await screen.findAllByRole('button', { name: /Auto — best model/ });
    fireEvent.click(slots[slots.length - 1]);
    expect(await screen.findByText('Fixture Writer')).toBeInTheDocument();
    expect(screen.queryByText(/\(batch\)/)).toBeNull();
    expect(screen.queryByText('Fixture Guard')).toBeNull();
  });
});

describe('a model saved before it was known to be unusable', () => {
  it('as the lock of every chat, it counts as no lock', () => {
    setLockedChatModel({ id: BATCH.id, source: 'openrouter', name: BATCH.name });
    expect(getLockedChatModel()).toBeNull();
    setLockedChatModel({ id: USUAL.id, source: 'openrouter', name: USUAL.name });
    expect(getLockedChatModel()?.id).toBe(USUAL.id);
  });

  it('as the text default, it is not sent with a message on Auto; the other choices stay', () => {
    setSelectedModel('image', 'vendor/pictures', 'specific', 'openrouter');
    setSelectedModel('text', BATCH.id, 'specific', 'openrouter');
    expect(getSelectedTextModel()).toBeNull();
    expect(getSelectedTextSource()).toBeNull();
    expect(getModelSelection().imageModel).toBe('vendor/pictures');
    setSelectedModel('text', USUAL.id, 'specific', 'openrouter');
    expect(getSelectedTextModel()).toBe(USUAL.id);
  });

  it('pinned on one chat, the refusal says why and offers another model or Auto', () => {
    const failure = classifyChatFailure(
      Object.assign(new Error(`${BATCH.id} requires asynchronous batch processing, which this studio does not support.`), { status: 400, code: 'MODEL_NOT_CHAT_CAPABLE' }),
      { model: BATCH.id, modelName: BATCH.name }
    );
    expect(failure.kind).toBe('model-cannot');
    expect(failureCopy(failure)).toMatchObject({ title: `${BATCH.name} cannot do this`, body: expect.stringContaining('batch processing'), actions: ['choose-model', 'use-auto'] });
  });
});
