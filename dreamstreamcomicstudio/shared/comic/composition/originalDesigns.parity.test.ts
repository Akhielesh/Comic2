// The Originals' designs parity (LAY-5; docs/features/page-compositions.md § The Originals' designs): each captured
// design, drawn as a plate around a page of the art area it leaves on its Original's page, reproduces that page: the
// paper, the content edges, the words band, the running head and the page number within 2% of the page, and the book's
// own layouts (LAY-1 generators) placed in the plate's live area sit where the Original's frames sit (mean IoU ≥ 0.85).
// Measured numbers only (scripts/ops/measureOriginalLayouts.ts); no pixels, no crops.

import { describe, expect, it } from 'vitest';
import { createEmptyDoc, emptyRender, type Box, type CompositionParams, type Page } from '../doc';
import { readingOrder } from '../readingOrder';
import { PUBLISHABLE_ORIGINAL_KEYS } from '../originals';
import designFixture from './__fixtures__/originalDesigns.json';
import frameFixture from './__fixtures__/originals.json';
import { compositionById, compositionBoxes } from './index';
import { ORIGINAL_DESIGNS, type OriginalDesign } from './originalDesigns';
import { platePage, PLATE_W, type Plate } from './plate';

interface MeasuredBox extends Box {}
interface MeasuredDesignPage {
  page: number;
  tone: string;
  margin: { left: number; top: number; right: number; bottom: number };
  zones?: MeasuredBox[];
  head?: MeasuredBox;
  folio?: MeasuredBox;
}
interface MeasuredFramePage {
  page: number;
  aspect: number;
  frames: Box[];
}

const designBooks = (designFixture as { books: Record<string, MeasuredDesignPage[]> }).books;
const frameBooks = (frameFixture as { books: Record<string, MeasuredFramePage[]> }).books;

/** Each book's LAY-1 generators (as in originals.parity.test.ts); Margin reads right to left. */
const GENERATORS: Record<string, { ids: string[]; rtl?: boolean }> = {
  orchard: { ids: ['tier-strips', 'tier-split'] },
  'table-nine': { ids: ['tier-strips', 'tier-split'] },
  harbor: { ids: ['shop-window'] },
  'hat-shop': { ids: ['shop-window'] },
  parrots: { ids: ['field-notes'] },
  fox: { ids: ['field-notes'] },
  'night-atlas': { ids: ['twin-portraits'] },
  'glass-hills': { ids: ['twin-squares'] },
  margin: { ids: ['stagger-pair', 'offset-trio', 'shop-window', 'lone-panel', 'big-top-two', 'two-big-bottom'], rtl: true }
};

const TOL = 0.02;
const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const ratio = (a: string): number => {
  const [w, h] = a.split(':').map(Number);
  return w / h;
};
const iou = (a: Box, b: Box): number => {
  const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const i = ix * iy;
  return i / (a.w * a.h + b.w * b.h - i);
};
const unionOf = (bs: readonly Box[]): Box => {
  const x0 = Math.min(...bs.map((b) => b.x));
  const y0 = Math.min(...bs.map((b) => b.y));
  const x1 = Math.max(...bs.map((b) => b.x + b.w));
  const y1 = Math.max(...bs.map((b) => b.y + b.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
};

/** The art area a design leaves on a page of this shape (outer width / height): what its plate is drawn around. */
const artAspect = (o: OriginalDesign, pageAspect: number): number => {
  const e = o.entry;
  const band = e.band.max > 0 ? 0.022 + e.band.min : 0;
  const liveH = PLATE_W / pageAspect - (e.margin.top + e.margin.bottom + band) * PLATE_W;
  return (PLATE_W * (1 - 2 * e.margin.side)) / liveH;
};

/** The design's plate around page 2 (a right-hand page, numbered), at the art area of a page of this shape. */
const plateFor = (key: string, pageAspect: number): Plate => {
  const doc = createEmptyDoc('doc_parity', 'Synthetic Tale', 1);
  doc.pageDesign = { id: key as never };
  const page = { id: 'pg_2', n: 2, summary: '', layout: '', render: emptyRender(), balloons: [], panels: [] } as unknown as Page;
  doc.pages = [{ ...page, id: 'pg_1', n: 1 } as Page, page];
  const plate = platePage(doc, page, artAspect(ORIGINAL_DESIGNS[key as keyof typeof ORIGINAL_DESIGNS], pageAspect));
  expect(plate, key).not.toBeNull();
  return plate!;
};

const SPLITS = Array.from({ length: 9 }, (_, i) => Math.round((0.3 + i * 0.05) * 100) / 100);

/** The best mean IoU the book's generators reach on one Original page, placed in the plate's live area. */
const bestFor = (key: string, page: MeasuredFramePage): number => {
  const { ids, rtl = false } = GENERATORS[key];
  const plate = plateFor(key, page.aspect);
  const live = plate.live;
  const aspect = artAspect(ORIGINAL_DESIGNS[key as keyof typeof ORIGINAL_DESIGNS], page.aspect);
  const measured = readingOrder(page.frames, rtl).map((i) => page.frames[i]);
  let best = 0;
  for (const id of ids) {
    const entry = compositionById(id)!;
    for (const split of entry.params.split ? SPLITS : [undefined]) {
      for (const mirror of entry.params.mirror ? [false, true] : [false]) {
        const params: CompositionParams = { ...(split !== undefined ? { split } : {}), ...(mirror ? { mirror: true as const } : {}) };
        const boxes = compositionBoxes(entry, { rtl, aspect, params });
        if (boxes.length !== measured.length) continue;
        const u = unionOf(boxes);
        const placed = boxes.map((b) => ({
          x: live.x + ((b.x - u.x) / u.w) * live.w,
          y: live.y + ((b.y - u.y) / u.h) * live.h,
          w: (b.w / u.w) * live.w,
          h: (b.h / u.h) * live.h
        }));
        const mean = measured.reduce((s, f, k) => s + iou(f, placed[k]), 0) / measured.length;
        if (mean > best) best = mean;
      }
    }
  }
  return best;
};

const furniture = (plate: Plate, which: 'folio' | 'head') =>
  plate.nodes.find((n) => n.kind === 'text' && n.part === 'furniture' && (which === 'folio' ? n.text === '2' : n.text !== '2'));

describe('The Originals’ designs: parity with the Originals’ pages', () => {
  it('measures every publishable Original, and only those', () => {
    expect(Object.keys(designBooks).sort()).toEqual([...PUBLISHABLE_ORIGINAL_KEYS].sort());
    expect(Object.keys(ORIGINAL_DESIGNS).sort()).toEqual([...PUBLISHABLE_ORIGINAL_KEYS].sort());
  });

  for (const key of PUBLISHABLE_ORIGINAL_KEYS) {
    const o = ORIGINAL_DESIGNS[key];
    const pages = designBooks[key];
    const framePages = frameBooks[key];
    const pageAspect = median(framePages.map((p) => p.aspect));
    const H = PLATE_W / pageAspect;

    describe(key, () => {
      const plate = plateFor(key, pageAspect);
      const majority = (n: number) => n * 2 > pages.length;

      it('draws a page the Original’s size at the art area the design leaves', () => {
        expect(Math.abs(plate.h - H)).toBeLessThanOrEqual(1);
        // The page shape the design brings is the catalog shape nearest that art area (within 15%).
        expect(Math.abs(ratio(o.aspect) / artAspect(o, pageAspect) - 1)).toBeLessThanOrEqual(0.15);
      });

      it('keeps the Original’s paper colour', () => {
        const channel = (shift: number) => median(pages.map((p) => (parseInt(p.tone.slice(1), 16) >> shift) & 255));
        const hex = `#${[16, 8, 0].map((s) => channel(s).toString(16).padStart(2, '0')).join('')}`;
        expect(o.entry.tone).toBe(hex);
        expect(plate.nodes[0]).toMatchObject({ kind: 'rect', part: 'paper', fill: hex });
      });

      it('puts the content edges where the Original does (within 2%)', () => {
        const live = plate.live;
        expect(Math.abs(live.x - median(pages.map((p) => p.margin.left)))).toBeLessThanOrEqual(TOL);
        expect(Math.abs(1 - live.x - live.w - median(pages.map((p) => p.margin.right)))).toBeLessThanOrEqual(TOL);
        expect(Math.abs(live.y - median(pages.map((p) => p.margin.top)))).toBeLessThanOrEqual(TOL);
        // The content's foot: the band's (words under the art) or the art's, against the lowest frame or words.
        const foot = plate.band ? (plate.band.y + plate.band.h) / plate.h : live.y + live.h;
        const measuredFoot = median(pages.map((p) => Math.max(1 - p.margin.bottom, ...(p.zones ?? []).map((z) => z.y + z.h))));
        expect(Math.abs(foot - measuredFoot)).toBeLessThanOrEqual(TOL);
      });

      it('sets the words where the Original sets them', () => {
        const words = pages.map((p) => (p.zones ?? []).reduce((s, z) => s + z.h, 0));
        if (o.entry.words === 'balloons') {
          // Balloon books letter over the art: no band, and (on most pages) no words outside the frames.
          expect(plate.band).toBeUndefined();
          expect(median(words)).toBeLessThanOrEqual(TOL);
          return;
        }
        expect(plate.band).toBeDefined();
        const under = pages
          .map((p) => (p.zones ?? []).filter((z) => z.y >= 1 - p.margin.bottom - 0.005).map((z) => z.y))
          .filter((ys) => ys.length)
          .map((ys) => Math.min(...ys));
        if (majority(under.length)) {
          // Words under the art: the band starts where they start.
          expect(Math.abs(plate.band!.y / plate.h - median(under))).toBeLessThanOrEqual(TOL);
        } else {
          // Words between the tiers (Orchard): one band under the art holds as much as they do.
          expect(Math.abs(plate.band!.h / plate.h - median(words))).toBeLessThanOrEqual(TOL);
        }
      });

      it('runs a head where the Original does, and only then', () => {
        const heads = pages.filter((p) => p.head).map((p) => p.head!.y + p.head!.h);
        expect(o.entry.head !== 'none').toBe(majority(heads.length));
        const node = furniture(plate, 'head');
        if (o.entry.head === 'none') return expect(node).toBeUndefined();
        expect(node, 'head drawn').toBeDefined();
        expect(Math.abs((node as { y: number }).y / plate.h - median(heads))).toBeLessThanOrEqual(TOL);
      });

      it('numbers the page where the Original does, and only then', () => {
        const folios = pages.filter((p) => p.folio).map((p) => p.folio!);
        expect(o.entry.folio !== 'none').toBe(majority(folios.length));
        const node = furniture(plate, 'folio') as { x: number; y: number } | undefined;
        if (o.entry.folio === 'none') return expect(node).toBeUndefined();
        expect(node, 'folio drawn').toBeDefined();
        const foot = median(folios.map((f) => f.y + f.h));
        expect(o.entry.folioAt).toBe(foot < 0.5 ? 'top' : 'bottom');
        expect(Math.abs(node!.y / plate.h - foot)).toBeLessThanOrEqual(TOL);
        const centre = median(folios.map((f) => f.x + f.w / 2));
        if (o.entry.folio === 'center') expect(Math.abs(node!.x / PLATE_W - 0.5)).toBeLessThanOrEqual(TOL);
        else expect(Math.abs(centre - 0.5)).toBeGreaterThan(0.1);
      });

      it('places the book’s own layouts where its frames sit (mean IoU ≥ 0.85)', () => {
        const scores = framePages.map((p) => bestFor(key, p));
        const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
        expect(mean).toBeGreaterThanOrEqual(0.85);
      });
    });
  }
});
