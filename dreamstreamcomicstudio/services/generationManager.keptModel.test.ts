// The classic build draws a half-drawn project's new panels and sheets with the model that drew it (projectImageModel.ts).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GenerationArtifact, Project } from '../types';

const settings = vi.hoisted(() => ({ model: 'pixazo/flux-1-schnell' }));
vi.mock('./appSettings', async (original) => ({ ...(await original<typeof import('./appSettings')>()), getModelForTask: () => settings.model }));
vi.mock('./db', () => ({
  createSystemNotification: vi.fn(async () => undefined),
  loadArtifactsForProject: vi.fn(async (): Promise<GenerationArtifact[]> => [
    { id: 'a1', projectId: 'p1', timestamp: 1, type: 'image', model: 'gemini-2.5-flash-image', prompt: '', stage: 'panel', outputImageId: 'img1', success: true }
  ])
}));
vi.mock('./geminiService', () => ({
  generatePanelBreakdown: vi.fn(async () => {
    throw new Error('stop here');
  }),
  updateContinuitySummary: vi.fn()
}));
vi.mock('./imageService', () => ({ generateImage: vi.fn(async () => ({ imageId: 'new', imageUrl: 'https://img.test/new.webp' })) }));

import { regenerateSinglePanel, startBackgroundGeneration } from './generationManager';
import { generateImage } from './imageService';
import { IMAGE_MODEL } from './modelPolicy';

const project = (drawn: boolean): Project =>
  ({
    id: 'p1',
    state: {
      script: 'Maya crosses the market.',
      scenes: [{ id: 1, rawText: 'Maya crosses the market.', synopsis: 'Maya crosses.', characters: ['MAYA'], setting: 'Market' }],
      characters: [{ id: 'c1', name: 'MAYA', bio: '', description: 'A lean figure in a dark coat.' }],
      items: [],
      locations: [],
      stylePrompt: 'comic style',
      styleVariants: [{ id: 's1', name: 'Ink', prompt: 'comic style', imageId: 'style1', imageUrl: 'https://img.test/style.webp' }],
      selectedStyleId: 's1',
      styleImageId: 'style1',
      styleImageUrl: 'https://img.test/style.webp',
      styleAspectRatio: '1:1',
      imageResolution: '1K',
      continuity: { lockLevel: 'balanced', bible: { entities: [], sceneBindings: [] } },
      panels: [{ id: 'pn1', sceneId: 1, description: 'Maya at the stall.', prompt: '', ...(drawn ? { imageId: 'img1', imageUrl: 'https://img.test/1.webp' } : {}) }]
    }
  }) as unknown as Project;

const optionsOf = (stage: string) => vi.mocked(generateImage).mock.calls.map((c) => c[5]).filter((o) => o?.stage === stage);

beforeEach(() => {
  vi.clearAllMocks();
  settings.model = 'pixazo/flux-1-schnell';
});

describe('a half-drawn classic project', () => {
  it('redraws a panel with the model that drew it', async () => {
    await regenerateSinglePanel(project(true), 'pn1', '', vi.fn());
    expect(optionsOf('panel_regen')).toEqual([expect.objectContaining({ lockedModelId: 'gemini-2.5-flash-image', keepsProjectModel: true })]);
  });

  it('redraws it with the model chosen in Settings when there is one', async () => {
    settings.model = 'gemini-3-pro-image';
    await regenerateSinglePanel(project(true), 'pn1', '', vi.fn());
    expect(optionsOf('panel_regen')).toEqual([expect.objectContaining({ lockedModelId: 'gemini-3-pro-image' })]);
    expect(optionsOf('panel_regen')[0]).not.toHaveProperty('keepsProjectModel');
  });

  it('draws a missing character sheet with it too, and a project with nothing drawn uses the default', async () => {
    await startBackgroundGeneration(project(true), vi.fn(), vi.fn());
    expect(optionsOf('world')).toEqual([expect.objectContaining({ lockedModelId: 'gemini-2.5-flash-image', keepsProjectModel: true })]);
    vi.mocked(generateImage).mockClear();
    await startBackgroundGeneration(project(false), vi.fn(), vi.fn());
    expect(optionsOf('world')).toEqual([expect.objectContaining({ lockedModelId: IMAGE_MODEL })]);
    expect(optionsOf('world')[0]).not.toHaveProperty('keepsProjectModel');
  });
});
