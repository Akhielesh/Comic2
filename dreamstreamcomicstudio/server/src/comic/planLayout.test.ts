// @vitest-environment node
// The writer's fit pass and a cells plan (LAY-2; docs/features/page-compositions.md § Drawn to the layout): when the
// free fit pass re-lays a page out so its words fit, the page loses its composition name, and a cells plan's planned
// frames go with it, so the editor never shows the old cells as the plan of a page that draws to its new row sentence.
// Synthetic docs only.

import { describe, expect, it } from 'vitest';
import { createEmptyDoc, emptyRender, type ComicDoc, type Page } from '../../../shared/comic/doc.js';
import { applyOp } from '../../../shared/comic/ops.js';
import { framesShown } from '../../../shared/comic/editor/scene.js';
import { withoutStaleComposition } from './planLayout.js';

const ROWS = 'Row 1: one wide panel across the full width (panel 1). Row 2: one wide panel across the full width (panel 2).';
const REFIT = 'Row 1: two panels side by side (panels 1 and 2).';

/** One undrawn two-panel page lettered over the art, laid out as `id`. */
const pageAs = (id: string): ComicDoc => {
  const doc = createEmptyDoc('doc_plan_layout', 'Synthetic', 1);
  doc.format = { ...doc.format, lettering: 'overlay', layoutFamily: 'cinematic', layoutVariety: 'bold' };
  doc.pages = [
    {
      id: 'pg_1',
      n: 1,
      summary: '',
      layout: ROWS,
      render: emptyRender(),
      balloons: [],
      panels: [1, 2].map((k) => ({ id: `pn_${k}`, n: k, size: 'wide', shot: 'medium', action: 'a', castIds: [], lines: [] }))
    } as unknown as Page
  ];
  return applyOp(doc, { op: 'page_composition', pageId: 'pg_1', composition: { id, v: 1, by: 'director' } });
};

describe('withoutStaleComposition', () => {
  it('a cells plan the fit pass re-laid out loses its name and its planned frames', () => {
    const doc = pageAs('slant-pair');
    const planned = doc.pages[0];
    expect(planned.panels.every((p) => !!p.frame?.box)).toBe(true);
    expect(framesShown(doc, planned).mode).toBe('planned');

    // The fit pass writes another row sentence (its sizes harmonized; each panel keeps what it had).
    const refit: Page = { ...planned, layout: REFIT };
    const out = withoutStaleComposition(doc, refit);
    expect(out.composition).toBeUndefined();
    expect(out.panels.some((p) => !!p.frame)).toBe(false);
    expect(out.layout).toBe(REFIT);
    expect(framesShown(doc, out).mode).toBe('drawn');
  });

  it('keeps a cells plan whose sentence still holds, and a row-safe page only loses its stale name', () => {
    const doc = pageAs('slant-pair');
    expect(withoutStaleComposition(doc, doc.pages[0])).toBe(doc.pages[0]);

    const row = pageAs('two-tiers');
    const refit = withoutStaleComposition(row, { ...row.pages[0], layout: REFIT });
    expect(refit.composition).toBeUndefined();
    expect(refit.panels).toBe(row.pages[0].panels);
  });

  it('a page shown in its frames keeps them', () => {
    const doc = pageAs('slant-pair');
    const shown: Page = { ...doc.pages[0], layout: REFIT, artMode: 'panels' };
    const out = withoutStaleComposition(doc, shown);
    expect(out.composition).toBeUndefined();
    expect(out.panels).toBe(shown.panels);
  });

  it('a page laid out by hand keeps its layout while every panel has its frame (LAY-3)', () => {
    const doc = pageAs('slant-pair');
    const hand: Page = { ...doc.pages[0], composition: { id: 'custom', v: 1, by: 'person' } };
    expect(withoutStaleComposition(doc, { ...hand, layout: REFIT })).toEqual({ ...hand, layout: REFIT });
    const lost: Page = { ...hand, layout: REFIT, panels: hand.panels.map((p, i) => (i === 0 ? { ...p, frame: undefined } : p)) };
    expect(withoutStaleComposition(doc, lost).composition).toBeUndefined();
  });
});
