// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { unfurlUrl, __clearUnfurlCache } from './unfurl.js';
import { __setNetForTests } from './safeNet.js';
import { __resetProviderUsage } from '../../lib/providerUsage.js';

let restore: (() => void) | undefined;
const net = (answer: () => Response) => {
  const asked = vi.fn(async () => answer());
  restore = __setNetForTests({ transport: asked, resolve: async () => [{ address: '93.184.216.34', family: 4 }] });
  return asked;
};
const page = () => new Response('<title>The harbour</title>', { headers: { 'content-type': 'text/html' } });
const URL_ = 'https://harbour.example/a';

beforeEach(() => {
  __clearUnfurlCache();
  __resetProviderUsage();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  restore?.();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('the same link shown many times at once is asked for once', async () => {
  const asked = net(page);
  const all = await Promise.all(Array.from({ length: 6 }, () => unfurlUrl(URL_)));
  expect(all.every((r) => r.title === 'The harbour')).toBe(true);
  expect(asked).toHaveBeenCalledTimes(1);
});

it('a link with no preview is left alone for a short while, then asked again', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  let answer = () => new Response('', { status: 404 });
  const asked = net(() => answer());
  await expect(unfurlUrl(URL_)).rejects.toThrow();
  await expect(unfurlUrl(URL_)).rejects.toThrow();
  expect(asked).toHaveBeenCalledTimes(1);
  answer = page;
  vi.setSystemTime(Date.now() + 91_000);
  expect((await unfurlUrl(URL_)).title).toBe('The harbour');
});
