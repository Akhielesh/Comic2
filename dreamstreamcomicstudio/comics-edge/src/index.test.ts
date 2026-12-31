// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { COMICS_ALIAS_HOSTS, COMICS_HOST, MAIN_ORIGIN } from '../../services/productHost';
import { createHash } from 'node:crypto';
import { COMICS_APPLE_TOUCH_ICON, MARK_ICON } from '../../shared/brand/icons';
import { markPath } from '../../shared/brand/marks';
import { BRAND, HOME_HEAD, LIBRARY_HEAD, OG_IMAGE_REV, headFor, registerBranding } from './brand';
import { createEdge, type Env } from './index';
import { ALIAS_HOSTS, DEFAULT_CONFIG, HSTS_VALUE, SHARE_HEAD_HEADER, htmlBranding, isEmbedPath, isLibraryShortLink, isLibraryView, libraryLocation, resolveConfig, rewriteLocation } from './policy';
import { SHARE_HEAD_HEADER as MIDDLEWARE_SHARE_HEAD_HEADER } from '../../functions/_middleware';
import { injectHead } from '../../functions/_shared/shareHead';
import { FakeHtmlRewriter } from './testing/fakeHtmlRewriter';

const PUBLIC = 'https://comics.dreamstreamstudio.ai';
const PAGES = 'https://comic2.pages.dev';

const INDEX_HTML = `<!DOCTYPE html><html lang="en"><head>
<meta charset="UTF-8" />
<meta name="description" content="Suite description" />
<meta name="theme-color" content="#000000" media="(prefers-color-scheme: light)" />
<meta name="theme-color" content="#111111" media="(prefers-color-scheme: dark)" />
<link rel="manifest" href="/app.webmanifest" />
<link rel="apple-touch-icon" href="/icons/apple-touch-180.png" />
<link rel="icon" type="image/png" sizes="192x192" href="/suite-icon.png" />
<link rel="icon" type="image/svg+xml" sizes="any" href="/suite-icon.svg" />
<meta property="og:title" content="Old suite title" />
<title>DreamStream Studio — Comics, AI Chat &amp; Code</title>
</head><body><div id="root"></div></body></html>`;

type PagesCall = { url: string; init: RequestInit };

function setup(pagesResponse: (url: string) => Response | Promise<Response> = () => html(INDEX_HTML), envOverrides: Partial<Env> = {}) {
  const pagesCalls: PagesCall[] = [];
  const apiCalls: Request[] = [];
  const pagesFetch = vi.fn(async (url: string, init: RequestInit) => {
    pagesCalls.push({ url, init });
    return pagesResponse(url);
  });
  const api = {
    fetch: vi.fn(async (req: Request) => {
      apiCalls.push(req);
      return new Response(JSON.stringify({ status: 'ok', echo: await req.clone().text() }), {
        status: 201,
        headers: { 'content-type': 'application/json', 'x-api': 'yes' }
      });
    })
  };
  const env: Env = {
    API: api,
    PUBLIC_HOST: 'comics.dreamstreamstudio.ai',
    PAGES_ORIGIN: PAGES,
    MAIN_ORIGIN: 'https://dreamstreamstudio.ai',
    ...envOverrides
  };
  const edge = createEdge({ fetch: pagesFetch, HTMLRewriter: FakeHtmlRewriter });
  const call = (url: string, init?: RequestInit) => edge.fetch(new Request(url, init), env);
  return { call, pagesCalls, apiCalls, pagesFetch, api, env };
}

function html(body: string, init: { status?: number; headers?: Record<string, string> } = {}): Response {
  return new Response(body, {
    status: init.status ?? 200,
    headers: { 'content-type': 'text/html; charset=utf-8', etag: '"abc"', ...(init.headers || {}) }
  });
}

function expectSecurityHeaders(res: Response) {
  expect(res.headers.get('strict-transport-security')).toBe(HSTS_VALUE);
  expect(res.headers.get('strict-transport-security')).not.toMatch(/includesubdomains/i);
  expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
  expect(res.headers.get('permissions-policy')).toMatch(/camera=\(\)/);
}

describe('health', () => {
  it('answers on the public host, the workers.dev host and over http, without touching Pages or the API', async () => {
    const { call, pagesFetch, api } = setup();
    for (const url of [`${PUBLIC}/__edge/health`, 'https://dreamstream-comics.example.workers.dev/__edge/health', 'http://comic.dreamstreamstudio.ai/__edge/health']) {
      const res = await call(url);
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('no-store');
      const body = await res.json();
      expect(body).toMatchObject({ status: 'ok', service: 'dreamstream-comics', host: 'comics.dreamstreamstudio.ai', api: true });
      expectSecurityHeaders(res);
    }
    expect(pagesFetch).not.toHaveBeenCalled();
    expect(api.fetch).not.toHaveBeenCalled();
  });
});

describe('redirects', () => {
  it('sends http to https with a 301, keeping path and query', async () => {
    const { call } = setup();
    const res = await call('http://comics.dreamstreamstudio.ai/?view=studio&id=p1');
    expect(res.status).toBe(301);
    expect(res.headers.get('location')).toBe(`${PUBLIC}/?view=studio&id=p1`);
    expectSecurityHeaders(res);
    const alias = await call('http://comic.dreamstreamstudio.ai/c/abc?lang=te');
    expect(alias.headers.get('location')).toBe(`${PUBLIC}/c/abc?lang=te`);
  });

  it('sends the comic. alias to comics. with a 301 (same path + query)', async () => {
    const { call, pagesFetch } = setup();
    const res = await call('https://comic.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP/embed?page=3');
    expect(res.status).toBe(301);
    expect(res.headers.get('location')).toBe(`${PUBLIC}/c/Ab3dEf6hIj9kLm2nP/embed?page=3`);
    expect(pagesFetch).not.toHaveBeenCalled();
  });

  it('sends any other host (workers.dev) to the public host with a 302, API paths included', async () => {
    const { call, api } = setup();
    const res = await call('https://dreamstream-comics.example.workers.dev/api/health');
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(`${PUBLIC}/api/health`);
    expect(api.fetch).not.toHaveBeenCalled();
  });

  it('sends other DreamStream products to the main site', async () => {
    const { call, pagesFetch } = setup();
    for (const path of ['/live.html?room=1', '/live', '/models', '/share/tok_1', '/studio.html']) {
      const res = await call(`${PUBLIC}${path}`);
      expect(res.status).toBe(302);
      expect(res.headers.get('location')).toBe(`https://dreamstreamstudio.ai${path}`);
    }
    expect(pagesFetch).not.toHaveBeenCalled();
  });
});

describe('/api passthrough', () => {
  it('hands the original request to the API binding unchanged (method, body, headers)', async () => {
    const { call, apiCalls, pagesFetch } = setup();
    const res = await call(`${PUBLIC}/api/comic/projects/p1?x=1`, {
      method: 'PATCH',
      headers: { authorization: 'Bearer user-jwt', 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.9', cookie: 'a=b' },
      body: JSON.stringify({ title: 'Spice Run' })
    });
    expect(apiCalls).toHaveLength(1);
    const forwarded = apiCalls[0];
    expect(forwarded.method).toBe('PATCH');
    expect(forwarded.url).toBe(`${PUBLIC}/api/comic/projects/p1?x=1`);
    expect(forwarded.headers.get('authorization')).toBe('Bearer user-jwt');
    expect(forwarded.headers.get('cf-connecting-ip')).toBe('203.0.113.9');
    expect(forwarded.headers.get('cookie')).toBe('a=b');
    expect(res.status).toBe(201);
    expect(res.headers.get('x-api')).toBe('yes');
    expect((await res.json()).echo).toBe('{"title":"Spice Run"}');
    expectSecurityHeaders(res);
    expect(pagesFetch).not.toHaveBeenCalled();
  });

  it('answers an honest 502 when the API binding is missing or throws', async () => {
    const missing = setup(undefined, { API: undefined });
    const res = await missing.call(`${PUBLIC}/api/health`);
    expect(res.status).toBe(502);
    expect((await res.json()).error.message).toMatch(/unreachable/i);
    const throwing = setup(undefined, { API: { fetch: async () => { throw new Error('boom'); } } });
    expect((await throwing.call(`${PUBLIC}/api`)).status).toBe(502);
  });
});

describe('Pages proxy', () => {
  it('fetches the same path + query from the Pages origin with safe forwarding headers', async () => {
    const { call, pagesCalls } = setup();
    await call(`${PUBLIC}/?view=studio&id=p1`, {
      headers: {
        'user-agent': 'Mozilla/5.0 Test',
        'accept-language': 'te',
        cookie: 'session=secret',
        authorization: 'Bearer x',
        'cf-connecting-ip': '198.51.100.7',
        'cf-container-target-port': '8080',
        'x-forwarded-host': 'evil.example',
        'x-forwarded-for': '1.2.3.4'
      }
    });
    expect(pagesCalls).toHaveLength(1);
    const { url, init } = pagesCalls[0];
    expect(url).toBe(`${PAGES}/?view=studio&id=p1`);
    expect(init.redirect).toBe('manual');
    const headers = new Headers(init.headers);
    expect(headers.get('x-forwarded-host')).toBe('comics.dreamstreamstudio.ai');
    expect(headers.get('x-forwarded-proto')).toBe('https');
    expect(headers.get('x-forwarded-for')).toBe('198.51.100.7');
    expect(headers.get('user-agent')).toBe('Mozilla/5.0 Test');
    expect(headers.get('accept-language')).toBe('te');
    for (const dropped of ['cookie', 'authorization', 'cf-connecting-ip', 'cf-container-target-port', 'host']) expect(headers.has(dropped)).toBe(false);
  });

  it('brands the SPA HTML as Comic Studio on /', async () => {
    const { call } = setup();
    const res = await call(`${PUBLIC}/`);
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain('<title>Comic Studio — DreamStream</title>');
    expect(body).not.toContain('Comics, AI Chat');
    expect(body).toContain(`<meta name="description" content="${BRAND.description}">`);
    expect(body).toContain('<link rel="manifest" href="/comics.webmanifest">');
    expect(body).toContain(`<link rel="apple-touch-icon" href="${COMICS_APPLE_TOUCH_ICON}">`);
    expect(body).toContain(`<link rel="icon" type="image/png" sizes="192x192" href="${MARK_ICON.comic.png}">`);
    expect(body).toContain(`<link rel="icon" type="image/svg+xml" sizes="any" href="${MARK_ICON.comic.svg}">`);
    expect(body.match(/rel="icon"/g)).toHaveLength(2);
    expect(body).not.toContain('/suite-icon');
    expect(body).toContain('<meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)">');
    expect(body).toContain('<meta name="theme-color" content="#0a0a0a" media="(prefers-color-scheme: dark)">');
    expect(body).toContain('<meta name="ds-product" content="comics">');
    expect(body).toContain('<meta property="og:site_name" content="DreamStream Comic Studio">');
    expect(body).toContain(`<meta property="og:url" content="${PUBLIC}/">`);
    expect(body).toContain(`<meta property="og:image" content="${PUBLIC}/icons/comics-og.png?v=${OG_IMAGE_REV.home}">`);
    expect(body).toContain(`<link rel="canonical" href="${PUBLIC}/">`);
    expect(body).toContain('<meta name="twitter:card" content="summary_large_image">');
    expect(body).not.toContain('Old suite title');
    expect(body.match(/property="og:title"/g)).toHaveLength(1);
    expect(res.headers.get('cache-control')).toBe('no-cache');
    expect(res.headers.has('etag')).toBe(false);
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    expect(res.headers.get('content-security-policy')).toBe("frame-ancestors 'none'");
    expectSecurityHeaders(res);
  });

  it('brands SPA deep links too, but never reflects the request path or query into the HTML', async () => {
    const { call } = setup();
    const body = await (await call(`${PUBLIC}/auth/callback?x="><script>alert(1)</script>`)).text();
    expect(body).toContain('<title>Comic Studio — DreamStream</title>');
    expect(body).not.toContain('alert(1)');
  });

  it('leaves share pages (/c/*) to their Pages Function: no rebrand, no reframing, own caching', async () => {
    const shareHtml = '<!DOCTYPE html><html><head><title>Spice Run — a comic</title><meta property="og:title" content="Spice Run"></head><body></body></html>';
    const { call } = setup(() =>
      html(shareHtml, { headers: { 'content-type': 'text/html', 'x-frame-options': 'SAMEORIGIN', 'cache-control': 'public, max-age=60', 'content-security-policy': "default-src 'self'" } })
    );
    const res = await call(`${PUBLIC}/c/Ab3dEf6hIj9kLm2nP`);
    const body = await res.text();
    expect(body).toBe(shareHtml);
    expect(res.headers.get('x-frame-options')).toBe('SAMEORIGIN');
    expect(res.headers.get('content-security-policy')).toBe("default-src 'self'");
    expect(res.headers.get('cache-control')).toBe('public, max-age=60');
    expectSecurityHeaders(res);
  });

  it('lets the reader embed (/c/<slug>/embed) keep the framing its share Function chose', async () => {
    const csp = "default-src 'self'; frame-ancestors *";
    const { call } = setup(() => html('<html><head></head><body></body></html>', { headers: { 'content-type': 'text/html', 'content-security-policy': csp } }));
    const res = await call(`${PUBLIC}/c/Ab3dEf6hIj9kLm2nP/embed`);
    expect(res.headers.has('x-frame-options')).toBe(false);
    expect(res.headers.get('content-security-policy')).toBe(csp);
    expectSecurityHeaders(res);
  });

  it('denies framing of the studio SPA under /embed (there is no such route) — S17', async () => {
    const { call } = setup(() =>
      html(INDEX_HTML, { headers: { 'content-type': 'text/html', 'content-security-policy-report-only': "frame-ancestors 'self'" } })
    );
    for (const path of [
      '/embed',
      '/embed/',
      '/embed/Ab3dEf6hIj9kLm2nP',
      '/embed/x?view=settings',
      '/embed/x/y?view=comicstudio&id=11111111-2222-3333-4444-555555555555'
    ]) {
      const res = await call(`${PUBLIC}${path}`);
      expect(res.status, path).toBe(200);
      expect(res.headers.get('x-frame-options'), path).toBe('DENY');
      expect(res.headers.get('content-security-policy') || '', path).toContain("frame-ancestors 'none'");
    }
    expect(isEmbedPath('/c/Ab3dEf6hIj9kLm2nP/embed')).toBe(true);
    expect(isEmbedPath('/c/Ab3dEf6hIj9kLm2nP/embed/')).toBe(true);
    for (const path of ['/embed', '/embed/', '/embed/Ab3dEf6hIj9kLm2nP', '/c/Ab3dEf6hIj9kLm2nP/title-tail']) expect(isEmbedPath(path), path).toBe(false);
  });

  it('does not overwrite the preview head the middleware gave a legacy reader link, and drops its mark', async () => {
    const readerHtml = '<html><head><title>Spice Run</title><meta property="og:title" content="Spice Run"></head><body></body></html>';
    const { call } = setup(() => html(readerHtml, { headers: { 'x-ds-share-head': '1' } }));
    const res = await call(`${PUBLIC}/?view=read&id=11111111-2222-3333-4444-555555555555`);
    expect(await res.text()).toBe(readerHtml);
    expect(res.headers.has('x-ds-share-head')).toBe(false);
    expectSecurityHeaders(res);
  });

  it('brands a legacy reader link the middleware left alone (classic, unlisted or unpublished): Comic Studio title and manifest', async () => {
    const { call } = setup(() => html(INDEX_HTML));
    for (const id of ['11111111-2222-3333-4444-555555555555', 'not-a-uuid']) {
      const res = await call(`${PUBLIC}/?view=read&id=${id}`);
      const body = await res.text();
      expect(body, id).toContain(`<title>${HOME_HEAD.title}</title>`);
      expect(body, id).toContain(`href="${BRAND.manifest}"`);
      expect(body, id).not.toContain('/app.webmanifest');
      expect(body, id).not.toContain('DreamStream Studio — Comics');
      expect(res.headers.has('x-ds-share-head'), id).toBe(false);
    }
  });

  it('reads the mark only on a legacy reader link: anywhere else the page is branded and the mark dropped', async () => {
    const { call } = setup(() => html(INDEX_HTML, { headers: { 'x-ds-share-head': '1' } }));
    for (const path of ['/', '/?view=gallery', '/?view=read', '/?view=studio&id=11111111-2222-3333-4444-555555555555']) {
      const res = await call(`${PUBLIC}${path}`);
      expect(await res.text(), path).toContain(`href="${BRAND.manifest}"`);
      expect(res.headers.has('x-ds-share-head'), path).toBe(false);
    }
    // A mark that is not exactly "1" is no mark.
    const odd = setup(() => html(INDEX_HTML, { headers: { 'x-ds-share-head': 'yes' } }));
    const res = await odd.call(`${PUBLIC}/?view=read&id=11111111-2222-3333-4444-555555555555`);
    expect(await res.text()).toContain(`<title>${HOME_HEAD.title}</title>`);
    expect(res.headers.has('x-ds-share-head')).toBe(false);
  });

  it('the edge reads the same header name the middleware writes', () => {
    expect(SHARE_HEAD_HEADER).toBe(MIDDLEWARE_SHARE_HEAD_HEADER);
    expect(htmlBranding(new URL(`${PUBLIC}/?view=read&id=x`), new Headers({ 'x-ds-share-head': '1' }))).toBe('marks');
    expect(htmlBranding(new URL(`${PUBLIC}/?view=read&id=x`), new Headers())).toBe('full');
    expect(htmlBranding(new URL(`${PUBLIC}/c/Ab3dEf6hIj9kLm2nP`), new Headers())).toBe('marks');
  });

  it('adds frame-ancestors to an existing CSP instead of replacing it', async () => {
    const { call } = setup(() => html('<html><head></head></html>', { headers: { 'content-type': 'text/html', 'content-security-policy': "default-src 'self';" } }));
    const res = await call(`${PUBLIC}/`);
    expect(res.headers.get('content-security-policy')).toBe("default-src 'self'; frame-ancestors 'none'");
  });

  it('caches hashed assets for a year and turns an SPA fallback for a missing chunk into a 404', async () => {
    const { call } = setup((url) =>
      url.endsWith('/assets/app-1a2b.js')
        ? new Response('console.log(1)', { status: 200, headers: { 'content-type': 'application/javascript' } })
        : html(INDEX_HTML)
    );
    const asset = await call(`${PUBLIC}/assets/app-1a2b.js`);
    expect(asset.status).toBe(200);
    expect(asset.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(await asset.text()).toBe('console.log(1)');
    expectSecurityHeaders(asset);
    const missing = await call(`${PUBLIC}/assets/gone-9z.js`);
    expect(missing.status).toBe(404);
    expect(missing.headers.get('cache-control')).toBe('no-store');
  });

  it('maps Location headers from the Pages origin and the apex back to the public host', async () => {
    const { call } = setup(() => new Response(null, { status: 302, headers: { location: `${PAGES}/api/agent-gate?from=%2F` } }));
    const res = await call(`${PUBLIC}/`, { headers: { 'user-agent': 'Mozilla/5.0 Test' } });
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(`${PUBLIC}/api/agent-gate?from=%2F`);
    expectSecurityHeaders(res);
  });

  it('answers a calm 502 page when the Pages origin is unreachable', async () => {
    const { call } = setup(() => {
      throw new Error('network down');
    });
    const res = await call(`${PUBLIC}/`);
    expect(res.status).toBe(502);
    expect(res.headers.get('retry-after')).toBe('10');
    const body = await res.text();
    expect(body).toContain('Comic Studio can’t load right now');
    expect(body).toContain('Your comics are safe');
    // Atlas ink, no orange brand.
    expect(body).not.toMatch(/#d97757|#faf9f5/i);
    for (const hex of body.match(/#[0-9a-f]{6}\b/gi) || []) expect(new Set([hex.slice(1, 3), hex.slice(3, 5), hex.slice(5, 7)]).size, hex).toBe(1);
    expectSecurityHeaders(res);
  });

  it('passes HEAD through without a body and without branding errors', async () => {
    const { call } = setup(() => new Response(null, { status: 200, headers: { 'content-type': 'text/html' } }));
    const res = await call(`${PUBLIC}/`, { method: 'HEAD' });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-cache');
  });
});

describe('the Library: its own link preview', () => {
  const tag = (body: string, re: RegExp) => body.match(re)?.[1];

  it('sends /library (and /library/) to the Library view with a 302, without touching Pages', async () => {
    const { call, pagesFetch } = setup();
    for (const path of ['/library', '/library/']) {
      for (const method of ['GET', 'HEAD']) {
        const res = await call(`${PUBLIC}${path}`, { method });
        expect(res.status, `${method} ${path}`).toBe(302);
        expect(res.headers.get('location')).toBe(`${PUBLIC}/?view=gallery`);
        expect(res.headers.get('cache-control')).toBe('no-store');
        expectSecurityHeaders(res);
      }
    }
    expect(pagesFetch).not.toHaveBeenCalled();
  });

  it('gives a link preview bot exactly the redirect a person gets (no cloaking)', async () => {
    const { call } = setup();
    const ua = 'LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)';
    const bot = await call(`${PUBLIC}/library`, { headers: { 'user-agent': ua } });
    const person = await call(`${PUBLIC}/library`, { headers: { 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' } });
    expect([bot.status, bot.headers.get('location')]).toEqual([person.status, person.headers.get('location')]);
  });

  it('keeps the short link’s other params behind view=gallery, encoded, and never two views', () => {
    const at = (path: string) => libraryLocation(new URL(`${PUBLIC}${path}`), DEFAULT_CONFIG);
    expect(at('/library?utm_source=linkedin&utm_medium=social')).toBe(`${PUBLIC}/?view=gallery&utm_source=linkedin&utm_medium=social`);
    expect(at('/library?view=studio&id=x')).toBe(`${PUBLIC}/?view=gallery&id=x`);
    expect(at('/library?q=%22%3E%3Cscript%3E')).toBe(`${PUBLIC}/?view=gallery&q=%22%3E%3Cscript%3E`);
  });

  it('leaves files under /library/… (sticker packs) and other methods alone', async () => {
    const { call, pagesCalls } = setup(() => new Response('<svg/>', { status: 200, headers: { 'content-type': 'image/svg+xml' } }));
    const file = await call(`${PUBLIC}/library/fluent-flat/1/star.svg`);
    expect(file.status).toBe(200);
    expect(pagesCalls.map((c) => new URL(c.url).pathname)).toEqual(['/library/fluent-flat/1/star.svg']);
    const post = await call(`${PUBLIC}/library`, { method: 'POST', body: 'x' });
    expect(post.status).toBe(405);
    for (const path of ['/library/fluent-flat/1/star.svg', '/libraryx', '/Library', '/c/library']) expect(isLibraryShortLink(path), path).toBe(false);
  });

  it('brands the Library view with its own title, description, canonical, og:url, image and twitter card', async () => {
    const { call } = setup();
    const res = await call(`${PUBLIC}/?view=gallery`);
    expect(res.status).toBe(200);
    const body = await res.text();
    const url = `${PUBLIC}/?view=gallery`;
    const image = `${PUBLIC}/icons/comics-library-og.png?v=${OG_IMAGE_REV.library}`;
    expect(tag(body, /<title>([^<]*)<\/title>/)).toBe('Library · Comic Studio');
    expect(tag(body, /<meta name="description" content="([^"]*)"/)).toBe(LIBRARY_HEAD.description);
    expect(tag(body, /<link rel="canonical" href="([^"]*)"/)).toBe(url);
    expect(tag(body, /<meta property="og:url" content="([^"]*)"/)).toBe(url);
    expect(tag(body, /<meta property="og:title" content="([^"]*)"/)).toBe('Library · Comic Studio');
    expect(tag(body, /<meta property="og:description" content="([^"]*)"/)).toBe(LIBRARY_HEAD.description);
    expect(tag(body, /<meta property="og:image" content="([^"]*)"/)).toBe(image);
    expect(tag(body, /<meta property="og:image:width" content="([^"]*)"/)).toBe('1200');
    expect(tag(body, /<meta property="og:image:height" content="([^"]*)"/)).toBe('630');
    expect(tag(body, /<meta property="og:image:alt" content="([^"]*)"/)).toBe(LIBRARY_HEAD.ogImageAlt);
    expect(tag(body, /<meta name="twitter:card" content="([^"]*)"/)).toBe('summary_large_image');
    expect(tag(body, /<meta name="twitter:title" content="([^"]*)"/)).toBe('Library · Comic Studio');
    expect(tag(body, /<meta name="twitter:image" content="([^"]*)"/)).toBe(image);
    expect(body).not.toContain(BRAND.title);
    expect(body).not.toContain(`content="${PUBLIC}/"`);
    for (const re of [/property="og:title"/g, /property="og:url"/g, /rel="canonical"/g, /<title>/g, /name="description"/g]) expect(body.match(re), String(re)).toHaveLength(1);
    expect(res.headers.get('cache-control')).toBe('no-cache');
  });

  it('keeps the Library head on a sample opened inside the Library, and the home head on every other page', async () => {
    const { call } = setup();
    const sample = await (await call(`${PUBLIC}/?view=gallery&sample=paper-boat`)).text();
    expect(tag(sample, /<link rel="canonical" href="([^"]*)"/)).toBe(`${PUBLIC}/?view=gallery`);
    for (const path of ['/', '/?view=dashboard', '/?view=gallery2', '/auth/callback', '/gallery', '/x?view=gallery']) {
      const body = await (await call(`${PUBLIC}${path}`)).text();
      expect(tag(body, /<title>([^<]*)<\/title>/), path).toBe(BRAND.title);
      expect(tag(body, /<link rel="canonical" href="([^"]*)"/), path).toBe(`${PUBLIC}/`);
      expect(tag(body, /<meta property="og:image" content="([^"]*)"/), path).toBe(`${PUBLIC}${HOME_HEAD.ogImage}`);
    }
    expect(headFor(new URL(`${PUBLIC}/?view=gallery`))).toBe(LIBRARY_HEAD);
    expect(isLibraryView(new URL(`${PUBLIC}/library`))).toBe(false);
  });

  const PAGE = readFileSync(fileURLToPath(new URL('../../index.html', import.meta.url)), 'utf8');

  /** Comic Studio's marks on the tab, the home screen and the splash, with its name there, and no other mark. */
  const expectMarks = (body: string, label?: string): void => {
    expect(body.split(`d="${markPath('comic', 44)}"`), label).toHaveLength(2);
    expect(body, label).not.toContain(markPath('main', 44));
    expect(body, label).not.toContain('data-mark="main"');
    const icons = [...body.matchAll(/<link rel="(?:icon|apple-touch-icon)"[^>]*href="([^"]+)"/g)].map((m) => m[1]);
    expect(icons.sort(), label).toEqual([COMICS_APPLE_TOUCH_ICON, MARK_ICON.comic.png, MARK_ICON.comic.svg].sort());
    expect(body, label).toContain(`<link rel="manifest" href="${BRAND.manifest}">`);
    expect(tag(body, /<div class="brand">([^<]*)<\/div>/), label).toBe('Comic Studio');
  };

  it('puts Comic Studio’s mark on the real page: the tab, the home screen and the splash, and leaves no other', () => {
    expect(PAGE).toContain(`d="${markPath('main', 44)}"`);
    expectMarks((registerBranding(new FakeHtmlRewriter(), DEFAULT_CONFIG) as FakeHtmlRewriter).rewrite(PAGE));
  });

  it('gives a shared comic’s page the marks and keeps every word of its own head', async () => {
    const head =
      '<title>Spice Run</title><meta name="description" content="A courier in the monsoon."><meta property="og:title" content="Spice Run">' +
      `<link rel="canonical" href="${PUBLIC}/c/x"><script type="application/json" id="ds-share-boot">{"slug":"x"}</script>`;
    const page = injectHead(PAGE, head);
    const shared: [string, Record<string, string>, number][] = [
      ['/c/Ab3dEf6hIj9kLm2nP', {}, 200],
      ['/c/Ab3dEf6hIj9kLm2nP/spice-run', {}, 200],
      ['/c/Ab3dEf6hIj9kLm2nP/embed', {}, 200],
      ['/c/gone', {}, 404],
      ['/?view=read&id=11111111-2222-3333-4444-555555555555', { 'x-ds-share-head': '1' }, 200]
    ];
    for (const [path, headers, status] of shared) {
      const { call } = setup(() => html(page, { status, headers: { 'content-type': 'text/html', etag: '"pages"', ...headers } }));
      const res = await call(`${PUBLIC}${path}`);
      expect(res.status, path).toBe(status);
      const body = await res.text();
      expectMarks(body, path);
      expect(body, path).toContain(head);
      expect(body.match(/<title>/g), path).toHaveLength(1);
      expect(body, path).not.toContain('ds-product');
      expect(body, path).not.toContain(BRAND.description);
      // The bytes are no longer the Pages origin's, so its validator goes.
      expect(res.headers.has('etag'), path).toBe(false);
    }
  });

  it('names each preview image by its content hash (a new picture is a new URL for preview caches)', () => {
    const icons = fileURLToPath(new URL('../../public/icons/', import.meta.url));
    for (const [key, file] of [['home', 'comics-og.png'], ['library', 'comics-library-og.png']] as const) {
      const buf = readFileSync(`${icons}${file}`);
      expect(createHash('sha256').update(buf).digest('hex').slice(0, 10), `${file}: run node scripts/og-cards.mjs and copy its OG_IMAGE_REV`).toBe(OG_IMAGE_REV[key]);
      // PNG, 1200×630 (IHDR), under 200 KB.
      expect(buf.subarray(1, 4).toString('latin1')).toBe('PNG');
      expect([buf.readUInt32BE(16), buf.readUInt32BE(20)]).toEqual([1200, 630]);
      expect(buf.byteLength).toBeLessThan(200 * 1024);
    }
    expect(HOME_HEAD.ogImage).toBe(`/icons/comics-og.png?v=${OG_IMAGE_REV.home}`);
    expect(LIBRARY_HEAD.ogImage).toBe(`/icons/comics-library-og.png?v=${OG_IMAGE_REV.library}`);
  });
});

describe('page methods (S16: no unbounded body buffering)', () => {
  /** An unsized (chunked) upload: counts how many bytes the edge pulls from it. */
  const streamed = (total = 1024 * 1024) => {
    const state = { pulled: 0 };
    const body = new ReadableStream<Uint8Array>(
      {
        pull(c) {
          if (state.pulled >= total) return c.close();
          state.pulled += 16384;
          c.enqueue(new Uint8Array(16384));
        }
      },
      { highWaterMark: 0 }
    );
    return { state, init: { body, duplex: 'half' } as RequestInit };
  };

  it('answers 405 to POST/PUT/PATCH/DELETE on page paths without reading the body or calling Pages', async () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      for (const path of ['/anything', '/', '/c/Ab3dEf6hIj9kLm2nP']) {
        const { call, pagesFetch } = setup();
        const { state, init } = streamed();
        const res = await call(`${PUBLIC}${path}`, { method, ...init });
        expect(res.status, `${method} ${path}`).toBe(405);
        expect(res.headers.get('allow')).toBe('GET, HEAD, OPTIONS');
        expect(res.headers.get('cache-control')).toBe('no-store');
        expectSecurityHeaders(res);
        expect(pagesFetch).not.toHaveBeenCalled();
        expect(state.pulled, `${method} ${path}`).toBe(0);
      }
    }
  });

  it('forwards OPTIONS to Pages without a body (even when one was sent)', async () => {
    const { call, pagesCalls } = setup(() => new Response(null, { status: 204 }));
    const { state, init } = streamed();
    const res = await call(`${PUBLIC}/anything`, { method: 'OPTIONS', ...init, headers: { 'content-length': String(1024 * 1024), 'content-type': 'text/plain' } });
    expect(res.status).toBe(204);
    expect(pagesCalls).toHaveLength(1);
    expect(pagesCalls[0].init.method).toBe('OPTIONS');
    expect(pagesCalls[0].init.body).toBeUndefined();
    // …and no stale Content-Length either (the origin would wait for a body that never comes).
    expect(new Headers(pagesCalls[0].init.headers).has('content-length')).toBe(false);
    expect(state.pulled).toBe(0);
  });

  it('still proxies GET pages with no body, and still hands POST /api (with its body) to the API Worker', async () => {
    const { call, pagesCalls, apiCalls } = setup();
    expect((await call(`${PUBLIC}/`)).status).toBe(200);
    expect(pagesCalls[0].init.body).toBeUndefined();
    const res = await call(`${PUBLIC}/api/comic/public/s/Ab3dEf6hIj9kLm2nP/report`, { method: 'POST', body: '{"reason":"other"}', headers: { 'content-type': 'application/json' } });
    expect(res.status).toBe(201);
    expect(apiCalls).toHaveLength(1);
    expect((await res.json()).echo).toBe('{"reason":"other"}');
  });
});

describe('agent gate (page half)', () => {
  const withCf = (req: Request, cf: Record<string, unknown>): Request => {
    Object.defineProperty(req, 'cf', { value: cf });
    return req;
  };

  it('sends AI agents asking for a page to the check-in without touching Pages', async () => {
    const { call, pagesFetch } = setup();
    for (const [path, from] of [
      ['/', '/'],
      ['/?view=studio&id=p1', '/'],
      ['/c/Ab3dEf6hIj9kLm2nP', '/c/Ab3dEf6hIj9kLm2nP'],
      ['/auth/callback', '/auth/callback']
    ]) {
      const res = await call(`${PUBLIC}${path}`, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; GPTBot/1.2)' } });
      expect(res.status).toBe(302);
      const location = new URL(res.headers.get('location') || '');
      expect(location.origin).toBe(PUBLIC);
      expect(location.pathname).toBe('/api/agent-gate');
      expect(location.searchParams.get('from')).toBe(from);
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(res.headers.get('x-robots-tag')).toMatch(/noai/);
      expectSecurityHeaders(res);
    }
    const webdriver = await call(`${PUBLIC}/?via=webdriver`, { headers: { 'user-agent': 'Mozilla/5.0 HeadlessChrome/120' } });
    expect(new URL(webdriver.headers.get('location') || '').searchParams.get('via')).toBe('webdriver');
    expect(pagesFetch).not.toHaveBeenCalled();
  });

  it('catches a verified AI bot by its Cloudflare category, which the Pages middleware cannot see through the proxy', async () => {
    const { pagesFetch, env } = setup();
    const edge = createEdge({ fetch: pagesFetch, HTMLRewriter: FakeHtmlRewriter });
    const req = withCf(new Request(`${PUBLIC}/`, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; SomeNewAssistant/1.0)' } }), {
      verifiedBotCategory: 'AI Assistant'
    });
    const res = await edge.fetch(req, env);
    expect(res.status).toBe(302);
    expect(new URL(res.headers.get('location') || '').pathname).toBe('/api/agent-gate');
    expect(pagesFetch).not.toHaveBeenCalled();
  });

  it('keeps people, search engines, link previews, crawl-policy files and static files open', async () => {
    const { call, pagesCalls } = setup();
    const cases: [string, string][] = [
      ['/', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'],
      ['/', 'Mozilla/5.0 (compatible; Googlebot/2.1)'],
      ['/c/Ab3dEf6hIj9kLm2nP', 'Mozilla/5.0 (compatible; Discordbot/2.0)'],
      ['/robots.txt', 'GPTBot/1.2'],
      ['/llms.txt', 'ClaudeBot/1.0'],
      ['/.well-known/security.txt', 'GPTBot/1.2'],
      ['/assets/app-1a2b.js', 'GPTBot/1.2'],
      ['/icons/comics-og.png', 'GPTBot/1.2'],
      ['/comics.webmanifest', 'GPTBot/1.2']
    ];
    for (const [path, ua] of cases) {
      const res = await call(`${PUBLIC}${path}`, { headers: { 'user-agent': ua } });
      expect(res.headers.get('location') || '').not.toContain('/api/agent-gate');
    }
    expect(pagesCalls.map((c) => new URL(c.url).pathname)).toEqual(cases.map(([path]) => path));
  });

  it('leaves /api to the API Worker, which runs its own (api-scope) gate', async () => {
    const { call, apiCalls } = setup();
    await call(`${PUBLIC}/api/health`, { headers: { 'user-agent': 'GPTBot/1.2' } });
    expect(apiCalls).toHaveLength(1);
  });
});

describe('rewriteLocation', () => {
  const cfg = DEFAULT_CONFIG;
  it.each([
    [`${PAGES}/?view=dashboard`, `${PUBLIC}/?view=dashboard`],
    ['//comic2.pages.dev/x#frag', `${PUBLIC}/x#frag`],
    ['https://dreamstreamstudio.ai/auth/callback?code=1', `${PUBLIC}/auth/callback?code=1`],
    ['https://www.dreamstreamstudio.ai/', `${PUBLIC}/`],
    ['https://dreamstreamstudio.ai/live.html', 'https://dreamstreamstudio.ai/live.html'],
    ['/relative/path', '/relative/path'],
    ['https://accounts.google.com/o/oauth2', 'https://accounts.google.com/o/oauth2'],
    ['https://preview.comic2.pages.dev/x', 'https://preview.comic2.pages.dev/x'],
    ['javascript:alert(1)', 'javascript:alert(1)']
  ])('%s → %s', (input, expected) => {
    expect(rewriteLocation(input, cfg)).toBe(expected);
  });
});

describe('configuration', () => {
  it('falls back to production values for missing or unsafe vars', () => {
    expect(resolveConfig({})).toEqual(DEFAULT_CONFIG);
    expect(resolveConfig({ PAGES_ORIGIN: 'http://comic2.pages.dev', PUBLIC_HOST: 'bad host!', MAIN_ORIGIN: 'https://u:p@x.example' })).toEqual(DEFAULT_CONFIG);
    expect(resolveConfig({ PUBLIC_HOST: 'Comics.DreamStreamStudio.ai.' }).publicHost).toBe('comics.dreamstreamstudio.ai');
  });

  it('agrees with the client host helpers (no drift between edge and app)', () => {
    expect(DEFAULT_CONFIG.publicHost).toBe(COMICS_HOST);
    expect(DEFAULT_CONFIG.mainOrigin).toBe(MAIN_ORIGIN);
    expect([...ALIAS_HOSTS]).toEqual([...COMICS_ALIAS_HOSTS]);
  });

  it('wrangler.jsonc declares the routes, the API binding and vars, and holds no secrets', () => {
    const raw = readFileSync(fileURLToPath(new URL('../wrangler.jsonc', import.meta.url)), 'utf8');
    const config = JSON.parse(stripJsonComments(raw));
    expect(config.name).toBe('dreamstream-comics');
    expect(config.main).toBe('src/index.ts');
    expect(config.workers_dev).toBe(true);
    expect(config.routes).toEqual([
      { pattern: 'comics.dreamstreamstudio.ai/*', zone_name: 'dreamstreamstudio.ai' },
      { pattern: 'comic.dreamstreamstudio.ai/*', zone_name: 'dreamstreamstudio.ai' }
    ]);
    expect(config.services).toEqual([{ binding: 'API', service: 'dreamstream-api' }]);
    expect(config.vars).toEqual({ PUBLIC_HOST: 'comics.dreamstreamstudio.ai', PAGES_ORIGIN: PAGES, MAIN_ORIGIN: 'https://dreamstreamstudio.ai' });
    for (const [key, value] of Object.entries(config.vars as Record<string, string>)) {
      expect(key).not.toMatch(/secret|token|key|password/i);
      expect(value).not.toMatch(/^eyJ|[A-Za-z0-9_-]{32,}/);
    }
  });
});

/** Removes // and /* *\/ comments outside strings (enough for wrangler.jsonc). */
function stripJsonComments(text: string): string {
  let out = '';
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      out += ch;
      if (ch === '\\') out += text[++i] ?? '';
      else if (ch === '"') inString = false;
    } else if (ch === '"') {
      inString = true;
      out += ch;
    } else if (ch === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      out += '\n';
    } else if (ch === '/' && text[i + 1] === '*') {
      i = text.indexOf('*/', i + 2) + 1;
    } else out += ch;
  }
  return out;
}
