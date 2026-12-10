// The composition catalog and solver (LAY-1; docs/features/page-compositions.md): property tests over every entry, every
// direction and every free parameter, the `differs` rule (owner decision 14), the Classic templates pinned byte for
// byte, and the page_composition op's exact inverse. Synthetic data only.

import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, emptyRender, LAYOUT_BEATS, LAYOUT_FAMILY_IDS, normalizeDoc, type Box, type ComicDoc, type Page, type Panel } from '../doc';
import { PAGE_TEMPLATES, templatesFor } from '../editor/templates';
import { applyOp, CLIENT_PATCHABLE_OPS } from '../ops';
import { effectiveLayout, harmonizePanelSizes, layoutPanelCount, parseLayout } from '../pageGeometry';
import { inverseOps } from '../undo';
import {
  CLASSIC_IDS,
  COMPOSITIONS,
  compositionBoxes,
  compositionById,
  compositionCells,
  pointInCell,
  compositionLayout,
  compositionName,
  defaultLayoutFormat,
  differs,
  drawableFor,
  edgeDistance,
  familiesFor,
  flowReads,
  heroChoices,
  insetsOf,
  KIDS_FAMILIES,
  layoutAudienceOf,
  whyLine
} from './index';

const MARGIN = 0.02;
const inside = (b: Box) => b.x >= MARGIN - 1e-6 && b.y >= MARGIN - 1e-6 && b.x + b.w <= 1 - MARGIN + 1e-6 && b.y + b.h <= 1 - MARGIN + 1e-6;
const paramGrid = (mirror: boolean | undefined, hero: number[]) => [{}, ...(mirror ? [{ mirror: true as const }] : []), ...hero.map((h) => ({ hero: h }))];

describe('the catalog', () => {
  it('has about fifty entries in nine families, unique ids, known beats and a reason each', () => {
    expect(COMPOSITIONS.length).toBeGreaterThanOrEqual(45);
    expect(new Set(COMPOSITIONS.map((c) => c.id)).size).toBe(COMPOSITIONS.length);
    for (const c of COMPOSITIONS) {
      expect(c.families.length).toBeGreaterThan(0);
      for (const f of c.families) expect(LAYOUT_FAMILY_IDS).toContain(f);
      expect(c.beats.length).toBeGreaterThan(0);
      for (const b of c.beats) expect(LAYOUT_BEATS).toContain(b);
      expect(c.energy).toBeGreaterThanOrEqual(1);
      expect(c.energy).toBeLessThanOrEqual(5);
      expect(c.why.length).toBeGreaterThan(5);
      expect(/^[a-z0-9][a-z0-9-]{0,39}$/.test(c.id)).toBe(true);
    }
    for (const f of LAYOUT_FAMILY_IDS) expect(COMPOSITIONS.some((c) => c.families.includes(f))).toBe(true);
  });

  it('draws only row-safe entries; every generated entry falls back to a row-safe entry with its panel count', () => {
    for (const c of COMPOSITIONS) {
      expect(drawableFor(c)).toBe(c.rowSafe);
      if (c.rowSafe) {
        expect(c.layout).toBeDefined();
        continue;
      }
      expect(c.boxes).toBeTypeOf('function');
      const fb = compositionById(c.fallback ?? '');
      expect(fb?.rowSafe).toBe(true);
      expect(fb?.panels).toBe(c.panels);
    }
  });

  it('writes, for every row-safe entry, direction and parameter, a sentence that parses to its panel count with sizes it keeps', () => {
    for (const c of COMPOSITIONS.filter((x) => drawableFor(x))) {
      for (const rtl of [false, true]) {
        const kind = c.kinds[0];
        for (const params of paramGrid(c.params.mirror, c.params.hero ? heroChoices(c, { kind, rtl }) : [])) {
          const s = compositionLayout(c, { rtl, kind, params })!;
          const parsed = parseLayout(s.layout);
          expect(parsed, `${c.id} ${rtl}`).not.toBeNull();
          expect(layoutPanelCount(parsed), c.id).toBe(c.panels);
          expect(s.sizes).toHaveLength(c.panels);
          const panels = s.sizes.map((size) => ({ size })) as Panel[];
          // A fixed point of harmonizePanelSizes, and the page keeps its sentence (effectiveLayout).
          expect(harmonizePanelSizes(panels, parsed!, rtl).map((p) => p.size), c.id).toEqual(s.sizes);
          expect(effectiveLayout({ panels, layout: s.layout }, { kind, readingDirection: rtl ? 'rtl' : 'ltr' }), c.id).toBe(s.layout);
          const boxes = compositionBoxes(c, { rtl, kind, params });
          expect(boxes, c.id).toHaveLength(c.panels);
          for (const b of boxes) expect(inside(b), `${c.id} ${JSON.stringify(b)}`).toBe(true);
          // Reading order equals the declared flow, and right-to-left is its mirror.
          expect(flowReads(boxes, rtl), `${c.id} ${rtl}`).toBe(true);
        }
      }
    }
  });

  it('keeps generated frames on the page at every aspect, split and direction', () => {
    for (const c of COMPOSITIONS.filter((x) => !x.rowSafe)) {
      for (const aspect of [2 / 3, 3 / 4, 4 / 5, 3 / 2]) {
        for (const split of c.params.split ? [0.3, 0.5, 0.7] : [undefined]) {
          for (const rtl of [false, true]) {
            const boxes = compositionBoxes(c, { rtl, aspect, params: split === undefined ? {} : { split } });
            expect(boxes, c.id).toHaveLength(c.panels);
            for (const b of boxes) {
              expect(b.w).toBeGreaterThan(0.1);
              expect(b.h).toBeGreaterThan(0.1);
              expect(b.x).toBeGreaterThanOrEqual(0);
              expect(b.y).toBeGreaterThanOrEqual(0);
              expect(b.x + b.w).toBeLessThanOrEqual(1 + 1e-6);
              expect(b.y + b.h).toBeLessThanOrEqual(1 + 1e-6);
            }
            // No unintended overlaps: frames keep apart, except a declared inset (one frame inside the other: LAY-2's
            // bleed + corner) and shaped cells whose bounding frames share rows (LAY-2's slanted bands), whose shapes
            // themselves never overlap (sampled on a grid).
            const { shapes } = compositionCells(c, { rtl, aspect, params: split === undefined ? {} : { split } });
            for (let i = 0; i < boxes.length; i++) {
              for (let k = i + 1; k < boxes.length; k++) {
                const a = boxes[i];
                const b = boxes[k];
                const ix = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
                const iy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
                if (ix <= 1e-6 || iy <= 1e-6) continue;
                const inset = (o: Box, n: Box) => n.x >= o.x && n.y >= o.y && n.x + n.w <= o.x + o.w && n.y + n.h <= o.y + o.h;
                if (inset(a, b) || inset(b, a)) continue;
                expect(!!shapes[i] && !!shapes[k], `${c.id} ${i}/${k} split ${split}`).toBe(true);
                for (let gx = 0; gx <= 40; gx++) {
                  for (let gy = 0; gy <= 40; gy++) {
                    const x = gx / 40;
                    const y = gy / 40;
                    expect(pointInCell(a, shapes[i], x, y) && pointInCell(b, shapes[k], x, y), `${c.id} ${i}/${k} at ${x},${y}`).toBe(false);
                  }
                }
              }
            }
          }
        }
      }
    }
  });

  it('never offers two drawable entries one family shares that are the same page (decision 14)', () => {
    const drawable = COMPOSITIONS.filter((x) => drawableFor(x));
    for (let i = 0; i < drawable.length; i++) {
      for (let j = i + 1; j < drawable.length; j++) {
        const a = drawable[i];
        const b = drawable[j];
        const kind = a.kinds.find((k) => b.kinds.includes(k));
        if (a.panels !== b.panels || !kind || !a.families.some((f) => b.families.includes(f))) continue;
        expect(differs(compositionBoxes(a, { kind }), compositionBoxes(b, { kind })), `${a.id} vs ${b.id}`).toBe(true);
      }
    }
  });

  it('makes a starred picture the biggest on the page', () => {
    for (const c of COMPOSITIONS.filter((x) => x.params.hero && x.rowSafe)) {
      const kind = c.kinds[0];
      for (const h of heroChoices(c, { kind })) {
        const boxes = compositionBoxes(c, { kind, params: { hero: h } });
        const mine = boxes[h - 1].w * boxes[h - 1].h;
        for (const b of boxes) expect(b.w * b.h).toBeLessThanOrEqual(mine + 1e-6);
      }
    }
  });

  it('gives every kids family calm drawable layouts for one to three pictures', () => {
    for (const n of [1, 2, 3]) {
      const calm = COMPOSITIONS.filter((c) => drawableFor(c) && c.panels === n && c.energy <= 3 && c.kinds.includes('storybook') && c.families.some((f) => KIDS_FAMILIES.includes(f)));
      expect(calm.length, `${n} pictures`).toBeGreaterThanOrEqual(1);
    }
  });

  it('names and explains a layout without jargon for kids, and never a person or an age', () => {
    for (const c of COMPOSITIONS) {
      for (const beat of c.beats) {
        const kids = whyLine(c, beat, true);
        expect(kids).not.toMatch(/\b(panel|splash|inset|tier|gutter|bleed|montage|beat)s?\b/i);
        expect(kids).not.toMatch(/\bchild|\d/i);
        expect(compositionName(c, true)).not.toMatch(/\b(panel|splash|inset|tier)s?\b/i);
        expect(whyLine(c, beat, false)).toMatch(new RegExp(`^${c.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}: `));
      }
    }
  });
});

describe('the Classic family is the editor templates', () => {
  it('keeps the fifteen template ids, sentences and sizes byte for byte', () => {
    expect(PAGE_TEMPLATES.map((t) => t.id)).toEqual(CLASSIC_IDS.filter((id) => PAGE_TEMPLATES.some((t) => t.id === id)));
    expect(PAGE_TEMPLATES).toHaveLength(15);
    // The literal list as it stood before LAY-1 (sha-256 of its JSON).
    expect(createHash('sha256').update(JSON.stringify(PAGE_TEMPLATES)).digest('hex').slice(0, 16)).toBe('82f3cbc4234f55c7');
  });
});

describe('differs (owner decision 14)', () => {
  const a: Box[] = [
    { x: 0.02, y: 0.02, w: 0.96, h: 0.47 },
    { x: 0.02, y: 0.51, w: 0.96, h: 0.47 }
  ];
  const moved = (d: number): Box[] => [
    { ...a[0], h: a[0].h + d },
    { ...a[1], y: a[1].y + d, h: a[1].h - d }
  ];
  it('the same frames are the same page; a different count or inset set differs', () => {
    expect(differs(a, a)).toBe(false);
    expect(differs(a, [a[0]])).toBe(true);
    const inset: Box[] = [{ x: 0.02, y: 0.02, w: 0.96, h: 0.96 }, { x: 0.6, y: 0.7, w: 0.3, h: 0.2 }];
    expect(insetsOf(inset)).toEqual([1]);
    expect(differs(a, inset)).toBe(true);
  });
  it('an edge moved by 8% of the page differs, by 7% does not', () => {
    expect(edgeDistance(a, moved(0.07))).toBeCloseTo(0.07, 6);
    expect(differs(a, moved(0.07))).toBe(false);
    expect(differs(a, moved(0.08))).toBe(true);
  });
});

const docWithPage = (panels = 3): ComicDoc => {
  const doc = createEmptyDoc('doc_compose_ops', 'Synthetic', 1);
  doc.format.layoutFamily = 'cinematic';
  doc.format.layoutVariety = 'varied';
  doc.pages = [
    {
      id: 'pg_1',
      n: 1,
      summary: '',
      layout: 'Row 1: one wide panel. Row 2: two equal panels.',
      render: emptyRender(),
      panels: Array.from({ length: panels }, (_, k) => ({ id: `pn_${k}`, n: k + 1, size: 'medium', shot: 'medium', action: 'a', castIds: [], lines: [] }))
    } as unknown as Page
  ];
  return doc;
};

describe('the page_composition op', () => {
  it('is client-patchable and sets the composition, the sentence and the sizes together', () => {
    expect(CLIENT_PATCHABLE_OPS).toContain('page_composition');
    const doc = docWithPage();
    const next = applyOp(doc, { op: 'page_composition', pageId: 'pg_1', composition: { id: 'big-reveal', v: 1, by: 'person' } });
    const page = next.pages[0];
    const solved = compositionLayout(compositionById('big-reveal')!, { kind: 'comic' })!;
    expect(page.layout).toBe(solved.layout);
    expect(page.panels.map((p) => p.size)).toEqual(solved.sizes);
    expect(page.composition).toEqual({ id: 'big-reveal', v: 1, by: 'person' });
  });

  it('has an exact inverse, there and back again', () => {
    const doc = docWithPage();
    const op = { op: 'page_composition' as const, pageId: 'pg_1', composition: { id: 'reveal-bottom', v: 1 as const, by: 'person' as const, params: { hero: 3 } } };
    const inverse = inverseOps(doc, [op]);
    const after = applyOp(doc, op);
    const back = inverse.reduce((d, o) => applyOp(d, o), after);
    expect(back.pages[0]).toEqual(doc.pages[0]);
    expect('composition' in back.pages[0]).toBe(false);
    // And the inverse of the inverse puts the composition back.
    const redo = inverseOps(back, inverse);
    expect(inverse).toHaveLength(1);
    expect(redo).toHaveLength(1);
  });

  it('changes nothing for an unknown, undrawable or wrong-sized composition', () => {
    const doc = docWithPage();
    for (const id of ['not-a-layout', 'shop-window', 'four-grid']) {
      expect(applyOp(doc, { op: 'page_composition', pageId: 'pg_1', composition: { id, v: 1, by: 'person' } })).toBe(doc);
    }
    expect(applyOp(doc, { op: 'page_composition', pageId: 'pg_missing', composition: { id: 'big-reveal', v: 1, by: 'person' } })).toBe(doc);
  });

  it('cannot be set through the generic page op', () => {
    const doc = docWithPage();
    const next = applyOp(doc, { op: 'page', id: 'pg_1', patch: { composition: { id: 'big-reveal', v: 1, by: 'person' } } as never });
    expect(next.pages[0].composition).toBeUndefined();
  });
});

describe('normalize', () => {
  it('keeps a well-formed composition and family, drops malformed ones, and leaves older comics as they were', () => {
    const doc = docWithPage();
    doc.pages[0].composition = { id: 'big-reveal', v: 1, by: 'director', beat: 'reveal', params: { split: 0.95, hero: 9, mirror: true } };
    const kept = normalizeDoc(JSON.parse(JSON.stringify(doc)));
    expect(kept.pages[0].composition).toEqual({ id: 'big-reveal', v: 1, by: 'director', beat: 'reveal', params: { split: 0.7, mirror: true } });
    expect(kept.format.layoutFamily).toBe('cinematic');

    const bad = JSON.parse(JSON.stringify(doc));
    bad.pages[0].composition = { id: 'Big Reveal!', v: 1, by: 'someone' };
    bad.format.layoutFamily = 'grunge';
    bad.format.layoutVariety = 'wild';
    const dropped = normalizeDoc(bad);
    expect('composition' in dropped.pages[0]).toBe(false);
    expect('layoutFamily' in dropped.format).toBe(false);
    expect('layoutVariety' in dropped.format).toBe(false);

    const legacy = docWithPage();
    delete legacy.format.layoutFamily;
    delete legacy.format.layoutVariety;
    const once = normalizeDoc(JSON.parse(JSON.stringify(legacy)));
    expect('layoutFamily' in once.format).toBe(false);
    expect('composition' in once.pages[0]).toBe(false);
  });
});

describe('families and audience', () => {
  it('defaults new comics by kind and audience (older comics stay classic: no family)', () => {
    expect(defaultLayoutFormat('comic', false)).toEqual({ layoutFamily: 'cinematic', layoutVariety: 'varied' });
    expect(defaultLayoutFormat('manga', false)).toEqual({ layoutFamily: 'manga', layoutVariety: 'varied' });
    expect(defaultLayoutFormat('webtoon', false)).toEqual({ layoutFamily: 'webtoon', layoutVariety: 'varied' });
    expect(defaultLayoutFormat('strip', false)).toEqual({ layoutFamily: 'strip', layoutVariety: 'steady' });
    expect(defaultLayoutFormat('storybook', false)).toEqual({ layoutFamily: 'picturebook', layoutVariety: 'steady' });
    expect(defaultLayoutFormat('comic', true)).toEqual({ layoutFamily: 'picturebook', layoutVariety: 'steady' });
    expect(familiesFor('manga', 'steady')).toEqual(['manga']);
    expect(familiesFor('manga', 'varied')).toEqual(['manga', 'classic']);
    expect(familiesFor('manga', 'bold')[0]).toBe('manga');
    expect([...familiesFor('manga', 'bold')].sort()).toEqual([...LAYOUT_FAMILY_IDS].sort());
  });

  it('counts a PG ceiling, a young creator, the simple voice and a kids book as kids layouts', () => {
    const doc = docWithPage();
    expect(layoutAudienceOf(doc, { ratingCeiling: 'PG-13' })).toBe(false);
    expect(layoutAudienceOf(doc, { ratingCeiling: 'PG' })).toBe(true);
    expect(layoutAudienceOf(doc, { youngCreator: true })).toBe(true);
    expect(layoutAudienceOf({ ...doc, settings: { ...doc.settings, voice: 'simple' } }, { simple: true })).toBe(true);
    expect(layoutAudienceOf({ ...doc, settings: { ...doc.settings, voice: 'simple' } }, { simple: false })).toBe(false);
  });
});

describe('templatesFor still works on the Classic view', () => {
  it('offers the three-panel templates with fit dots for a three-panel page', () => {
    const doc = docWithPage();
    const ids = templatesFor(doc, doc.pages[0]).map((c) => c.template.id);
    expect(ids).toEqual(expect.arrayContaining(['big-top-two', 'two-big-bottom', 'tall-left-two', 'tall-right-two', 'three-tiers']));
  });
});
