// PUB-4: the print-shop PDF, the home booklet and the readers' print gate (synthetic pages; no canvas, no network).
import { describe, expect, it, vi } from 'vitest';
import { PDFDocument } from '@cantoo/pdf-lib';
import { planShopMemory, printBoxes } from '../../../shared/comic/release/print';
import { bleedGeometry, exportPrintPdf, mirrorBleed, mirrorIndex, padPages, type PrintPage, type PrintSource } from './printEdition';
import { exportBooklet, HOME_DPI } from './booklet';
import { zipMemoryBudget } from './zipMemory';
import { doneBooklet, doneShop } from '../share/printRun';
import { downloadPublicPrint, DOWNLOADS_OFF } from './publicDownload';
import { blobBytes } from './zipExport';
import { releaseDoc } from '../../../shared/comic/release/__fixtures__/releaseDoc';

const PNG_1x1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const JPEG_1x1 =
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
const blob = (b64: string, type: string) => new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type });

const page = (i: number, watch?: { live: number; peak: number; calls?: number }): PrintPage => ({
  key: `p${i}`,
  label: `Page ${i}`,
  kind: 'page',
  aspect: 2 / 3,
  render: async () => {
    if (watch) {
      watch.calls = (watch.calls ?? 0) + 1;
      watch.live += 1;
      watch.peak = Math.max(watch.peak, watch.live);
      await new Promise((r) => setTimeout(r, 0));
      watch.live -= 1;
    }
    return { art: blob(JPEG_1x1, 'image/jpeg'), letters: blob(PNG_1x1, 'image/png') };
  }
});
const source = (n: number, extra: Partial<PrintSource> = {}, watch?: { live: number; peak: number; calls?: number }): PrintSource => ({
  title: 'The Lantern Thief',
  fileStem: 'the-lantern-thief',
  lang: 'en',
  pages: Array.from({ length: n }, (_, i) => page(i + 1, watch)),
  skipped: [],
  ...extra
});
const compose = vi.fn(async () => blob(JPEG_1x1, 'image/jpeg'));

describe('the bleed', () => {
  it('mirrors each edge strip into the bleed, pixel for pixel', () => {
    const w = 10;
    const h = 8;
    const b = 2;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) data[(y * w + x) * 4] = y * 16 + x; // a distinct value per pixel
    mirrorBleed(data, w, h, b);
    const at = (x: number, y: number) => data[(y * w + x) * 4];
    // Left bleed column 1 equals trim column 2 (the edge), column 0 equals column 3; right side the same in a mirror.
    for (let y = b; y < h - b; y += 1) {
      expect(at(1, y)).toBe(at(2, y));
      expect(at(0, y)).toBe(at(3, y));
      expect(at(w - 2, y)).toBe(at(w - 3, y));
      expect(at(w - 1, y)).toBe(at(w - 4, y));
    }
    // Top and bottom rows, and a corner (mirrored both ways).
    expect(at(4, 1)).toBe(at(4, 2));
    expect(at(4, h - 1)).toBe(at(4, h - 4));
    expect(at(0, 0)).toBe(at(3, 3));
    expect(mirrorIndex(5, 2, 10)).toBe(5);
  });
  it('sizes the canvas as trim plus bleed and places the art on the trim', () => {
    const g = bleedGeometry(2 / 3, 'digest', 300);
    expect(g.bleed).toBe(Math.round(0.125 * 300));
    expect(g.width).toBe(Math.round(5.5 * 300) + 2 * g.bleed);
    expect(g.trim).toEqual({ x: g.bleed, y: g.bleed, w: Math.round(5.5 * 300), h: Math.round(8.5 * 300) });
  });
});

describe('the print-shop PDF', () => {
  it('every page is trim plus bleed with its TrimBox and BleedBox, padded to fours before a back cover', async () => {
    let saved: Blob | null = null;
    const src = source(6, { lastIsBack: true });
    src.pages[5] = { ...src.pages[5], label: 'Back cover' };
    const r = await exportPrintPdf(src, { trim: 'comic', composeBleed: compose, download: (b) => (saved = b) });
    expect(r.pages).toBe(8);
    expect(r.padded).toBe(2);
    const pdf = await PDFDocument.load(await blobBytes(saved!));
    expect(pdf.getPageCount()).toBe(8);
    const boxes = printBoxes('comic');
    for (const p of pdf.getPages()) {
      expect(p.getSize()).toEqual({ width: boxes.media.width, height: boxes.media.height });
      const trim = p.getTrimBox();
      expect([trim.x, trim.y, trim.width, trim.height]).toEqual([boxes.trim.x, boxes.trim.y, boxes.trim.width, boxes.trim.height]);
      const bleed = p.getBleedBox();
      expect([bleed.width, bleed.height]).toEqual([boxes.bleed.width, boxes.bleed.height]);
    }
  });
  it('crop marks add room around the bleed', async () => {
    let saved: Blob | null = null;
    await exportPrintPdf(source(4), { trim: 'square', marks: true, composeBleed: compose, download: (b) => (saved = b) });
    const pdf = await PDFDocument.load(await blobBytes(saved!));
    expect(pdf.getPage(0).getSize().width).toBeCloseTo(printBoxes('square', true).media.width, 2);
  });
  it('a 240-page magazine is planned as a whole file on the device budget: a phone refuses in words before drawing, a computer prints it one page at a time at a lower dpi', async () => {
    const phone = zipMemoryBudget({ coarse: true });
    const computer = zipMemoryBudget({});
    // A phone: the whole file would not fit even at 200 dpi, so nothing is drawn and the refusal says what to do.
    const tried = { live: 0, peak: 0, calls: 0 };
    const refusal = exportPrintPdf(source(240, { collection: true }, tried), { trim: 'comic', composeBleed: compose, budget: phone, download: () => undefined });
    await expect(refusal).rejects.toMatchObject({ code: 'too_big' });
    await expect(refusal).rejects.toThrow(/This magazine is too big to print on this device \(240 pages would need about [\d,]+ MB of memory\)\..*each story from its own page.*use a computer\./);
    expect(tried.calls).toBe(0);
    // A computer: the plan holds the whole file within the budget, under 300 dpi and never below 200.
    const plan = planShopMemory('comic', source(240).pages, computer);
    expect(plan.fits).toBe(true);
    expect(plan.bytes).toBeLessThanOrEqual(computer);
    expect(plan.dpi).toBeGreaterThanOrEqual(200);
    expect(plan.dpi).toBeLessThan(300);
    const watch = { live: 0, peak: 0, calls: 0 };
    const labels: string[] = [];
    const r = await exportPrintPdf(source(240, { collection: true }, watch), { trim: 'comic', composeBleed: compose, budget: computer, onProgress: (p) => labels.push(p.label), download: () => undefined });
    expect(watch.peak).toBe(1);
    expect(watch.calls).toBe(240);
    expect(r.dpi).toBe(plan.dpi);
    expect(r.pages).toBe(240);
    expect(labels).toContain('Page 7 of 240');
    expect(doneShop(r)).toContain(`Drawn at ${plan.dpi} dpi to fit this device’s memory.`);
    // A short book on the same phone prints at full size and says nothing about memory.
    const short = await exportPrintPdf(source(24), { trim: 'comic', composeBleed: compose, budget: phone, download: () => undefined });
    expect(short.dpi).toBe(300);
    expect(doneShop(short)).not.toContain('dpi');
  }, 60_000);
  it('a book too big for the device names a smaller size that fits', async () => {
    const MB = 1024 * 1024;
    await expect(exportPrintPdf(source(120), { trim: 'comic', composeBleed: compose, budget: 200 * MB, download: () => undefined })).rejects.toThrow(/^This book is too big to print on this device \(120 pages would need about [\d,]+ MB of memory\)\. Print it at A5 size or use a computer\.$/);
  });
  it('Cancel stops at once', async () => {
    const ctl = new AbortController();
    ctl.abort();
    await expect(exportPrintPdf(source(4), { trim: 'comic', composeBleed: compose, signal: ctl.signal, download: () => undefined })).rejects.toThrow(/cancelled/i);
  });
  it('pads with My notes before the back cover', () => {
    const pages = padPages(source(5).pages, 4, true);
    expect(pages.map((p) => p.kind)).toEqual(['page', 'page', 'page', 'page', 'notes', 'notes', 'notes', 'page']);
  });
});

describe('the home booklet', () => {
  it('prints two pages a side in saddle-stitch order on landscape paper', async () => {
    let saved: Blob | null = null;
    const r = await exportBooklet(source(8), { paper: 'letter', download: (b) => (saved = b) });
    expect(r.sides).toBe(4);
    expect(r.sheets).toBe(2);
    expect(r.dpi).toBe(HOME_DPI);
    const pdf = await PDFDocument.load(await blobBytes(saved!));
    expect(pdf.getPage(0).getSize()).toEqual({ width: 11 * 72, height: 8.5 * 72 });
  });
  it('plans the whole booklet against the device budget: stepped down when it must be, refused in words before drawing when even 150 dpi is too much', async () => {
    const MB = 1024 * 1024;
    const tried = { live: 0, peak: 0, calls: 0 };
    const refusal = exportBooklet(source(240, { collection: true }, tried), { paper: 'a4', budget: 64 * MB, download: () => undefined });
    await expect(refusal).rejects.toMatchObject({ code: 'too_big' });
    await expect(refusal).rejects.toThrow(/This magazine is too big to print on this device/);
    expect(tried.calls).toBe(0);
    const r = await exportBooklet(source(240), { paper: 'a4', budget: 200 * MB, download: () => undefined });
    expect(r.dpi).toBeLessThan(HOME_DPI);
    expect(r.dpi).toBeGreaterThanOrEqual(150);
    expect(doneBooklet(r)).toContain(`Drawn at ${r.dpi} dpi`);
  }, 60_000);
});

describe('readers', () => {
  it('downloads off refuses print and booklet before anything is drawn', async () => {
    const doc = releaseDoc(2);
    const src = { publication: { allowDownload: false, languages: ['en'] }, doc, urls: {} };
    await expect(downloadPublicPrint(src, 'print')).rejects.toThrow(DOWNLOADS_OFF);
    await expect(downloadPublicPrint(src, 'booklet')).rejects.toThrow(DOWNLOADS_OFF);
  });
});
