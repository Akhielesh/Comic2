// Page numbers (BookSettings.pageNumbers): the same number on every surface, with a page design or without one. An older
// comic, which never had the switch, is drawn exactly as before. Invented comics only.

import { describe, expect, it } from 'vitest';
import { createEmptyDoc, emptyRender, type ComicDoc, type Page, type PageDesign } from '../doc';
import { applyOp } from '../ops';
import { designOf, numberable, publicPageDesign } from './designs';
import { pageNumbersShown, platePage, plateSvgMarkup, wearsPlate, type Plate } from './plate';

const page = (n: number, balloons: { x: number; y: number }[] = []): Page =>
  ({
    id: `p${n}`,
    n,
    summary: '',
    layout: '',
    render: emptyRender(),
    balloons: balloons.map((b, i) => ({ lineId: `l${n}_${i}`, x: b.x, y: b.y, w: 0.3 })),
    panels: [{ id: `pn${n}`, n: 1, size: 'wide', shot: 'medium', action: 'a', castIds: [], lines: balloons.map((_b, i) => ({ id: `l${n}_${i}`, kind: 'speech', text: 'The lamp went out again tonight.' })) }]
  }) as unknown as Page;
const comic = (pageNumbers: boolean | undefined, patch: Partial<ComicDoc> = {}): ComicDoc => {
  const doc = createEmptyDoc('numbers', 'The Tin Lantern', 1);
  return {
    ...doc,
    format: { ...doc.format, lettering: 'overlay' },
    book: { ...doc.book!, ...(pageNumbers === undefined ? {} : { pageNumbers }) },
    pages: [page(1), page(2), page(3)],
    ...patch
  };
};
const ASPECT = 2 / 3;
const numberOf = (plate: Plate | null) => plate?.nodes.flatMap((n) => (n.kind === 'text' && n.part === 'furniture' && /^\d+$/.test(n.text) ? [n] : []))[0];

describe('page numbers without a page design', () => {
  it('a comic that never had the switch wears no plate at all', () => {
    const doc = comic(undefined);
    expect(wearsPlate(doc)).toBe(false);
    expect(platePage(doc, doc.pages[0], ASPECT)).toBeNull();
    expect(pageNumbersShown(doc)).toBe(false);
  });

  it('on: the page keeps its exact shape and only gains its number', () => {
    const doc = comic(true);
    const plate = platePage(doc, doc.pages[1], ASPECT)!;
    expect(plate.aspect).toBe(ASPECT);
    expect(plate.live).toEqual({ x: 0, y: 0, w: 1, h: 1 });
    expect(plate.nodes.some((n) => n.part === 'paper')).toBe(false);
    expect(plate.band).toBeUndefined();
    expect(numberOf(plate)?.text).toBe('2');
    expect(numberOf(plate)!.px).toBeGreaterThanOrEqual(28);
    expect(designOf(doc)).toBeNull();
    expect(plateSvgMarkup(plate)).toContain('>2<');
  });

  it('stands in the outer corner, inside what a printer may cut off', () => {
    const doc = comic(true);
    const right = numberOf(platePage(doc, doc.pages[1], ASPECT))!;
    const left = numberOf(platePage(doc, doc.pages[0], ASPECT))!;
    expect(left.x).toBeLessThan(200);
    expect(right.x).toBeGreaterThan(800);
    expect(left.x).toBeGreaterThan(40);
    expect(right.x).toBeLessThan(960);
    expect(left.y).toBeLessThan(1500 - 40);
  });

  it('moves to the inner corner when a balloon would sit on it', () => {
    const doc = comic(true, { pages: [page(1, [{ x: 0.02, y: 0.94 }]), page(2)] });
    expect(numberOf(platePage(doc, doc.pages[0], ASPECT))!.x).toBeGreaterThan(800);
    const free = comic(true, { pages: [page(1, [{ x: 0.02, y: 0.1 }]), page(2)] });
    expect(numberOf(platePage(free, free.pages[0], ASPECT))!.x).toBeLessThan(200);
  });

  it('is never drawn on a webtoon, a strip or a handmade book', () => {
    for (const kind of ['webtoon', 'strip'] as const) {
      const doc = comic(true);
      doc.format = { ...doc.format, kind };
      expect(numberable(doc)).toBe(false);
      expect(platePage(doc, doc.pages[0], ASPECT)).toBeNull();
      expect(pageNumbersShown(doc)).toBe(false);
    }
    const handmade = comic(true, { handmade: { v: 1 } as unknown as ComicDoc['handmade'] });
    expect(platePage(handmade, handmade.pages[0], ASPECT)).toBeNull();
  });
});

describe('page numbers with a page design', () => {
  const STUDIO: PageDesign = { id: 'studio', folio: 'outer' };
  it('the design decides while the switch was never touched, at the size it always had', () => {
    const doc = comic(undefined, { pageDesign: STUDIO });
    expect(numberOf(platePage(doc, doc.pages[0], ASPECT))?.px).toBe(17);
    expect(pageNumbersShown(doc)).toBe(true);
  });

  it('on: the design’s own place, large enough for a phone', () => {
    const before = platePage(comic(undefined, { pageDesign: STUDIO }), page(1), ASPECT)!;
    const doc = comic(true, { pageDesign: STUDIO });
    const plate = platePage(doc, doc.pages[0], ASPECT)!;
    expect(numberOf(plate)!.px).toBeGreaterThan(17);
    expect(plate.aspect).toBe(before.aspect);
    expect(numberOf(plate)!.x).toBe(numberOf(before)!.x);
  });

  it('off: gone from the page and from the copy readers get, and the page keeps its shape', () => {
    const on = comic(true, { pageDesign: STUDIO });
    const off = applyOp(on, { op: 'book', patch: { pageNumbers: false } });
    expect(numberOf(platePage(off, off.pages[0], ASPECT))).toBeUndefined();
    expect(platePage(off, off.pages[0], ASPECT)!.aspect).toBe(platePage(on, on.pages[0], ASPECT)!.aspect);
    expect(pageNumbersShown(off)).toBe(false);
    expect(publicPageDesign(off)?.folio).toBe('none');
    expect(publicPageDesign(on)?.folio).toBe(designOf(on)!.folio);
  });

  it('a design that prints none still shows the number the person switched on', () => {
    const doc = comic(true, { pageDesign: { id: 'studio', folio: 'none' } });
    const plate = platePage(doc, doc.pages[0], ASPECT)!;
    const n = numberOf(plate)!;
    expect(n.text).toBe('1');
    expect(n.x / plate.w).toBeGreaterThan(plate.live.x);
    expect(n.y / plate.h).toBeLessThan(plate.live.y + plate.live.h);
  });
});
