// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  buildAuthLink,
  buildHandoffLink,
  buildLinkOriginAllowlist,
  linksToLiveApp,
  maskEmail,
  parseAfter,
  parseApp,
  parseComicsHandoffPath,
  parseMainHandoffPath,
  parseSignInNonce,
  parseStreamHandoffPath,
  pickLinkOrigin,
  streamAppBase
} from './authEmailLinks.js';

const STREAM = 'https://stream.dreamstreamstudio.ai';

const APP = 'https://dreamstreamstudio.ai';

describe('link origin allowlist', () => {
  const allow = buildLinkOriginAllowlist(`${APP}/`, ['http://localhost:3000', ' http://localhost:7000/ ', 'https://*.dreamstreamstudio.ai', 'ftp://x.test', 'nope']);

  it('is APP_PUBLIC_URL’s origin first, then exact extra origins; wildcards and junk are dropped', () => {
    expect(allow).toEqual([APP, 'https://comics.dreamstreamstudio.ai', 'http://localhost:3000', 'http://localhost:7000']);
    expect(buildLinkOriginAllowlist('https://DreamStreamStudio.ai/some/path')).toEqual([APP, 'https://comics.dreamstreamstudio.ai']);
    expect(buildLinkOriginAllowlist('https://staging.example.test')).toEqual(['https://staging.example.test']);
  });

  it('uses the request Origin only on an exact match', () => {
    expect(pickLinkOrigin('http://localhost:3000', allow)).toBe('http://localhost:3000');
    expect(pickLinkOrigin(APP, allow)).toBe(APP);
  });

  it('ignores hostile or near-miss origins and falls back to APP_PUBLIC_URL', () => {
    for (const hostile of [
      'https://3000-abc-token.dreamstreamstudio.ai', // user-controlled Studio preview host
      'https://evil.dreamstreamstudio.ai',
      'https://dreamstreamstudio.ai.evil.com',
      'http://dreamstreamstudio.ai',
      'https://dreamstreamstudio.ai:8443',
      'https://comic2.pages.dev',
      'http://localhost:3001',
      'null',
      ''
    ]) {
      expect(pickLinkOrigin(hostile, allow)).toBe(APP);
    }
    expect(pickLinkOrigin(undefined, allow)).toBe(APP);
    expect(pickLinkOrigin(null, allow)).toBe(APP);
  });

  it('defaults to the configured allowlist (APP_PUBLIC_URL)', () => {
    expect(pickLinkOrigin('https://evil.example')).toMatch(/^https?:\/\/[^/]+$/);
    expect(pickLinkOrigin('https://evil.example')).not.toBe('https://evil.example');
  });
});

describe('buildAuthLink', () => {
  it('sends main-app links to /auth/callback with the hashed token and the real type', () => {
    expect(buildAuthLink({ app: 'main', origin: APP, hashedToken: 'abc', verificationType: 'signup' })).toBe(
      `${APP}/auth/callback?token_hash=abc&type=signup`
    );
    expect(buildAuthLink({ app: 'main', origin: `${APP}/`, hashedToken: 'h+/=', verificationType: 'magiclink' })).toBe(
      `${APP}/auth/callback?token_hash=h%2B%2F%3D&type=magiclink`
    );
  });

  it('sends live sign-up confirmations back into the live app, keeping only known screens', () => {
    const off = { streamHostOn: false } as const;
    expect(buildAuthLink({ app: 'live', origin: APP, hashedToken: 'h', verificationType: 'signup', after: 'monitor', ...off })).toBe(
      `${APP}/live?after=monitor&token_hash=h&type=signup`
    );
    expect(buildAuthLink({ app: 'live', origin: APP, hashedToken: 'h', verificationType: 'signup', after: 'studio', ...off })).toBe(
      `${APP}/live?token_hash=h&type=signup`
    );
    expect(buildAuthLink({ app: 'live', origin: APP, hashedToken: 'h', verificationType: 'signup', ...off })).toBe(
      `${APP}/live?token_hash=h&type=signup`
    );
  });

  it('with the Stream Studio host switched on, live sign-ups land on stream.dreamstreamstudio.ai', () => {
    const on = { streamHostOn: true } as const;
    expect(buildAuthLink({ app: 'live', origin: APP, hashedToken: 'h', verificationType: 'signup', after: 'monitor', ...on })).toBe(
      `${STREAM}/?after=monitor&token_hash=h&type=signup`
    );
    expect(buildAuthLink({ app: 'live', origin: APP, hashedToken: 'h', verificationType: 'signup', after: 'calls', ...on })).toBe(
      `${STREAM}/?after=calls&token_hash=h&type=signup`
    );
    // Recovery and main-app links never move: the reset screen is on the main app.
    expect(buildAuthLink({ app: 'live', origin: APP, hashedToken: 'h', verificationType: 'recovery', ...on })).toBe(
      `${APP}/auth/callback?token_hash=h&type=recovery`
    );
    expect(buildAuthLink({ app: 'main', origin: APP, hashedToken: 'h', verificationType: 'signup', ...on })).toBe(
      `${APP}/auth/callback?token_hash=h&type=signup`
    );
    // A developer on localhost keeps their local /live.
    expect(streamAppBase('http://localhost:3000', true)).toBe('http://localhost:3000/live');
    expect(streamAppBase(`${APP}/`, true)).toBe(`${STREAM}/`);
    expect(streamAppBase(APP, false)).toBe(`${APP}/live`);
  });

  it('never lets a request from the Stream Studio host pick where a main-app link points', () => {
    const allow = buildLinkOriginAllowlist(APP, ['http://localhost:3000']);
    expect(pickLinkOrigin(STREAM, allow)).toBe(APP);
  });

  it('always lands recovery / magic links on the main app (where the reset screen lives)', () => {
    expect(buildAuthLink({ app: 'live', origin: APP, hashedToken: 'h', verificationType: 'recovery', after: 'monitor' })).toBe(
      `${APP}/auth/callback?token_hash=h&type=recovery`
    );
  });

  it('refuses unknown verification types and empty tokens', () => {
    expect(() => buildAuthLink({ app: 'main', origin: APP, hashedToken: 'h', verificationType: 'email_change_new' })).toThrow();
    expect(() => buildAuthLink({ app: 'main', origin: APP, hashedToken: 'h', verificationType: '' })).toThrow();
    expect(() => buildAuthLink({ app: 'main', origin: APP, hashedToken: '', verificationType: 'signup' })).toThrow();
  });
});

describe('sign-in handoff links', () => {
  it('into Stream Studio: its fixed host, the magic-link token and an allowlisted screen', () => {
    expect(buildHandoffLink({ to: 'live', mainOrigin: APP, hashedToken: 'h+/', verificationType: 'magiclink' })).toBe(
      `${STREAM}/?token_hash=h%2B%2F&type=magiclink`
    );
    expect(buildHandoffLink({ to: 'live', mainOrigin: 'https://evil.example', hashedToken: 'h', verificationType: 'magiclink', after: 'monitor' })).toBe(
      `${STREAM}/?token_hash=h&type=magiclink&after=monitor`
    );
  });

  it('into the main app: /auth/callback with an allowlisted next path', () => {
    // The main front page is reached through its escape hatch (/?home=1): the bare '/' would send a browser without
    // the member hint to Comic Studio before the new session could set it.
    expect(buildHandoffLink({ to: 'main', mainOrigin: `${APP}/`, hashedToken: 'h', verificationType: 'magiclink' })).toBe(
      `${APP}/auth/callback?token_hash=h&type=magiclink&next=%2F%3Fhome%3D1`
    );
    expect(buildHandoffLink({ to: 'main', mainOrigin: APP, hashedToken: 'h', verificationType: 'magiclink', next: '/' })).toBe(
      `${APP}/auth/callback?token_hash=h&type=magiclink&next=%2F%3Fhome%3D1`
    );
    expect(buildHandoffLink({ to: 'main', mainOrigin: APP, hashedToken: 'h', verificationType: 'magiclink', next: '/?view=chat' })).toBe(
      `${APP}/auth/callback?token_hash=h&type=magiclink&next=%2F%3Fview%3Dchat`
    );
    expect(buildHandoffLink({ to: 'main', mainOrigin: APP, hashedToken: 'h', verificationType: 'magiclink', next: '//evil.example' })).toBe(
      `${APP}/auth/callback?token_hash=h&type=magiclink&next=%2F%3Fhome%3D1`
    );
    expect(() => buildHandoffLink({ to: 'live', mainOrigin: APP, hashedToken: '', verificationType: 'magiclink' })).toThrow();
    expect(() => buildHandoffLink({ to: 'live', mainOrigin: APP, hashedToken: 'h', verificationType: 'email_change' })).toThrow();
  });

  it('accept only known destinations (no open redirect)', () => {
    for (const ok of ['', undefined, '/live', '/live/', '/live.html', '/', '/live#/monitor', '#/settings', '/#/calls', `${STREAM}/#/create`, `${STREAM}/`]) {
      expect(parseStreamHandoffPath(ok)).not.toBeNull();
    }
    expect(parseStreamHandoffPath('/live#/monitor')).toBe('monitor');
    expect(parseStreamHandoffPath('/live')).toBe('');
    for (const bad of ['//evil.example', 'https://evil.example/#/monitor', '/live#/studio', '/live?e=x', '/live#/monitor/abc', 'javascript:alert(1)', '/other', 42]) {
      expect(parseStreamHandoffPath(bad)).toBeNull();
    }
    for (const ok of ['/models', '/?view=chat', '/?view=settings', '/?view=privacy', '/?home=1']) {
      expect(parseMainHandoffPath(ok)).toBe(ok);
    }
    // The front page itself always goes through its escape hatch.
    expect(parseMainHandoffPath('/')).toBe('/?home=1');
    expect(parseMainHandoffPath(undefined)).toBe('/?home=1');
    expect(parseMainHandoffPath('')).toBe('/?home=1');
    expect(parseMainHandoffPath('/?view=how-it-works')).toBe('/?home=1');
    for (const bad of ['//evil.example', 'https://evil.example', '/?view=chat&x=1', '/?view=nope', '/share/abc', '/\\evil.example', 42]) {
      expect(parseMainHandoffPath(bad)).toBeNull();
    }
  });
});

describe('sign-in handoff into Comic Studio (the iOS app’s web Studio)', () => {
  const COMICS = 'https://comics.dreamstreamstudio.ai';
  const PROJECT = '0f8e1a2b-3c4d-4e5f-8a9b-0c1d2e3f4a5b';
  const SN = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';

  it('lands on the comics host’s own /auth/callback, whatever main origin the request had', () => {
    expect(buildHandoffLink({ to: 'comics', mainOrigin: 'https://evil.example', hashedToken: 'h+/', verificationType: 'magiclink', next: '/', signInNonce: SN })).toBe(
      `${COMICS}/auth/callback?token_hash=h%2B%2F&type=magiclink&next=%2F&sn=${SN}`
    );
    expect(buildHandoffLink({ to: 'comics', mainOrigin: APP, hashedToken: 'h', verificationType: 'magiclink', next: `/?view=studio&id=${PROJECT}` })).toBe(
      `${COMICS}/auth/callback?token_hash=h&type=magiclink&next=${encodeURIComponent(`/?view=studio&id=${PROJECT}`)}`
    );
    // A path that is not on the list falls back to the Studio's home; a malformed nonce is dropped.
    expect(buildHandoffLink({ to: 'comics', mainOrigin: APP, hashedToken: 'h', verificationType: 'magiclink', next: '//evil.example', signInNonce: 'x&next=//evil' })).toBe(
      `${COMICS}/auth/callback?token_hash=h&type=magiclink&next=%2F`
    );
    expect(() => buildHandoffLink({ to: 'comics', mainOrigin: APP, hashedToken: '', verificationType: 'magiclink' })).toThrow();
    expect(() => buildHandoffLink({ to: 'comics', mainOrigin: APP, hashedToken: 'h', verificationType: 'email_change' })).toThrow();
  });

  it('accepts only the Studio pages on its list, exactly as written', () => {
    for (const ok of ['/', '/?view=dashboard', '/?view=gallery', '/?view=settings', `/?view=studio&id=${PROJECT}`, `/?view=studio&id=${PROJECT.toUpperCase()}`]) {
      expect(parseComicsHandoffPath(ok)).toBe(ok);
    }
    for (const empty of [undefined, null, '']) expect(parseComicsHandoffPath(empty)).toBe('/');
    for (const bad of [
      '//evil.example',
      'https://evil.example/',
      `${COMICS}/?view=dashboard`,
      '/\\evil.example',
      '/?view=chat',
      '/?view=ventures',
      '/?view=auth',
      '/?view=dashboard&x=1',
      '/?view=dashboard#top',
      '/?view=studio',
      '/?view=studio&id=not-a-project',
      `/?view=studio&id=${PROJECT}&next=//evil.example`,
      `/?id=${PROJECT}&view=studio`,
      '/?view=%64ashboard',
      '/c/Ab3dEf6hIj9kLm2nP',
      '/auth/callback',
      '/models',
      '/share/abc',
      'javascript:alert(1)',
      ' /',
      `/?view=studio&id=${PROJECT}${'0'.repeat(80)}`,
      42,
      {}
    ]) {
      expect(parseComicsHandoffPath(bad), String(bad)).toBeNull();
    }
  });
});

describe('small parsers', () => {
  it('parse app / after / live branding', () => {
    expect(parseApp('live')).toBe('live');
    expect(parseApp('studio')).toBe('main');
    expect(parseApp(undefined)).toBe('main');
    expect(parseAfter('settings')).toBe('settings');
    expect(parseAfter('../x')).toBeUndefined();
    expect(parseAfter('calls')).toBe('calls');
    expect(linksToLiveApp('live', 'signup')).toBe(true);
    expect(linksToLiveApp('live', 'recovery')).toBe(false);
    expect(linksToLiveApp('main', 'signup')).toBe(false);
  });

  it('a sign-in nonce is echoed only when it looks like one (never anything that could change the link)', () => {
    const sn = '6f1c2d3e-4b5a-4c6d-8e7f-90a1b2c3d4e5';
    expect(parseSignInNonce(sn)).toBe(sn);
    for (const bad of [undefined, 42, '', 'short', 'x&next=//evil.example', 'a'.repeat(65), `${sn}#frag`]) expect(parseSignInNonce(bad)).toBeUndefined();
    expect(buildAuthLink({ app: 'main', origin: APP, hashedToken: 'h', verificationType: 'recovery', signInNonce: sn })).toBe(
      `${APP}/auth/callback?token_hash=h&type=recovery&sn=${sn}`
    );
    expect(buildAuthLink({ app: 'live', origin: APP, hashedToken: 'h', verificationType: 'signup', after: 'monitor', streamHostOn: false, signInNonce: sn })).toBe(
      `${APP}/live?after=monitor&token_hash=h&type=signup&sn=${sn}`
    );
    expect(buildAuthLink({ app: 'main', origin: APP, hashedToken: 'h', verificationType: 'magiclink', signInNonce: 'nope' })).toBe(
      `${APP}/auth/callback?token_hash=h&type=magiclink`
    );
    expect(buildHandoffLink({ to: 'main', mainOrigin: APP, hashedToken: 'h', verificationType: 'magiclink', next: '/', signInNonce: sn })).toBe(
      `${APP}/auth/callback?token_hash=h&type=magiclink&sn=${sn}&next=%2F%3Fhome%3D1`
    );
  });

  it('masks addresses for logs', () => {
    expect(maskEmail('ada@example.com')).toBe('a***@example.com');
    expect(maskEmail('nope')).toBe('***');
  });
});
