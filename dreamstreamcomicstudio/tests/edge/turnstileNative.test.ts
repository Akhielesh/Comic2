// @vitest-environment node
/**
 * The iOS app's sign-in check (docs/ios/README.md § 3.2; services/turnstileNative.ts): the static
 * public/turnstile-native.html + public/turnstile-native.js, served on the comics host exactly as built and under its
 * own enforced policy, posting exactly one result per widget outcome to the app's `dsTurnstile` handler.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { TURNSTILE_NATIVE_CSP, createOnRequest } from '../../functions/_middleware';
import { applySecurityHeaders, shouldBrandHtml } from '../../comics-edge/src/policy';
import {
  TURNSTILE_NATIVE_ACTION,
  TURNSTILE_NATIVE_HANDLER,
  TURNSTILE_NATIVE_PATH,
  TURNSTILE_SITE_KEY_PLACEHOLDER,
  isTurnstileNativePath,
  renderTurnstileNativePage
} from '../../services/turnstileNative';
import { allowsInlineScript, allowsUrl, parsePolicy } from './cspEval';

const HTML = readFileSync(new URL('../../public/turnstile-native.html', import.meta.url), 'utf8');
const SRC = readFileSync(new URL('../../public/turnstile-native.js', import.meta.url), 'utf8');
const COMICS = 'https://comics.dreamstreamstudio.ai';
const CHALLENGES = 'https://challenges.cloudflare.com';
const KEY = '0x4AAAAAAA-synthetic_key';
const WKWEBVIEW = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';

describe('the page as built', () => {
  it('carries one placeholder for the public site key, which the build fills or leaves empty', () => {
    expect(HTML.split(TURNSTILE_SITE_KEY_PLACEHOLDER)).toHaveLength(2);
    expect(HTML).toContain(`<meta name="ds-turnstile-site-key" content="${TURNSTILE_SITE_KEY_PLACEHOLDER}" />`);
    expect(renderTurnstileNativePage(HTML, KEY)).toContain(`<meta name="ds-turnstile-site-key" content="${KEY}" />`);
    for (const bad of ['', undefined, null, '"><script>alert(1)</script>', 'short', `${KEY} onload=x`]) {
      const page = renderTurnstileNativePage(HTML, bad);
      expect(page).toContain('<meta name="ds-turnstile-site-key" content="" />');
      expect(page).not.toContain(TURNSTILE_SITE_KEY_PLACEHOLDER);
    }
  });

  it('has its one same-origin script and no inline code, which its policy allows and nothing more', () => {
    expect(HTML).toMatch(/<script src="\/turnstile-native\.js" defer><\/script>/);
    expect(HTML.match(/<script\b/g)).toHaveLength(1);
    expect(HTML).not.toMatch(/\son[a-z]+=/i);
    expect(HTML).toMatch(/<html lang="en">/);
    const p = parsePolicy(TURNSTILE_NATIVE_CSP);
    const self = `${COMICS}${TURNSTILE_NATIVE_PATH}`;
    expect(allowsUrl(p, 'script-src', `${COMICS}/turnstile-native.js`, self)).toBe(true);
    expect(allowsUrl(p, 'script-src', `${CHALLENGES}/turnstile/v0/api.js?render=explicit`, self)).toBe(true);
    expect(allowsUrl(p, 'frame-src', `${CHALLENGES}/cdn-cgi/challenge-platform/x`, self)).toBe(true);
    expect(allowsUrl(p, 'connect-src', `${CHALLENGES}/cdn-cgi/challenge-platform/x`, self)).toBe(true);
    for (const [directive, url] of [
      ['script-src', 'https://evil.example/x.js'],
      ['connect-src', 'https://evil.example/collect'],
      ['connect-src', `${COMICS}/api/anything`],
      ['frame-src', 'https://evil.example/'],
      ['img-src', 'https://evil.example/pixel.gif'],
      ['font-src', 'https://fonts.gstatic.com/x.woff2']
    ] as const) {
      expect(allowsUrl(p, directive, url, self), `${directive} ${url}`).toBe(false);
    }
    expect(allowsInlineScript(p, 'alert(1)')).toBe(false);
    expect(p.get('frame-ancestors')).toEqual(["'none'"]);
    expect(p.get('form-action')).toEqual(["'none'"]);
    expect(p.get('base-uri')).toEqual(["'none'"]);
  });
});

describe('served on the comics host exactly as built, under its own policy', () => {
  const harness = () => {
    const handler = createOnRequest({ streamHostOn: true });
    const next = vi.fn(async () => new Response('<!doctype html><div id="root"></div>', { headers: { 'content-type': 'text/html; charset=utf-8' } }));
    // The Pages asset server with its pretty URLs (/turnstile-native.html → 308 /turnstile-native).
    const assets = vi.fn(async (input: Request | string | URL) => {
      const u = new URL(input instanceof Request ? input.url : String(input));
      if (u.pathname === '/turnstile-native.html') return new Response(null, { status: 308, headers: { location: '/turnstile-native' } });
      if (u.pathname === '/turnstile-native') return new Response(renderTurnstileNativePage(HTML, KEY), { headers: { 'content-type': 'text/html; charset=utf-8' } });
      return new Response('index', { headers: { 'content-type': 'text/html' } });
    });
    const go = (url: string) =>
      handler({
        request: new Request(url, { headers: { 'user-agent': WKWEBVIEW, 'x-forwarded-host': 'comics.dreamstreamstudio.ai' } }),
        next,
        env: { ASSETS: { fetch: assets } } as never
      });
    return { go, next, assets };
  };

  it('answers the app’s address with the page itself (no redirect), the enforced policy and no inventory policy', async () => {
    const { go, next } = harness();
    for (const path of [`${TURNSTILE_NATIVE_PATH}?action=${TURNSTILE_NATIVE_ACTION}`, '/turnstile-native?action=native_signin']) {
      const res = await go(`https://comic2.pages.dev${path}`);
      expect(res.status, path).toBe(200);
      expect(res.headers.get('location')).toBeNull();
      expect(await res.text()).toContain(`content="${KEY}"`);
      expect(res.headers.get('content-security-policy')).toBe(TURNSTILE_NATIVE_CSP);
      expect(res.headers.get('content-security-policy-report-only')).toBeNull();
      expect(res.headers.get('x-frame-options')).toBe('DENY');
      expect(res.headers.get('referrer-policy')).toBe('no-referrer');
      expect(res.headers.get('x-robots-tag')).toContain('noindex');
      expect(res.headers.get('permissions-policy')).toContain('camera=()');
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    }
    // Never the SPA's index.html in its place.
    expect(next).not.toHaveBeenCalled();
  });

  it('the comics front door passes it through unbranded and keeps its policy', () => {
    for (const path of [TURNSTILE_NATIVE_PATH, '/turnstile-native', '/turnstile-native/']) {
      expect(isTurnstileNativePath(path)).toBe(true);
      expect(shouldBrandHtml(new URL(`${COMICS}${path}?action=native_signin`), new Headers())).toBe(false);
    }
    expect(isTurnstileNativePath('/turnstile-native.js')).toBe(false);
    expect(shouldBrandHtml(new URL(`${COMICS}/`), new Headers())).toBe(true);
    const headers = new Headers({ 'content-security-policy': TURNSTILE_NATIVE_CSP });
    applySecurityHeaders(headers, TURNSTILE_NATIVE_PATH);
    expect(headers.get('content-security-policy')).toBe(TURNSTILE_NATIVE_CSP);
    expect(headers.get('x-frame-options')).toBe('DENY');
  });

  it('its script is a static file (Pages Functions never run for it); the page itself goes through the middleware', () => {
    const routes = JSON.parse(readFileSync(new URL('../../public/_routes.json', import.meta.url), 'utf8')) as { include: string[]; exclude: string[] };
    expect(routes.exclude).toContain('/turnstile-native.js');
    expect(routes.exclude).not.toContain(TURNSTILE_NATIVE_PATH);
  });
});

type Post = Record<string, unknown>;
interface Widget {
  callback(token: unknown): void;
  'expired-callback'(): void;
  'error-callback'(): unknown;
  'before-interactive-callback'(): void;
  [key: string]: unknown;
}

/** The page's script against a small fake of the DOM it touches and of the app's handler. */
function loadPage(opts: { search?: string; key?: string; handler?: boolean; scriptFails?: boolean } = {}) {
  const posts: Post[] = [];
  const els = new Map<string, { textContent: string; hidden: boolean; parentElement: { clientWidth: number } }>();
  for (const id of ['ds-title', 'ds-lead', 'ds-turnstile', 'ds-status']) els.set(id, { textContent: '', hidden: false, parentElement: { clientWidth: 360 } });
  const appended: Array<{ src: string; async: boolean; onload: (() => void) | null; onerror: (() => void) | null }> = [];
  let widget: Widget | null = null;
  const storage = { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() };
  const win: Record<string, unknown> = {
    location: { search: opts.search ?? `?action=${TURNSTILE_NATIVE_ACTION}` },
    localStorage: storage,
    sessionStorage: storage
  };
  if (opts.handler !== false) win.webkit = { messageHandlers: { [TURNSTILE_NATIVE_HANDLER]: { postMessage: (m: Post) => posts.push(JSON.parse(JSON.stringify(m))) } } };
  const doc = {
    getElementById: (id: string) => els.get(id) ?? null,
    querySelector: (sel: string) => (sel === 'meta[name="ds-turnstile-site-key"]' ? { getAttribute: () => opts.key ?? KEY } : null),
    createElement: () => ({ src: '', async: false, onload: null, onerror: null }),
    head: { appendChild: (s: (typeof appended)[number]) => appended.push(s) },
    documentElement: { clientWidth: 390 }
  };
  const console = { log: vi.fn(), warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() };
  new Function('window', 'document', 'URLSearchParams', 'console', 'localStorage', 'sessionStorage', SRC)(win, doc, URLSearchParams, console, storage, storage);
  const loadTurnstile = () => {
    win.turnstile = {
      render: (_el: unknown, params: Widget) => {
        widget = params;
        return 'w1';
      }
    };
    if (opts.scriptFails) appended[0]?.onerror?.();
    else appended[0]?.onload?.();
    return widget as Widget | null;
  };
  return { posts, els, appended, loadTurnstile, console, storage, win };
}

describe('the page’s script', () => {
  const ENVELOPE = { v: 1, t: 'turnstile', action: TURNSTILE_NATIVE_ACTION };

  it('accepts only ?action=native_signin: anything else shows a plain line, loads nothing and posts nothing', () => {
    for (const search of ['', '?action=signin', '?action=native_signin_x', '?action=NATIVE_SIGNIN', '?next=native_signin']) {
      const page = loadPage({ search });
      expect(page.appended, search).toHaveLength(0);
      expect(page.posts).toHaveLength(0);
      expect(page.els.get('ds-title')!.textContent).toBe('This page opens from the DreamStream app');
      expect(page.els.get('ds-turnstile')!.hidden).toBe(true);
    }
  });

  it('renders the existing widget with the public key, never retrying or refreshing on its own', () => {
    const page = loadPage();
    expect(page.appended).toHaveLength(1);
    expect(page.appended[0].src).toBe(`${CHALLENGES}/turnstile/v0/api.js?render=explicit`);
    const w = page.loadTurnstile()!;
    expect(w.sitekey).toBe(KEY);
    expect(w.action).toBe(TURNSTILE_NATIVE_ACTION);
    expect(w.retry).toBe('never');
    expect(w['refresh-expired']).toBe('never');
    expect(w.theme).toBe('auto');
  });

  it('posts a token exactly once, then its expiry exactly once, then nothing', () => {
    const page = loadPage();
    const w = page.loadTurnstile()!;
    w.callback('tok-1');
    w.callback('tok-2');
    expect(page.posts).toEqual([{ ...ENVELOPE, token: 'tok-1' }]);
    w['expired-callback']();
    w['expired-callback']();
    w['error-callback']();
    w.callback('tok-3');
    expect(page.posts).toEqual([{ ...ENVELOPE, token: 'tok-1' }, { ...ENVELOPE, error: 'expired' }]);
  });

  it('posts a failure exactly once (widget error, an empty token, the script not loading, no key)', () => {
    const widgetError = loadPage();
    const w = widgetError.loadTurnstile()!;
    w['error-callback']();
    w['error-callback']();
    w.callback('late');
    w['expired-callback']();
    expect(widgetError.posts).toEqual([{ ...ENVELOPE, error: 'failed' }]);

    const empty = loadPage();
    empty.loadTurnstile()!.callback('');
    expect(empty.posts).toEqual([{ ...ENVELOPE, error: 'failed' }]);

    const noScript = loadPage({ scriptFails: true });
    noScript.loadTurnstile();
    expect(noScript.posts).toEqual([{ ...ENVELOPE, error: 'failed' }]);

    const noKey = loadPage({ key: '' });
    expect(noKey.appended).toHaveLength(0);
    expect(noKey.posts).toEqual([{ ...ENVELOPE, error: 'failed' }]);
    expect(noKey.els.get('ds-lead')!.textContent).toBe('Verification isn’t available right now.');
  });

  it('tells the app once, before any result, that the check needs the person (state "interactive")', () => {
    const page = loadPage();
    const w = page.loadTurnstile()!;
    w['before-interactive-callback']();
    w['before-interactive-callback']();
    expect(page.posts).toEqual([{ ...ENVELOPE, state: 'interactive' }]);
    // The result still follows exactly once, and nothing about the state comes after it.
    w.callback('tok-1');
    w['before-interactive-callback']();
    expect(page.posts).toEqual([{ ...ENVELOPE, state: 'interactive' }, { ...ENVELOPE, token: 'tok-1' }]);
  });

  it('a check that never needs the person posts no state; after a result or a failure it never does', () => {
    const quiet = loadPage();
    quiet.loadTurnstile()!.callback('tok-1');
    expect(quiet.posts).toEqual([{ ...ENVELOPE, token: 'tok-1' }]);
    const failed = loadPage();
    const w = failed.loadTurnstile()!;
    w['error-callback']();
    w['before-interactive-callback']();
    expect(failed.posts).toEqual([{ ...ENVELOPE, error: 'failed' }]);
    // Other pages never load the widget, so never post it.
    expect(loadPage({ search: '?action=other' }).posts).toHaveLength(0);
  });

  it('expiry before any token is not a result', () => {
    const page = loadPage();
    page.loadTurnstile()!['expired-callback']();
    expect(page.posts).toHaveLength(0);
  });

  it('never logs, stores or exposes the token, and works quietly without the app', () => {
    const page = loadPage();
    page.loadTurnstile()!.callback('secret-token');
    for (const fn of Object.values(page.console)) expect(fn).not.toHaveBeenCalled();
    expect(page.storage.setItem).not.toHaveBeenCalled();
    expect(page.storage.getItem).not.toHaveBeenCalled();
    // Only the widget's own global (set by Cloudflare's script) and what the test put there.
    expect(Object.keys(page.win).sort()).toEqual(['localStorage', 'location', 'sessionStorage', 'turnstile', 'webkit']);
    expect(JSON.stringify(page.els.get('ds-status'))).not.toContain('secret-token');

    const outside = loadPage({ handler: false });
    expect(() => outside.loadTurnstile()!.callback('tok')).not.toThrow();
    expect(outside.posts).toHaveLength(0);
  });

  it('touches no storage, analytics or network of its own', () => {
    expect(SRC).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie|sendBeacon|fetch\(|XMLHttpRequest|console\./);
  });
});
