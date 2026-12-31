// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { EGRESS_COOKIE_HEADER, EGRESS_HOSTS, egressBase, egressHeaders, egressRequestHeaders, egressUrlFor } from './egressProxy.js';

const reset = () => {
  delete process.env.DATA_EGRESS_URL;
  delete process.env.DATA_EGRESS_SECRET;
};
afterEach(reset);

describe('egressUrlFor', () => {
  it('relays only allowlisted https hosts', () => {
    expect(egressUrlFor('https://query1.finance.yahoo.com/v8/finance/chart/AAPL?range=1d')).toBe(
      'https://dreamstreamstudio.ai/egress/fetch?url=' +
        encodeURIComponent('https://query1.finance.yahoo.com/v8/finance/chart/AAPL?range=1d')
    );
    expect(egressUrlFor('https://api.fiscaldata.treasury.gov/services/api/x')).toContain('/egress/fetch?url=');
    // Its terms allow personal use only, so nothing here may ask it.
    expect(egressUrlFor('https://stooq.com/q/l/?s=aapl.us')).toBeNull();
    expect(egressUrlFor('https://api.coingecko.com/api/v3/ping')).toBeNull();
    expect(egressUrlFor('http://query1.finance.yahoo.com/v8/finance/chart/AAPL')).toBeNull(); // https only
    expect(egressUrlFor('not a url')).toBeNull();
  });

  it('honors DATA_EGRESS_URL override and the empty-string kill switch', () => {
    process.env.DATA_EGRESS_URL = 'https://relay.example.com/egress/';
    expect(egressBase()).toBe('https://relay.example.com/egress');
    expect(egressUrlFor('https://query1.finance.yahoo.com/v8/finance/chart/SPY')).toContain('relay.example.com');
    process.env.DATA_EGRESS_URL = '';
    expect(egressBase()).toBeNull();
    expect(egressUrlFor('https://query1.finance.yahoo.com/v8/finance/chart/SPY')).toBeNull();
  });

  it('never relays the relay itself', () => {
    process.env.DATA_EGRESS_URL = 'https://query1.finance.yahoo.com/egress';
    expect(egressUrlFor('https://query1.finance.yahoo.com/egress/fetch?url=x')).toBeNull();
  });

  it('keeps the allowlist in sync expectations', () => {
    expect(EGRESS_HOSTS.has('query2.finance.yahoo.com')).toBe(true);
    expect(EGRESS_HOSTS.has('api.fiscaldata.treasury.gov')).toBe(true);
    expect(EGRESS_HOSTS.size).toBe(4);
  });
});

describe('egressHeaders', () => {
  it('adds the shared-secret header only when configured', () => {
    expect(egressHeaders()).toEqual({});
    process.env.DATA_EGRESS_SECRET = ' s3cret ';
    expect(egressHeaders()).toEqual({ 'x-egress-key': 's3cret' });
  });
});

describe('egressRequestHeaders', () => {
  it('keeps the request headers and adds the key whenever DATA_EGRESS_SECRET is set', () => {
    const headers = { Accept: 'application/json', 'User-Agent': 'UA/1' };
    expect(egressRequestHeaders(headers)).toEqual(headers);
    process.env.DATA_EGRESS_SECRET = 'relay-key';
    expect(egressRequestHeaders(headers)).toEqual({ ...headers, 'x-egress-key': 'relay-key' });
    expect(egressRequestHeaders()).toEqual({ 'x-egress-key': 'relay-key' });
  });

  it('moves a cookie into the relay cookie header, never a cookie header', () => {
    const out = egressRequestHeaders({ Accept: 'text/plain', Cookie: 'A=1; B=2' });
    expect(out).toEqual({ Accept: 'text/plain', [EGRESS_COOKIE_HEADER]: 'A=1; B=2' });
    expect(Object.keys(egressRequestHeaders({ cookie: '' }))).toEqual([]);
  });
});

describe('the relay Worker agrees with this client', () => {
  const relaySource = readFileSync(fileURLToPath(new URL('../../../data-egress/src/relay.ts', import.meta.url)), 'utf8');

  it('allows the same hosts', () => {
    const hosts = [...relaySource.matchAll(/^\s+'([a-z0-9.-]+\.[a-z]+)',?$/gm)].map((m) => m[1]);
    expect(new Set(hosts)).toEqual(EGRESS_HOSTS);
  });

  it('reads the same cookie header', () => {
    expect(relaySource).toContain(`COOKIE_HEADER = '${EGRESS_COOKIE_HEADER}'`);
  });
});
