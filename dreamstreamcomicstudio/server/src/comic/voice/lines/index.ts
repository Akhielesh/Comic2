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
 * One studio line in a voice. A young creator's line also passes plainCopy (KID_WORDS) so a filled-in var never brings
 * a studio word in with it; everyone else reads it as written.
 */
export const studioLine = (key: LineKey, voice: Voice, vars: LineVars = {}, seed?: string): string => {
  const variants = lineVariants(key, voice);
  if (!variants.length) return '';
  const line = fillLine(variants[variantIndex(key, variants.length, seed)], vars);
  return plainCopy(line, voice);
};
