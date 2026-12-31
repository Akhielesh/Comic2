// @vitest-environment node
/**
 * Guards the app-shell config owned by P0-E (Comic Studio v5): PWA manifest + icons,
 * index.html head, edge headers and routes, Tailwind screens, the §13.5 CSS
 * tokens/utilities and the pinned new dependencies. These are plain files that no
 * component test loads, so a stray edit would otherwise only show up on a device.
 */
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { parseRules, tokenBlocks, type Rule } from './cssTokens';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const read = (rel: string) => readFileSync(path.join(ROOT, rel), 'utf8');
const require = createRequire(import.meta.url);

type ManifestIcon = { src: string; sizes: string; type: string; purpose?: string };
type Manifest = {
  id: string; name: string; short_name: string; start_url: string; scope: string;
  display: string; background_color: string; theme_color: string; description: string;
  icons: ManifestIcon[]; shortcuts?: { name: string; url: string }[];
};

/** The file behind an icon's address, which carries `?v=` (shared/brand/icons.ts). */
const publicFile = (url: string) => path.join(ROOT, 'public', url.split('?')[0]);

const manifest = JSON.parse(read('public/app.webmanifest')) as Manifest;
const indexHtml = read('index.html');
const head = indexHtml.slice(0, indexHtml.indexOf('</head>'));

describe('public/app.webmanifest', () => {
  it('is a valid installable manifest', () => {
    expect(manifest.id).toBe('/?app=studio');
    expect(manifest.name).toBeTruthy();
    expect(manifest.short_name.length).toBeLessThanOrEqual(12);
    expect(manifest.display).toBe('standalone');
    expect(manifest.scope).toBe('/');
    expect(manifest.start_url.startsWith('/')).toBe(true);
    expect(manifest.description).toBeTruthy();
    expect(manifest.background_color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(manifest.theme_color).toMatch(/^#[0-9a-f]{6}$/i);
    for (const s of manifest.shortcuts ?? []) expect(s.url.startsWith('/')).toBe(true);
  });

  it('is a different installed app from the baby-monitor manifest', () => {
    const live = JSON.parse(read('public/live.webmanifest')) as Partial<Manifest>;
    expect(manifest.id).not.toBe(live.id ?? live.start_url);
    expect(manifest.start_url).not.toBe(live.start_url);
  });

  it('theme colour matches both theme-color metas and the Atlas skin\'s --ds-canvas paper, light and dark (D8)', () => {
    // The skin ships on every host (index.html <html data-ds-skin="atlas">), so the browser chrome is the Atlas paper,
    // not the default skin's :root #FAF9F5 / #262624 (which read as a warm band above the dark Atlas page).
    const { ATLAS_LIGHT, ATLAS_DARK } = tokenBlocks(parseRules(read('index.css')));
    expect(manifest.theme_color.toLowerCase()).toBe(ATLAS_LIGHT.get('--ds-canvas'));
    expect(head).toContain(`<meta name="theme-color" content="${ATLAS_LIGHT.get('--ds-canvas')}" media="(prefers-color-scheme: light)"`);
    expect(head).toContain(`<meta name="theme-color" content="${ATLAS_DARK.get('--ds-canvas')}" media="(prefers-color-scheme: dark)"`);
  });

  it('lists 192, 512 and maskable icons that exist at their declared sizes', async () => {
    const need = [
      { sizes: '192x192', purpose: 'any' },
      { sizes: '512x512', purpose: 'any' },
      { sizes: '512x512', purpose: 'maskable' },
    ];
    for (const n of need) {
      expect(manifest.icons.some((i) => i.sizes === n.sizes && (i.purpose ?? 'any').split(' ').includes(n.purpose))).toBe(true);
    }
    for (const icon of manifest.icons) {
      const file = publicFile(icon.src);
      expect(existsSync(file), icon.src).toBe(true);
      const meta = await sharp(file).metadata();
      expect(`${meta.width}x${meta.height}`).toBe(icon.sizes);
      expect(meta.format).toBe('png');
      expect(icon.type).toBe('image/png');
    }
  });

  it('maskable and apple-touch icons are full-bleed (no transparent corners)', async () => {
    for (const rel of ['public/icons/app-maskable-512.png', 'public/icons/apple-touch-180.png']) {
      const { data, info } = await sharp(path.join(ROOT, rel)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      const alphaAt = (x: number, y: number) => data[(y * info.width + x) * info.channels + 3];
      expect(alphaAt(0, 0), rel).toBe(255);
      expect(alphaAt(info.width - 1, info.height - 1), rel).toBe(255);
    }
  });
});

describe('index.html head', () => {
  it('links the manifest and an existing 180px apple-touch-icon', async () => {
    expect(head).toContain('<link rel="manifest" href="/app.webmanifest"');
    const m = head.match(/<link rel="apple-touch-icon" href="([^"]+)"/);
    expect(m).toBeTruthy();
    const meta = await sharp(publicFile(m![1])).metadata();
    expect(meta.width).toBe(180);
    expect(meta.height).toBe(180);
  });

  it('says who sets theme-color at runtime truthfully (no landing page sets a brand blue)', () => {
    expect(head).not.toMatch(/brand blue/i);
    for (const file of ['services/theme.ts', 'components/comicstudio/mobile/useThemeColor.ts', 'components/comicstudio/immersive/useImmersive.ts']) {
      expect(head, file).toContain(file.replace('components/', ''));
      expect(read(file), file).toContain('theme-color');
    }
  });

  it('has exactly two theme-color metas (light + dark) and no unconditioned one', () => {
    const metas: string[] = [...(head.match(/<meta name="theme-color"[^>]*>/g) ?? [])];
    expect(metas).toHaveLength(2);
    expect(metas.some((m) => m.includes('(prefers-color-scheme: light)'))).toBe(true);
    expect(metas.some((m) => m.includes('(prefers-color-scheme: dark)'))).toBe(true);
  });

  it('has a default description of a sensible length', () => {
    const m = head.match(/<meta name="description" content="([^"]+)"/);
    expect(m).toBeTruthy();
    expect(m![1].length).toBeGreaterThan(40);
    expect(m![1].length).toBeLessThanOrEqual(160);
  });

  it('has exactly one <!--ds:head--> injection marker, inside <head>', () => {
    expect(indexHtml.split('<!--ds:head-->').length - 1).toBe(1);
    expect(indexHtml.indexOf('<!--ds:head-->')).toBeLessThan(indexHtml.indexOf('</head>'));
  });

  it('keeps the viewport zoomable and safe-area aware', () => {
    const vp = indexHtml.match(/<meta name="viewport" content="([^"]+)"/)?.[1] ?? '';
    expect(vp).toContain('viewport-fit=cover');
    expect(vp).not.toMatch(/maximum-scale|user-scalable\s*=\s*no/);
  });
});

describe('index.html first paint on the skin\'s paper and ink (DS-2, CL-3)', () => {
  // The inline <style> runs before index.css loads, so every colour there falls back to a literal: those
  // literals must be the Atlas skin's own paper and ink (index.css), never the old blue splash or comic yellow.
  const style = indexHtml.slice(indexHtml.indexOf('<style>') + '<style>'.length, indexHtml.indexOf('</style>'));
  const rules = parseRules(style);
  const { ATLAS_LIGHT, ATLAS_DARK } = tokenBlocks(parseRules(read('index.css')));
  const ruleFor = (selector: string): Rule => {
    const found = rules.filter((r) => r.selector === selector && r.parents.length === 0);
    expect(found, selector).toHaveLength(1);
    return found[0];
  };
  /** The literal a `prop: var(--token, <literal>)` declaration falls back to. */
  const fallback = (selector: string, prop: string, token: string): string => {
    const m = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*var\\(${token},\\s*([^)]+)\\)`).exec(ruleFor(selector).body);
    expect(m, `${selector} { ${prop}: var(${token}, …) }`).toBeTruthy();
    return m![1].trim().toLowerCase();
  };

  it('has no #3B82F6, #60A5FA or #FACC15 anywhere (the old blue splash, its dots and the comic yellow)', () => {
    for (const hex of ['#3b82f6', '#60a5fa', '#facc15']) expect(indexHtml.toLowerCase()).not.toContain(hex);
    expect(indexHtml).not.toMatch(/radial-gradient/);
  });

  it('the skin token blocks name the paper and ink the fallbacks must equal', () => {
    expect(ATLAS_LIGHT.get('--ds-canvas')).toBe('#ffffff');
    expect(ATLAS_LIGHT.get('--ds-ink')).toBe('#0a0a0a');
    expect(ATLAS_DARK.get('--ds-canvas')).toBe('#0a0a0a');
    expect(ATLAS_DARK.get('--ds-ink')).toBe('#fafafa');
  });

  it('the body sits on the paper (light) and the dark paper (html.dark), with the skin values as fallbacks', () => {
    expect(fallback('body', 'background-color', '--ds-canvas')).toBe(ATLAS_LIGHT.get('--ds-canvas'));
    expect(fallback('html.dark body', 'background-color', '--ds-canvas')).toBe(ATLAS_DARK.get('--ds-canvas'));
    // The text stays the light ink in both themes: the legacy-kit pages keep light surfaces in dark (D5).
    expect(ruleFor('body').body).toMatch(new RegExp(`color:\\s*${ATLAS_LIGHT.get('--ds-ink')}\\s*(;|$)`));
    expect(ruleFor('body').body).not.toMatch(/background-image/);
  });

  it('the splash is paper and ink in both themes, with the skin values as fallbacks', () => {
    expect(fallback('#app-splash', 'background-color', '--ds-canvas')).toBe(ATLAS_LIGHT.get('--ds-canvas'));
    expect(fallback('#app-splash', 'color', '--ds-ink')).toBe(ATLAS_LIGHT.get('--ds-ink'));
    expect(fallback('html.dark #app-splash', 'background-color', '--ds-canvas')).toBe(ATLAS_DARK.get('--ds-canvas'));
    expect(fallback('html.dark #app-splash', 'color', '--ds-ink')).toBe(ATLAS_DARK.get('--ds-ink'));
    // The Reload button is the ink primary on the paper (light) and the paper primary on ink (dark).
    expect(fallback('#app-splash .slow button', 'background', '--ds-accent')).toBe(ATLAS_LIGHT.get('--ds-accent'));
    expect(fallback('#app-splash .slow button', 'color', '--ds-on-accent')).toBe(ATLAS_LIGHT.get('--ds-on-accent'));
    expect(fallback('html.dark #app-splash .slow button', 'background', '--ds-accent')).toBe(ATLAS_DARK.get('--ds-accent'));
    expect(fallback('html.dark #app-splash .slow button', 'color', '--ds-on-accent')).toBe(ATLAS_DARK.get('--ds-on-accent'));
    // The spinner is the ink itself (currentColor) on a faint ring of it, and holds still under reduced motion.
    expect(ruleFor('#app-splash .spinner').body).toMatch(/border-top-color:\s*currentColor/);
    expect(rules.some((r) => r.selector === '#app-splash .spinner' && r.parents[0] === '@media (prefers-reduced-motion: reduce)' && /animation:\s*none/.test(r.body))).toBe(true);
  });

  it('Paper keeps its canvas and ink before the stylesheet has arrived', () => {
    const theme = read('styles/comic-theme.css');
    for (const [selector, cssBlock] of [
      ['html[data-comic-theme="paper"]', theme.slice(0, theme.indexOf('\n.dark:is'))],
      ['html.dark[data-comic-theme="paper"]', theme.slice(theme.indexOf('\n.dark:is'), theme.indexOf('@media'))]
    ]) {
      const values = ruleFor(selector).body;
      expect(values).toContain(`--boot-canvas: ${/--ds-canvas:\s*(#[\da-f]+)/i.exec(cssBlock)?.[1]}`);
      expect(values).toContain(`--boot-ink: ${/--ds-ink:\s*(#[\da-f]+)/i.exec(cssBlock)?.[1]}`);
    }
  });

  it('every radius read keeps a var() fallback, and the Reload is 44 px under a coarse pointer', () => {
    for (const m of style.matchAll(/var\((--ds-(?:radius|motion|ease)[\w-]*)\s*([,)])/g)) expect(m[2], m[1]).toBe(',');
    expect(rules.some((r) => r.selector === '#app-splash .slow button' && r.parents[0] === '@media (pointer: coarse)' && /min-height:\s*44px/.test(r.body))).toBe(true);
  });

  it('the body carries no legacy class, and the splash keeps the watchdog hooks', () => {
    const body = /<body([^>]*)>/.exec(indexHtml)![1];
    expect(body).not.toMatch(/brand-|slate-|selection:/);
    const doc = indexHtml.slice(indexHtml.indexOf('<body'));
    expect(doc).toContain('<div id="app-splash" role="status">');
    expect(doc).toContain('<div class="slow">');
    expect(doc).toContain('<button type="button" id="app-splash-reload">Reload</button>');
    // Still exactly one inline script (its hash is in the CSP: tests/edge/securityHeaders.test.ts).
    expect(indexHtml.match(/<script>/g)).toHaveLength(1);
  });
});

describe('public/_headers and public/_routes.json', () => {
  const headers = read('public/_headers');
  const block = (pattern: string) => {
    const lines = headers.split('\n');
    const start = lines.findIndex((l) => l === pattern);
    if (start < 0) return '';
    const out: string[] = [];
    for (const l of lines.slice(start + 1)) {
      if (!/^\s+\S/.test(l)) break;
      out.push(l.trim());
    }
    return out.join('\n');
  };

  it('gives static files the baseline headers and leaves page CSPs to the middleware (ADR 0006 WS-1)', () => {
    const all = block('/*');
    // Page policies (Stream Studio enforced-ready, the comic app Report-Only) live in
    // functions/_middleware.ts and are tested in tests/edge/. A CSP here would also reach
    // inside the YAMNet module worker, whose policy comes from its own script response.
    expect(all).not.toMatch(/^Content-Security-Policy/m);
    expect(all).toContain('Strict-Transport-Security: max-age=63072000; includeSubDomains');
    expect(all).toContain('X-Content-Type-Options: nosniff');
    expect(all).toContain('Referrer-Policy: strict-origin-when-cross-origin');
    expect(all).toMatch(/^Permissions-Policy: /m);
  });

  it('never lets another site frame the sign-in link pages (a framed "Continue" could be disguised)', () => {
    for (const pattern of ['/auth/callback*', '/live*']) {
      const b = block(pattern);
      expect(b, pattern).toContain('X-Frame-Options: DENY');
      expect(b, pattern).toMatch(/^Content-Security-Policy: frame-ancestors 'none'$/m);
    }
  });

  it('caches the blocking no-flash theme script for an hour, then revalidates it in the background', () => {
    // Without a block it got the Pages default (max-age=0, must-revalidate): every full page load waited one
    // conditional round trip (through comics-edge on the comics host) before the parser reached the CSS.
    const b = block('/theme-boot.js');
    expect(b).toBe('Cache-Control: public, max-age=3600, stale-while-revalidate=86400');
    expect(read('index.html')).toContain('<script src="/theme-boot.js"></script>');
  });

  it('isolates no page cross-origin (Code Studio and its /studio.html were removed)', () => {
    expect(headers).not.toContain('Cross-Origin-Embedder-Policy');
  });

  it('stays inside Cloudflare Pages limits', () => {
    for (const l of headers.split('\n')) expect(l.length).toBeLessThan(2000);
    const routes = JSON.parse(read('public/_routes.json')) as { version: number; include: string[]; exclude: string[] };
    expect(routes.version).toBe(1);
    expect(routes.include.length + routes.exclude.length).toBeLessThanOrEqual(100);
    expect(routes.exclude).toEqual(expect.arrayContaining(['/app.webmanifest', '/icons/*', '/fonts/*']));
  });
});

describe('tailwind.config.cjs screens', () => {
  const config = require(path.join(ROOT, 'tailwind.config.cjs')) as {
    theme: { screens: Record<string, string | { raw: string }>; extend: { screens?: unknown } };
  };

  it('replaces (not extends) screens, in ascending min-width order', () => {
    expect(config.theme.extend.screens).toBeUndefined();
    const keys = Object.keys(config.theme.screens);
    expect(keys).toEqual([
      'medium', 'sm', 'md', 'expanded', 'lg', 'large', 'xl', '2xl', 'xlarge',
      'compact-h', 'coarse', 'fine', 'can-hover', 'dual', 'standalone',
    ]);
    const widths = keys.map((k) => config.theme.screens[k]).filter((v): v is string => typeof v === 'string').map((v) => parseInt(v, 10));
    expect(widths).toEqual([...widths].sort((a, b) => a - b));
  });

  it('keeps the Tailwind default breakpoints unchanged', () => {
    expect(config.theme.screens).toMatchObject({ sm: '640px', md: '768px', lg: '1024px', xl: '1280px', '2xl': '1536px' });
  });
});

describe('index.css device tokens and utilities (contract §13.5)', () => {
  const css = read('index.css');

  it('defines every token', () => {
    for (const t of [
      '--sa-top', '--sa-right', '--sa-bottom', '--sa-left', '--app-h', '--kb', '--sa-bottom-eff',
      '--tap-min', '--tabbar-h', '--rail-w', '--header-h', '--sheet-radius', '--sheet-grabber',
      '--ds-text-xs', '--ds-text-sm', '--ds-text-base', '--ds-text-lg',
      '--ds-reader-room', '--ds-reader-paper-back', '--ds-reader-endpaper',
    ]) expect(css).toMatch(new RegExp(`${t}:\\s*[^;]+;`));
    expect(css).toMatch(/--ds-reader-room:\s*#0e0d0c;/);
    expect(css).toMatch(/--ds-reader-paper-back:\s*#f3eee4;/);
    expect(css).toMatch(/--ds-reader-endpaper:\s*#efe6d2;/);
    expect(css).toMatch(/--tap-min:\s*44px;/);
    expect(css).toMatch(/html\.kb-open\s*\{\s*--sa-bottom-eff:\s*0px;/);
  });

  it('defines every utility class, with a reduced-motion variant for .press', () => {
    for (const c of ['.tap-target', '.press', '.no-callout', '.cv-auto', '.gesture-root', '.comicstudio-md a']) {
      expect(css.includes(`${c} {`) || css.includes(`${c}::after {`), c).toBe(true);
    }
    // The paper grain loads with the reader, not with every page.
    expect(read('components/comicstudio/reader/readerPaper.css')).toContain('.ds-reader-paper {');
    expect(css).toMatch(/\.tap-target::after\s*\{[^}]*var\(--tap-min/);
    const reduced = css.split('@media (prefers-reduced-motion: reduce)').slice(1).map((s) => s.slice(0, 200));
    expect(reduced.some((s) => s.includes('.press:active { transform: none; }'))).toBe(true);
  });
});

describe('package.json (P0-E dependencies and scripts)', () => {
  const pkg = JSON.parse(read('package.json')) as {
    scripts: Record<string, string>; dependencies: Record<string, string>; devDependencies: Record<string, string>;
  };
  const NEW_DEPS = [
    '@fontsource/comic-neue', '@fontsource/bangers', '@fontsource/patrick-hand', '@fontsource/kalam',
    '@fontsource/shantell-sans', '@fontsource/andika', '@fontsource/atkinson-hyperlegible', '@fontsource/dela-gothic-one',
    '@fontsource/luckiest-guy', '@fontsource/permanent-marker', '@fontsource/special-elite', '@fontsource/ultra',
    'uqr', 'obscenity',
  ];
  const NEW_DEV = ['@playwright/test', '@axe-core/playwright', 'axe-core'];
  const ALLOWED = new Set(['MIT', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0', 'ISC', 'MPL-2.0', 'OFL-1.1']);

  it('pins every new dependency to an exact version', () => {
    for (const d of NEW_DEPS) expect(pkg.dependencies[d], d).toMatch(/^\d+\.\d+\.\d+$/);
    for (const d of NEW_DEV) expect(pkg.devDependencies[d], d).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('installed versions match the pins and carry an allowed licence', () => {
    for (const d of [...NEW_DEPS, ...NEW_DEV]) {
      const installed = JSON.parse(readFileSync(path.join(ROOT, 'node_modules', d, 'package.json'), 'utf8')) as { version: string; license: string };
      expect(installed.version, d).toBe(pkg.dependencies[d] ?? pkg.devDependencies[d]);
      expect(ALLOWED.has(installed.license), `${d}: ${installed.license}`).toBe(true);
    }
  });

  it('has the QA and icon scripts', () => {
    expect(pkg.scripts['qa:build']).toContain('QA_BUILD=1');
    expect(pkg.scripts['qa:build']).toContain('dist-qa');
    for (const s of ['qa:mobile', 'qa:mobile:update', 'test:layout', 'gen:icons']) expect(pkg.scripts[s], s).toBeTruthy();
  });

  it('typechecks the client with a 4 GB heap: one tsc program over ~3,260 files needs ~2.4 GB, past Node 22’s ~2 GB default', () => {
    // At Node's default heap (2,096 MB on a 16 GB machine) `tsc -p tsconfig.json` ran out of memory after S2a
    // (3,211 → 3,260 files, linear growth: no type blow-up), so CI's "Typecheck (client + server)" step would fail.
    const m = /^node --max-old-space-size=(\d+) node_modules\/typescript\/bin\/tsc -p tsconfig\.json --noEmit$/.exec(pkg.scripts.typecheck);
    expect(m, pkg.scripts.typecheck).not.toBeNull();
    expect(Number(m![1])).toBeGreaterThanOrEqual(4096);
  });
});
