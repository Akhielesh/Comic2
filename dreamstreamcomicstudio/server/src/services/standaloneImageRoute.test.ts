// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { reportImageRouteRefusal, rememberImageKeyValidation, selectStandaloneRoute } from './standaloneImageRoute.js';

/** The everyday model, by Google's own id. */
const NEWEST = 'gemini-nano-banana-3';
const personal = (key: string) => ({ key, byok: true });
const keys = { gemini: personal('google-fake'), openrouter: personal('or-fake') };
afterEach(() => vi.unstubAllGlobals());

describe('read-only selection of an image route', () => {
  it('prefers an available personal Gemini key, probes alternatives concurrently and returns only public fields', async () => {
    const reached = new Set<string>();
    let done!: () => void;
    const barrier = new Promise<void>(r => { done = r; });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      reached.add(new URL(url).hostname);
      if (reached.size === 2) done();
      await barrier;
      return Response.json({ data: { limit_remaining: null } });
    }));
    const result = await selectStandaloneRoute('owner-both', keys, NEWEST, false);
    expect(result).toEqual({ provider: 'gemini', payer: 'personal', model: NEWEST });
    expect(await selectStandaloneRoute('owner-both', keys, NEWEST, false)).toEqual(result);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('switches between personal keys before spend when Google rejects the key; free-only requests need one-action consent', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) =>
      url.includes('googleapis') ? new Response(null, { status: 403 }) : Response.json({ data: { limit_remaining: 3 } })));
    await expect(selectStandaloneRoute('owner-expired', keys, NEWEST, true)).rejects.toMatchObject({
      code: 'NO_FREE_MODEL_AVAILABLE', details: { payer: 'personal', provider: 'openrouter' }
    });
    expect((await selectStandaloneRoute('owner-expired', keys, NEWEST, false)).provider).toBe('openrouter');
  });

  it('does not try a known-exhausted personal credential, retire a replacement key, or spend on a different payer', async () => {
    rememberImageKeyValidation('owner-rotation', 'gemini', keys.gemini.key, 'invalid');
    const network = vi.fn(async (url: string) => Response.json({ data: { limit_remaining: url.includes('openrouter') ? 0 : null } }));
    vi.stubGlobal('fetch', network);
    await expect(selectStandaloneRoute('owner-rotation', keys, NEWEST, false)).rejects.toMatchObject({ status: 402, publicCode: 'IMAGE_KEY_EXHAUSTED' });
    expect(network).toHaveBeenCalledTimes(1);
    await expect(selectStandaloneRoute('owner-rotation', { gemini: keys.gemini, openrouter: { key: 'platform', byok: false } }, NEWEST, false))
      .rejects.toMatchObject({ status: 422, publicCode: 'IMAGE_KEY_INVALID' });
    expect(await selectStandaloneRoute('owner-rotation', { ...keys, gemini: personal('replacement') }, NEWEST, false))
      .toMatchObject({ provider: 'gemini', payer: 'personal' });
  });

  it.each([
    ['no spending capacity', 200, 0, 'IMAGE_KEY_EXHAUSTED', 402],
    ['credit exhaustion', 402, null, 'IMAGE_KEY_EXHAUSTED', 402],
    ['rejected credential', 401, null, 'IMAGE_KEY_INVALID', 422],
    ['temporary outage', 503, null, 'IMAGE_ROUTE_UNAVAILABLE', 503],
    ['provider throttle', 429, null, 'IMAGE_ROUTE_UNAVAILABLE', 503]
  ] as const)('distinguishes %s without a generation call', async (label, status, remaining, code, expectedStatus) => {
    const metadata = vi.fn(async () => status === 200 ? Response.json({data:{limit_remaining:remaining}}) : new Response(null, {status}));
    vi.stubGlobal('fetch', metadata);
    await expect(selectStandaloneRoute('owner-' + label, {openrouter:keys.openrouter}, NEWEST, true)).rejects.toMatchObject({status:expectedStatus, publicCode:code});
    expect(metadata).toHaveBeenCalledTimes(1);
    expect(metadata).toHaveBeenCalledWith('https://openrouter.ai/api/v1/key', expect.objectContaining({redirect:'error'}));
  });

  it('GPT Image runs through OpenRouter only: a Google key is never probed for it, and the missing key is named', async () => {
    const readiness = vi.fn().mockResolvedValue('ready');
    const deps = { readiness, circuit: vi.fn().mockReturnValue({ state: 'ok' }) };
    expect(await selectStandaloneRoute('owner-gpt', keys, 'openai/gpt-image-2.6-sunburst', false, deps))
      .toEqual({ provider: 'openrouter', payer: 'personal', model: 'openai/gpt-image-2.6-sunburst' });
    expect(readiness.mock.calls.map(([, provider]) => provider)).toEqual(['openrouter']);
    await expect(selectStandaloneRoute('owner-gpt', { gemini: keys.gemini }, 'openai/gpt-image-2.6-flare', false, deps))
      .rejects.toMatchObject({ status: 422, publicCode: 'IMAGE_KEY_MISSING', message: expect.stringContaining('GPT Image 2.6 Flare runs through OpenRouter') });
  });

  it('refuses a model this workspace does not draw with, whatever the key allows', async () => {
    for (const model of ['gemini-3-pro-image', 'openai/gpt-image-2', 'dall-e-3', 'vendor/unknown'])
      await expect(selectStandaloneRoute('owner-unknown', keys, model, false)).rejects.toMatchObject({ status: 400 });
  });

  it('distinguishes an inaccessible Gemini model from a confirmed invalid credential', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null,{status:404})));
    await expect(selectStandaloneRoute('owner-model-access', {gemini:keys.gemini}, NEWEST, false))
      .rejects.toMatchObject({status:422,publicCode:'IMAGE_MODEL_ACCESS_DENIED'});
  });

  it('suppresses only a refused owner, payer, model and credential tuple before expiry', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000);
    try {
      const deps = { readiness: vi.fn().mockResolvedValue('ready'), circuit: vi.fn().mockReturnValue({state:'ok'}) };
      const original = await selectStandaloneRoute('member-refusal', keys, NEWEST, false, deps);
      reportImageRouteRefusal('member-refusal', original, keys.gemini.key, 'exhausted');
      expect((await selectStandaloneRoute('member-refusal', keys, NEWEST, false, deps)).provider).toBe('openrouter');
      await expect(selectStandaloneRoute('member-refusal', keys, NEWEST, true, deps)).rejects.toMatchObject({code:'NO_FREE_MODEL_AVAILABLE',details:{payer:'personal'}});
      expect((await selectStandaloneRoute('other-refusal', keys, NEWEST, false, deps)).provider).toBe('gemini');
      expect((await selectStandaloneRoute('member-refusal', keys, 'gemini-nano-banana-2.1', false, deps)).provider).toBe('gemini');
      expect((await selectStandaloneRoute('member-refusal', {...keys,gemini:personal('replacement')}, NEWEST, false, deps)).provider).toBe('gemini');
      const platforms = {gemini:{key:keys.gemini.key,byok:false},openrouter:{key:'platform-router',byok:false}};
      const platform = await selectStandaloneRoute('member-refusal', platforms, NEWEST, false, deps);
      expect(platform).toMatchObject({provider:'gemini',payer:'platform'});
      reportImageRouteRefusal('member-refusal', platform, platforms.gemini.key, 'model_denied');
      expect(await selectStandaloneRoute('member-refusal', platforms, NEWEST, false, deps)).toMatchObject({provider:'openrouter',payer:'platform'});
      now.mockReturnValue(61_001);
      expect((await selectStandaloneRoute('member-refusal', keys, NEWEST, false, deps)).provider).toBe('gemini');
    } finally { now.mockRestore(); }
  });

  it('skips a model circuit known to be down and never checks one user’s platform key as a personal credential', async () => {
    const readiness = vi.fn().mockResolvedValue('ready');
    const circuit = vi.fn(provider => ({ state: provider === 'gemini' ? 'down' : 'ok' } as const));
    expect(await selectStandaloneRoute('owner-circuit', keys, NEWEST, false, { circuit, readiness })).toMatchObject({ provider: 'openrouter' });
    expect(readiness).toHaveBeenCalledTimes(1);
  });
});
