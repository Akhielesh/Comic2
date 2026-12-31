// @vitest-environment node
// NVIDIA answers appear word by word, and a refused key says so. The network is a fake.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { chatFailureCode, partialResultOf } from './errors.js';
import { nvidiaProvider } from './nvidia.js';

afterEach(() => vi.unstubAllGlobals());

const sse = (...chunks: unknown[]) =>
  new Response(chunks.map((c) => `data: ${typeof c === 'string' ? c : JSON.stringify(c)}\n\n`).join(''), { status: 200 });
const word = (content: string, finish_reason: string | null = null) => ({ model: 'nvidia/test-model', choices: [{ delta: { content }, finish_reason }] });
const REQ = { model: 'nvidia/test-model', messages: [{ role: 'user' as const, content: 'hi' }] };

describe('NVIDIA text', () => {
  it('is delivered as it is written, with the usage at the end', async () => {
    const fetcher = vi.fn(async () => sse(word('Hello '), word('there', 'stop'), { choices: [], usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 } }, '[DONE]'));
    vi.stubGlobal('fetch', fetcher);
    const seen: string[] = [];
    const out = await nvidiaProvider.generateTextStream!(REQ, { apiKey: 'nvapi-test', byok: true }, (d) => d.content && seen.push(d.content));
    expect(seen).toEqual(['Hello ', 'there']);
    expect(out).toMatchObject({ text: 'Hello there', finishReason: 'stop', usage: { totalTokens: 7 } });
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://integrate.api.nvidia.com/v1/chat/completions');
    expect(init.redirect).toBe('error');
  });

  it('a refused key and a full line carry their cause', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"detail":"no"}', { status: 401 })));
    await expect(nvidiaProvider.generateTextStream!(REQ, { apiKey: 'nvapi-test', byok: true }, () => undefined)).rejects.toMatchObject({ vendorStatus: 401, publicCode: 'PROVIDER_KEY_REJECTED' });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"detail":"slow down"}', { status: 429, headers: { 'retry-after': '7' } })));
    await expect(nvidiaProvider.generateText({ ...REQ, retries: 1 }, { apiKey: 'nvapi-test', byok: true })).rejects.toMatchObject({ vendorStatus: 429, retryAfterSec: 7 });
  });

  it('a safety stop part-way fails with the words that came before it', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => sse(word('Hello '), word('there', 'content_filter'), '[DONE]')));
    const err = await nvidiaProvider.generateTextStream!(REQ, { apiKey: 'nvapi-test', byok: true }, () => undefined).catch((e) => e);
    expect(chatFailureCode(err)).toBe('REFUSED');
    expect(partialResultOf(err)).toMatchObject({ text: 'Hello there', finishReason: 'cut' });
  });
});
