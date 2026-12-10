// Phone proof (dr-eye): the five checks from stored data, on synthetic comics only.
import { describe, expect, it } from 'vitest';
import { makeQaDoc } from '../../components/comicstudio/testing/qaFixtures';
import type { ComicDoc, Page } from './doc';
import type { LetterPlan } from './lettering/layout';
import { backwardsPanels, deviceProof, pageProof, phonePx, proofablePage, sfxLowContrast, WIDE_PAGE_ASPECT } from './deviceProof';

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
  it('zooms a narrow panel to the phone width, never past 3x, and a wide one hardly at all', () => {
    expect(phonePx({ fontSize: 17 }, { w: 0.94, h: 0.3 }, 2 / 3)).toBeCloseTo(17 * 0.375 / 0.94, 1);
    expect(phonePx({ fontSize: 17 }, { w: 0.46, h: 0.3 }, 2 / 3)).toBeGreaterThan(9);
    expect(phonePx({ fontSize: 17 }, { w: 0.1, h: 0.1 }, 2 / 3)).toBeCloseTo(17 * 0.375 * 3, 1);
  });
  it('a tall panel is limited by the phone stage height', () => {
    expect(phonePx({ fontSize: 17 }, { w: 0.3, h: 0.95 }, 2 / 3)).toBeLessThan(17 * 0.375 / 0.3);
  });
  it('no panel box: the whole page at the phone width', () => {
    expect(phonePx({ fontSize: 20 }, undefined, 2 / 3)).toBeCloseTo(7.5, 5);
  });
});

describe('backwardsPanels', () => {
  const row = [{ x: 0.5, y: 0, w: 0.5, h: 0.5 }, { x: 0, y: 0, w: 0.5, h: 0.5 }];
  it('flags the second of two side-by-side panels read right to left in a left-to-right book', () => {
    expect(backwardsPanels(row, false)).toEqual([2]);
    expect(backwardsPanels(row, true)).toEqual([]);
  });
  it('stacked panels never count (a new row starts on the left)', () => {
    expect(backwardsPanels([{ x: 0.5, y: 0, w: 0.5, h: 0.4 }, { x: 0, y: 0.5, w: 1, h: 0.4 }], false)).toEqual([]);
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

  it('a spread-shaped page is a wide page on a phone', () => {
    const wide = { ...page, render: { ...page.render, asset: { ...page.render.asset!, w: 1600, h: 900 } } } as Page;
    const notes = pageProof(doc, wide, { plansFor: () => [] });
    expect(16 / 9).toBeGreaterThan(WIDE_PAGE_ASPECT);
    expect(notes.map((n) => n.kind)).toContain('wide_page');
  });

  it('the real plans run on a synthetic comic without throwing, page by page in order', () => {
    const big = makeQaDoc('deep-40p');
    const notes = deviceProof(big);
    expect(Array.isArray(notes)).toBe(true);
    const pages = notes.map((n) => n.page);
    expect([...pages].sort((a, b) => a - b)).toEqual(pages);
  });
});
