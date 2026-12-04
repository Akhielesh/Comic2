// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PRODUCT_ORIGINS, isLinkParam, linkOrigins, parseOrigins, pinLinkParams } from './links';

// Which links an email may carry: only those that open one of our own origins.

const ORIGINS = linkOrigins(['https://dreamstreamstudio.ai', 'http://localhost:3000']);

describe('isLinkParam', () => {
  it('treats every key ending in Url as a link', () => {
    for (const key of ['ctaUrl', 'actionUrl', 'confirmUrl', 'secureUrl', 'inviteUrl', 'unsubscribeUrl', 'ackUrl', 'pixelUrl']) {
      expect(isLinkParam(key), key).toBe(true);
    }
    for (const key of ['firstName', 'subject', 'body', 'token', 'code', 'studios']) expect(isLinkParam(key), key).toBe(false);
  });

  it('covers every link-like param the templates read', () => {
    const source = readFileSync(fileURLToPath(new URL('./templates.ts', import.meta.url)), 'utf8');
    const keys = new Set([...source.matchAll(/params\.([A-Za-z]+)/g)].map((m) => m[1]));
    const linkLike = [...keys].filter((key) => /url|link|href/i.test(key));
    expect(linkLike.length).toBeGreaterThan(5);
    for (const key of linkLike) expect(isLinkParam(key), key).toBe(true);
  });
});

describe('linkOrigins and parseOrigins', () => {
  it('always includes the suite, Comic Studio and Stream Studio hosts', () => {
    expect(PRODUCT_ORIGINS).toEqual([
      'https://dreamstreamstudio.ai',
      'https://comics.dreamstreamstudio.ai',
      'https://stream.dreamstreamstudio.ai'
    ]);
    expect(linkOrigins()).toEqual([...PRODUCT_ORIGINS]);
  });

  it('adds configured origins once each, as origins, and ignores anything else', () => {
    expect(linkOrigins(['https://Preview.Example.test/app/', 'https://dreamstreamstudio.ai/', undefined, '', '*.example.test', 'ftp://files.example.test', 'not a url']))
      .toEqual([...PRODUCT_ORIGINS, 'https://preview.example.test']);
  });

  it('reads a comma-separated list of exact origins', () => {
    expect(parseOrigins(' http://localhost:3000 , ,https://dev.example.test/path,https://*.example.test')).toEqual([
      'http://localhost:3000',
      'https://dev.example.test'
    ]);
    expect(parseOrigins(undefined)).toEqual([]);
    expect(parseOrigins('')).toEqual([]);
  });
});

describe('pinLinkParams', () => {
  it('keeps links on our origins exactly as sent', () => {
    const params = {
      ctaUrl: 'https://comics.dreamstreamstudio.ai',
      actionUrl: 'https://dreamstreamstudio.ai/auth/callback?token_hash=abc&type=magiclink',
      inviteUrl: 'https://stream.dreamstreamstudio.ai/?invite=CODE1',
      confirmUrl: 'http://localhost:3000/api/newsletter/confirm?e=a%40example.test&t=x'
    };
    expect(pinLinkParams(params, ORIGINS)).toEqual({ params, dropped: [] });
  });

  it('leaves out links that open anything else, and keeps every other param', () => {
    const { params, dropped } = pinLinkParams(
      {
        firstName: 'Ada',
        ctaUrl: 'https://example.com/elsewhere',
        actionUrl: 'https://dreamstreamstudio.ai.example.com/auth/callback',
        secureUrl: 'http://dreamstreamstudio.ai/?view=settings',
        inviteUrl: 'https://user:pass@dreamstreamstudio.ai/',
        confirmUrl: 'mailto:ada@example.test',
        unsubscribeUrl: '/api/newsletter/unsubscribe',
        subject: 'https://example.com/not-a-link-param'
      },
      ORIGINS
    );
    expect(params).toEqual({ firstName: 'Ada', subject: 'https://example.com/not-a-link-param' });
    expect(dropped).toEqual(['ctaUrl', 'actionUrl', 'secureUrl', 'inviteUrl', 'confirmUrl', 'unsubscribeUrl']);
  });

  it('sends any other spelling of an allowed link in its normal form', () => {
    const { params } = pinLinkParams(
      { ctaUrl: 'https://DreamStreamStudio.ai:443/x', actionUrl: 'https://dreamstreamstudio.ai\\@example.com/' },
      ORIGINS
    );
    expect(params).toEqual({ ctaUrl: 'https://dreamstreamstudio.ai/x', actionUrl: 'https://dreamstreamstudio.ai/@example.com/' });
  });

  it('leaves out a link param that is not a string, and skips blank ones', () => {
    const { params, dropped } = pinLinkParams({ ctaUrl: 42 as unknown as string, inviteUrl: '' }, ORIGINS);
    expect(params).toEqual({ inviteUrl: '' });
    expect(dropped).toEqual(['ctaUrl']);
  });

  it('always leaves out raw HTML, whose links it cannot check one by one', () => {
    for (const bodyHtml of ['<p><a href="https://example.com/x">Read</a></p>', '<p><a href="https://dreamstreamstudio.ai/x">Read</a></p>']) {
      expect(pinLinkParams({ title: 'News', body: 'The studio is open.', bodyHtml }, ORIGINS))
        .toEqual({ params: { title: 'News', body: 'The studio is open.' }, dropped: ['bodyHtml'] });
    }
    expect(pinLinkParams({ title: 'News', bodyHtml: '' }, ORIGINS)).toEqual({ params: { title: 'News', bodyHtml: '' }, dropped: [] });
  });

  it('does not change the params it was given', () => {
    const input = { ctaUrl: 'https://example.com/' };
    pinLinkParams(input, ORIGINS);
    expect(input).toEqual({ ctaUrl: 'https://example.com/' });
    expect(pinLinkParams(undefined, ORIGINS)).toEqual({ params: {}, dropped: [] });
  });
});
