// PUB-4: the print-shop PDF, the home booklet and the readers' print gate (synthetic pages; no canvas, no network).
import { describe, expect, it, vi } from 'vitest';
import { PDFDocument } from '@cantoo/pdf-lib';
import { printBoxes } from '../../../shared/comic/release/print';
import { bleedGeometry, exportPrintPdf, mirrorBleed, mirrorIndex, padPages, type PrintPage, type PrintSource } from './printEdition';
import { exportBooklet } from './booklet';
import { downloadPublicPrint, DOWNLOADS_OFF } from './publicDownload';
import { blobBytes } from './zipExport';
import { releaseDoc } from '../../../shared/comic/release/__fixtures__/releaseDoc';

const PNG_1x1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const JPEG_1x1 =
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
const blob = (b64: string, type: string) => new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type });

const page = (i: number, watch?: { live: number; peak: number }): PrintPage => ({
  key: `p${i}`,
  label: `Page ${i}`,
  kind: 'page',
  aspect: 2 / 3,
  render: async () => {
    if (watch) {
      watch.live += 1;
      watch.peak = Math.max(watch.peak, watch.live);
      await new Promise((r) => setTimeout(r, 0));
      watch.live -= 1;
    }
    return { art: blob(JPEG_1x1, 'image/jpeg'), letters: blob(PNG_1x1, 'image/png') };
  }
});
const source = (n: number, extra: Partial<PrintSource> = {}, watch?: { live: number; peak: number }): PrintSource => ({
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
  it('a 240-page magazine renders one page at a time, under the memory budget, with honest progress', async () => {
    const watch = { live: 0, peak: 0 };
    const labels: string[] = [];
    const r = await exportPrintPdf(source(240, {}, watch), { trim: 'comic', composeBleed: compose, budget: 64 * 1024 * 1024, onProgress: (p) => labels.push(p.label), download: () => undefined });
    expect(watch.peak).toBe(1);
    expect(r.dpi).toBeLessThan(300);
    expect(r.pages).toBe(240);
    expect(labels).toContain('Page 7 of 240');
  }, 60_000);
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
    const pdf = await PDFDocument.load(await blobBytes(saved!));
    expect(pdf.getPage(0).getSize()).toEqual({ width: 11 * 72, height: 8.5 * 72 });
  });
});

describe('readers', () => {
  it('downloads off refuses print and booklet before anything is drawn', async () => {
    const doc = releaseDoc(2);
    const src = { publication: { allowDownload: false, languages: ['en'] }, doc, urls: {} };
    await expect(downloadPublicPrint(src, 'print')).rejects.toThrow(DOWNLOADS_OFF);
    await expect(downloadPublicPrint(src, 'booklet')).rejects.toThrow(DOWNLOADS_OFF);
  });
});
