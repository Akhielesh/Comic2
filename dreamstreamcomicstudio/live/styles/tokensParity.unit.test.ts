// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { type Rgba, indexCss, parseRules, resolveColor, tokensOf, topLevelSplit } from '../../tests/config/cssTokens';
import { DARK, LIGHT, THEMES, type ThemeName, color } from './streamTokens';

/**
 * Stream Studio is the same product as the main site, Chat Studio and Comic Studio, but it can't import their index.css
 * (Tailwind's reset would undo its plain CSS), so tokens.css restates the design's values under its own names. This keeps
 * the two from drifting: every colour below must resolve to exactly the colour of the `--ds-*` token it mirrors in
 * index.css's Atlas block (`[data-ds-skin="atlas"]` and its `.dark` twin), and the motion values must be the same words.
 *
 * When a design value changes in index.css, this fails until tokens.css follows (or the map says why it shouldn't).
 */

/** Stream Studio's token, and the --ds-* token it mirrors in both themes. */
const COLORS: [stream: string, ds: string][] = [
  ['--bg', '--ds-canvas'],
  ['--panel', '--ds-surface'],
  ['--panel-2', '--ds-surface-soft'],
  ['--panel-3', '--ds-accent-soft'],
  ['--hover', '--ds-hover'],
  ['--sidebar', '--ds-sidebar'],
  ['--raised', '--ds-surface-strong'], // menus and sheets: a step above the cards in the dark
  ['--line', '--ds-hairline'],
  ['--line-soft', '--ds-hairline-soft'],
  ['--text', '--ds-ink'],
  ['--muted', '--ds-muted'],
  ['--accent', '--ds-accent'],
  ['--accent-2', '--ds-accent-hover'],
  ['--accent-ink', '--ds-accent-text'],
  ['--accent-wash', '--ds-accent-soft'],
  ['--on-accent', '--ds-on-accent'],
  ['--nav-active', '--ds-active'],
  ['--row-hover', '--ds-overlay-hover'],
  ['--control-border', '--ds-control-border'],
  ['--overlay-edge', '--ds-overlay-edge'],
  ['--segment-pill', '--ds-segment-pill'],
  ['--scrim', '--ds-scrim'],
  // Status: the hue, and the readable ink Stream Studio uses as text.
  ['--green-mark', '--ds-success'],
  ['--amber-mark', '--ds-warning'],
  ['--blue-mark', '--ds-info'],
  ['--live-mark', '--ds-danger-mark'],
  ['--green', '--ds-success-text'],
  ['--amber', '--ds-warning-text'],
  ['--blue', '--ds-info-text'],
  ['--live', '--ds-danger-text'],
  // The grey chart steps.
  ...([1, 2, 3, 4, 5] as const).map((i): [string, string] => [`--chart-${i}`, `--ds-chart-${i}`]),
];

const MOTION: [stream: string, ds: string][] = [
  ['--motion-fast', '--ds-motion-fast'],
  ['--motion-panel', '--ds-motion-panel'],
  ['--motion-theme', '--ds-motion-theme'],
  ['--motion-enter-quick', '--ds-motion-enter'],
  ['--motion-enter', '--ds-motion-enter-slow'],
  ['--motion-stagger', '--ds-motion-stagger'],
  ['--ease', '--ds-ease'],
  ['--ease-enter', '--ds-ease-enter'],
  ['--ease-spring', '--ds-ease-spring'],
];

const selectors = (s: string) => topLevelSplit(s).map((x) => x.replace(/\s+/g, ' ').trim());
const tokenRules = parseRules(indexCss).filter((r) => r.parents.length === 0 && /--ds-canvas\s*:/.test(r.body));
const DS_LIGHT = tokensOf(tokenRules, (s) => selectors(s).some((x) => /^(?:html|:root)?\[data-ds-skin="atlas"\]$/.test(x)));
const DS_DARK = tokensOf(tokenRules, (s) => selectors(s).some((x) => /^(?:html|:root)?(?:\.dark\[data-ds-skin="atlas"\]|\[data-ds-skin="atlas"\]\.dark)$/.test(x)));

const dsColor = (name: string, theme: ThemeName): Rgba =>
  resolveColor(`var(${name})`, (n) => {
    const v = (theme === 'dark' ? DS_DARK.get(n) : undefined) ?? DS_LIGHT.get(n);
    if (v === undefined) throw new Error(`${n} is not in index.css's Atlas block (${theme})`);
    return v;
  });

const close = (a: Rgba, b: Rgba) => Math.abs(a.r - b.r) < 0.6 && Math.abs(a.g - b.g) < 0.6 && Math.abs(a.b - b.b) < 0.6 && Math.abs(a.a - b.a) < 0.005;
const show = ({ r, g, b, a }: Rgba) => `rgba(${r.toFixed(1)}, ${g.toFixed(1)}, ${b.toFixed(1)}, ${a.toFixed(3)})`;

describe('Stream Studio wears the values every other studio does', () => {
  it('reads both themes on both sides', () => {
    expect(DS_LIGHT.get('--ds-canvas')).not.toEqual(DS_DARK.get('--ds-canvas'));
    expect(LIGHT.get('--bg')).not.toEqual(DARK.get('--bg'));
  });

  for (const theme of THEMES) {
    it(`every colour matches (${theme})`, () => {
      const drift = COLORS.flatMap(([stream, ds]) => {
        const [a, b] = [color(stream, theme), dsColor(ds, theme)];
        return close(a, b) ? [] : [`${stream} ${show(a)} is not ${ds} ${show(b)}`];
      });
      expect(drift).toEqual([]);
    });
  }

  it('moves at the same pace', () => {
    const words = (v: string | undefined) => v?.replace(/\s+/g, '');
    for (const [stream, ds] of MOTION) expect(words(LIGHT.get(stream)), stream).toBe(words(DS_LIGHT.get(ds)));
  });

  it('fills LIVE and REC with the one red in both themes (the dark theme’s deeper fill would read as switched off beside the picture)', () => {
    for (const theme of THEMES) expect(close(color('--live-fill', theme), dsColor('--ds-danger', 'light'))).toBe(true);
  });
});
