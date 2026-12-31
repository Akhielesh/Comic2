// PUB-4: the print profiles, the preflight, the imposition and the Extras data (synthetic pages only).
import { describe, expect, it } from 'vitest';
import { bookletSides, saddleStitch } from './impose.js';
import { artDpi, BLEED_IN, defaultPaperFor, fitArt, padCount, planPrintMemory, planShopMemory, printBoxes, PT_PER_IN, smallerTrimThatFits, TRIM_SPECS } from './print.js';
import { edgeCount, preflightBook, preflightPage, qualityOf, RGB_NOTE } from './preflight.js';
import { coverCandidates, extrasOf, extrasSummary, normalizeExtras, normalizePrint, normalizeReaderNote, prunedExtras, readerNotesOf, sketchCandidates } from './extras.js';
import { extrasDoc, coverAsset, sheetPath } from './__fixtures__/extrasDoc.js';
import { releaseDoc } from './__fixtures__/releaseDoc.js';
import { normalizeDoc, type ComicDoc } from '../doc.js';
import { applyOps } from '../ops.js';
import { inverseOps } from '../undo.js';
import { bookSequence } from '../book.js';
import { publishableText } from '../safety.js';

describe('saddle-stitch imposition', () => {
  it('8 pages: sheet 1 [8,1]/[2,7], sheet 2 [6,3]/[4,5]', () => {
    expect(saddleStitch(8)).toEqual([
      { front: [8, 1], back: [2, 7] },
      { front: [6, 3], back: [4, 5] }
    ]);
  });
  it('12 and 16 pages: every page once, each side summing to n + 1', () => {
    for (const n of [12, 16]) {
      const sides = bookletSides(n);
      expect(sides).toHaveLength(n / 2);
      expect(sides.flat().sort((a, b) => a - b)).toEqual(Array.from({ length: n }, (_, i) => i + 1));
      for (const [l, r] of sides) expect(l + r).toBe(n + 1);
    }
    expect(saddleStitch(12)[0]).toEqual({ front: [12, 1], back: [2, 11] });
    expect(saddleStitch(16)[3]).toEqual({ front: [10, 7], back: [8, 9] });
  });
  it('pads to a multiple of 4', () => {
    expect(padCount(13)).toBe(16);
    expect(padCount(8)).toBe(8);
    expect(padCount(0)).toBe(4);
    expect(bookletSides(6)).toHaveLength(4);
  });
});

describe('print profiles', () => {
  it('the PDF page is the trim plus bleed, with TrimBox and BleedBox inside it', () => {
    const b = printBoxes('comic');
    expect(b.media).toEqual({ width: (6.625 + 2 * BLEED_IN) * PT_PER_IN, height: (10.25 + 2 * BLEED_IN) * PT_PER_IN });
    expect(b.bleed).toEqual({ x: 0, y: 0, ...b.media });
    expect(b.trim).toEqual({ x: 9, y: 9, width: 6.625 * 72, height: 10.25 * 72 });
    const marked = printBoxes('digest', true);
    expect(marked.media.width).toBeCloseTo((5.5 + 0.25 + 0.5) * 72, 3);
    expect(marked.trim.x).toBeCloseTo(0.375 * 72, 3);
  });
  it('fills the trim when the art is within 6% of its shape, else places it whole', () => {
    const near = fitArt(2 / 3, 'comic');
    expect(near.mode).toBe('cover');
    expect(near.h).toBe(1);
    expect(near.w).toBeGreaterThan(1);
    const square = fitArt(1, 'comic');
    expect(square.mode).toBe('contain');
    expect(square.w).toBe(1);
    expect(square.h).toBeLessThan(1);
  });
  it('dpi = pixels / trim inches; Sharp ≥ 300, Good 200-299, May look soft under 200', () => {
    expect(qualityOf(300)).toBe('sharp');
    expect(qualityOf(250)).toBe('good');
    expect(qualityOf(199)).toBe('soft');
    expect(artDpi(1600, { w: 1 }, 'digest')).toBe(Math.round(1600 / 5.5));
  });
  it('plans the dpi against the WHOLE file: a short book at 300, a long one stepped down, never below 200, else refused', () => {
    const MB = 1024 * 1024;
    const book = (n: number, plates = 0) => [...Array.from({ length: n }, () => ({ kind: 'page' as const })), ...Array.from({ length: plates }, () => ({ kind: 'plate' as const })), { kind: 'notes' as const }];
    // A 24-page comic with its plates on a phone's budget: full size.
    const phone = planShopMemory('comic', book(24, 6), 256 * MB);
    expect(phone).toMatchObject({ dpi: 300, fits: true });
    expect(phone.bytes).toBeLessThanOrEqual(256 * MB);
    // The same pages ten times over: stepped down, still within the budget.
    const long = planShopMemory('comic', book(240), 768 * MB);
    expect(long.fits).toBe(true);
    expect(long.dpi).toBeLessThan(300);
    expect(long.dpi).toBeGreaterThanOrEqual(200);
    expect(long.bytes).toBeLessThanOrEqual(768 * MB);
    // More bytes than even 200 dpi allows: refused (the export says so before drawing anything).
    const refused = planShopMemory('comic', book(240), 256 * MB);
    expect(refused).toMatchObject({ dpi: 200, fits: false });
    expect(refused.bytes).toBeGreaterThan(256 * MB);
    // "My notes" pages cost nothing; a smaller trim needs fewer bytes and is offered when it fits.
    expect(planShopMemory('digest', book(24), 256 * MB).bytes).toBeLessThan(planShopMemory('comic', book(24), 256 * MB).bytes);
    expect(smallerTrimThatFits('comic', book(120), 320 * MB)).toBeDefined();
    expect(smallerTrimThatFits('comic', book(2000), 256 * MB)).toBeUndefined();
    // The booklet's own range (a home printer): 200 down to 150, plates kept as PNG.
    const home = planPrintMemory({ pages: book(16, 4), areaIn2: 42, budget: 256 * MB, target: 200, min: 150, plateAs: 'png' });
    expect(home).toMatchObject({ dpi: 200, fits: true });
  });
  it('starts home printing on the paper the region uses: Letter in the US and Canada, A4 elsewhere and when unknown', () => {
    expect(defaultPaperFor('en-US')).toBe('letter');
    expect(defaultPaperFor('fr-CA')).toBe('letter');
    expect(defaultPaperFor('en-GB')).toBe('a4');
    expect(defaultPaperFor('hi-IN')).toBe('a4');
    expect(defaultPaperFor('en')).toBe('a4');
    expect(defaultPaperFor(undefined)).toBe('a4');
  });
});

describe('the preflight', () => {
  const facts = (pxW: number, boxes = [{ x: 0.3, y: 0.3, w: 0.2, h: 0.1 }]) => ({ n: 1, pxW, aspect: 2 / 3, boxes });
  it('labels each page and suggests a smaller trim for a soft one', () => {
    expect(preflightPage(facts(2400), 'comic').label).toBe('Sharp');
    expect(preflightPage(facts(1500), 'comic').label).toBe('Good');
    const soft = preflightPage(facts(1150), 'comic');
    expect(soft.quality).toBe('soft');
    expect(soft.label).toBe('May look soft · try Digest');
  });
  it('flags lettering past the 0.25 in safe area', () => {
    expect(edgeCount(facts(2400), 'comic')).toBe(0);
    expect(edgeCount(facts(2400, [{ x: 0.005, y: 0.4, w: 0.2, h: 0.1 }]), 'comic')).toBe(1);
    expect(preflightPage(facts(2400, [{ x: 0.9, y: 0.95, w: 0.09, h: 0.04 }]), 'digest').edge).toBe(1);
  });
  it('says one truth line for the book', () => {
    expect(preflightBook([facts(1800)], 'digest').truth).toBe(`Print: Sharp at Digest size · ${RGB_NOTE}`);
    expect(preflightBook([facts(1500)], 'comic').truth).toBe(`Print: Good at Comic book size · ${RGB_NOTE}`);
    expect(preflightBook([facts(900)], 'square').truth).toContain('May look soft at Square size');
  });
});

describe('the Extras data', () => {
  it('normalizes and caps, and older docs normalize unchanged', () => {
    expect(normalizeExtras({ on: true, altCovers: Array.from({ length: 12 }, (_, i) => `a/${i}.webp`), notes: 'yes' })).toEqual({ on: true, altCovers: Array.from({ length: 8 }, (_, i) => `a/${i}.webp`) });
    expect(normalizeExtras({ altCovers: [] })).toBeUndefined();
    expect(normalizePrint({ trim: 'digest', marks: true, paper: 'letter', x: 1 })).toEqual({ trim: 'digest', marks: true, paper: 'letter' });
    expect(normalizePrint({ trim: 'poster' })).toBeUndefined();
    expect(normalizeReaderNote(`  ${'a'.repeat(300)} `)).toHaveLength(280);
    const old = releaseDoc(3);
    expect(normalizeDoc(JSON.parse(JSON.stringify(old)))).toEqual(normalizeDoc(old));
    expect('readerNote' in normalizeDoc(old).pages[0]).toBe(false);
    expect(normalizeDoc(old).release).toBeUndefined();
  });
  it('picks only studio art: earlier covers and drawn sheets, never an upload, never a handmade book', () => {
    const doc = extrasDoc();
    expect(coverCandidates(doc).map((c) => c.path)).toEqual([coverAsset(1).path, coverAsset(2).path]);
    expect(sketchCandidates(doc).map((c) => c.label)).toEqual(['Mira', 'Toma']);
    const upload = { ...doc, cover: { ...doc.cover, render: { ...doc.cover.render, history: [{ ...coverAsset(1), source: 'upload' as const }] } } };
    expect(coverCandidates(upload)).toEqual([]);
    expect(coverCandidates({ ...doc, handmade: {} as ComicDoc['handmade'] })).toEqual([]);
  });
  it('a sketch stays one when its character has new clothes: the pick is kept', () => {
    const doc = extrasDoc();
    const coat: ComicDoc = { ...doc, cast: doc.cast.map((c) => ({ ...c, sheet: { ...c.sheet, status: 'stale' as const } })) };
    expect(sketchCandidates(coat)).toEqual(sketchCandidates(doc));
    expect(prunedExtras(coat)?.sketches).toEqual(doc.release!.extras!.sketches);
  });
  it('a pick gone stale (the cover put back on the front, a character gone) is dropped, never a dead end', () => {
    const doc = extrasDoc();
    // Cover 1 goes back on the front: it is the current cover now, no longer an alternate one.
    const back = { ...doc, cover: { ...doc.cover, render: { ...doc.cover.render, asset: coverAsset(1), history: [coverAsset(2), coverAsset(3)] } } };
    const pruned = prunedExtras(back)!;
    expect(pruned.altCovers).toEqual([coverAsset(2).path]);
    expect(pruned.sketches).toEqual(doc.release!.extras!.sketches);
    // Every character leaves: the sketches list goes, and the summary no longer claims it.
    const noCast = { ...back, cast: [] };
    expect('sketches' in prunedExtras(noCast)!).toBe(false);
    expect(extrasSummary(noCast)).toBe('Alternate covers, Behind the pages');
    expect(prunedExtras({ ...doc, release: undefined })).toBeUndefined();
  });
  it('places the Extras after The End, notes in parts, and only while on', () => {
    const doc = extrasDoc();
    const kinds = bookSequence(doc).map((s) => s.kind);
    expect(kinds.indexOf('extras_covers')).toBeGreaterThan(Math.max(kinds.indexOf('end'), kinds.lastIndexOf('page')));
    if (kinds.includes('back_cover')) expect(kinds.indexOf('back_cover')).toBeGreaterThan(kinds.indexOf('extras_note'));
    expect(kinds.filter((k) => k.startsWith('extras_'))).toEqual(['extras_covers', 'extras_sketches', 'extras_note']);
    const off = { ...doc, release: { v: 1 as const, extras: { ...doc.release!.extras!, on: false } } };
    expect(bookSequence(off).some((s) => s.kind.startsWith('extras_'))).toBe(false);
    expect(readerNotesOf(off)).toEqual([]);
    expect(extrasOf(doc)?.notes.map((n) => n.n)).toEqual([2, 5]);
  });
  it('a reader note is published words only while the notes are on', () => {
    const doc = extrasDoc();
    expect(publishableText(doc)).toContain('three times before the lanterns');
    expect(publishableText(extrasDoc({ notes: false }))).not.toContain('three times before the lanterns');
  });
  it('ops keep the parts apart and undo exactly', () => {
    const doc = extrasDoc();
    const withCard = applyOps(doc, [{ op: 'release', card: { template: 'poster' } }]);
    expect(withCard.release?.extras?.on).toBe(true);
    const cleared = applyOps(withCard, [{ op: 'release', card: null }]);
    expect(cleared.release).toEqual({ v: 1, extras: doc.release!.extras });
    const print = applyOps(doc, [{ op: 'release_print', print: { trim: 'a5', marks: true } }]);
    expect(print.release?.print).toEqual({ trim: 'a5', marks: true });
    expect(applyOps(print, inverseOps(doc, [{ op: 'release_print', print: { trim: 'a5', marks: true } }])).release).toEqual(doc.release);
    const noExtras = applyOps(doc, [{ op: 'release_extras', extras: null }]);
    expect(noExtras.release).toBeUndefined();
    const note = applyOps(doc, [{ op: 'page', id: 'pg_2', patch: { readerNote: '' } }]);
    expect('readerNote' in note.pages[1]).toBe(false);
    const back = applyOps(note, inverseOps(doc, [{ op: 'page', id: 'pg_2', patch: { readerNote: '' } }]));
    expect(back.pages[1].readerNote).toBe(doc.pages[1].readerNote);
    expect(sheetPath(0)).toContain('sheet-0');
  });
});
