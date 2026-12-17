// Phone proof (dr-eye): the five checks from stored data, on synthetic comics only.
import { describe, expect, it } from 'vitest';
import { makeQaDoc } from '../../components/comicstudio/testing/qaFixtures';
import type { ComicDoc, Page } from './doc';
import type { LetterPlan } from './lettering/layout';
import { applyOps } from './ops';
import { cameraFor, fitPageRect, FOLLOW_MAX_ZOOM } from './guidedCamera';
import { panelBoxesFor } from './pageGeometry';
import { readingOrder } from './readingOrder';
import { bookShapeProof, deviceProof, outOfOrder, pageProof, phonePx, proofablePage, sfxLowContrast, WIDE_PAGE_ASPECT } from './deviceProof';

const drawn = (doc: ComicDoc): Page => doc.pages.find(proofablePage)!;

const plan = (over: Partial<LetterPlan>): LetterPlan =>
  ({
    lineId: 'l1', kind: 'speech', panelN: 1, lang: 'en', dir: 'ltr', fallback: false, x: 0, y: 0, w: 100, h: 40, font: '', fontSize: 17,
    lineHeight: 1.3, pad: { x: 0, y: 0 }, runs: [], stroke: 1, z: 0, locked: false, outOfSafeArea: false, overflow: false,
    style: { textColor: '#111111', textStroke: null, shadow: null } as unknown as LetterPlan['style'],
    geometry: {} as LetterPlan['geometry'],
    ...over
  }) as LetterPlan;

describe('phonePx', () => {
  // A 2:3 page on a 375 × 667 phone fits its width: 375 px wide, so a plan's letters show at 375 / 1000 of their size.
  const page = fitPageRect(2 / 3, 375, 667);
  it('reads with the reader\'s own Guided camera (its zoom cap and padding), never an invented one', () => {
    const narrow = { x: 0.45, y: 0.4, w: 0.1, h: 0.1 };
    const s = cameraFor({ box: narrow }, page, 375, 667, { maxZoom: FOLLOW_MAX_ZOOM }).s;
    expect(s).toBe(FOLLOW_MAX_ZOOM);
    expect(phonePx({ fontSize: 17 }, narrow, 2 / 3)).toBeCloseTo(17 * 0.375 * s, 5);
  });
  it('a wide panel is hardly zoomed: the padding keeps a little room around it', () => {
    const wide = { x: 0.03, y: 0.05, w: 0.94, h: 0.3 };
    const s = cameraFor({ box: wide }, page, 375, 667, { maxZoom: FOLLOW_MAX_ZOOM }).s;
    expect(s).toBeLessThan(1 / 0.94);
    expect(phonePx({ fontSize: 17 }, wide, 2 / 3)).toBeCloseTo(17 * 0.375 * s, 5);
  });
  it('a panel whose letters read at 10 px with Guided View is not reported under the 9 px floor', () => {
    // 10 px on the phone at the camera's cap: fontSize × 0.375 × 2.2 = 10.
    const fontSize = 10 / (0.375 * FOLLOW_MAX_ZOOM);
    expect(phonePx({ fontSize }, { x: 0.4, y: 0.4, w: 0.12, h: 0.12 }, 2 / 3)).toBeCloseTo(10, 5);
  });
  it('no panel box: the whole page as it fits the phone', () => {
    expect(phonePx({ fontSize: 20 }, undefined, 2 / 3)).toBeCloseTo(7.5, 5);
    // A tall page fits the height instead: narrower than the phone.
    expect(phonePx({ fontSize: 20 }, undefined, 9 / 32)).toBeCloseTo(20 * ((667 * 9) / 32 / 1000), 5);
  });
});

describe('outOfOrder (the reader\'s own reading order against the panel numbers)', () => {
  it('panel 2 left of panel 1 in one row reads first left to right; right to left it is in order', () => {
    const row = [{ x: 0.5, y: 0, w: 0.5, h: 0.5 }, { x: 0, y: 0, w: 0.5, h: 0.5 }];
    expect(outOfOrder(row, 2, false)).toEqual({ early: 1, before: 0 });
    expect(outOfOrder(row, 2, true)).toBeNull();
    // The same answer as the shared order Guided View walks.
    expect(readingOrder(row, false)).toEqual([1, 0]);
  });
  it('stacked panels in number order are in order', () => {
    expect(outOfOrder([{ x: 0.5, y: 0, w: 0.5, h: 0.4 }, { x: 0, y: 0.5, w: 1, h: 0.4 }], 2, false)).toBeNull();
  });
  it('one panel, or boxes for fewer panels than the page has, says nothing', () => {
    expect(outOfOrder([{ x: 0, y: 0, w: 1, h: 1 }], 1, false)).toBeNull();
    expect(outOfOrder([{ x: 0.5, y: 0, w: 0.5, h: 0.5 }], 2, false)).toBeNull();
  });
});

describe('sfxLowContrast', () => {
  it('an outline close in tone fails; ink on a light outline passes', () => {
    expect(sfxLowContrast(plan({ style: { textColor: '#e63946', textStroke: { color: '#d62828', width: 0.1 }, shadow: null } as never }))).toBe(true);
    expect(sfxLowContrast(plan({ style: { textColor: '#ffb703', textStroke: { color: '#111111', width: 0.1 }, shadow: null } as never }))).toBe(false);
  });
  it('a mid tone with no outline sinks; black or white alone does not', () => {
    expect(sfxLowContrast(plan({ style: { textColor: '#8a7f80', textStroke: null, shadow: null } as never }))).toBe(true);
    expect(sfxLowContrast(plan({ style: { textColor: '#111111', textStroke: null, shadow: null } as never }))).toBe(false);
  });
});

describe('pageProof', () => {
  const doc = makeQaDoc('lake-1p');
  const page = drawn(doc);

  it('notes overflow (major) and small type (minor) from the lettering plans, with the lines they are about', () => {
    const notes = pageProof(doc, page, {
      plansFor: () => [plan({ lineId: 'a', overflow: true, panelN: 1 }), plan({ lineId: 'b', fontSize: 9, panelN: 1 }), plan({ lineId: 'c', kind: 'sfx', fontSize: 9 })]
    });
    const overflow = notes.find((n) => n.kind === 'overflow')!;
    expect(overflow).toMatchObject({ severity: 'major', lineIds: ['a'], devices: ['phone', 'tablet', 'desktop'] });
    const small = notes.find((n) => n.kind === 'small_type')!;
    expect(small.severity).toBe('minor');
    expect(small.lineIds).toContain('b');
    // Sound effects are display lettering: never "small type".
    expect(small.lineIds).not.toContain('c');
    expect(small.text).toMatch(/under the 9 px floor/);
  });

  it('a balloon with no room in its panel says so', () => {
    const notes = pageProof(doc, page, { plansFor: () => [plan({ lineId: 'a', crowdedReason: 'outside', fontSize: 40 })] });
    expect(notes.find((n) => n.kind === 'overflow')!.text).toMatch(/had no room in its panel/);
  });

  it('a page lettered in the art gets no lettering notes', () => {
    const inArt = { ...doc, format: { ...doc.format, lettering: 'in_art' as const } };
    const notes = pageProof(inArt, page, { plansFor: () => [plan({ overflow: true })] });
    expect(notes.some((n) => n.kind === 'overflow' || n.kind === 'small_type')).toBe(false);
  });

  it('an undrawn or held-back page has no notes', () => {
    expect(pageProof(doc, { ...page, render: { ...page.render, status: 'none', asset: undefined } } as Page)).toEqual([]);
    expect(pageProof(doc, { ...page, render: { ...page.render, withheld: true } } as unknown as Page)).toEqual([]);
  });

  it('a page wider than its portrait book is a wide page, with the share of the screen it really fills', () => {
    const wide = { ...page, render: { ...page.render, asset: { ...page.render.asset!, w: 1600, h: 900 } } } as Page;
    const notes = pageProof(doc, wide, { plansFor: () => [] });
    expect(16 / 9).toBeGreaterThan(WIDE_PAGE_ASPECT);
    const note = notes.find((n) => n.kind === 'wide_page')!;
    // 375 / (16/9) = 211 px of 667: about 30%.
    expect(note.text).toMatch(/wider than the book's other pages: on a phone held upright it fills only about 30% of the screen/);
    expect(note.text).not.toMatch(/spread|third/);
  });

  it('a landscape book gets one book note, never a wide note per page', () => {
    const landscape = { ...doc, format: { ...doc.format, pageAspect: '4:3' } } as ComicDoc;
    const pages = landscape.pages.map((p) => ({ ...p, render: { ...p.render, asset: { ...p.render.asset!, w: 1600, h: 1200 } } }) as Page);
    const book = { ...landscape, pages };
    expect(deviceProof(book, { plansFor: () => [] }).some((n) => n.kind === 'wide_page')).toBe(false);
    const note = bookShapeProof(book)!;
    expect(note.kind).toBe('landscape_book');
    // 375 / (4/3) = 281 px of 667: about 40%, not a third.
    expect(note.text).toMatch(/landscape: on a phone held upright a page fills only about 40% of the screen/);
    // A portrait book, or a strip, has no book note.
    expect(bookShapeProof(doc)).toBeNull();
    expect(bookShapeProof({ ...book, format: { ...book.format, kind: 'strip' } } as ComicDoc)).toBeNull();
    // A 16:9 page in that 4:3 book is wider than its shape: that page still says so.
    const wider = { ...pages[0], render: { ...pages[0].render, asset: { ...pages[0].render.asset!, w: 1600, h: 900 } } } as Page;
    expect(pageProof(book, wider, { plansFor: () => [] }).some((n) => n.kind === 'wide_page')).toBe(true);
  });

  it('panels read out of story order: a true note on every screen, with Layout mode\'s free Renumber where frames rule', () => {
    const first = page.panels[0];
    const second = page.panels[1];
    // Panels shown as their own pictures (frames are the page's truth): panel 2 sits left of panel 1 in the top row.
    const framed = {
      ...page,
      artMode: 'panels',
      panels: page.panels.map((p, i) => ({
        ...p,
        frame: {
          box: i === 0 ? { x: 0.5, y: 0, w: 0.5, h: 0.5 } : i === 1 ? { x: 0, y: 0, w: 0.5, h: 0.5 } : { x: 0, y: 0.5 + (i - 2) * 0.25, w: 1, h: 0.25 },
          src: { path: `u/owner/proj/panel-${i}.webp`, w: 600, h: 600 }
        }
      }))
    } as unknown as Page;
    const framedDoc = { ...doc, pages: doc.pages.map((p) => (p.id === page.id ? framed : p)) } as ComicDoc;
    // The reader walks panel 2 first, exactly as this note says.
    expect(readingOrder(panelBoxesFor(framedDoc, framed), false)[0]).toBe(1);
    const note = pageProof(framedDoc, framed, { plansFor: () => [] }).find((n) => n.kind === 'reading_order')!;
    expect(note).toMatchObject({ severity: 'major', devices: ['phone', 'tablet', 'desktop'], panel: second.n });
    expect(note.text).toBe(`Page ${page.n}: panel ${second.n} sits before panel ${first.n}, so readers meet them out of order.`);
    expect(note.text).not.toMatch(/Guided view|backwards/i);
    expect(note.fix?.label).toBe('Renumber the panels');
    // The free fix puts the numbers where the panels sit: no note after it.
    const renumbered = applyOps(framedDoc, note.fix!.ops);
    const after = renumbered.pages.find((p) => p.id === page.id)!;
    expect(pageProof(renumbered, after, { plansFor: () => [] }).some((n) => n.kind === 'reading_order')).toBe(false);
  });

  it('the real plans run on a synthetic comic without throwing, page by page in order', () => {
    const big = makeQaDoc('deep-40p');
    const notes = deviceProof(big);
    expect(Array.isArray(notes)).toBe(true);
    const pages = notes.map((n) => n.page);
    expect([...pages].sort((a, b) => a - b)).toEqual(pages);
  });
});
