// @vitest-environment node
// live.html as a browser receives it, before any script: light, with the design's attribute (static, so nothing can
// flash), no inline script at all (the page's CSP is script-src 'self'; tests/edge/liveCsp.built.test.ts checks the BUILT
// page against the served header), the browser bar's two colours, the self-hosted fonts, and the static boot splash
// React replaces, whose rules and mark the account splash shares, so the hand-over moves nothing.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MARK_ICON, MARK_REV } from '../shared/brand/icons';
import { StreamStudioMark } from './ui/logo';

const path = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));
const SOURCE = readFileSync(path('../live.html'), 'utf8');
// Parsed with scripting off, as the no-JavaScript visitor sees it (<noscript> content is markup).
const doc = new JSDOM(SOURCE).window.document;
const html = doc.documentElement;
const style = [...doc.head.querySelectorAll('style')].map((s) => s.textContent ?? '').join('\n');

describe('live.html — the page before any script', () => {
  it('is light until theme-boot.js says otherwise, with Stream Studio’s own defaults', () => {
    // A static data-theme is also how theme-boot.js knows to set it here (public/theme-boot.js).
    const own = ['data-theme', 'data-density', 'data-corners', 'data-ds-skin', 'lang', 'class'];
    expect(own.map((a) => html.getAttribute(a))).toEqual(['light', 'calm', 'soft', 'atlas', 'en', null]);
  });

  it('has no inline script and no inline event handler: the shared look’s script, then the app', () => {
    const scripts = [...doc.querySelectorAll('script')];
    expect(scripts.filter((s) => !s.hasAttribute('src'))).toEqual([]);
    expect(scripts.map((s) => s.getAttribute('src'))).toEqual(['/theme-boot.js', '/live/main.tsx']);
    const handlers = [...doc.querySelectorAll('*')].flatMap((el) => [...el.attributes].filter((a) => /^on/i.test(a.name)).map((a) => `${el.tagName}[${a.name}]`));
    expect(handlers).toEqual([]);
  });

  it('the browser chrome matches the page: #ffffff light, #0a0a0a dark', () => {
    const metas = [...doc.querySelectorAll('meta[name="theme-color"]')].map((m) => [m.getAttribute('content'), m.getAttribute('media')]);
    expect(metas).toEqual([
      ['#ffffff', '(prefers-color-scheme: light)'],
      ['#0a0a0a', '(prefers-color-scheme: dark)'],
    ]);
  });

  it('the browser chrome is the look’s colour before the app loads, whatever the device prefers', () => {
    const order = [...doc.head.querySelectorAll('meta[name="theme-color"], script[src="/theme-boot.js"]')].map((el) => el.tagName);
    expect(order).toEqual(['META', 'META', 'SCRIPT']);
    const boot = readFileSync(path('../public/theme-boot.js'), 'utf8');
    for (const [chosen, device, bar] of [['dark', 'light', '#0a0a0a'], ['light', 'dark', '#ffffff'], [null, 'dark', '#ffffff'], ['system', 'dark', '#0a0a0a'], ['system', 'light', '#ffffff']] as const) {
      const page = new JSDOM(SOURCE, { url: 'https://live.dreamstreamstudio.ai/', runScripts: 'outside-only' }).window;
      if (chosen) page.localStorage.setItem('ds.theme.v1', chosen);
      (page as unknown as { matchMedia: unknown }).matchMedia = (q: string) => ({ matches: q === `(prefers-color-scheme: ${device})` });
      page.eval(boot);
      const bars = [...page.document.querySelectorAll('meta[name="theme-color"]')].map((m) => m.getAttribute('content'));
      expect(bars, `${chosen} on a ${device} device`).toEqual([bar, bar]);
    }
  });

  it('wears the current mark on the tab and the Home Screen', () => {
    const links = [...doc.head.querySelectorAll('link')].map((l) => [l.getAttribute('rel'), l.getAttribute('href')]);
    expect(links.filter(([rel]) => rel === 'icon')).toEqual([['icon', MARK_ICON.stream.png], ['icon', MARK_ICON.stream.svg]]);
    // iOS takes no SVG on the Home Screen.
    expect(links.filter(([rel]) => rel === 'apple-touch-icon')).toEqual([['apple-touch-icon', `/icons/stream-apple-touch-180.png?v=${MARK_REV}`]]);
    // The main app's own manifest; main.tsx swaps in /stream.webmanifest on Stream Studio's host.
    expect(links.filter(([rel]) => rel === 'manifest').map(([, href]) => href)).toEqual(['/live.webmanifest']);
  });

  it('preloads the self-hosted chrome fonts it paints first (files that exist), crossorigin', () => {
    const preloads = [...doc.querySelectorAll('link[rel="preload"][as="font"]')];
    expect(preloads.map((l) => l.getAttribute('href'))).toEqual([
      '/fonts/ibm-plex-sans-latin-400-normal.woff2',
      '/fonts/ibm-plex-sans-latin-600-normal.woff2',
      '/fonts/space-grotesk-latin-600-normal.woff2',
    ]);
    for (const l of preloads) {
      expect(l.hasAttribute('crossorigin')).toBe(true);
      expect(l.getAttribute('type')).toBe('font/woff2');
      expect(existsSync(path(`../public${l.getAttribute('href')}`))).toBe(true);
    }
  });

  it('declares every file it preloads, and every face shows its words before the file is in', () => {
    const faces = readFileSync(path('./styles/tokens.css'), 'utf8').match(/@font-face \{[^}]*\}/g) ?? [];
    expect(faces.length).toBeGreaterThan(0);
    for (const face of faces) {
      expect(face).toContain('font-display: swap');
      expect(existsSync(path(`../public${/url\((\/fonts\/[^)]+)\)/.exec(face)![1]}`))).toBe(true);
    }
    for (const l of doc.querySelectorAll('link[rel="preload"][as="font"]')) expect(faces.join('')).toContain(l.getAttribute('href')!);
  });

  it('keeps Hanken Grotesk (the compositor draws it into broadcasts) and JetBrains Mono (codes and links); Newsreader is gone', () => {
    const css = [...doc.querySelectorAll('link[rel="stylesheet"]')].map((l) => l.getAttribute('href') ?? '');
    const google = css.filter((h) => h.startsWith('https://fonts.googleapis.com/'));
    expect(google).toHaveLength(1);
    expect(google[0]).toContain('family=Hanken+Grotesk');
    expect(google[0]).toContain('family=JetBrains+Mono');
    expect(SOURCE).not.toMatch(/Newsreader/);
    expect(readFileSync(path('./studio/compositor.ts'), 'utf8')).toContain("'Hanken Grotesk'");
  });
});

describe('the boot splash (static, inside #live-root until React renders)', () => {
  const root = doc.getElementById('live-root')!;
  const splash = root.querySelector('[data-live-boot]');

  it('is the only thing in #live-root: the mark, the wordmark, a progress line, a status line', () => {
    expect(root.children).toHaveLength(1);
    expect(splash?.classList.contains('boot-page')).toBe(true);
    expect(splash!.querySelector('.boot-mark')?.getAttribute('aria-hidden')).toBe('true');
    expect(splash!.querySelector('.boot-word')?.textContent).toBe('Stream Studio');
    expect(splash!.querySelector('.boot-bar i')).toBeTruthy();
    expect(splash!.querySelector('[role="status"]')?.textContent).toContain('Opening Stream Studio');
  });

  it('draws the mark exactly as StreamStudioMark does', () => {
    const drawn = splash!.querySelector('.boot-mark > svg')!;
    const react = new JSDOM(renderToStaticMarkup(React.createElement(StreamStudioMark, { size: 44 }))).window.document.querySelector('svg')!;
    // Its name is the wordmark's here (the wrapper is hidden from assistive tech).
    react.removeAttribute('role');
    react.removeAttribute('aria-label');
    expect(drawn.outerHTML).toBe(react.outerHTML);
  });

  it('tells a visitor without JavaScript what to do (no progress line: nothing is loading)', () => {
    expect(splash!.querySelector('noscript')?.textContent).toMatch(/needs JavaScript/);
    const noscript = [...doc.head.querySelectorAll('noscript')].map((n) => n.textContent).join('');
    expect(noscript).toMatch(/\.boot-bar[^{]*\{\s*display:\s*none/);
  });

  it('without JavaScript the status says only that JavaScript is needed — not "Opening…", not "Still loading"', () => {
    const noscript = [...doc.head.querySelectorAll('noscript')].map((n) => n.textContent).join('');
    const hidden = /([^{}]+)\{\s*display:\s*none/.exec(noscript)![1].split(',').map((x) => x.trim());
    const status = splash!.querySelector('[role="status"]')!;
    for (const child of status.children) {
      if (child.tagName === 'NOSCRIPT') continue;
      const cls = [...child.classList].map((c) => `.${c}`);
      expect(cls.some((c) => hidden.includes(c)), `${child.outerHTML.slice(0, 60)} is hidden without JavaScript`).toBe(true);
    }
  });

  it('says so if loading stalls, without a script (a CSS-delayed line, out of the layout)', () => {
    expect(splash!.querySelector('.boot-slow')?.textContent).toMatch(/Still loading/);
    expect(style).toMatch(/\.boot-slow\s*\{[^}]*position:\s*absolute[^}]*animation:\s*live-boot-slow[^;]*12s/);
  });

  it('keeps "Still loading" out of the status (and so out of screen readers) until it shows', () => {
    // Opacity alone leaves text in the accessibility tree: the line is visibility: hidden until its
    // own keyframes reveal it, so the status announces it at 12 s, not the moment the page opens.
    const rule = /\.boot-slow\s*\{([^}]*)\}/.exec(style)![1];
    expect(rule).toMatch(/visibility:\s*hidden/);
    expect(style).toMatch(/@keyframes live-boot-slow\s*\{\s*to\s*\{[^}]*opacity:\s*1[^}]*visibility:\s*visible/);
    // The shared progress-line keyframes stay opacity-only: a forwards-filled visibility there
    // would beat the reduced-motion `.boot-bar { visibility: hidden }`.
    expect(/@keyframes live-boot-show\s*\{([^}]*\})\s*\}/.exec(style)![1]).not.toMatch(/visibility/);
    // Reduced motion: it still appears after the delay (no transition, same 12 s).
    expect(style).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[^@]*?\.boot-slow\s*\{\s*animation-duration:\s*0s/);
  });

  it('is calm: no entrance, and under reduced motion no moving line', () => {
    expect(style).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[^@]*?\.boot-bar\s*\{\s*visibility:\s*hidden/);
    expect(style).not.toMatch(/\.boot-page\s*\{[^}]*animation/);
  });

  it('shares its rules with the account splash that follows it (SignInGate GateSplash), so nothing moves', () => {
    const gate = readFileSync(path('./views/account/SignInGate.tsx'), 'utf8');
    const fn = gate.slice(gate.indexOf('function GateSplash'), gate.indexOf('\n}\n', gate.indexOf('function GateSplash')));
    for (const cls of ['boot-page', 'boot', 'boot-mark', 'boot-word', 'boot-bar', 'boot-note']) {
      expect(fn, `GateSplash uses .${cls}`).toMatch(new RegExp(`className="[^"]*\\b${cls}\\b`));
      expect(style, `live.html styles .${cls}`).toMatch(new RegExp(`\\.${cls}[\\s{,]`));
    }
    expect(fn).toContain('<span className="boot-mark" aria-hidden="true"><StreamStudioMark size={44} /></span>');
  });

  it('sets the wordmark like the one on every screen (live/ui/logo.tsx, app.css .logo-text): the body face, "Studio" lighter', () => {
    const app = readFileSync(path('./styles/app.css'), 'utf8');
    for (const [css, name, sub] of [[style, '.boot-word', '.boot-word span'], [app, '.logo-text', '.logo-text .sub']]) {
      const rule = (sel: string) => css.split('\n').find((l) => l.trim().startsWith(`${sel} {`)) ?? '';
      expect(rule(name), name).toMatch(/font-weight: 600; letter-spacing: -0?\.01em/);
      expect(rule(name), name).not.toMatch(/font-family/);
      expect(rule(sub), sub).toMatch(/font-weight: 500/);
      expect(rule(sub), sub).toMatch(/color: var\(--muted/);
    }
  });
});
