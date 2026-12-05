// dr-storyboard: blueprintPage is the page as it will be drawn, so the Storyboard reader's wireframe, its lettering, the
// Read to me camera and Guided View all read the same boxes the image prompt draws.
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, type Box, type ComicDoc, type Page, type PanelSize } from './doc';
import { blueprintPage, drawnLayoutBoxes, effectiveLayout, panelBoxesFor } from './pageGeometry';

const page = (layout: string, sizes: PanelSize[], extra: Partial<Page> = {}): Page => ({
  id: 'pg_bp',
  n: 3,
  summary: 'The map',
  layout,
  panels: sizes.map((size, i) => ({ id: `bp${i}`, n: i + 1, size, shot: 'medium', action: `Beat ${i + 1}`, castIds: [], lines: [] })),
  render: { status: 'none', history: [] },
  balloons: [],
  ...extra
});
const formatOf = (readingDirection: 'ltr' | 'rtl'): Pick<ComicDoc, 'format'> => ({ format: { ...createEmptyDoc('bp').format, kind: 'comic', readingDirection } });

describe('blueprintPage', () => {
  it('reads as the layout the prompt draws, in both reading directions', () => {
    for (const dir of ['ltr', 'rtl'] as const) {
      const doc = formatOf(dir);
      // The stored text contradicts the sizes: the blueprint is the synthesized layout, as drawnLayoutBoxes measures it.
      const p = page('Row 1: two equal panels. Row 2: one large panel.', ['wide', 'medium', 'medium']);
      const bp = blueprintPage(doc, p);
      expect(bp.layout).toBe(effectiveLayout(p, doc.format));
      expect(panelBoxesFor(doc, bp)).toEqual(drawnLayoutBoxes(doc, p));
    }
  });

  it('carries no art, no measured boxes, no stored balloons and no frames in use; the source page is untouched', () => {
    const doc = formatOf('ltr');
    const measured: Box[] = [
      { x: 0, y: 0, w: 0.5, h: 0.5 },
      { x: 0.5, y: 0, w: 0.5, h: 0.5 }
    ];
    const p = page('Row 1: two equal panels.', ['medium', 'medium'], {
      artMode: 'panels',
      render: { status: 'failed', history: [], asset: { path: 'u/c/p.png', source: 'generated', at: 1 }, qc: { score: 1, issues: [], checkedAt: 1, panelBoxes: measured } },
      balloons: [{ lineId: 'l1', x: 0.1, y: 0.1, w: 0.3 }]
    });
    p.panels = p.panels.map((panel) => ({ ...panel, frame: { box: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 } } }));
    const before = JSON.stringify(p);
    const bp = blueprintPage(doc, p);
    expect(bp.render).toEqual({ status: 'failed', history: [] });
    expect(bp.balloons).toEqual([]);
    expect(bp.artMode).toBeUndefined();
    expect(panelBoxesFor(doc, bp)).toEqual(drawnLayoutBoxes(doc, p));
    expect(panelBoxesFor(doc, bp)).not.toEqual(measured);
    expect(bp.panels.map((x) => x.action)).toEqual(['Beat 1', 'Beat 2']);
    expect(JSON.stringify(p)).toBe(before);
  });
});
