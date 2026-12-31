// studioLine: one of the studio's own lines in a voice (simple-creation.md § Studio lines). 2-4 variants per key, picked
// by a seed (the turn or message id) so the same line never reads the same twice in a row across turns, yet one turn
// always reads the same. No seed = variant 0 (the studio's original wording; what COMIC_SIMPLE off reads).

import { hashString } from '../../../../../shared/comic/hash.js';
import { plainCopy, type Voice } from '../../../../../shared/comic/voice.js';
import { BALANCED_LINES } from './balanced.js';
import { DETAILED_LINES } from './detailed.js';
import { SIMPLE_LINES } from './simple.js';
import type { LineKey, LinePool, LineVars } from './types.js';
import { YOUNG_LINES } from './young.js';

export type { LineKey, LinePool, LineVars } from './types.js';

export const LINE_POOLS: Readonly<Record<Voice, LinePool>> = {
  young: YOUNG_LINES,
  simple: SIMPLE_LINES,
  balanced: BALANCED_LINES,
  detailed: DETAILED_LINES
};

/** The variants a voice reads for a key (its own, else the balanced ones). */
export const lineVariants = (key: LineKey, voice: Voice): readonly string[] => {
  const own = LINE_POOLS[voice]?.[key];
  return own && own.length ? own : (BALANCED_LINES[key] ?? []);
};

/**
 * Fill a template's {placeholders}. A missing one reads empty and takes the space before it along ("Drawing {what} now"
 * never reads "Drawing  now"); the filled-in words themselves are never touched.
 */
export const fillLine = (template: string, vars: LineVars = {}): string =>
  template
    .replace(/( ?)\{(\w+)\}/g, (_m, space: string, name: string) => {
      const v = vars[name];
      return v === undefined || v === null || v === '' ? '' : `${space}${String(v)}`;
    })
    .trim();

/** Which variant a seed picks (stable per seed and key). */
export const variantIndex = (key: LineKey, count: number, seed?: string): number => {
  if (!seed || count <= 1) return 0;
  return parseInt(hashString(`${key}:${seed}`).slice(0, 8), 16) % count;
};

/**
 * Vars that are someone's own words and are never reworded: the person's dictated text (the read-back exists so they
 * can catch a misheard word), a name (a style, a character) and a link.
 */
const VERBATIM_VARS: ReadonlySet<string> = new Set(['text', 'name', 'source']);

/** A quote that ends a sentence of its own carries the stop: “… a hat.”. reads “… a hat.” */
const tidyStops = (line: string): string => line.replace(/([.!?…])([”"])\./g, '$1$2');

/**
 * One studio line in a voice. A young creator's line passes plainCopy (KID_WORDS) with the studio's own vars filled in,
 * so a filled-in "panel" never brings a studio word with it; the verbatim vars (VERBATIM_VARS) go in afterwards,
 * untouched. Everyone else reads the line as written.
 */
export const studioLine = (key: LineKey, voice: Voice, vars: LineVars = {}, seed?: string): string => {
  const variants = lineVariants(key, voice);
  if (!variants.length) return '';
  const template = variants[variantIndex(key, variants.length, seed)];
  if (voice !== 'young') return tidyStops(fillLine(template, vars));
  const verbatim: string[] = [];
  const studio: Record<string, string | number | undefined> = {};
  for (const [name, value] of Object.entries(vars)) {
    if (VERBATIM_VARS.has(name) && value !== undefined && value !== null && value !== '') {
      studio[name] = `\u0000${verbatim.length}\u0000`;
      verbatim.push(String(value));
    } else studio[name] = value;
  }
  const line = plainCopy(fillLine(template, studio), voice).replace(/\u0000(\d+)\u0000/g, (_m, i: string) => verbatim[Number(i)] ?? '');
  return tidyStops(line);
};

/**
 * The text without one of the studio's own lines, in whichever voice and variant it was said ("Drawing page 3 now for
 * $0.07. You can keep talking." once the drawing is over). Only the studio's exact sentences match: words the Director
 * wrote itself are never touched.
 */
export const withoutStudioLine = (key: LineKey, text: string): string => {
  let out = text;
  for (const voice of Object.keys(LINE_POOLS) as Voice[]) {
    for (const template of lineVariants(key, voice)) {
      const source = plainCopy(template, voice)
        .split(/\{\w+\}/)
        .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('[^\\n]{1,160}?');
      out = out.replace(new RegExp(`[ \\t]*${source}`, 'g'), '');
    }
  }
  return out.trim();
};
