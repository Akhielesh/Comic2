// @vitest-environment node
// The owner's switch for the everyday image model (COMIC_DEFAULT_IMAGE_MODEL): a way back without a code change, and
// nothing a typo or a dearer model can get through.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultImageModelId, setDefaultImageModel } from '../../../shared/comic/models.js';
import { applyDefaultImageModel, geminiImageModelId, openRouterImageModelId } from './defaultModel.js';

vi.spyOn(console, 'warn').mockImplementation(() => undefined);
afterEach(() => {
  setDefaultImageModel(undefined);
  vi.useRealTimers();
});

describe('COMIC_DEFAULT_IMAGE_MODEL', () => {
  it('unset, new work starts on Nano Banana 3 on both routes', () => {
    expect(applyDefaultImageModel('')).toBe('nano-banana-3');
    expect(geminiImageModelId()).toEqual({ id: 'gemini-nano-banana-3' });
    expect(openRouterImageModelId()).toEqual({ id: 'google/gemini-nano-banana-3' });
  });

  it('nano-banana-2.1 puts every route back', () => {
    expect(applyDefaultImageModel(' nano-banana-2.1 ')).toBe('nano-banana-2.1');
    expect(geminiImageModelId().id).toBe('gemini-nano-banana-2.1');
    expect(openRouterImageModelId().id).toBe('google/gemini-nano-banana-2.1');
  });

  it('a dearer, hidden or unknown model is ignored', () => {
    for (const bad of ['nano-banana-pro', 'gpt-image-2.6-sunburst', 'nano-banana-legacy', 'typo']) {
      expect(applyDefaultImageModel(bad)).toBe('nano-banana-3');
      expect(defaultImageModelId()).toBe('nano-banana-3');
    }
  });

  it('a request that names a shut-down model draws with its replacement and says so', () => {
    expect(geminiImageModelId('gemini-3-pro-image-preview')).toMatchObject({ id: 'gemini-3-pro-image', note: expect.stringMatching(/was shut down on June 25, 2026\. New images use Nano Banana Pro\./) });
    vi.useFakeTimers({ now: Date.parse('2027-03-20T00:00:00Z') });
    expect(openRouterImageModelId('google/gemini-2.5-flash-image').id).toBe('google/gemini-nano-banana-3');
  });
});
