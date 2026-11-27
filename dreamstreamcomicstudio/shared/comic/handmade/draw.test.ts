// Drawing a handmade book, the pure parts (invented story only): where the drawing is, the check in words, the free
// look chips, page 1's verdict (an op that undoes), the QC report's handmade half, the paper-free sibling kept by GC,
// "Their page" and the reveal.
import { describe, expect, it } from 'vitest';
import { collectAssetPaths, createEmptyDoc, normalizeDoc, normalizeQcHandmade, type ComicDoc, type Page } from '../doc';
import { applyOps } from '../ops';
import { inverseOps } from '../undo';
import { buildSource } from './source';
import { goldenBook } from './__fixtures__/synthStory';
import {
  drawPhaseOf,
  handmadeCheckWords,
  handmadeDrawTargets,
  handmadePasses,
  LOOK_CHIPS,
  lookChipsOn,
  PASS_WORDS,
  revealOf,
  theirPagesOf,
  toggleLookChip
} from './draw';

const book = () => goldenBook();

const planned = (): ComicDoc => {
  const base = createEmptyDoc('doc-d', 'Untitled comic', 1);
  const b = book();
  const pages: Page[] = [1, 2, 3].map((n) => ({
    id: `pg${n}`,
    n,
    summary: '',
    layout: '',
    panels: [{ id: `pg${n}_1`, n: 1, size: 'wide', shot: 'full', action: 'They play.', castIds: [], lines: [] }],
    render: { status: 'none', history: [] },
    balloons: []
  }));
  return normalizeDoc({ ...base, handmade: b, pages });
};

const drawn = (p: Page, extra: Partial<Page['render']> = {}): Page => ({ ...p, render: { ...p.render, status: 'ready', asset: { path: `u/u1/p/doc-d/img/${p.id}.webp`, source: 'generated', at: 1 }, ...extra } });

describe('where the drawing is', () => {
  it('goes offer → page 1 drawing → style check → drawing → done', () => {
    let doc = planned();
    expect(drawPhaseOf(doc)).toBe('offer');
    expect(handmadeDrawTargets(doc, 'first')).toEqual(['pg1']);
    doc = applyOps(doc, [{ op: 'handmade_pilot', pageId: 'pg1' }]);
    expect(handmadeDrawTargets(doc, 'rest')).toEqual(['pg2', 'pg3']);
    doc = { ...doc, pages: doc.pages.map((p) => (p.id === 'pg1' ? { ...p, render: { ...p.render, status: 'rendering' } } : p)) };
    expect(drawPhaseOf(doc)).toBe('pilot_drawing');
    doc = { ...doc, pages: doc.pages.map((p) => (p.id === 'pg1' ? drawn(p) : p)) };
    expect(drawPhaseOf(doc)).toBe('style_check');
    doc = { ...doc, pages: doc.pages.map((p) => (p.id === 'pg2' ? { ...p, render: { ...p.render, status: 'queued' } } : p)) };
    expect(drawPhaseOf(doc)).toBe('drawing');
    doc = { ...doc, pages: doc.pages.map((p) => (p.id === 'pg2' ? { ...p, render: { ...p.render, status: 'failed' } } : p)) };
    expect(drawPhaseOf(doc)).toBe('more');
    doc = { ...doc, pages: doc.pages.map((p) => drawn(p)) };
    expect(drawPhaseOf(doc)).toBe('done');
  });
});

describe('the check in words and the pass rule', () => {
  it('passes at fit ≥ 0.7 and sameHand ≥ 0.6, and says what drifted', () => {
    expect(handmadeCheckWords(undefined)).toEqual({ ok: null, text: 'Checking the style…' });
    expect(handmadePasses({ fit: { score: 0.71, flags: [] }, sameHand: 0.6 })).toBe(true);
    expect(handmadeCheckWords({ fit: { score: 0.9, flags: [] } }).text).toBe(PASS_WORDS);
    expect(handmadePasses({ fit: { score: 0.69, flags: ['thin_lines'] } })).toBe(false);
    expect(handmadeCheckWords({ fit: { score: 0.5, flags: ['thin_lines', 'shading'] } }).text).toBe('Drifted from the cover’s style: lines too thin, shading the cover doesn’t have.');
    expect(handmadeCheckWords({ fit: { score: 0.9, flags: [] }, sameHand: 0.3, drift: ['Faces have noses and eyebrows.'] }).text).toBe('Drifted from the cover’s style: faces have noses and eyebrows.');
  });

  it('keeps a well-formed handmade report and drops a broken one', () => {
    expect(normalizeQcHandmade({ fit: { score: 2, flags: ['thin_lines', 'nope', 'thin_lines'] }, sameHand: 0.333333, drift: ['a', '', 'b', 'c', 'd'], cast: [{ characterId: 'c1', matches: false, note: 'x' }, { matches: true }] })).toEqual({
      fit: { score: 1, flags: ['thin_lines'] },
      sameHand: 0.333,
      drift: ['a', 'b', 'c'],
      cast: [{ characterId: 'c1', matches: false, note: 'x' }]
    });
    expect(normalizeQcHandmade({ sameHand: 1 })).toBeUndefined();
  });
});

describe('the look chips', () => {
  it('add their words to the spec and take them out again (free)', () => {
    const style = { spec: 'Naive hand-drawn picture.' };
    const on = toggleLookChip(style, 'thicker');
    expect(on.spec).toBe(`Naive hand-drawn picture. ${LOOK_CHIPS[0].sentence}`);
    expect(lookChipsOn(on)).toEqual(['thicker']);
    expect(toggleLookChip(on, 'thicker').spec).toBe('Naive hand-drawn picture.');
  });
});

describe('page 1 first', () => {
  it('the server names it; the family gives a verdict that undoes; a new page 1 starts afresh', () => {
    let doc = applyOps(planned(), [{ op: 'handmade_pilot', pageId: 'pg1' }]);
    expect(doc.handmade!.pilot).toEqual({ pageId: 'pg1' });
    const verdict = [{ op: 'handmade_pilot' as const, verdict: 'not_quite' as const }];
    const inverse = inverseOps(doc, verdict);
    doc = applyOps(doc, verdict);
    expect(doc.handmade!.pilot).toEqual({ pageId: 'pg1', verdict: 'not_quite' });
    expect(applyOps(doc, inverse).handmade!.pilot).toEqual({ pageId: 'pg1' });
    expect(applyOps(doc, [{ op: 'handmade_pilot', pageId: 'pg2' }]).handmade!.pilot).toEqual({ pageId: 'pg2' });
    // It survives a reload, and a broken one is dropped.
    expect(normalizeDoc(JSON.parse(JSON.stringify(doc))).handmade!.pilot).toEqual({ pageId: 'pg1', verdict: 'not_quite' });
    expect(normalizeDoc({ ...doc, handmade: { ...doc.handmade!, pilot: { pageId: '../x' } } }).handmade!.pilot).toBeUndefined();
  });
});

describe('the paper-free sibling', () => {
  it('is kept with its version (GC) and lives in the history', () => {
    const doc = planned();
    const page = drawn(doc.pages[0], { paperless: 'u/u1/p/doc-d/img/art-1.webp', history: [{ path: 'u/u1/p/doc-d/img/old.webp', source: 'generated', at: 0, paperless: 'u/u1/p/doc-d/img/art-0.webp' }] });
    const withArt = normalizeDoc({ ...doc, pages: [page, ...doc.pages.slice(1)] });
    const paths = collectAssetPaths(withArt);
    expect(paths).toContain('u/u1/p/doc-d/img/art-1.webp');
    expect(paths).toContain('u/u1/p/doc-d/img/art-0.webp');
    // A new drawing replaces the asset: its paper-free sibling goes with the old one into history.
    const redrawn = applyOps(withArt, [{ op: 'render', target: { kind: 'page', id: 'pg1' }, patch: { status: 'ready', asset: { path: 'u/u1/p/doc-d/img/new.webp', source: 'generated', at: 2 } } }]);
    expect(redrawn.pages[0].render.paperless).toBeUndefined();
    expect(redrawn.pages[0].render.history[0]).toMatchObject({ path: 'u/u1/p/doc-d/img/pg1.webp', paperless: 'u/u1/p/doc-d/img/art-1.webp' });
  });
});

describe('"Their page" and the reveal', () => {
  it('maps a comic page to the handwritten pages its words came from', () => {
    const doc = planned();
    const src = buildSource(doc.handmade!);
    const seg = src.scenes[0].segments[0];
    const lettered = { ...doc.pages[0], panels: [{ ...doc.pages[0].panels[0], lines: [{ id: 'l1', kind: 'caption' as const, text: 'x', src: { segmentId: seg.id, from: seg.from, to: seg.to } }] }] };
    const photos = theirPagesOf(doc.handmade, src, lettered);
    expect(photos.map((p) => p.id)).toEqual([...new Set(seg.src.map((s) => s.photoId))]);
    // No flats (the photos were removed): nothing to show.
    const removed = { ...doc.handmade!, photos: doc.handmade!.photos.map((p) => ({ ...p, flat: undefined })) };
    expect(theirPagesOf(removed, src, lettered)).toEqual([]);
  });

  it('says how many are drawn and sweeps only the page being drawn', () => {
    const doc = planned();
    const pages = [drawn(doc.pages[0]), { ...doc.pages[1], render: { ...doc.pages[1].render, status: 'rendering' as const } }, { ...doc.pages[2], render: { ...doc.pages[2].render, status: 'queued' as const } }];
    const view = revealOf({ ...doc, pages }, null);
    expect(view.line).toBe('1 of 3 drawn');
    expect(view.current).toBe('pg2');
    expect(view.pages.map((p) => p.state)).toEqual(['drawn', 'drawing', 'drawing']);
  });
});
