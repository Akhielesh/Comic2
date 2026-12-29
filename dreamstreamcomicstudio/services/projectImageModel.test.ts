// A half-drawn classic Studio project keeps the image model that drew it, for its panels, sheets and covers.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GenerationArtifact } from '../types';

const settings = vi.hoisted(() => ({ model: 'pixazo/flux-1-schnell', selected: null as string | null }));
vi.mock('./appSettings', () => ({ getModelForTask: () => settings.model }));
vi.mock('./modelSelection', () => ({ getSelectedImageModel: () => settings.selected }));
vi.mock('./db', () => ({ loadArtifactsForProject: vi.fn(), createSystemNotification: vi.fn(async () => undefined) }));
vi.mock('./usageAllowance', async (original) => ({ ...(await original<typeof import('./usageAllowance')>()), getLastAllowanceStatus: vi.fn(() => null) }));

import { createSystemNotification, loadArtifactsForProject } from './db';
import { IMAGE_MODELS } from './imageModels';
import { __resetProjectImageModel, keepProjectModel, panelModelsOnRecord } from './projectImageModel';
import { getLastAllowanceStatus } from './usageAllowance';

const FLASH = 'gemini-2.5-flash-image';
let at = 0;
const drew = (model: string, over: Partial<GenerationArtifact> = {}): GenerationArtifact => {
  at += 1;
  return { id: `a${at}`, projectId: 'p1', timestamp: at, type: 'image', model, prompt: '', stage: 'panel', outputImageId: `img${at}`, success: true, ...over };
};
const panels = [{ imageId: 'img1', imageUrl: 'https://img.test/1.webp' }, { imageId: undefined, imageUrl: undefined }];
const said = () => vi.mocked(createSystemNotification).mock.calls.map((c) => c[0]);

beforeEach(() => {
  vi.clearAllMocks();
  __resetProjectImageModel();
  settings.model = 'pixazo/flux-1-schnell'; // what getModelForTask answers when nothing was chosen
  settings.selected = null;
  vi.mocked(getLastAllowanceStatus).mockReturnValue(null);
});

describe('panelModelsOnRecord', () => {
  it('reads the latest panel, in either spelling, and prefers one that did not fall back', () => {
    expect(panelModelsOnRecord([drew(FLASH), drew('gemini-nano-banana-2.1')])).toEqual({ keep: 'gemini-nano-banana-2.1', last: 'gemini-nano-banana-2.1' });
    expect(panelModelsOnRecord([drew(`google/${FLASH}`)])).toMatchObject({ keep: FLASH });
    expect(panelModelsOnRecord([drew(FLASH), drew('gemini-nano-banana-2.1', { fallbackOccurred: true })]).keep).toBe(FLASH);
  });

  it('counts panels only: not sheets, covers, failures or text', () => {
    const none = [drew(FLASH, { stage: 'world' }), drew(FLASH, { stage: 'cover' }), drew(FLASH, { success: false }), drew(FLASH, { outputImageId: undefined }), drew(FLASH, { type: 'text' })];
    expect(panelModelsOnRecord(none)).toEqual({});
  });

  it('never keeps a model that needs a plan of its own, or one with no references', () => {
    for (const model of IMAGE_MODELS.filter((m) => m.minimumPlanTier || !m.supportsReferences)) {
      expect(panelModelsOnRecord([drew(model.id)]), model.id).toEqual({ last: model.id });
    }
  });
});

describe('keepProjectModel', () => {
  it('a project drawn with Gemini 2.5 Flash Image goes on with it, and nobody is told anything', async () => {
    vi.mocked(loadArtifactsForProject).mockResolvedValue([drew(FLASH)]);
    for (const task of ['panel', 'world', 'cover']) {
      expect(await keepProjectModel(task, { id: 'p1', panels }), task).toEqual({ lockedModelId: FLASH, keepsProjectModel: true });
    }
    expect(said()).toEqual([]);
  });

  it('a project with nothing drawn takes the default, without reading its record', async () => {
    expect(await keepProjectModel('panel', { id: 'p1', panels: [{ imageId: undefined, imageUrl: undefined }] })).toEqual({});
    expect(await keepProjectModel('panel', { id: 'p1', panels: undefined })).toEqual({});
    expect(await keepProjectModel('panel', { id: undefined, panels })).toEqual({});
    expect(loadArtifactsForProject).not.toHaveBeenCalled();
  });

  it('a model somebody chose always wins', async () => {
    vi.mocked(loadArtifactsForProject).mockResolvedValue([drew(FLASH)]);
    settings.model = 'gemini-3-pro-image';
    expect(await keepProjectModel('panel', { id: 'p1', panels })).toEqual({});
    settings.model = 'ideogram/ideogram-v2';
    expect(await keepProjectModel('cover', { id: 'p1', panels })).toEqual({});
    // Ideogram takes no references, so it never drew this project's panels.
    expect(await keepProjectModel('panel', { id: 'p1', panels })).toMatchObject({ lockedModelId: FLASH });
    settings.model = 'pixazo/flux-1-schnell';
    settings.selected = 'openai/gpt-image-2.6-flare';
    expect(await keepProjectModel('panel', { id: 'p1', panels })).toEqual({});
  });

  it('no model to keep: says once which model draws now and what an image costs, in dollars only for people shown dollars', async () => {
    vi.mocked(loadArtifactsForProject).mockResolvedValue([]);
    vi.mocked(getLastAllowanceStatus).mockReturnValue({ governed: false } as ReturnType<typeof getLastAllowanceStatus>);
    expect(await keepProjectModel('panel', { id: 'p1', panels })).toEqual({});
    expect(await keepProjectModel('cover', { id: 'p1', panels })).toEqual({});
    await vi.waitFor(() => expect(said()).toHaveLength(1));
    expect(said()[0]).toMatch(/^We have no record of which model drew this project's earlier panels\. New images use Nano Banana 3\. Each one costs about \$0\.\d\d\.$/);
    expect(vi.mocked(createSystemNotification).mock.calls[0][1]).toEqual({ projectId: 'p1', stage: 'panel' });

    vi.mocked(getLastAllowanceStatus).mockReturnValue(null); // not known yet: never a dollar
    await keepProjectModel('panel', { id: 'p2', panels });
    await vi.waitFor(() => expect(said()).toHaveLength(2));
    expect(said()[1]).toContain('New images use Nano Banana 3.');
    expect(said()[1]).not.toContain('$');
  });

  it('names the model the earlier panels were drawn with when it is known but cannot be kept', async () => {
    vi.mocked(loadArtifactsForProject).mockResolvedValue([drew('ideogram/ideogram-v2')]);
    await keepProjectModel('panel', { id: 'p1', panels });
    await vi.waitFor(() => expect(said()).toHaveLength(1));
    expect(said()[0]).toMatch(/^This project's earlier panels were drawn with Ideogram 2\.0\. New images use Nano Banana 3\. /);
  });

  it('a record that cannot be read is treated as no record', async () => {
    vi.mocked(loadArtifactsForProject).mockRejectedValue(new Error('offline'));
    expect(await keepProjectModel('panel', { id: 'p1', panels })).toEqual({});
    await vi.waitFor(() => expect(said()).toHaveLength(1));
  });
});
