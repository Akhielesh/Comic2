// The page grammar and the book's pacing (LAY-1, LAY-2; docs/features/page-compositions.md): every new layout is a page
// that can be drawn and cut, the drawing order survives an Undo, and a run of pages does not read as one page repeated.
// Synthetic data only.

import { describe, expect, it } from 'vitest';
import { createEmptyDoc, emptyRender, type Box, type ComicDoc, type LayoutBeat, type Page, type PanelSize } from '../doc';
import { COMPOSE_LIMITS } from '../limits';
import { applyOps, type DocOp } from '../ops';
import { inverseOps } from '../undo';
import {
  breaksGrid,
  candidatesFor,
  chooseCompositions,
  compositionById,
  compositionBoxes,
  compositionCells,
  COMPOSITIONS,
  drawableFor,
  fillsTheView,
  isCellsEntry,
  layoutChangeCardFor,
  shapeOf,
  starOf,
  undoLayoutChange,
  withChoices
} from './index';
import { GRAMMAR } from './grammar';

const page = (n: number, sizes: PanelSize[], more: { place?: string; establishing?: boolean } = {}): Page =>
  ({
    id: `pg_${n}`,
    n,
    summary: '',
    layout: '',
    render: emptyRender(),
    balloons: [],
    panels: sizes.map((size, k) => ({ id: `pn_${n}_${k}`, n: k + 1, size, shot: !k && more.establishing ? 'establishing' : 'medium', action: 'a', castIds: [], placeId: more.place ?? 'pl_1', lines: [] }))
  }) as unknown as Page;

const bookOf = (id: string, pages: Page[], format: Partial<ComicDoc['format']> = {}): ComicDoc => {
  const doc = createEmptyDoc(id, 'Synthetic', 1);
  doc.format = { ...doc.format, kind: 'comic', pageAspect: '2:3', layoutFamily: 'cinematic', layoutVariety: 'varied', ...format };
  doc.pages = pages;
  return doc;
};

const inside = (a: Box, b: Box) => b.x <= a.x + 1e-3 && b.y <= a.y + 1e-3 && b.x + b.w >= a.x + a.w - 1e-3 && b.y + b.h >= a.y + a.h - 1e-3;

describe('every page of the grammar', () => {
  it('has a row-safe fallback with the same panels, and plain words for kids', () => {
    for (const e of GRAMMAR) {
      const plain = compositionById(e.fallback)!;
      expect(plain?.rowSafe, e.id).toBe(true);
      expect(plain.panels, e.id).toBe(e.panels);
      expect(e.kidName && e.kidWhy, e.id).toBeTruthy();
      expect(isCellsEntry(e), e.id).toBe(true);
    }
  });

  it('keeps its pictures on the page, apart or fully inside a bigger one, in both reading directions and page shapes', () => {
    for (const e of GRAMMAR) {
      for (const aspect of [2 / 3, 3 / 4, 4 / 5]) {
        for (const rtl of [false, true]) {
          const { boxes, shapes } = compositionCells(e, { aspect, rtl, kind: 'comic' });
          expect(boxes).toHaveLength(e.panels);
          boxes.forEach((b, i) => {
            const at = `${e.id} ${i + 1}`;
            expect(b.x >= 0 && b.y >= 0 && b.x + b.w <= 1.0001 && b.y + b.h <= 1.0001, at).toBe(true);
            const ratio = (b.w * aspect) / b.h;
            expect(ratio > 1 / 4.01 && ratio < 4.01, `${at} ${ratio}`).toBe(true);
            boxes.forEach((o, k) => {
              if (k <= i || inside(b, o) || inside(o, b)) return;
              // Leaning neighbours share a band of white, so their frames may overlap; plain frames never do.
              if (shapes[i] && shapes[k]) return;
              const w = Math.min(b.x + b.w, o.x + o.w) - Math.max(b.x, o.x);
              const h = Math.min(b.y + b.h, o.y + o.h) - Math.max(b.y, o.y);
              expect(w <= 1e-3 || h <= 1e-3, `${at} over ${k + 1}`).toBe(true);
            });
          });
        }
      }
    }
  });

  it('paints a look over the picture it sits on, whichever is read first', () => {
    for (const e of COMPOSITIONS.filter(isCellsEntry)) {
      const { boxes } = compositionCells(e, { aspect: 2 / 3, kind: 'comic' });
      const order = (i: number) => (e.z?.[i] ?? 0) * 100 + i;
      boxes.forEach((b, i) => boxes.forEach((o, k) => i !== k && b.w * b.h < o.w * o.h && inside(b, o) && expect(order(i), `${e.id} ${i + 1}`).toBeGreaterThan(order(k))));
    }
  });
});

describe('what the Director can pick from', () => {
  it('has a page for every panel count from one to nine, with a choice up to six', () => {
    for (const cells of [false, true]) {
      const doc = bookOf('doc_counts', []);
      for (let n = 1; n <= 9; n++) expect(candidatesFor(doc, n, { cells }).length, `${n} panels`).toBeGreaterThanOrEqual(n > 1 && n < 6 ? 3 : 1);
      expect(new Set(candidatesFor(doc, 6, { cells }).map((c) => c.entry.id)).size).toBeGreaterThanOrEqual(3);
    }
  });

  it('never offers a held layout, nor a page and its plain-rows twin side by side', () => {
    const doc = bookOf('doc_twins', [], { layoutVariety: 'bold' });
    for (let n = 1; n <= 6; n++) {
      const ids = candidatesFor(doc, n, { cells: true }).map((c) => c.entry);
      expect(ids.some((e) => e.hold)).toBe(false);
      const twins = new Set(ids.filter((e) => e.twin).map((e) => e.fallback));
      expect(ids.filter((e) => twins.has(e.id))).toEqual([]);
    }
  });
});

describe('the star of the page', () => {
  it('is the plan\'s one big panel, else the last for a page that lands and the first for one that opens', () => {
    expect(starOf(page(1, ['small', 'large', 'small']), 'talk')).toBe(1);
    expect(starOf(page(1, ['medium', 'medium', 'medium']), 'reveal')).toBe(2);
    expect(starOf(page(1, ['medium', 'medium', 'medium']), 'establish')).toBe(0);
    expect(starOf(page(1, ['medium', 'medium', 'medium']), 'talk')).toBe(-1);
  });

  it('gets the biggest picture: moving the plan\'s big panel changes the layout', () => {
    const biggest = (sizes: PanelSize[], hint: { beat: LayoutBeat; star?: number }) => {
      const doc = bookOf('doc_star', [page(1, sizes)]);
      const [choice] = chooseCompositions(doc, { hints: { pg_1: hint } });
      const areas = compositionBoxes(compositionById(choice.composition.id)!, { aspect: 2 / 3, params: choice.composition.params }).map((b) => b.w * b.h);
      return areas.indexOf(Math.max(...areas)) + 1;
    };
    expect(biggest(['large', 'small', 'small'], { beat: 'build' })).toBe(1);
    expect(biggest(['small', 'small', 'large'], { beat: 'build' })).toBe(3);
    // The writer's own star wins over what the sizes and the beat suggest.
    expect(biggest(['medium', 'medium', 'medium'], { beat: 'build' })).toBe(3);
    expect(biggest(['medium', 'medium', 'medium'], { beat: 'build', star: 1 })).toBe(1);
  });

  it('a page that opens a new place starts on a picture that fills the view', () => {
    const doc = bookOf('doc_place', [page(1, ['medium', 'medium', 'medium']), page(2, ['medium', 'medium', 'medium'], { place: 'pl_2', establishing: true })]);
    for (const cells of [false, true]) {
      const pages = withChoices(doc.pages, chooseCompositions(doc, { cells, hints: { pg_1: { beat: 'open' }, pg_2: { beat: 'talk' } } }));
      for (const p of pages) expect(fillsTheView(compositionBoxes(compositionById(p.composition!.id)!, { aspect: 2 / 3, params: p.composition!.params })[0])).toBe(true);
    }
  });
});

describe('the drawing order', () => {
  const doc = bookOf('doc_order', [page(1, ['medium', 'medium'])]);
  const pick: DocOp = { op: 'page_composition', pageId: 'pg_1', composition: { id: 'inset-first', v: 1, by: 'person' } };

  it('is written with the frames and comes back exactly with Undo and Redo', () => {
    const laid = applyOps(doc, [pick]);
    expect(laid.pages[0].panels.map((p) => p.frame?.z)).toEqual([1, undefined]);
    const undo = inverseOps(doc, [pick])!;
    const back = applyOps(laid, undo);
    expect(back.pages).toEqual(doc.pages);
    expect(applyOps(back, inverseOps(laid, undo)!).pages).toEqual(laid.pages);
  });

  it('goes with the layout it belongs to, and the card\'s Undo puts it back', () => {
    const laid = applyOps(doc, [pick]);
    const next = applyOps(laid, [{ op: 'page_composition', pageId: 'pg_1', composition: { id: 'low-bleed', v: 1, by: 'person' } }]);
    expect(next.pages[0].panels.some((p) => p.frame?.z !== undefined)).toBe(false);
    const card = layoutChangeCardFor('lc_1', laid, next, ['pg_1'])!;
    expect(applyOps(next, undoLayoutChange(card)).pages).toEqual(laid.pages);
  });

  it('is the same whether the Director or a tap laid the page out', () => {
    const composed = withChoices(doc.pages, [
      { pageId: 'pg_1', composition: { id: 'inset-first', v: 1, by: 'person' }, layout: '', sizes: ['medium', 'medium'], frames: compositionCells(compositionById('inset-first')!, { aspect: 2 / 3 }).boxes, z: [1, null] }
    ]);
    expect(composed[0].panels.map((p) => p.frame)).toEqual(applyOps(doc, [pick]).pages[0].panels.map((p) => p.frame));
  });
});

/** Seeded eight-page stories with the beats a sensible writer returns. */
const rngOf = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const MIDDLE: LayoutBeat[] = ['talk', 'build', 'turn', 'reveal', 'action', 'quiet', 'talk', 'build'];
const storyOf = (seed: number, count: number) => {
  const r = rngOf(seed * 977);
  const beats = Array.from({ length: count }, (_, i): LayoutBeat => (!i ? 'open' : i === count - 1 ? 'close' : i === count - 2 ? 'climax' : MIDDLE[Math.floor(r() * MIDDLE.length)]));
  let place = 1;
  const pages = beats.map((_, i) => {
    if (i && r() < 0.3) place += 1;
    const x = r();
    return page(i + 1, Array<PanelSize>(x < 0.5 ? 3 : x < 0.78 ? 4 : x < 0.92 ? 2 : 5).fill('medium'), { place: `pl_${place}`, establishing: !i });
  });
  return { doc: bookOf(`doc_story_${seed}`, pages), beats, hints: Object.fromEntries(pages.map((p, i) => [p.id, { beat: beats[i] }])) };
};

describe('a run of pages', () => {
  const run = (cells: boolean) => {
    let pages = 0;
    let special = 0;
    let stars = 0;
    let starred = 0;
    let longest = 0;
    let soon = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const { doc, beats, hints } = storyOf(seed, 8);
      const laid = withChoices(doc.pages, chooseCompositions(doc, { hints, cells }));
      let plain = 0;
      const ids: string[] = [];
      laid.forEach((p, i) => {
        const entry = compositionById(p.composition!.id)!;
        expect(drawableFor(entry, cells)).toBe(true);
        const boxes = compositionBoxes(entry, { aspect: 2 / 3, params: p.composition!.params });
        pages += 1;
        plain = breaksGrid(shapeOf(boxes, entry)) ? 0 : plain + 1;
        if (!plain) special += 1;
        longest = Math.max(longest, plain);
        if (ids.slice(-4).includes(entry.id)) soon += 1;
        ids.push(entry.id);
        const star = starOf(doc.pages[i], beats[i]);
        if (star < 0) return;
        const areas = boxes.map((b) => b.w * b.h);
        stars += 1;
        if (areas[star] >= Math.max(...areas) - 1e-6 && areas[star] > 1.25 * Math.min(...areas)) starred += 1;
      });
    }
    return { special: special / pages, starred: starred / stars, longest, soon: soon / pages };
  };

  it('drawn into its own cells: a quarter of the pages break the grid, the star leads, layouts stay fresh', () => {
    const r = run(true);
    expect(r.special).toBeGreaterThanOrEqual(0.25);
    expect(r.starred).toBeGreaterThanOrEqual(0.72);
    expect(r.longest).toBeLessThanOrEqual(4);
    expect(r.soon).toBeLessThanOrEqual(0.02);
  }, 60_000);

  it('drawn from plain rows: the star still leads and layouts stay fresh', () => {
    const r = run(false);
    expect(r.starred).toBeGreaterThanOrEqual(0.6);
    expect(r.soon).toBeLessThanOrEqual(0.03);
  }, 60_000);
});

it('kids still get only calm pages', () => {
  const doc = bookOf('doc_kids', []);
  for (let n = 2; n <= 6; n++) for (const c of candidatesFor(doc, n, { kids: true, cells: true })) expect(c.entry.energy, `${n} ${c.entry.id}`).toBeLessThanOrEqual(COMPOSE_LIMITS.kidsEnergy);
});
