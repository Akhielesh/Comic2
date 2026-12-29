// Every page layout drawn into its own cells (slanted, round, inset, to the edge, open, offset shadow), published: the
// page a reader gets still has the names the iPhone app reads (docs/ios). Additions are fine; a renamed or missing field
// here is a page that app draws wrong. Synthetic data only.

import { describe, expect, it } from 'vitest';
import { createEmptyDoc, DEFAULT_READER, emptyRender, LAYOUT_FAMILY_IDS, type Box, type ComicDoc, type Page } from '../../../../shared/comic/doc.js';
import { applyOp } from '../../../../shared/comic/ops.js';
import { COMPOSITIONS, isCellsEntry, type CompositionEntry } from '../../../../shared/comic/composition/catalog.js';
import { suitsBook } from '../../../../shared/comic/composition/choose.js';
import { buildSnapshot, planSnapshot } from './snapshot.js';

const CELLS = COMPOSITIONS.filter(isCellsEntry);

/** A drawn page in this layout, shown in its frames, as the studio leaves it after a drawing into cells. */
function drawnIn(entry: CompositionEntry): ComicDoc {
  const doc = createEmptyDoc('doc_layouts', 'Synthetic', 1);
  doc.format = { ...doc.format, lettering: 'overlay', layoutFamily: entry.families[0], layoutVariety: 'varied', kind: entry.kinds.includes('comic') ? 'comic' : entry.kinds[0] };
  doc.reader = { ...DEFAULT_READER, turn: 'slide', turnChosen: true };
  doc.pageDesign = { id: 'editorial' };
  doc.cast = [{ id: 'ch_1', name: 'Ada', tier: 'lead', look: { summary: '' }, refs: [], sheet: emptyRender() }] as unknown as ComicDoc['cast'];
  doc.pages = [
    {
      id: 'pg_1',
      n: 1,
      summary: '',
      layout: 'Rows.',
      render: emptyRender(),
      balloons: [],
      panels: Array.from({ length: entry.panels }, (_, k) => ({
        id: `pn_${k + 1}`,
        n: k + 1,
        size: 'wide',
        shot: 'medium',
        action: 'a',
        castIds: ['ch_1'],
        lines: [{ id: `ln_${k + 1}`, kind: k ? 'caption' : 'speech', text: `Line ${k + 1}`, ...(k ? {} : { speakerId: 'ch_1' }) }]
      }))
    } as unknown as Page
  ];
  const laid = applyOp(doc, { op: 'page_composition', pageId: 'pg_1', composition: { id: entry.id, v: 1, by: 'person' } });
  const page = laid.pages[0];
  const boxes = page.panels.map((p) => p.frame?.box as Box);
  return {
    ...laid,
    pages: [
      {
        ...page,
        artMode: 'panels',
        layers: [{ id: 'ly_1', kind: 'shape', box: { x: 0.1, y: 0.1, w: 0.2, h: 0.1 }, shape: { type: 'rect', fill: '#ffffff' } }],
        render: {
          status: 'ready',
          history: [],
          asset: { path: 'u/a/p/b/img/p1.webp', w: 1024, h: 1536, source: 'generated', at: 1, safety: { assessed: 'G', at: 1, by: 'qc' } },
          qc: { score: 1, issues: [], checkedAt: 1, panelBoxes: boxes },
          cuts: { status: 'ok', by: 'guide', at: 1, cuts: page.panels.map((p, i) => ({ panelId: p.id, drawn: i + 1, box: boxes[i], conf: 1 })) }
        } as Page['render']
      }
    ]
  };
}

const publish = (doc: ComicDoc): ComicDoc => {
  const plan = planSnapshot(doc, { assetKey: 'K'.repeat(22), pageIds: ['pg_1'], includeCover: false, languages: ['en'] });
  // What a viewer's app is sent.
  return JSON.parse(JSON.stringify(buildSnapshot(doc, plan))) as ComicDoc;
};

const fraction = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= -0.01 && v <= 1.01;

describe('a published page keeps the names the iPhone app reads, in every layout drawn into cells', () => {
  it('covers slanted, round, inset, edge-to-edge and open pictures, from every family that has them', () => {
    expect(CELLS.some((c) => c.shapes?.some((s) => s?.kind === 'poly'))).toBe(true);
    expect(CELLS.some((c) => c.shapes?.some((s) => s?.kind === 'ellipse'))).toBe(true);
    expect(CELLS.some((c) => c.edges?.includes('bleed'))).toBe(true);
    expect(CELLS.some((c) => c.edges?.includes('open'))).toBe(true);
    expect(CELLS.some((c) => !!c.shadow)).toBe(true);
    const families = new Set(CELLS.flatMap((c) => c.families));
    expect(LAYOUT_FAMILY_IDS.filter((f) => families.has(f)).length).toBeGreaterThanOrEqual(5);
  });

  for (const entry of CELLS) {
    it(`${entry.families[0]}: ${entry.id}`, () => {
      const doc = drawnIn(entry);
      if (!suitsBook(doc, entry)) return;
      const live = doc.pages[0];
      expect(live.composition?.id).toBe(entry.id);
      const snap = publish(doc);
      expect(snap.format).toMatchObject({ lettering: 'overlay', readingDirection: doc.format.readingDirection });
      expect(snap.reader).toMatchObject({ turn: 'slide', turnChosen: true });
      const [page] = snap.pages;
      expect(snap.pageDesign?.id).toBe('editorial');
      expect(page).toMatchObject({ id: 'pg_1', n: 1, artMode: 'panels' });
      expect(page.render.asset?.path).toMatch(/^pub\//);
      expect(page.render.withheld).toBeUndefined();
      expect(page.layers).toHaveLength(1);
      expect(page.render.qc?.panelBoxes).toHaveLength(entry.panels);
      expect(page.panels).toHaveLength(entry.panels);
      page.panels.forEach((panel, i) => {
        // A slanted, round, inset or bleeding picture still says where it is with one upright box: its shape is elsewhere.
        const box = panel.frame?.box as Box;
        expect(Object.keys(box).sort()).toEqual(['h', 'w', 'x', 'y']);
        expect([box.x, box.y, box.w, box.h].every(fraction), JSON.stringify(box)).toBe(true);
        expect(box).toEqual(live.panels[i].frame!.box);
        const measured = page.render.qc!.panelBoxes![i];
        expect([measured.x, measured.y, measured.w, measured.h].every(fraction)).toBe(true);
        expect(panel.lines[0]).toMatchObject({ id: `ln_${i + 1}`, kind: i ? 'caption' : 'speech', text: `Line ${i + 1}`, ...(i ? {} : { speakerId: 'ch_1' }) });
      });
      // The shape, when there is one, is keyed by the same panel ids, beside the boxes and never in place of them.
      for (const id of Object.keys(page.composition?.shapes ?? {})) expect(page.panels.map((p) => p.id)).toContain(id);
    });
  }
});
