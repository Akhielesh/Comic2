import { beforeEach, describe, it, expect, vi } from 'vitest';

vi.mock('../image.js', () => ({
  generateGeminiImage: vi.fn(async () => ({ dataUrl: 'data:image/png;base64,GEMINI', mimeType: 'image/png', prompt: 'x' })),
}));
vi.mock('../ideogram.js', () => ({ generateIdeogramImage: vi.fn(async () => ({ dataUrl: 'data:image/png;base64,IDEO' })) }));
vi.mock('../flux.js', () => ({ generateFluxImage: vi.fn(async () => ({ dataUrl: 'data:image/png;base64,FLUX' })) }));
const gatewayFailure = vi.hoisted(() => ({ next: null as unknown }));
const gatewayCalls = vi.hoisted(() => [] as { id: string; request: Record<string, unknown>; ctx: unknown }[]);
const privacy = vi.hoisted(() => ({ active: false }));
const imagesApi = vi.hoisted(() => ({ calls: [] as Record<string, unknown>[] }));
vi.mock('../privacy/scope.js', async (original) => ({ ...(await original<object>()), connectorPrivacyActive: () => privacy.active }));
vi.mock('../../comic/imageClient.js', async (original) => ({
  ...(await original<object>()),
  createImageGenerator: () => async (request: Record<string, unknown>) => {
    imagesApi.calls.push(request);
    return { dataUrl: 'data:image/png;base64,IMAGESAPI' };
  }
}));
vi.mock('../gateway.js', () => ({
  getProvider: (id: string) => ({
    generateImage: vi.fn(async (request: Record<string, unknown>, ctx: unknown) => {
      gatewayCalls.push({ id, request, ctx });
      if (gatewayFailure.next) {
        const err = gatewayFailure.next;
        gatewayFailure.next = null;
        throw err;
      }
      return { imageDataUrl: `data:image/png;base64,${id.toUpperCase()}`, images: [], model: id, usage: {} };
    })
  }),
  resolveProviderContext: (apiKey: string) => ({ apiKey, byok: true })
}));

import { makeImageTool, imageGenAvailable, imageFailureKind } from './imageGen.js';
import { generateGeminiImage } from '../image.js';
import { generateIdeogramImage } from '../ideogram.js';
import { generateFluxImage } from '../flux.js';

describe('imageGen (BYOK)', () => {
  it('imageGenAvailable reflects whether any user key is present', () => {
    expect(imageGenAvailable({})).toBe(false);
    expect(imageGenAvailable({ geminiKey: 'k' })).toBe(true);
    expect(imageGenAvailable({ ideogramKey: 'k' })).toBe(true);
    expect(imageGenAvailable({ pixazoKey: 'k' })).toBe(true);
    expect(imageGenAvailable({ openaiKey: 'k' })).toBe(true);
    expect(imageGenAvailable({ xaiKey: 'k' })).toBe(true);
  });

  it('generates via OpenAI / xAI through the provider gateway when only those keys are present', async () => {
    expect((await makeImageTool({ openaiKey: 'k' }).execute({ prompt: 'x' })).images?.[0].url).toContain('OPENAI');
    const xai = await makeImageTool({ xaiKey: 'k' }).execute({ prompt: 'x' });
    expect(xai.images?.[0].url).toContain('XAI');
    expect(xai.content).toMatch(/xAI/);
  });

  it('generates via Gemini with the user key and returns the image', async () => {
    const r = await makeImageTool({ geminiKey: 'k' }).execute({ prompt: 'a fox', aspectRatio: '16:9' });
    expect(r.images?.[0].url).toContain('GEMINI');
    expect(r.content).toMatch(/Gemini/);
  });

  it('falls back to Ideogram, then Flux, by available key', async () => {
    expect((await makeImageTool({ ideogramKey: 'k' }).execute({ prompt: 'x' })).images?.[0].url).toContain('IDEO');
    expect((await makeImageTool({ pixazoKey: 'k' }).execute({ prompt: 'x' })).images?.[0].url).toContain('FLUX');
  });

  it('returns a clear notice when no key is configured', async () => {
    const r = await makeImageTool({}).execute({ prompt: 'x' });
    expect(r.notice?.message).toMatch(/no image/i);
  });

  it('requires a prompt', async () => {
    const r = await makeImageTool({ geminiKey: 'k' }).execute({ prompt: '' });
    expect(r.content).toMatch(/provide a prompt/i);
  });

  describe('a failed picture returns a fixed sentence, never the raw error', () => {
    const FAKE = `sk-proj-${'test0000'.repeat(6)}`;
    const sentence = (vendor: string, why: string) =>
      `That picture couldn't be made with your ${vendor} key: ${why}. Try again, or pick another picture model.`;
    const tagged = (status: number, message: string) => Object.assign(new Error(message), { status });

    it('a provider error that contains a key yields the fixed sentence and no key text', async () => {
      gatewayFailure.next = new Error(`OpenAI /images/generations failed: 401 Unauthorized Incorrect API key provided: ${FAKE}`);
      const r = await makeImageTool({ openaiKey: 'k' }).execute({ prompt: 'x' });
      expect(r.content).toBe(sentence('OpenAI', 'it was refused'));
      expect(r.content).not.toContain('sk-');
      expect(r.images).toBeUndefined();
    });

    it('the person is told the same sentence, so the step does not pass for a picture that was drawn', async () => {
      gatewayFailure.next = new Error('OpenAI /images/generations failed: 402 Payment Required (insufficient_credits)');
      const r = await makeImageTool({ openaiKey: 'k' }).execute({ prompt: 'x' });
      expect(r.notice).toEqual({ level: 'warn', message: sentence('OpenAI', 'it is out of credit') });

      vi.mocked(generateGeminiImage).mockResolvedValueOnce({ dataUrl: '' } as Awaited<ReturnType<typeof generateGeminiImage>>);
      const none = await makeImageTool({ geminiKey: 'k' }).execute({ prompt: 'x' });
      expect(none.images).toBeUndefined();
      expect(none.notice).toEqual({ level: 'warn', message: 'No picture came back. A more exact description may help.' });
    });

    it('out of credit, refused and busy each get their own words', async () => {
      vi.mocked(generateGeminiImage).mockRejectedValueOnce(tagged(429, 'You exceeded your current quota, please check your plan and billing details.'));
      expect((await makeImageTool({ geminiKey: 'k' }).execute({ prompt: 'x' })).content).toBe(sentence('Google', 'it is out of credit'));

      vi.mocked(generateIdeogramImage).mockRejectedValueOnce(new Error('Invalid Ideogram API key. Please generate a fresh key at ideogram.ai/manage-api.'));
      expect((await makeImageTool({ ideogramKey: 'k' }).execute({ prompt: 'x' })).content).toBe(sentence('Ideogram', 'it was refused'));

      vi.mocked(generateFluxImage).mockRejectedValueOnce(new Error('Image request timed out after 90000ms'));
      expect((await makeImageTool({ pixazoKey: 'k' }).execute({ prompt: 'x' })).content).toBe(sentence('Pixazo', 'the service is busy'));

      gatewayFailure.next = new Error('xAI /images/generations failed: 402 Payment Required (insufficient_credits) top up');
      expect((await makeImageTool({ xaiKey: 'k' }).execute({ prompt: 'x' })).content).toBe(sentence('xAI', 'it is out of credit'));

      gatewayFailure.next = new Error('OpenAI /images/generations failed: 400 Bad Request (content_policy_violation) rejected');
      expect((await makeImageTool({ openaiKey: 'k' }).execute({ prompt: 'x' })).content).toBe(sentence('OpenAI', 'it was refused'));

      gatewayFailure.next = new Error('OpenAI /images/generations failed: 503 Service Unavailable');
      expect((await makeImageTool({ openaiKey: 'k' }).execute({ prompt: 'x' })).content).toBe(sentence('OpenAI', 'the service is busy'));
    });

    it('a rate limit reads as busy, not out of credit; a quota or billing 429 is still credit', () => {
      expect(imageFailureKind(new Error('Ideogram request failed: 429 Too Many Requests: Rate limit exceeded'))).toBe('busy');
      expect(imageFailureKind(tagged(429, 'Resource has been exhausted (e.g. check quota).'))).toBe('busy');
      expect(imageFailureKind(tagged(429, 'Too Many Requests'))).toBe('busy');
      expect(imageFailureKind(tagged(429, 'You exceeded your current quota (insufficient_quota).'))).toBe('credit');
      expect(imageFailureKind(new Error('OpenRouter /images failed: 403 Forbidden Key limit exceeded (total limit)'))).toBe('credit');
      expect(imageFailureKind(new Error('Monthly spending limit reached for this key'))).toBe('credit');
    });

    it('reads the vendor status of a gateway error, not our mapped answer', () => {
      const mapped = Object.assign(new Error('OpenAI /images/generations failed: 401 Unauthorized (invalid_api_key) nope'), { status: 502, vendorStatus: 401 });
      expect(imageFailureKind(mapped)).toBe('refused');
      const credit = Object.assign(new Error('xAI /images/generations failed'), { status: 503, vendorStatus: 402 });
      expect(imageFailureKind(credit)).toBe('credit');
    });

    it('a picture blocked for safety reads as refused', async () => {
      vi.mocked(generateGeminiImage).mockRejectedValueOnce(new Error('Image generation returned no image. finishReason=SAFETY'));
      expect((await makeImageTool({ geminiKey: 'k' }).execute({ prompt: 'x' })).content).toBe(sentence('Google', 'it was refused'));
    });
  });

  describe('the models it draws with', () => {
    beforeEach(() => {
      gatewayCalls.length = 0;
      imagesApi.calls.length = 0;
      privacy.active = false;
      vi.mocked(generateGeminiImage).mockClear();
    });
    const draw = (keys: Parameters<typeof makeImageTool>[0], args: Record<string, unknown> = {}) => makeImageTool(keys).execute({ prompt: 'a fox', ...args });

    it('OpenAI: GPT Image 2.6 Flare at a stated size and quality, never the vendor\'s own choice', async () => {
      await draw({ openaiKey: 'k' }, { aspectRatio: '2:3' });
      expect(gatewayCalls[0]).toMatchObject({ id: 'openai', request: { model: 'gpt-image-2.6-flare', quality: 'medium', size: expect.stringMatching(/^\d+x\d+$/) } });
    });

    it('a server setting that names a shut-down OpenAI model moves, and the answer says so', async () => {
      vi.stubEnv('OPENAI_IMAGE_MODEL', 'gpt-image-1');
      try {
        const r = await draw({ openaiKey: 'k' });
        expect(gatewayCalls[0].request.model).toBe('gpt-image-2.6-flare');
        expect(r.content).toContain('GPT Image 1 was shut down on October 23, 2026. New images use GPT Image 2.6 Flare.');
      } finally {
        vi.unstubAllEnvs();
      }
    });

    it('an OpenRouter key alone draws, once, with the everyday model at a thinking level OpenRouter lists', async () => {
      expect(imageGenAvailable({ openrouterKey: 'k' })).toBe(true);
      expect((await draw({ openrouterKey: 'k' })).images).toHaveLength(1);
      expect(gatewayCalls).toHaveLength(1);
      expect(gatewayCalls[0]).toMatchObject({ id: 'openrouter', request: { model: 'google/gemini-nano-banana-3', imageSize: '1K', thinkingLevel: 'minimal', retries: 1 } });
    });

    it('a direct key still wins over OpenRouter, so adding one changes nobody\'s provider', async () => {
      await draw({ openrouterKey: 'k', xaiKey: 'x' });
      expect(gatewayCalls.map((c) => c.id)).toEqual(['xai']);
    });

    it('a named model runs where its key is: Google, OpenAI direct, or OpenRouter\'s Images API', async () => {
      await draw({ geminiKey: 'g', openaiKey: 'o' }, { model: 'nano-banana-2.1' });
      expect(vi.mocked(generateGeminiImage).mock.calls[0][5]).toBe('gemini-nano-banana-2.1');
      await draw({ geminiKey: 'g', openaiKey: 'o' }, { model: 'gpt-image-2.6-sunburst' });
      expect(gatewayCalls[0]).toMatchObject({ id: 'openai', request: { model: 'gpt-image-2.6-sunburst' } });
      await draw({ geminiKey: 'g', openrouterKey: 'r' }, { model: 'gpt-image-2.6-sunburst' });
      expect(imagesApi.calls[0]).toMatchObject({ spec: { id: 'gpt-image-2.6-sunburst' }, resolution: '1K', singleRequest: true });
    });

    it('a named model without its key says which key it needs and draws nothing else instead', async () => {
      const r = await draw({ geminiKey: 'g' }, { model: 'gpt-image-2.6-flare' });
      expect(r.content).toMatch(/GPT Image 2\.6 Flare needs an OpenAI or OpenRouter key/);
      expect(r.images).toBeUndefined();
      expect(generateGeminiImage).not.toHaveBeenCalled();
    });

    it('while a chat reads connected accounts, GPT Image never goes to OpenRouter\'s Images API', async () => {
      privacy.active = true;
      const r = await draw({ openrouterKey: 'r' }, { model: 'gpt-image-2.6-flare' });
      expect(imagesApi.calls).toHaveLength(0);
      expect(r.content).toMatch(/connected accounts/);
      expect(r.notice).toEqual({ level: 'warn', message: r.content });
    });

    it('a Google key without Nano Banana 3 gets the picture from 2.1, and the answer says so', async () => {
      vi.mocked(generateGeminiImage).mockRejectedValueOnce(Object.assign(new Error('models/gemini-nano-banana-3 is not found for API version v1beta'), { status: 404 }));
      const r = await draw({ geminiKey: 'g' });
      expect(vi.mocked(generateGeminiImage).mock.calls.map((c) => c[5])).toEqual([undefined, 'gemini-nano-banana-2.1']);
      expect(r.images).toHaveLength(1);
      expect(r.content).toContain("Nano Banana 3 isn't available with this key yet, so Nano Banana 2.1 drew it. It costs no more.");
    });

    it('a refused key or an empty balance is never answered with another model', async () => {
      vi.mocked(generateGeminiImage).mockRejectedValueOnce(Object.assign(new Error('API key not valid. Please pass a valid API key.'), { status: 400 }));
      await draw({ geminiKey: 'g' });
      expect(generateGeminiImage).toHaveBeenCalledTimes(1);
    });
  });
});

describe('pictures for a build', () => {
  it('draws no more than it may, and says so', async () => {
    const { limitPictures, makeImageTool } = await import('./imageGen.js');
    const tool = limitPictures(makeImageTool({ geminiKey: 'g' }), 2);
    for (let i = 0; i < 2; i += 1) expect((await tool.execute({ prompt: 'a harbour' })).images).toHaveLength(1);
    const third = await tool.execute({ prompt: 'a harbour' });
    expect(third.images).toBeUndefined();
    expect(third.content).toMatch(/2 pictures for this answer are used up/);
    // A limit the model works within is nothing to warn the person about.
    expect(third.notice).toBeUndefined();
  });
});
