import { describe, it, expect, vi, beforeEach } from 'vitest';

// Auto's strong chat pick must follow the CURRENT generations: the newest Sonnet over an older one,
// never Opus ahead of a newer Sonnet, and never a batch variant (it answers hours later).
const catalogMock = vi.hoisted(() => ({ models: [] as any[] }));
vi.mock('../services/modelCatalog.js', () => ({ getCatalog: async () => catalogMock }));
vi.mock('../services/telemetryAnalytics.js', () => ({ getModelLatency: async () => ({}) }));
vi.mock('../services/modelStats.js', () => ({ loadScoreMap: async () => new Map() }));

import { pickSmartChatModel } from './autoRouter.js';

const paid = (id: string) => ({
  id,
  name: id,
  source: 'openrouter',
  inputModalities: ['text'],
  outputModalities: ['text'],
  supportedParameters: ['tools'],
  pricing: { promptPerToken: 0.000002, completionPerToken: 0.00001, imagePerImage: 0, requestFlat: 0 },
  isFree: false,
  costClass: 'paid',
  supportsImageOutput: false,
  supportsImageInput: true,
  supportsJsonOutput: true,
  roles: [],
  costBand: 'mid',
  drawbacks: [],
  possibilities: []
});

describe('pickSmartChatModel', () => {
  beforeEach(() => {
    catalogMock.models = [];
  });

  it('prefers the newest Sonnet, skipping its batch variant and Opus', async () => {
    catalogMock.models = [
      paid('anthropic/claude-opus-5.5'),
      paid('anthropic/claude-sonnet-5.5:batch'),
      paid('anthropic/claude-sonnet-4.6'),
      paid('anthropic/claude-sonnet-5.5'),
      paid('openai/gpt-5')
    ];
    expect(await pickSmartChatModel()).toBe('anthropic/claude-sonnet-5.5');
  });

  it('falls back through older Sonnets before Opus', async () => {
    catalogMock.models = [paid('anthropic/claude-opus-4.8'), paid('anthropic/claude-sonnet-4.6')];
    expect(await pickSmartChatModel()).toBe('anthropic/claude-sonnet-4.6');
  });

  it('a turn with a picture goes to the strongest model that can see it', async () => {
    const seeing = { ...paid('openai/gpt-5'), capabilities: { vision: true } };
    const blind = { ...paid('anthropic/claude-sonnet-5.5'), capabilities: { vision: false } };
    catalogMock.models = [blind, seeing];
    expect(await pickSmartChatModel({ filter: (m) => m.capabilities.vision })).toBe('openai/gpt-5');
    expect(await pickSmartChatModel()).toBe('anthropic/claude-sonnet-5.5');
  });
});
