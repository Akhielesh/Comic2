import { describe, expect, it } from 'vitest';
import { createEmptyDoc, type Page } from './doc';
import { panelEditBounds, panelShownBox } from './panelEdit';

const top = { x: 0.02, y: 0.02, w: 0.96, h: 0.46 };
const bottom = { x: 0.02, y: 0.52, w: 0.96, h: 0.46 };
const page = (): Page => ({
  id: 'page', n: 1, summary: '', layout: '', balloons: [],
  panels: [1, 2].map((n) => ({ id: `panel-${n}`, n, size: 'wide', shot: 'wide', action: '', castIds: [], lines: [] })),
  render: {
    ...createEmptyDoc('doc', 'Test').cover.render,
    qc: { score: 0.9, issues: [], checkedAt: 1, panelBoxes: [top, bottom], boxesFrom: 'vision',
      beats: [1, 2], crosses: [], panelShapes: ['rect', 'rect'] }
  }
});

describe('panelEditBounds', () => {
  it('uses measured image bounds and follows an unambiguous script-to-drawn mapping', () => {
    const p = page();
    expect(panelEditBounds(p, 2)).toEqual({ ok: true, box: bottom });
    p.render.qc!.beats = [2, 1];
    expect(panelEditBounds(p, 2)).toEqual({ ok: true, box: top });
  });

  it('accepts a user-confirmed rectangle without inventing metadata on an old check', () => {
    const p = page();
    delete p.render.qc;
    p.render.cuts = { status: 'ok', by: 'user', at: 1, cuts: [
      { panelId: 'panel-2', drawn: 1, box: top, conf: 1 },
      { panelId: 'panel-1', drawn: 2, box: bottom, conf: 1 }
    ] };
    expect(panelEditBounds(p, 2)).toEqual({ ok: true, box: top });
  });

  it.each(['estimate', 'vision', 'detect'] as const)('does not treat %s cuts alone as proof of a rectangle', (by) => {
    const p = page();
    delete p.render.qc;
    p.render.cuts = { status: 'ok', by, at: 1, cuts: [{ panelId: 'panel-2', drawn: 1, box: top, conf: 1 }] };
    expect(panelEditBounds(p, 2).ok).toBe(false);
  });

  it.each([
    ['legacy shape', (p: Page) => { delete p.render.qc!.panelShapes; }],
    ['nonrectangular shape', (p: Page) => { p.render.qc!.panelShapes![1] = 'other'; }],
    ['estimated bounds', (p: Page) => { p.render.qc!.boxesFrom = 'estimate'; }],
    ['unknown crossings', (p: Page) => { delete p.render.qc!.crosses; }],
    ['crossing art', (p: Page) => { p.render.qc!.crosses = [1]; }],
    ['duplicate beat', (p: Page) => { p.render.qc!.beats = [2, 2]; }],
    ['unmapped beat', (p: Page) => { p.render.qc!.beats = [0, 2]; }],
    ['overlap', (p: Page) => { p.render.qc!.panelBoxes = [top, top]; }],
    ['invalid bounds', (p: Page) => { p.render.qc!.panelBoxes![1] = { ...bottom, w: NaN }; }],
    ['panels composition', (p: Page) => { p.artMode = 'panels'; }],
    ['separate picture', (p: Page) => { p.panels[1].frame = { box: bottom, src: { path: 'another.webp' } }; }],
    ['locked panel', (p: Page) => { p.panels[1].frame = { box: bottom, locked: true }; }],
    ['uncertain cuts', (p: Page) => { p.render.cuts = { status: 'unsure', by: 'user', at: 1, cuts: [] }; }]
  ])('refuses %s without an approximate or page-wide fallback', (_label, mutate) => {
    const p = page();
    mutate(p);
    const result = panelEditBounds(p, 2);
    expect(result.ok).toBe(false);
    expect(result).toHaveProperty('reason');
  });

  it('does not mutate the measured boxes or accept duplicate panel numbers', () => {
    const p = page();
    const result = panelEditBounds(p, 2);
    if (result.ok) result.box.x = 0.8;
    expect(p.render.qc!.panelBoxes![1]).toEqual(bottom);
    p.panels[0].n = 2;
    expect(panelEditBounds(p, 2).ok).toBe(false);
  });
});

// A page shown in its frames (artMode 'panels'): drawn to its layout (LAY-2, cut by the guide) or made editable. Each
// frame shows the panel's cut of the drawing, so a fix inside that cut is what the frame shows.
describe('panelEditBounds on a page shown in its frames', () => {
  const cellTop = { x: 0.05, y: 0.05, w: 0.9, h: 0.42 };
  const cellBottom = { x: 0.05, y: 0.53, w: 0.9, h: 0.42 };
  /** Drawn to its layout: the guide's cuts (ok) and every panel in its planned cell, with no vision check. */
  const cellsPage = (): Page => {
    const p = page();
    delete p.render.qc;
    p.artMode = 'panels';
    p.panels = p.panels.map((panel, i) => ({ ...panel, frame: { box: i ? cellBottom : cellTop } }));
    p.render.cuts = { status: 'ok', by: 'guide', at: 1, cuts: [
      { panelId: 'panel-1', drawn: 1, box: top, conf: 0.93 },
      { panelId: 'panel-2', drawn: 2, box: bottom, conf: 0.91 }
    ] };
    return p;
  };

  it("a page drawn to its layout: each rectangular cell is fixable inside its cut of the drawing, shown on its frame", () => {
    const p = cellsPage();
    expect(panelEditBounds(p, 1)).toEqual({ ok: true, box: top });
    expect(panelEditBounds(p, 2)).toEqual({ ok: true, box: bottom });
    // The target and the dashed boundary sit on the frame the card shows; the fix still changes the cut.
    expect(panelShownBox(p, 2, bottom)).toEqual(cellBottom);
    // Loose (a panel cropped tight) is still the guide's measured cut.
    p.render.cuts!.note = 'loose';
    expect(panelEditBounds(p, 2).ok).toBe(true);
    // A page shown as one picture keeps the drawing's box.
    const flat = page();
    expect(panelShownBox(flat, 2, bottom)).toEqual(bottom);
  });

  it('the person’s own confirmed cuts work the same on a page made editable', () => {
    const p = cellsPage();
    p.render.cuts = { ...p.render.cuts!, by: 'user' };
    expect(panelEditBounds(p, 1)).toEqual({ ok: true, box: top });
  });

  it.each([
    ['a shaped cell', (p: Page) => { p.composition = { id: 'x', v: 1, by: 'director', shapes: { 'panel-2': { kind: 'ellipse' } } }; }],
    ['a page that did not follow its layout', (p: Page) => { p.render.cuts = { ...p.render.cuts!, status: 'mismatch', note: 'off' }; }],
    ['a repositioned picture', (p: Page) => { p.panels[1].frame = { ...p.panels[1].frame!, fit: { s: 1.2, x: 0.1, y: 0 } }; }],
    ['its own picture', (p: Page) => { p.panels[1].frame = { ...p.panels[1].frame!, src: { path: 'another.webp' } }; }]
  ])('refuses %s', (_label, mutate) => {
    const p = cellsPage();
    mutate(p);
    const result = panelEditBounds(p, 2);
    expect(result.ok).toBe(false);
    expect(result).toHaveProperty('reason');
  });

  it.each(['estimate', 'vision', 'detect'] as const)('refuses a page made editable from %s cuts, even with a vision check of the drawing', (by) => {
    const p = cellsPage();
    p.render.cuts = { ...p.render.cuts!, by };
    expect(panelEditBounds(p, 2)).toMatchObject({ ok: false, reason: expect.stringMatching(/^This panel's edges on the drawing aren't confirmed yet\./) });
    p.render.qc = page().render.qc;
    expect(panelEditBounds(p, 2).ok).toBe(false);
  });

  it('a shaped cell is refused on a page shown as one picture too when the guide cut it', () => {
    const p = cellsPage();
    p.artMode = undefined;
    p.composition = { id: 'x', v: 1, by: 'director', shapes: { 'panel-2': { kind: 'poly', pts: [0, 0, 1, 0, 0.8, 1, 0, 1] } } };
    expect(panelEditBounds(p, 1).ok).toBe(true);
    expect(panelEditBounds(p, 2)).toMatchObject({ ok: false, reason: expect.stringMatching(/^This panel is not rectangular\./) });
  });
});
