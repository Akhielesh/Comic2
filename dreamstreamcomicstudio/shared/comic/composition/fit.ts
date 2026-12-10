// How a page's own words fit a composition (LAY-1): the editor's template fit (density.ts need ÷ area per panel) over
// the composition's frames, and the plain fit word the Layout sheet shows. Read-only reuse of density.ts.

import type { ComicDoc, CompositionParams, Page } from '../doc.js';
import { fitState, hardFitLimit, needMeter, panelFit, type FitState, type NeedMeter } from '../density.js';
import { PANEL_LIMITS } from '../panelRules.js';
import type { CompositionEntry } from './catalog.js';
import { aspectValue } from './family.js';
import { compositionBoxes } from './solve.js';

export interface CompositionFit {
  worst: FitState;
  worstFit: number;
  /** Panels below their smallest area (a silent panel may be smaller). */
  small: number;
}

const RANK: Record<FitState, number> = { roomy: 0, fits: 1, tight: 2, overfull: 3 };
export const fitRank = (s: FitState): number => RANK[s];

/** The page's lines in each frame of a composition; null when the panel counts differ. */
export function compositionFit(doc: ComicDoc, page: Page, entry: CompositionEntry, params: CompositionParams | undefined, meter: NeedMeter = needMeter(doc)): CompositionFit | null {
  if (entry.panels !== page.panels.length) return null;
  const boxes = compositionBoxes(entry, { rtl: doc.format?.readingDirection === 'rtl', kind: doc.format?.kind, aspect: aspectValue(doc.format?.pageAspect), params });
  const hard = hardFitLimit(doc);
  let worst: FitState = 'roomy';
  let worstFit = 0;
  let small = 0;
  page.panels.forEach((p, i) => {
    const box = boxes[i];
    const area = box ? box.w * box.h : 0;
    const fit = panelFit(meter.panel(p.lines, box), area);
    const state = fitState(fit, hard);
    if (RANK[state] > RANK[worst]) worst = state;
    if (fit > worstFit) worstFit = fit;
    const silent = !p.lines.some((l) => l.text && l.text.trim());
    if (area < (silent ? PANEL_LIMITS.minInsertArea : PANEL_LIMITS.minArea)) small += 1;
  });
  return { worst, worstFit, small };
}

/** The fit word the sheet shows: Fits (roomy or fits), Tight, or Too full. */
export const fitWord = (s: FitState): 'Fits' | 'Tight' | 'Too full' => (s === 'overfull' ? 'Too full' : s === 'tight' ? 'Tight' : 'Fits');
