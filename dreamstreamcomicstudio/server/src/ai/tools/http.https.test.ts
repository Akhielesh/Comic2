// @vitest-environment node
//
// The shared tool fetch helpers reach https:// addresses only: the first address, every redirect
// hop and the egress relay. Anything else is refused before a request is made. Plain http to a
// loopback test server works only while the test runner is running.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assertHttpsUrl, fetchJson, fetchText, fetchTextCapped, MAX_REDIRECTS } from './http.js';
import { __resetProviderUsage } from '../../lib/providerUsage.js';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const redirect = (location: string, status = 302) => new Response(null, { status, headers: { location } });

/** A fake network that never follows redirects itself (the helper must). Records each URL asked for. */
const fakeNet = (route: (url: string) => Response) => {
  const calls: string[] = [];
  const fetchMock = vi.fn(async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push(url);
    return route(url);
  });
  vi.stubGlobal('fetch', fetchMock);
  return calls;
};

beforeEach(() => __resetProviderUsage());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('assertHttpsUrl', () => {
  it('accepts https addresses', () => {
    expect(() => assertHttpsUrl('https://api.example.org/v1/x?y=1')).not.toThrow();
  });

  it('refuses plain http and every other scheme', () => {
    for (const url of ['http://api.example.org/x', 'http://10.0.0.8/x', 'ftp://files.example.org/a', 'file:///etc/hosts', 'data:text/plain,hi', 'ws://api.example.org/']) {
      expect(() => assertHttpsUrl(url), url).toThrow(/only fetch https/);
    }
    expect(() => assertHttpsUrl('not a url')).toThrow(/not a valid URL/);
  });

  it('lets a loopback test server use http only while the test runner runs', () => {
    for (const url of ['http://127.0.0.1:4000/x', 'http://localhost:4000/x', 'http://[::1]:4000/x']) {
      expect(() => assertHttpsUrl(url), url).not.toThrow();
    }
    vi.stubEnv('VITEST', '');
    vi.stubEnv('NODE_ENV', 'production');
    for (const url of ['http://127.0.0.1:4000/x', 'http://localhost:4000/x', 'http://[::1]:4000/x']) {
      expect(() => assertHttpsUrl(url), url).toThrow(/only fetch https/);
    }
  });
});

describe('fetchJson / fetchText / fetchTextCapped', () => {
  it('refuse a plain-http address without making a request', async () => {
    const calls = fakeNet(() => json({ ok: 1 }));
    await expect(fetchJson('http://api.example.org/data.json')).rejects.toThrow(/api\.example\.org was not called/);
    await expect(fetchText('http://api.example.org/data.csv')).rejects.toThrow(/only fetch https/);
    await expect(fetchTextCapped('http://api.example.org/page', { maxBytes: 1000 })).rejects.toThrow(/only fetch https/);
    await expect(fetchTextCapped('http://api.example.org/page', { maxBytes: 1000, publicOnly: true })).rejects.toThrow(/only fetch https/);
    expect(calls).toEqual([]);
  });

  it('follow an https redirect, re-checking each hop', async () => {
    const calls = fakeNet((url) => (url === 'https://api.example.org/old' ? redirect('/new', 301) : json({ moved: true })));
    expect(await fetchJson('https://api.example.org/old')).toEqual({ moved: true });
    expect(calls).toEqual(['https://api.example.org/old', 'https://api.example.org/new']);
  });

  it('refuse a redirect to plain http instead of following it', async () => {
    for (const read of [
      () => fetchJson('https://api.example.org/a'),
      () => fetchText('https://api.example.org/a'),
      () => fetchTextCapped('https://api.example.org/a', { maxBytes: 1000 })
    ]) {
      const calls = fakeNet((url) => (url === 'https://api.example.org/a' ? redirect('http://api.example.org/b') : json({ no: true })));
      await expect(read()).rejects.toThrow(/only fetch https/);
      expect(calls).toEqual(['https://api.example.org/a']);
    }
  });

  it('give up after a bounded number of redirects', async () => {
    let n = 0;
    const calls = fakeNet(() => redirect(`https://api.example.org/hop${++n}`, 307));
    await expect(fetchJson('https://api.example.org/start')).rejects.toThrow(/redirected too many times/);
    expect(calls).toHaveLength(MAX_REDIRECTS + 1);
  });

  it('never call a plain-http egress relay', async () => {
    vi.stubEnv('DATA_EGRESS_URL', 'http://relay.example.org/egress');
    const calls = fakeNet(() => json({ error: 'blocked' }, 403));
    await expect(fetchText('https://api.fiscaldata.treasury.gov/x')).rejects.toThrow(/only fetch https/);
    expect(calls).toEqual(['https://api.fiscaldata.treasury.gov/x']);
  });
});

describe('a loopback test server over http', () => {
  it('is reachable from the helpers under the test runner', async () => {
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{"local":true}');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const { port } = server.address() as AddressInfo;
      expect(await fetchJson(`http://127.0.0.1:${port}/x`)).toEqual({ local: true });
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe('request headers across a redirect', () => {
  const listen = async (handler: http.RequestListener) => {
    const server = http.createServer(handler);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    return { server, origin: `http://127.0.0.1:${port}` };
  };
  const close = (server: http.Server) => new Promise<void>((resolve) => server.close(() => resolve()));

  const sent = {
    Authorization: 'Bearer synthetic-token',
    'x-cg-pro-api-key': 'synthetic-key',
    'x-egress-key': 'synthetic-relay-key',
    'X-Api-Version': '2024-01-01',
    'Accept-Language': 'en'
  };

  it('keeps every header on a redirect within the same origin', async () => {
    const seen: http.IncomingHttpHeaders[] = [];
    const { server, origin } = await listen((req, res) => {
      seen.push(req.headers);
      if (req.url === '/old') {
        res.writeHead(301, { location: '/new' });
        res.end();
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{"ok":true}');
    });
    try {
      expect(await fetchJson(`${origin}/old`, { headers: sent })).toEqual({ ok: true });
      expect(seen).toHaveLength(2);
      expect(seen[1]).toMatchObject({ authorization: 'Bearer synthetic-token', 'x-cg-pro-api-key': 'synthetic-key', 'x-api-version': '2024-01-01' });
    } finally {
      await close(server);
    }
  });

  it('sends only Accept, Accept-Language and User-Agent to another origin', async () => {
    const seen: http.IncomingHttpHeaders[] = [];
    const second = await listen((req, res) => {
      seen.push(req.headers);
      if (req.url === '/back') {
        res.writeHead(302, { location: `${first.origin}/done` });
        res.end();
        return;
      }
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('moved');
    });
    const firstSeen: http.IncomingHttpHeaders[] = [];
    const first = await listen((req, res) => {
      firstSeen.push(req.headers);
      if (req.url === '/done') {
        res.writeHead(200, { 'content-type': 'text/plain' });
        res.end('back home');
        return;
      }
      res.writeHead(307, { location: `${second.origin}${req.url === '/round' ? '/back' : '/data'}` });
      res.end();
    });
    try {
      for (const read of [
        () => fetchText(`${first.origin}/start`, { headers: sent }),
        () => fetchTextCapped(`${first.origin}/start`, { headers: sent, maxBytes: 1000 }).then((r) => r.text)
      ]) {
        seen.length = 0;
        firstSeen.length = 0;
        expect(await read()).toBe('moved');
        expect(firstSeen[0]).toMatchObject({ authorization: 'Bearer synthetic-token', 'x-cg-pro-api-key': 'synthetic-key' });
        expect(seen).toHaveLength(1);
        for (const name of ['authorization', 'x-cg-pro-api-key', 'x-egress-key', 'x-api-version']) {
          expect(seen[0][name], name).toBeUndefined();
        }
        expect(seen[0]['user-agent']).toMatch(/DreamStreamComicStudio/);
        expect(seen[0]).toMatchObject({ accept: 'text/plain, */*', 'accept-language': 'en' });
      }

      // Once left behind, the headers stay behind, even when a later hop comes back.
      firstSeen.length = 0;
      expect(await fetchText(`${first.origin}/round`, { headers: sent })).toBe('back home');
      expect(firstSeen).toHaveLength(2);
      expect(firstSeen[1].authorization).toBeUndefined();
      expect(firstSeen[1]['x-cg-pro-api-key']).toBeUndefined();
    } finally {
      await close(first.server);
      await close(second.server);
    }
  });
});
