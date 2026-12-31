// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker from './index';
import { MAX_REDIRECTS, cookiePairs, keyMatches } from './relay';

// The relay end to end against a stubbed upstream: the shared key, the allowlist at every hop,
// and cookies that only travel in x-upstream-cookie.

type Call = { url: string; init: RequestInit };
let calls: Call[] = [];
let replies: Array<() => Response> = [];

const upstream = (body = '{"chart":{}}', init: ResponseInit = {}) => () =>
  new Response(body, { status: 200, headers: { 'content-type': 'application/json' }, ...init });
const redirect = (location: string, status = 302) => () => new Response(null, { status, headers: { location } });

beforeEach(() => {
  calls = [];
  replies = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), init });
    const next = replies.shift();
    if (!next) throw new Error('no upstream reply queued');
    return next();
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const YAHOO = 'https://query1.finance.yahoo.com/v8/finance/chart/AAPL?range=1d';
const relay = (target: string, headers: Record<string, string> = {}, method = 'GET') =>
  worker.fetch(
    new Request(`https://relay.example.com/egress/fetch?url=${encodeURIComponent(target)}`, { method, headers }),
    {} as never
  );
const relayWith = (env: { EGRESS_SHARED_SECRET?: string }, headers: Record<string, string> = {}) =>
  worker.fetch(new Request(`https://relay.example.com/egress/fetch?url=${encodeURIComponent(YAHOO)}`, { headers }), env);
const sentHeaders = (i: number) => new Headers(calls[i].init.headers);

describe('keyMatches', () => {
  it('accepts the same key and refuses any other', async () => {
    expect(await keyMatches('k3y-Ω-value', 'k3y-Ω-value')).toBe(true);
    expect(await keyMatches('k3y-Ω-valuf', 'k3y-Ω-value')).toBe(false);
  });

  it('compares keys of different lengths without throwing', async () => {
    expect(await keyMatches('short', 'a much longer shared key value')).toBe(false);
    expect(await keyMatches('', 'expected')).toBe(false);
    expect(await keyMatches(null, 'expected')).toBe(false);
  });

  it('compares multibyte keys by their bytes', async () => {
    expect(await keyMatches('ключ🔑', 'ключ🔑')).toBe(true);
    expect(await keyMatches('ключ🔑', 'ключ🔒')).toBe(false);
  });
});

describe('the shared key', () => {
  it('lets calls through when no key is configured', async () => {
    replies.push(upstream());
    const res = await relayWith({});
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(1);
  });

  it('treats a blank configured key as not configured', async () => {
    replies.push(upstream());
    expect((await relayWith({ EGRESS_SHARED_SECRET: '  ' })).status).toBe(200);
  });

  it('refuses a missing or wrong key once one is configured, without calling upstream', async () => {
    const env = { EGRESS_SHARED_SECRET: 'relay-key-123' };
    expect((await relayWith(env)).status).toBe(403);
    expect((await relayWith(env, { 'x-egress-key': 'relay-key-124' })).status).toBe(403);
    expect((await relayWith(env, { 'x-egress-key': 'relay' })).status).toBe(403);
    expect(calls).toHaveLength(0);
  });

  it('accepts the configured key', async () => {
    replies.push(upstream());
    const res = await relayWith({ EGRESS_SHARED_SECRET: 'relay-key-123\n' }, { 'x-egress-key': 'relay-key-123' });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('{"chart":{}}');
  });
});

describe('requests', () => {
  it('serves GET <route>/fetch only, for allowlisted https hosts', async () => {
    expect((await relay(YAHOO, {}, 'POST')).status).toBe(404);
    expect((await relay('https://example.com/')).status).toBe(403);
    expect((await relay('http://api.fiscaldata.treasury.gov/services/api/x')).status).toBe(403);
    expect((await relay('not a url')).status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it('passes accept, user-agent and accept-language upstream, never the caller’s cookie', async () => {
    replies.push(upstream());
    await relay(YAHOO, { accept: 'application/json', 'user-agent': 'UA/1', 'accept-language': 'en', cookie: 'session=abc' });
    const sent = sentHeaders(0);
    expect(sent.get('accept')).toBe('application/json');
    expect(sent.get('user-agent')).toBe('UA/1');
    expect(sent.get('accept-language')).toBe('en');
    expect(sent.get('cookie')).toBeNull();
  });

  it('sends x-upstream-cookie upstream as the cookie header', async () => {
    replies.push(upstream());
    await relay(YAHOO, { 'x-upstream-cookie': 'A=1; B=2' });
    expect(sentHeaders(0).get('cookie')).toBe('A=1; B=2');
    expect(sentHeaders(0).get('x-upstream-cookie')).toBeNull();
  });
});

describe('responses', () => {
  it('never returns set-cookie; the cookie pairs come back in x-upstream-cookie', async () => {
    replies.push(() =>
      new Response('', {
        status: 404,
        headers: [
          ['set-cookie', 'A=1; Path=/; Expires=Wed, 01 Jan 2031 00:00:00 GMT; Domain=.yahoo.com'],
          ['set-cookie', 'B=2; Secure; HttpOnly']
        ]
      })
    );
    const res = await relay('https://fc.yahoo.com/');
    expect(res.status).toBe(404);
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(res.headers.get('x-upstream-cookie')).toBe('A=1; B=2');
    expect(res.headers.get('x-egress-host')).toBe('fc.yahoo.com');
  });

  it('passes only the content type and the host it answered from', async () => {
    replies.push(upstream('ok', { headers: { 'content-type': 'text/csv', 'x-other': 'y' } }));
    const res = await relay('https://api.fiscaldata.treasury.gov/services/api/x');
    expect(res.headers.get('content-type')).toBe('text/csv');
    expect(res.headers.get('x-other')).toBeNull();
  });

  it('cookiePairs drops attributes and anything that is not a name=value pair', () => {
    const h = new Headers([
      ['set-cookie', 'A=1; Path=/'],
      ['set-cookie', '=bad'],
      ['set-cookie', 'C=3']
    ]);
    expect(cookiePairs(h)).toBe('A=1; C=3');
    expect(cookiePairs(new Headers())).toBe('');
  });
});

describe('redirects', () => {
  it('asks fetch not to follow redirects itself', async () => {
    replies.push(upstream());
    await relay(YAHOO);
    expect(calls[0].init.redirect).toBe('manual');
  });

  it('follows an allowlisted redirect, absolute or relative', async () => {
    replies.push(redirect('https://query2.finance.yahoo.com/v8/finance/chart/AAPL'), redirect('/v8/finance/chart/AAPL?x=1', 301), upstream());
    const res = await relay(YAHOO);
    expect(res.status).toBe(200);
    expect(calls.map((c) => c.url)).toEqual([
      YAHOO,
      'https://query2.finance.yahoo.com/v8/finance/chart/AAPL',
      'https://query2.finance.yahoo.com/v8/finance/chart/AAPL?x=1'
    ]);
    expect(res.headers.get('x-egress-host')).toBe('query2.finance.yahoo.com');
  });

  it(`stops after ${MAX_REDIRECTS} redirects`, async () => {
    for (let i = 0; i <= MAX_REDIRECTS; i++) replies.push(redirect(`https://query1.finance.yahoo.com/hop/${i}`));
    const res = await relay(YAHOO);
    expect(res.status).toBe(502);
    expect(calls).toHaveLength(MAX_REDIRECTS + 1);
  });

  it('refuses a redirect to a host that is not allowlisted, without fetching it', async () => {
    replies.push(redirect('https://example.com/elsewhere'));
    const res = await relay(YAHOO);
    expect(res.status).toBe(502);
    expect(calls).toHaveLength(1);
  });

  it('refuses a redirect to plain http, even on an allowlisted host', async () => {
    replies.push(redirect('http://query1.finance.yahoo.com/v8/finance/chart/AAPL', 307));
    expect((await relay(YAHOO)).status).toBe(502);
    expect(calls).toHaveLength(1);
  });

  it('keeps the cookie on the same site and drops it when a redirect changes site', async () => {
    replies.push(redirect('https://query2.finance.yahoo.com/a'), redirect('https://api.fiscaldata.treasury.gov/b'), upstream());
    await relay(YAHOO, { 'x-upstream-cookie': 'A=1' });
    expect(sentHeaders(0).get('cookie')).toBe('A=1');
    expect(sentHeaders(1).get('cookie')).toBe('A=1');
    expect(sentHeaders(2).get('cookie')).toBeNull();
  });

  it('returns a redirect status without a Location as the upstream answer', async () => {
    replies.push(() => new Response(null, { status: 304 }));
    expect((await relay(YAHOO)).status).toBe(304);
  });
});
