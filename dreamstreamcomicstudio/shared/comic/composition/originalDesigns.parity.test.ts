// The Originals' designs parity (LAY-5; docs/features/page-compositions.md § The Originals' designs): each captured
// design, drawn as a plate around a page of the art area it leaves on its Original's page, reproduces that page: the
// paper, the content edges, the words band, the running head and the page number within 2% of the page, and the book's
// own layouts (LAY-1 generators) placed in the plate's live area sit where the Original's frames sit (mean IoU ≥ 0.85).
// Measured numbers only (scripts/ops/measureOriginalLayouts.ts); no pixels, no crops.

import { describe, expect, it } from 'vitest';
import { createEmptyDoc, emptyRender, type Box, type Page } from '../doc';
import { PUBLISHABLE_ORIGINAL_KEYS } from '../originals';
import designFixture from './__fixtures__/originalDesigns.json';
import frameFixture from './__fixtures__/originals.json';
import { artAspect, bestFit, median, type MeasuredFramePage } from './__fixtures__/originalsFit';
import { ORIGINAL_DESIGNS } from './originalDesigns';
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

const designBooks = (designFixture as { books: Record<string, MeasuredDesignPage[]> }).books;
const frameBooks = (frameFixture as { books: Record<string, MeasuredFramePage[]> }).books;

const TOL = 0.02;
const ratio = (a: string): number => {
  const [w, h] = a.split(':').map(Number);
  return w / h;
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

/** The best mean IoU the book's generators reach on one Original page, placed in the plate's live area. */
const bestFor = (key: string, page: MeasuredFramePage): number => bestFit(key, page, plateFor(key, page.aspect).live).score;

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
