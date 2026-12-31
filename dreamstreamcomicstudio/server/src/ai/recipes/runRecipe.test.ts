// @vitest-environment node
// Gate S11 / S9: runRecipe runs ONLY the model its caller resolved, checked and priced — never the
// recipe's own settings.model (that pin is resolved by the route). A run that fails part-way
// still reports what it had spent, and the failure text is calm (no raw provider error).
import { beforeEach, describe, expect, it, vi } from 'vitest';

const engines = vi.hoisted(() => ({ chat: vi.fn(), swarm: vi.fn(), research: vi.fn() }));
vi.mock('../chat.js', () => ({ runChat: engines.chat }));
vi.mock('../agents/orchestrator.js', () => ({ runSwarm: engines.swarm }));
vi.mock('../research/deepResearch.js', () => ({ runDeepResearch: engines.research }));

const { runRecipe } = await import('./runRecipe.js');
const { getBuiltinRecipe } = await import('./library.js');
const { withSpentUsage } = await import('../usage.js');

const base = { provider: 'openrouter' as const, apiKey: 'k', model: 'vendor/vetted' };
const pinned = { version: '1.0.0', title: 'Pinned', description: 'd', prompt: 'go', settings: { model: 'vendor/expensive' } };

beforeEach(() => {
  engines.chat.mockReset().mockResolvedValue({ text: 'ok', model: 'vendor/vetted', usage: {} });
  engines.swarm.mockReset().mockResolvedValue({ text: 'ok', model: 'vendor/vetted', usage: {}, artifacts: [], trace: { agents: [] } });
  engines.research.mockReset().mockResolvedValue({ text: 'ok', model: 'vendor/vetted', usage: {}, report: {}, trace: {} });
});

describe('runRecipe never runs an unpriced recipe pin', () => {
  it('single-agent recipe: runChat gets the caller’s model', async () => {
    await runRecipe({ ...base, recipe: pinned });
    expect(engines.chat.mock.calls[0][0].model).toBe('vendor/vetted');
  });

  it('swarm recipe: runSwarm gets the caller’s model', async () => {
    await runRecipe({ ...base, recipe: { ...pinned, swarm: true } });
    expect(engines.swarm.mock.calls[0][0].model).toBe('vendor/vetted');
  });

  it('deep-research recipe: the research engine gets the caller’s model', async () => {
    const builtin = getBuiltinRecipe('deep-research-brief')!;
    await runRecipe({ ...base, recipe: { ...builtin, settings: { ...(builtin.settings || {}), model: 'vendor/expensive' } }, values: { topic: 'tides' } });
    expect(engines.research.mock.calls[0][0].model).toBe('vendor/vetted');
  });
});

describe('what a run did', () => {
  it('its card carries each tool with how often it was used, the sources and the time', async () => {
    const url = (n: number) => ({ title: `Page ${n}`, url: `https://example.org/${n}` });
    engines.chat.mockResolvedValueOnce({ text: 'ok', model: 'vendor/vetted', usage: {}, toolEvents: [{ tool: 'web_search', ok: true }, { tool: 'get_news', ok: false }, { tool: 'web_search', ok: true }], citations: [url(1), url(2), url(1)] });
    const r = await runRecipe({ ...base, recipe: pinned });
    const card = r.artifacts[0].data as { steps?: unknown; sources?: number; seconds?: number };
    expect(card.steps).toEqual([{ tool: 'web_search', times: 2 }, { tool: 'get_news', times: 1, failed: 1 }]);
    expect(card.sources).toBe(2);
    expect(card.seconds).toBeGreaterThanOrEqual(1);
  });
});

describe('runRecipe failure path', () => {
  it('reports what a failed run had already spent, with a calm message', async () => {
    engines.chat.mockRejectedValueOnce(withSpentUsage(new Error('OpenRouter /chat/completions failed: 400 {"error":"context"}'), { providerCostUsd: 0.3, totalTokens: 900 }));
    const r = await runRecipe({ ...base, recipe: pinned });
    expect(r.usage.providerCostUsd).toBe(0.3);
    expect(r.text).toContain("couldn't finish");
    expect(r.text).not.toMatch(/OpenRouter|failed:|\{|400/);
  });

  it('on a live stream the failure itself is thrown, with what it had spent, so the page can say what went wrong', async () => {
    const failure = withSpentUsage(new Error('provider down'), { providerCostUsd: 0.3 });
    engines.chat.mockRejectedValueOnce(failure);
    await expect(runRecipe({ ...base, recipe: pinned, live: {} })).rejects.toBe(failure);
  });

  it('a live run tells its engine where to report its stages', async () => {
    const live = { onStatus: vi.fn(), onAttempt: vi.fn(), onReset: vi.fn(), onArtifact: vi.fn(), onToolEvent: vi.fn(), failWhenEmpty: true };
    await runRecipe({ ...base, recipe: pinned, live });
    expect(engines.chat.mock.calls[0][0]).toMatchObject(live);
    await runRecipe({ ...base, recipe: { ...pinned, swarm: true }, live });
    const { onStatus, onAttempt, onReset } = live;
    expect(engines.swarm.mock.calls[0][0]).toMatchObject({ onStatus, onAttempt, onReset });
  });

  it('keeps the word that an answer is only part of what was asked', async () => {
    engines.swarm.mockResolvedValueOnce({ text: 'So far.', model: 'vendor/vetted', usage: {}, artifacts: [], trace: { agents: [] }, finishReason: 'length', partial: true });
    expect(await runRecipe({ ...base, recipe: { ...pinned, swarm: true } })).toMatchObject({ finishReason: 'length', partial: true });
  });

  it('a failure that spent nothing reports nothing to bill', async () => {
    engines.chat.mockRejectedValueOnce(new Error('provider down'));
    expect((await runRecipe({ ...base, recipe: pinned })).usage).toEqual({});
  });
});

describe('runRecipe in free-only mode (noPaidRetry)', () => {
  it('no engine gets the paid retry; each is told to stay free', async () => {
    await runRecipe({ ...base, recipe: pinned, noPaidRetry: true, fallbackModel: 'vendor/paid-net' });
    await runRecipe({ ...base, recipe: { ...pinned, swarm: true }, noPaidRetry: true });
    const builtin = getBuiltinRecipe('deep-research-brief')!;
    await runRecipe({ ...base, recipe: builtin, values: { topic: 'tides' }, noPaidRetry: true });
    for (const engine of [engines.chat, engines.swarm, engines.research]) {
      expect(engine.mock.calls[0][0]).toMatchObject({ noPaidRetry: true });
      expect(engine.mock.calls[0][0].fallbackModel).toBeUndefined();
    }
  });

  it('off: every engine keeps the paid net (the caller’s, else TEXT_FALLBACK)', async () => {
    await runRecipe({ ...base, recipe: pinned });
    await runRecipe({ ...base, recipe: { ...pinned, swarm: true }, fallbackModel: 'vendor/paid-net' });
    expect(engines.chat.mock.calls[0][0].fallbackModel).toBeTruthy();
    expect(engines.chat.mock.calls[0][0].noPaidRetry).toBeUndefined();
    expect(engines.swarm.mock.calls[0][0].fallbackModel).toBe('vendor/paid-net');
  });
});
