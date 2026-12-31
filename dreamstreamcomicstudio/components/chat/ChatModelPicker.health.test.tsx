// @vitest-environment jsdom
// The model picker says which models are answering, in the server's own terms. The report is what the real rules
// (shared/modelHealth.ts) make of a few outcomes; the catalog is synthetic and nothing leaves the test.
import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatFailureCode } from '../../shared/chatStream';
import { assessModelHealth, type ModelOutcome } from '../../shared/modelHealth';
import type { CatalogModel } from '../../services/modelCatalog';

const NOW = Date.parse('2026-12-28T10:00:00.000Z');
const server = vi.hoisted(() => ({ models: [] as unknown[], report: null as unknown }));
vi.mock('../../services/apiClient', async (original) => ({
  ...(await original<typeof import('../../services/apiClient')>()),
  get: vi.fn(async (path: string) => {
    if (path.startsWith('/api/chat/models/health') && server.report) return server.report;
    throw new Error('404');
  })
}));
vi.mock('../usage/useUsageAllowance', () => ({ useUsageAllowance: () => null }));
vi.mock('../../services/modelCatalog', async (original) => ({
  ...(await original<typeof import('../../services/modelCatalog')>()),
  fetchModelCatalog: async () => ({ models: server.models, count: server.models.length, total: server.models.length, fetchedAt: null, degraded: false })
}));
vi.mock('../../services/modelSpeed', async (original) => ({ ...(await original<typeof import('../../services/modelSpeed')>()), fetchModelSpeed: async () => ({}) }));

const { ChatModelPicker } = await import('./ChatModelPicker');
const { __resetModelHealthForTests } = await import('../../services/modelHealth');

const model = (id: string, name: string, patch: Partial<CatalogModel> = {}): CatalogModel => ({
  id, name, source: 'openrouter', createdAt: 1, inputModalities: ['text'], outputModalities: ['text'], supportedParameters: ['tools'],
  pricing: { promptPerToken: 1e-6, completionPerToken: 4e-6, imagePerImage: 0, requestFlat: 0 },
  pricingKnown: true, pricingOrigin: 'provider', catalogOrigin: 'live', isFree: false, costClass: 'paid',
  supportsImageOutput: false, supportsImageInput: false, supportsJsonOutput: true, roles: ['text-brain'], costBand: 'low', drawbacks: [], possibilities: [], ...patch
});
const ok = (min: number, ttftMs: number): ModelOutcome => ({ at: NOW - min * 60_000, ok: true, model: 'x', ttftMs });
const miss = (min: number, code: ChatFailureCode): ModelOutcome => ({ at: NOW - min * 60_000, ok: false, model: 'x', code });
const CASES: [string, ModelOutcome[], string][] = [
  ['Fixture Quick', [ok(2, 1_200)], 'Working, last answered 2 min ago, starts in about 1.2 s'],
  ['Fixture Slow', [ok(3, 9_000)], 'Slow, starts in about 9 s, last answered 3 min ago'],
  ['Fixture Down', [miss(5, 'MODEL_DOWN'), miss(4, 'MODEL_DOWN')], 'Not answering, last tried 4 min ago'],
  ['Fixture Silent', [ok(20, 900), miss(5, 'MODEL_TIMEOUT'), miss(3, 'MODEL_TIMEOUT')], 'Not answering, last tried 3 min ago, last answered 20 min ago'],
  ['Fixture Gone', [miss(6, 'MODEL_UNAVAILABLE')], 'Not available, last tried 6 min ago'],
  ['Fixture Full', [miss(2, 'RATE_LIMITED'), miss(1, 'RATE_LIMITED')], 'Too busy, last tried 1 min ago'],
  ['Fixture Once', [miss(1, 'RATE_LIMITED')], 'Was too busy 1 min ago'],
  ['Fixture Unused', [], 'Not used recently']
];
const idOf = (name: string) => `vendor/${name.toLowerCase().replace(' ', '-')}`;

beforeEach(() => {
  __resetModelHealthForTests();
  server.models = CASES.map(([name]) => model(idOf(name), name));
  server.report = {
    models: Object.fromEntries(CASES.filter(([, o]) => o.length).map(([name, o]) => [idOf(name), assessModelHealth(o, { now: NOW })])),
    providers: {}, checkedAt: new Date(NOW).toISOString()
  };
});
afterEach(() => cleanup());

const show = async () => {
  render(<ChatModelPicker selectedModelId={null} autoMode onSelect={vi.fn()} onSelectAuto={vi.fn()} onClose={vi.fn()} />);
  await screen.findByText('Fixture Quick');
  await screen.findAllByText(/last answered 2 min ago/);
};
const rowOf = (name: string) => screen.getByText(name).closest('li')!;

describe('what the picker says of each model', () => {
  it('working, slow, not answering, not available, and when that was last seen', async () => {
    await show();
    for (const [name, , words] of CASES) expect(rowOf(name).textContent, name).toContain(words);
  });

  it('recommends none that is slow or failing', async () => {
    await show();
    const group = screen.queryByRole('heading', { name: 'Recommended' })?.closest('section');
    for (const name of ['Fixture Slow', 'Fixture Down', 'Fixture Silent', 'Fixture Gone', 'Fixture Full', 'Fixture Once']) {
      if (group) expect(within(group as HTMLElement).queryByText(name), name).toBeNull();
    }
  });

  it('recommends the ones that just answered before the ones nobody asked, and says each by its own name', async () => {
    const claude = model('anthropic/fixture-writer', 'Anthropic: Fixture Writer', { createdAt: 9 });
    const older = model('google/fixture-older', 'Google: Fixture Older', { createdAt: 2 });
    const newer = model('google/fixture-newer', 'Google: Fixture Newer', { createdAt: 5 });
    server.models = [claude, older, newer];
    server.report = { models: { [older.id]: assessModelHealth([ok(1, 800)], { now: NOW }) }, providers: {}, checkedAt: new Date(NOW).toISOString() };
    render(<ChatModelPicker selectedModelId={null} autoMode onSelect={vi.fn()} onSelectAuto={vi.fn()} onClose={vi.fn()} />);
    await screen.findByText(/last answered 1 min ago/);
    const group = screen.getByRole('heading', { name: 'Recommended' }).closest('section') as HTMLElement;
    expect(within(group).getAllByText(/^Fixture /).map((n) => n.textContent)).toEqual(['Fixture Older', 'Fixture Writer']);
    expect(document.body.textContent).not.toContain('Google: Fixture');
  });

  it('"Working now" leaves only the ones that answered', async () => {
    await show();
    fireEvent.click(screen.getByRole('radio', { name: 'Working now' }));
    expect(screen.getByText('Fixture Quick')).toBeInTheDocument();
    expect(screen.queryByText('Fixture Unused')).toBeNull();
    expect(screen.queryByText('Fixture Down')).toBeNull();
  });

  it('claims nothing, and offers no such filter, when the server has no report', async () => {
    server.report = null;
    render(<ChatModelPicker selectedModelId={null} autoMode onSelect={vi.fn()} onSelectAuto={vi.fn()} onClose={vi.fn()} />);
    await screen.findByText('Fixture Quick');
    expect(document.body.textContent).not.toMatch(/Working|Not used recently|Not answering/);
  });
});

describe('only the model I chose', () => {
  const pick = async (props: Partial<React.ComponentProps<typeof ChatModelPicker>>) => {
    render(<ChatModelPicker selectedModelId={idOf('Fixture Quick')} onSelect={vi.fn()} onSelectAuto={vi.fn()} onClose={vi.fn()} onOnlyThisModel={vi.fn()} {...props} />);
    await screen.findAllByText('Fixture Quick');
  };

  it('is off until the person turns it on, and says what each does', async () => {
    const onOnlyThisModel = vi.fn();
    await pick({ onOnlyThisModel });
    const box = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Only the model I chose' });
    expect(box.checked).toBe(false);
    expect(screen.getByText(/another model does, and the reply says which/)).toBeTruthy();
    fireEvent.click(box);
    expect(onOnlyThisModel).toHaveBeenCalledWith(true);
    cleanup();
    await pick({ onlyThisModel: true });
    expect(screen.getByRole<HTMLInputElement>('checkbox').checked).toBe(true);
    expect(screen.getByText(/nothing else is asked/)).toBeTruthy();
  });

  it('is not asked on Auto', async () => {
    await pick({ selectedModelId: null, autoMode: true });
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
});
