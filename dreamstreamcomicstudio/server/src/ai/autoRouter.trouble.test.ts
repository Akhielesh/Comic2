// @vitest-environment node
// Auto stays off a model whose recent turns failed, and still answers when every one is in trouble.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const free = (id: string) => ({
  id,
  name: id,
  supportsImageOutput: false,
  outputModalities: ['text'],
  inputModalities: ['text'],
  supportedParameters: ['tools'],
  capabilities: { vision: false },
  contextLength: 128_000,
  costClass: 'free_verified',
  pricing: { promptPerToken: 0, completionPerToken: 0, imagePerImage: 0, requestFlat: 0 }
});
const FIRST = 'z-ai/glm-4.6:free';
const SECOND = 'qwen/qwen3-32b:free';
const THIRD = 'mistralai/mistral-small:free';
vi.mock('../services/modelCatalog.js', () => ({ getCatalog: async () => ({ models: [free(FIRST), free(SECOND), free(THIRD)] }) }));
vi.mock('../services/telemetryAnalytics.js', () => ({ getModelLatency: async () => ({}), getRecentTextOutcomes: async () => [] }));
vi.mock('../services/modelStats.js', () => ({ loadScoreMap: async () => new Map() }));

const { TEXT_FALLBACK, pickTextModelChain } = await import('./autoRouter.js');
const { __resetTextModelHealth, recordTextOutcome } = await import('./textModelHealth.js');
const failTwice = (model: string) => {
  for (let i = 0; i < 2; i += 1) recordTextOutcome({ provider: 'openrouter', model, ok: false, code: 'MODEL_TIMEOUT', byok: false });
};

beforeEach(() => __resetTextModelHealth());

describe('Auto and models in trouble', () => {
  it('leads with the next free model, and the troubled one takes no slot from it', async () => {
    expect((await pickTextModelChain())[0]).toBe(FIRST);
    failTwice(FIRST);
    expect(await pickTextModelChain()).toEqual([SECOND, THIRD, TEXT_FALLBACK]);
  });

  it('on a free-only turn the troubled model is the last resort, not dropped', async () => {
    failTwice(FIRST);
    expect(await pickTextModelChain({ freeOnly: true })).toEqual([SECOND, THIRD, FIRST]);
  });

  it('every free model in trouble: the usual order is used rather than none', async () => {
    [FIRST, SECOND, THIRD].forEach(failTwice);
    expect((await pickTextModelChain({ freeOnly: true }))[0]).toBe(FIRST);
  });

  it('one good answer brings it back', async () => {
    failTwice(FIRST);
    recordTextOutcome({ provider: 'openrouter', model: FIRST, ok: true, byok: false, ttftMs: 700 });
    expect((await pickTextModelChain())[0]).toBe(FIRST);
  });
});
