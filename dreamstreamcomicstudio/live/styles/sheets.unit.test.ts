// @vitest-environment node
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { HEADER_INNER } from '../../components/ds/AppHeader';
import { LIVE_DIR, RULES, SHEETS, declaration, read } from './streamTokens';

/**
 * Which stylesheet arrives when. live/main.tsx imports what the first screens need; the baby monitor, the Calls page,
 * Settings, the Usage card and the studio menu's list import their own, so a first load carries none of them, and a
 * screen's styles are in before it is drawn (the build waits for a lazy file's CSS). That only holds while every class
 * is styled by a sheet its screen brings: this walks the real imports and checks it.
 */

const rel = (abs: string) => path.relative(LIVE_DIR, abs);
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const abs = path.join(dir, f);
    return statSync(abs).isDirectory() ? walk(abs) : /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) ? [rel(abs)] : [];
  });
const FILES = walk(LIVE_DIR);
const SOURCE = new Map(FILES.map((f) => [f, readFileSync(path.join(LIVE_DIR, f), 'utf8')]));

/** A relative import as a path under live/, or null (another folder, a package). */
function target(from: string, spec: string): string | null {
  if (!spec.startsWith('.')) return null;
  // `?inline` brings the sheet's text inside the file itself (the studio menu's list).
  const abs = path.resolve(LIVE_DIR, path.dirname(from), spec.replace(/\?inline$/, ''));
  for (const f of [abs, `${abs}.tsx`, `${abs}.ts`, path.join(abs, 'index.ts'), path.join(abs, 'index.tsx')]) {
    if (existsSync(f) && statSync(f).isFile() && !rel(f).startsWith('..')) return rel(f);
  }
  return null;
}
const imports = (file: string, re: RegExp) => [...(SOURCE.get(file) ?? '').matchAll(re)].map((m) => target(file, m[1])).filter((x): x is string => !!x);
/** Files fetched with this one (type-only imports are none). */
const staticOf = (file: string) => imports(file, /^\s*(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?'([^']+)'/gm);
/** Files fetched later. */
const lazyOf = (file: string) => imports(file, /\bimport\(\s*'([^']+)'\s*\)/g);

const reach = (roots: string[]): Set<string> => {
  const seen = new Set<string>();
  const queue = [...roots];
  for (let f = queue.pop(); f; f = queue.pop()) {
    if (seen.has(f)) continue;
    seen.add(f);
    queue.push(...staticOf(f));
  }
  return seen;
};

const FIRST = reach(['main.tsx']);
/** Everything fetched later, by the import that fetches it. */
const LATER = new Map<string, Set<string>>();
for (let queue = [...FIRST]; queue.length; ) {
  const f = queue.pop()!;
  for (const root of lazyOf(f)) {
    if (LATER.has(root) || FIRST.has(root)) continue;
    LATER.set(root, reach([root]));
    queue.push(...LATER.get(root)!);
  }
}

/** The classes each sheet styles. */
const CLASSES = new Map(RULES.map(({ file, rules }) => [file, new Set(rules.flatMap((r) => [...r.selector.matchAll(/\.(-?[a-zA-Z_][\w-]*)/g)].map((m) => m[1])))]));
/** The words in a component's strings: a superset of the classes it draws. A tour's target names a `data-tour`, not a class. */
const WORDS = new Map(
  FILES.filter((f) => f.endsWith('.tsx')).map((f) => [
    f,
    new Set([...SOURCE.get(f)!.replace(/^\s*(?:\/\/|\*).*$|\btarget: '[^']*'/gm, '').matchAll(/(["'`])((?:\\.|(?!\1)[\s\S])*?)\1/g)].flatMap((m) => m[2].split(/[^\w-]+/))),
  ]),
);
/** Fetched there for a function, never drawn there: the menu's list uses the studios card's way of opening a studio. */
const NOT_DRAWN = [['components/StudioList.tsx', 'components/StudiosCard.tsx']];

const LATER_SHEETS = ['styles/monitor.css', 'styles/callsPage.css', 'styles/settings.css', 'styles/usage.css', 'components/studioList.css'];

describe('Stream Studio’s stylesheets arrive with the screens that need them', () => {
  it('the first load brings every sheet but the ones a later screen brings', () => {
    expect(SHEETS.filter((s) => !FIRST.has(s)).sort()).toEqual([...LATER_SHEETS].sort());
    expect(LATER.size).toBeGreaterThan(6);
  });

  it('a class only a later sheet styles is only drawn by files that come with that sheet', () => {
    const missing: string[] = [];
    for (const sheet of LATER_SHEETS) {
      const elsewhere = new Set(SHEETS.filter((s) => s !== sheet).flatMap((s) => [...CLASSES.get(s)!]));
      // Compound names only (mv-stage, usage-row): a one-word class (live, on, done) is also an ordinary word in a string.
      const own = [...CLASSES.get(sheet)!].filter((c) => c.includes('-') && !elsewhere.has(c));
      expect(own.length, sheet).toBeGreaterThan(0);
      for (const [root, files] of [['main.tsx', FIRST] as const, ...LATER]) {
        if (files.has(sheet)) continue;
        for (const f of files) {
          if (NOT_DRAWN.some(([by, drawn]) => by === root && drawn === f)) continue;
          const used = own.filter((c) => WORDS.get(f)?.has(c));
          if (used.length) missing.push(`${f} (fetched with ${root}) draws ${used.join(', ')} without ${sheet}`);
        }
      }
    }
    expect([...new Set(missing)]).toEqual([]);
  });
});

describe('one design', () => {
  // The other studios' headers have a 12 px gutter, 8 px on a phone (HEADER_INNER), and the mark's button is pulled 4 px into
  // it (BrandLockup), so the menu stays under the same spot from one studio to the next.
  it('the mark and the studio menu stand where they do in every other studio', () => {
    const px = (sheet: string, selector: string, prop: string, media: string | null = null) => {
      const rule = RULES.find((r) => r.file === sheet)!.rules.find((r) => r.selector === selector && (r.parents[0] ?? null) === media && declaration(r.body, prop) !== null);
      return parseFloat(declaration(rule?.body ?? '', prop)!.split(/\s+(?![^(]*\))/).at(-1)!);
    };
    const PHONE = '@media (max-width: 640px)';
    expect(px('styles/app.css', '.rail', 'padding') + px('styles/app.css', '.rail-top', 'margin-left')).toBe(8);
    expect(px('views/account/account.css', '.gate-top', 'padding')).toBe(8);
    expect(px('views/account/account.css', '.gate-top', 'padding-left', PHONE)).toBe(4);
    expect(px('styles/features.css', '.mtop', 'padding', PHONE)).toBe(4);
    expect(px('styles/app.css', '.rail-logo', 'padding')).toBe(4);
    expect(HEADER_INNER.split(' ')).toEqual(['w-full', 'px-2', 'sm:px-3']);
    expect(read('../components/layout/BrandLockup.tsx')).toMatch(/'-ml-1 [^']*\bpx-1\b/);
    // The comics header's 44 px buttons leave the mark out: in a wider box it would sit 4 px off this corner.
    expect(read('../components/comicshost/comicsShell.css')).toContain(".comics-header button:not([data-slot='brand-lockup']) {");
  });

  // From two columns up to where the left one holds the title and the tabs in one line: 422 px, "Live 1" badge included, beside the
  // open rail (256), the page's padding (80), the gap (18) and the side column (340). In between the tabs ran into the next card.
  it('the streams card gives its tabs a row of their own while two columns are too narrow for one', () => {
    const inMedia = (selector: string, prop: string) => RULES.find((r) => r.file === 'styles/screens.css')!.rules.find((r) => r.selector === selector && r.parents[0] && declaration(r.body, prop) !== null)!.parents[0];
    const [, oneColumnTo] = /max-width: (\d+)px/.exec(inMedia('.dash-cols', 'grid-template-columns'))!;
    const [, from, to] = /\(min-width: (\d+)px\) and \(max-width: (\d+)px\)/.exec(inMedia('.dash-main .card-head .tabs', 'overflow-x'))!;
    expect(+from).toBe(+oneColumnTo + 1);
    expect(+to).toBeGreaterThanOrEqual(422 + 256 + 80 + 18 + 340);
  });

  it('nothing of the cream studio is left: no serif title, no cream, clay or warm grey', () => {
    const css = SHEETS.map((s) => `${s}\n${read(s).replace(/\/\*[\s\S]*?\*\//g, '')}`).join('\n');
    expect(css).not.toMatch(/Newsreader|Georgia|\bserif\b(?<!sans-serif)/);
    expect(css).not.toMatch(/#f4f2ea|#211e1a|#c2603f|#fdfbf7|#29261f/i);
    for (const f of FILES) if (f.endsWith('.tsx')) expect(SOURCE.get(f), f).not.toMatch(/className="[^"]*\bserif\b/);
    // The installed app: its launch screen and its bar are the light page's white.
    for (const f of ['live', 'stream']) {
      const m = JSON.parse(read(`../public/${f}.webmanifest`)) as { background_color: string; theme_color: string };
      expect([m.background_color, m.theme_color], f).toEqual(['#ffffff', '#ffffff']);
    }
  });

  it('light and dark come from the class every studio shares, never from the device or an attribute of its own', () => {
    for (const s of SHEETS) {
      const css = read(s).replace(/\/\*[\s\S]*?\*\//g, '');
      expect(css, s).not.toMatch(/\[data-theme|prefers-color-scheme|data-ds-skin/);
    }
  });
});
