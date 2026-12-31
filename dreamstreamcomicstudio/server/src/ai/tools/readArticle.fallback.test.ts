// @vitest-environment node
//
// When a page does not come: who may be asked instead, what is never handed on, and what one bad page says about
// its site. Every edge of the network is a fake.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseJinaReader, readArticle, __resetArticles } from './readArticle.js';
import { resolveTools } from './registry.js';
import { isHostBlocked, __resetReadCache } from './readCache.js';
import { __setNetForTests } from './safeNet.js';
import { __resetProviderUsage, assertProviderBudget, pageProviderFor } from '../../lib/providerUsage.js';
import { runWithAccount } from '../../lib/accountContext.js';

const long = (words: string) => `${words} ${'This sentence makes the paragraph long enough for the reader to keep it. '.repeat(4)}`;
const READER = `Title: The harbour reopens\n\nMarkdown Content:\n${long('The harbour opened again on Monday.')}\n\n${long('Boats left at first light.')}`;

type Page = (url: string, init?: RequestInit) => Response | Promise<Response>;
let restore: (() => void) | undefined;
const net = (page: Page, reader: () => Response = () => new Response(READER, { headers: { 'content-type': 'text/plain' } })) => {
  const pages = vi.fn(async (url: string, init?: RequestInit) => page(url, init));
  const viaReader = vi.fn(async (url: string) => {
    if (!url.startsWith('https://r.jina.ai/')) return new Response('', { status: 503 });
    return reader();
  });
  restore = __setNetForTests({ transport: pages, resolve: async () => [{ address: '93.184.216.34', family: 4 }] });
  vi.stubGlobal('fetch', viaReader);
  return { pages, reader: () => viaReader.mock.calls.filter(([u]) => u.startsWith('https://r.jina.ai/')) };
};
const status = (code: number): Page => () => new Response('no', { status: code });
const signedIn = <T>(run: () => Promise<T>) => runWithAccount('reader-1', run);

beforeEach(() => {
  __resetReadCache();
  __resetArticles();
  __resetProviderUsage();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  restore?.();
  restore = undefined;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a page that did not answer', () => {
  it.each([
    ['an error on its side', status(503)],
    ['no connection', () => { throw Object.assign(new Error('reset'), { code: 'ECONNRESET' }); }]
  ] as [string, Page][])('%s: the reader proxy is asked for a signed-in person, never for a visitor', async (_name, page) => {
    const web = net(page);
    expect((await runWithAccount(null, () => readArticle('https://harbour.example/reopens'))).ok).toBe(false);
    expect(web.reader()).toHaveLength(0);
    const out = await signedIn(() => readArticle('https://harbour.example/reopens'));
    expect(out).toMatchObject({ ok: true, access: 'open', title: 'The harbour reopens' });
    expect(web.reader()).toHaveLength(1);
  });

  it.each([401, 402, 404, 410, 451])('%i is an answer: nobody else is asked', async (code) => {
    const web = net(status(code));
    expect((await signedIn(() => readArticle('https://harbour.example/reopens'))).ok).toBe(false);
    expect(web.reader()).toHaveLength(0);
  });

  it.each([
    'https://harbour.example/reopens?access_token=abc',
    'https://harbour.example/reopens?sig=abc',
    'https://harbour.example/share/a8Fk29dkQ0zLx82mNv71PqRt',
    'https://harbour.example/d/3f2b8c1e-7a44-4d0a-9b1c-5e6f7a8b9c0d/view',
    'https://someone:word@harbour.example/reopens'
  ])('an address that could hold a key is not handed on: %s', async (url) => {
    const web = net(status(503));
    await signedIn(() => readArticle(url));
    expect(web.reader()).toHaveLength(0);
  });

  it('an address we never call is not handed on either', async () => {
    const web = net(status(200));
    __setNetForTests({ resolve: async () => [{ address: '10.0.0.7', family: 4 }] });
    expect(await signedIn(() => readArticle('https://inside.example/a'))).toMatchObject({ ok: false, access: 'unsafe' });
    expect(web.reader()).toHaveLength(0);
  });

  it('the page and the reader share one limit, inside the tool’s own', async () => {
    vi.useFakeTimers();
    try {
      const hang = (_u: string, init?: RequestInit) => new Promise<Response>((_, no) => init?.signal?.addEventListener('abort', () => no(new DOMException('aborted', 'AbortError'))));
      net(hang);
      vi.stubGlobal('fetch', vi.fn(hang));
      let took = 0;
      const from = Date.now();
      void signedIn(() => readArticle('https://harbour.example/slow')).then(() => (took = Date.now() - from));
      await vi.advanceTimersByTimeAsync(30_000);
      expect(took).toBeGreaterThan(9_000);
      expect(took).toBeLessThanOrEqual(18_000);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('a site that keeps its pieces for subscribers', () => {
  const html = (body: string, head = '') => () => new Response(`<html><head>${head}</head><body>${body}</body></html>`, { headers: { 'content-type': 'text/html' } });
  const paragraphs = (n: number, word: string) => Array.from({ length: n }, (_, i) => `<p>${long(`${word} ${i} of the harbour story.`)}</p>`).join('');
  const whole = `${long('The open part.')} ${Array.from({ length: 12 }, (_, i) => long(`HIDDEN part ${i}.`)).join(' ')}`;
  const data = `<script type="application/ld+json">${JSON.stringify({ '@type': 'NewsArticle', headline: 'The harbour reopens', articleBody: whole })}</script>`;
  const shown = (out: { blocks: { text: string }[] }) => out.blocks.map((b) => b.text).join('\n');

  it('a dropped connection is not a reason to read it through somebody else', async () => {
    const web = net(() => { throw Object.assign(new Error('reset'), { code: 'ECONNRESET' }); });
    const out = await signedIn(() => readArticle('https://www.wsj.com/articles/harbour-reopens'));
    expect(out).toMatchObject({ ok: false, access: 'unreachable', blocks: [] });
    expect(web.reader()).toHaveLength(0);
  });

  it('nor is a short link that leads there', async () => {
    const web = net((url) => {
      if (url.startsWith('https://short.example')) return new Response(null, { status: 302, headers: { location: 'https://www.wsj.com/articles/harbour-reopens' } });
      throw Object.assign(new Error('reset'), { code: 'ECONNRESET' });
    });
    expect((await signedIn(() => readArticle('https://short.example/a'))).ok).toBe(false);
    expect(web.reader()).toHaveLength(0);
  });

  it.each(['https://www.ft.com/content/harbour', 'https://unknown.example/harbour'])('the text behind the wall is not taken from the page’s data: %s', async (url) => {
    net(html(`<article>${paragraphs(6, 'Open')}<div class="wall">Subscribe to continue reading this story</div></article>`, data));
    const out = await signedIn(() => readArticle(url));
    expect(out).toMatchObject({ ok: false, access: 'subscribers' });
    expect(shown(out)).not.toContain('HIDDEN');
    expect(shown(out)).toContain('Open 0');
  });

  it('a long preview with the wall under it is a preview, not the whole piece', async () => {
    net(html(`<article>${paragraphs(8, 'Open')}<p>To continue reading, become a member.</p></article>`));
    expect(await signedIn(() => readArticle('https://unknown.example/harbour'))).toMatchObject({ ok: false, access: 'subscribers' });
  });

  it('an invitation under a free piece does not close it, and neither does a copy of the text on a free page', async () => {
    net(html(`<article>${paragraphs(8, 'Open')}<p>Subscribe to read more stories like this one every week.</p></article>`));
    expect(await signedIn(() => readArticle('https://unknown.example/free'))).toMatchObject({ ok: true, access: 'open' });
    net(html('<div id="root"></div>', data));
    expect(await signedIn(() => readArticle('https://unknown.example/scripts'))).toMatchObject({ ok: true, access: 'open' });
  });

  it('its lighter page is not opened in its place', async () => {
    const web = net((url) =>
      url.includes('/amp') ? html(`<article>${paragraphs(12, 'Light')}</article>`)() : html('<div id="root"></div>', '<link rel="amphtml" href="https://www.telegraph.co.uk/amp/harbour">')()
    );
    expect(await signedIn(() => readArticle('https://www.telegraph.co.uk/news/harbour'))).toMatchObject({ ok: false, access: 'subscribers', blocks: [] });
    expect(web.pages.mock.calls.filter(([u]) => u.includes('/amp'))).toHaveLength(0);
    expect(web.reader()).toHaveLength(0);
  });

  it('a wall the reader proxy met is a wall', () => {
    const page = (above: string, below = '') => `Title: The harbour\n${above}\nMarkdown Content:\n${long('One.')}\n\n${long('Two.')}\n\n${below}`;
    expect(parseJinaReader(page('URL Source: https://www.wsj.com/articles/x'))).toBeNull();
    expect(parseJinaReader(page('URL Source: https://harbour.example/x', 'Subscribe now to continue reading.'))).toBeNull();
    expect(parseJinaReader(page('URL Source: https://harbour.example/x'))?.blocks).toHaveLength(2);
  });
});

it('the reader proxy’s own error and check pages are not articles', () => {
  const body = `Markdown Content:\n${long('Just a moment.')}`;
  expect(parseJinaReader(`Title: Oops\n\nWarning: Target URL returned error 403: Forbidden\n\n${body}`)).toBeNull();
  expect(parseJinaReader(`Title: Oops\n\nWarning: This page maybe requiring CAPTCHA, please make sure you are authorized\n\n${body}`)).toBeNull();
  expect(parseJinaReader(`Title: Fine\n\n${body}`)?.title).toBe('Fine');
});

describe('one page and its site', () => {
  const [tool] = resolveTools(['read_url']);
  const read = (url: string, signal?: AbortSignal) => runWithAccount(null, () => tool.execute({ url }, signal));

  it('a refused page leaves the rest of the site readable; a second one does not', async () => {
    const web = net(status(403));
    await read('https://harbour.example/a');
    expect(isHostBlocked('harbour.example')).toBe(false);
    await read('https://harbour.example/b');
    expect(isHostBlocked('harbour.example')).toBe(true);
    const before = web.pages.mock.calls.length;
    const out = await read('https://harbour.example/c');
    expect(out.content).toMatch(/Could not read https:\/\/harbour\.example\/c/);
    expect(out.failure).toBe('empty');
    expect(web.pages.mock.calls.filter(([u]) => u === 'https://harbour.example/c')).toHaveLength(0);
    expect(before).toBeGreaterThanOrEqual(2);
  });

  it('missing pages, a stop and our own limit say nothing about the site', async () => {
    net(status(404));
    for (const p of ['a', 'b', 'c']) await read(`https://harbour.example/${p}`);
    expect(isHostBlocked('harbour.example')).toBe(false);
    const stop = new AbortController();
    stop.abort();
    for (const p of ['d', 'e', 'f']) await read(`https://harbour.example/${p}`, stop.signal).catch(() => undefined);
    expect(isHostBlocked('harbour.example')).toBe(false);
    const full = 'https://busy.example/x';
    for (let i = 0; i < 60; i += 1) assertProviderBudget(full, Date.now(), pageProviderFor(full));
    for (const p of ['a', 'b', 'c']) await read(`https://busy.example/${p}`);
    expect(isHostBlocked('busy.example')).toBe(false);
  });
});
