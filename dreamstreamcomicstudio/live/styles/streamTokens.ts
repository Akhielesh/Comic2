/**
 * Shared by the stylesheet tests beside this file. Stream Studio's CSS is plain files no component test loads, so these
 * read them as data: what <html> sees in light and in dark, and every rule of every sheet. The colour maths (hex, rgb,
 * oklch, color-mix, var(), compositing, the WCAG ratio) is the main app's tests/config/cssTokens.ts, so the two apps'
 * tests can't disagree on arithmetic. Not a test file (no `.test.` in the name): vitest doesn't collect it.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Rgba, type Rule, over, parseRules, ratio, resolveColor, tokensOf } from '../../tests/config/cssTokens';

export type ThemeName = 'light' | 'dark';
export const THEMES: ThemeName[] = ['light', 'dark'];

const STYLES_DIR = path.dirname(fileURLToPath(import.meta.url));
export const LIVE_DIR = path.resolve(STYLES_DIR, '..');
export const read = (rel: string) => readFileSync(path.join(LIVE_DIR, rel), 'utf8');

/** Every stylesheet Stream Studio has, by its path under live/. */
export const SHEETS: string[] = [
  ...readdirSync(STYLES_DIR).filter((f) => f.endsWith('.css')).map((f) => `styles/${f}`),
  'components/studioList.css',
  'views/account/account.css',
];
export const RULES: { file: string; rules: Rule[] }[] = SHEETS.map((file) => ({ file, rules: parseRules(read(file)) }));

const top = (file: string) => RULES.find((x) => x.file === file)!.rules.filter((r) => r.parents.length === 0);
const block = (selector: string) => new Map([...tokensOf(top('styles/tokens.css'), (s) => s.trim() === selector), ...tokensOf(top('styles/monitor.css'), (s) => s.trim() === selector)]);
export const LIGHT = block(':root');
export const DARK = block('.dark');

/** A token (or any colour expression over tokens) in a theme: dark is `.dark` over `:root`, both on <html>. */
export function color(value: string, theme: ThemeName): Rgba {
  const layers = theme === 'dark' ? [DARK, LIGHT] : [LIGHT];
  return resolveColor(value.startsWith('--') ? `var(${value})` : value, (name) => {
    for (const m of layers) {
      const v = m.get(name);
      if (v !== undefined) return v;
    }
    throw new Error(`${name} is not a Stream Studio token (${theme})`);
  });
}

/** Paint a possibly translucent colour over an opaque one. */
export const onto = (fg: Rgba, under: Rgba): Rgba => (fg.a >= 1 ? fg : over(fg, under));
export const contrast = (fg: Rgba, bg: Rgba): number => ratio(onto(fg, bg), bg);

/** One declaration's value in a rule body (the last one wins, as in CSS). */
export function declaration(body: string, prop: string): string | null {
  let found: string | null = null;
  for (const decl of body.split(';')) {
    const m = new RegExp(`^\\s*${prop}\\s*:\\s*([\\s\\S]+?)\\s*(!important)?\\s*$`).exec(decl);
    if (m) found = m[1].trim();
  }
  return found;
}
