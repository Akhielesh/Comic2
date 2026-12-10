// Page designs on every surface (LAY-4, page-compositions.md § Page designs): the reader's page view, the print
// document and the downloads draw the same plate (paper, furniture, words band) around the page as drawn, letter only
// the lines the band does not set, and a comic without a design takes exactly the old path. Synthetic docs only.

import { render } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComicDoc } from '../../../shared/comic/doc';
import { estimateMeasure } from '../../../shared/comic/lettering/layout';
import { PAPER_TONES } from '../../../shared/comic/composition/designs';
import { platePage, plateLayerMarkup, PLATE_W } from '../../../shared/comic/composition/plate';
import { fakePathUrl, framedDoc } from '../compose/__fixtures__/composeDocs';
import { fakeContext, fakeLayers, fakePath, type FakeCtx } from '../export/__fixtures__/fakeCanvas';
import { buildPrintHtml, collectPrintSheets } from '../export/printView';
import { renderPageToBlob } from '../export/rasterize';
import { ComicPageView } from './ComicPageView';
import { fitPlate } from './PagePlate';
import { fakeUrlFor, makeSampleDoc } from './__fixtures__/sampleDoc';

const designed = (id: 'editorial' | 'picturebook' | 'studio' = 'editorial', patch?: (d: ComicDoc) => void) =>
  makeSampleDoc((d) => {
    d.pageDesign = { id };
    patch?.(d);
  });

describe('the page view on its plate', () => {
  it('draws paper, the page in the live rect, then furniture and the words band; the band sets its lines once', () => {
    const doc = designed('editorial');
    const page = doc.pages[0];
    const { container } = render(<ComicPageView doc={doc} page={page} imageUrl={fakeUrlFor(page.render.asset)} />);
    const box = container.querySelector<HTMLElement>('[data-testid="comic-page"]')!;
    const plate = platePage(doc, page, 2 / 3)!;
    expect(Number(box.style.aspectRatio)).toBeCloseTo(plate.aspect, 3);
    const onPlate = container.querySelector<HTMLElement>('[data-testid="page-plate"]')!;
    expect(onPlate.dataset.design).toBe('editorial');
    const live = container.querySelector<HTMLElement>('[data-testid="page-live"]')!;
    expect(parseFloat(live.style.left)).toBeCloseTo(plate.live.x * 100, 3);
    expect(parseFloat(live.style.width)).toBeCloseTo(plate.live.w * 100, 3);
    // Paper under, furniture over, both hidden from assistive tech; the words are the page's own and are read.
    const layers = [...onPlate.children].map((el) => el.getAttribute('data-plate') || el.getAttribute('data-testid'));
    expect(layers).toEqual(['paper', 'page-live', 'furniture', 'words']);
    expect(onPlate.querySelector('svg[data-plate="paper"]')!.getAttribute('aria-hidden')).toBe('true');
    expect(onPlate.querySelector('svg[data-plate="furniture"]')!.getAttribute('aria-hidden')).toBe('true');
    const words = onPlate.querySelector('svg[data-plate="words"]')!;
    expect(words.getAttribute('aria-hidden')).toBeNull();
    // Editorial strips: the caption and the dialogue go to the band, name-tagged; the SFX stays in the art.
    const ids = new Set([...words.querySelectorAll('text')].map((t) => t.getAttribute('data-line-id')));
    expect([...ids].sort()).toEqual(['pg_1_l1', 'pg_1_l2', 'pg_1_l3', 'pg_1_l4']);
    expect(words.textContent).toContain('Old Delhi. Before the heat.');
    expect(live.textContent).not.toMatch(/old delhi/i);
    expect(live.textContent).toContain('GRAB');
  });

  it('hides the band from assistive tech when the reader reads its own transcript, and follows guided reading', () => {
    const doc = designed('editorial');
    const page = doc.pages[0];
    const { container } = render(
      <ComicPageView doc={doc} page={page} imageUrl={fakeUrlFor(page.render.asset)} letteringAriaHidden visibleLineIds={new Set(['pg_1_l1'])} />
    );
    const words = container.querySelector('svg[data-plate="words"]')!;
    expect(words.getAttribute('aria-hidden')).toBe('true');
    const shown = [...words.querySelectorAll('text')].filter((t) => t.getAttribute('opacity') !== '0').map((t) => t.getAttribute('data-line-id'));
    expect(new Set(shown)).toEqual(new Set(['pg_1_l1']));
  });

  it('extra layers sit in the live rect (page coordinates); the status overlay covers the whole box', () => {
    const doc = designed('studio');
    const page = doc.pages[0];
    const { container } = render(
      <ComicPageView doc={doc} page={page} imageUrl={fakeUrlFor(page.render.asset)} overlay={<i data-testid="status" />}>
        <b data-testid="extra" />
      </ComicPageView>
    );
    expect(container.querySelector('[data-testid="page-live"] [data-testid="extra"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="page-live"] [data-testid="status"]')).toBeNull();
    expect(container.querySelector('[data-testid="status"]')).not.toBeNull();
  });

  it('the editor, its guides and plain hosts draw the page as drawn; a comic without a design is unchanged', () => {
    const doc = designed('picturebook');
    const page = doc.pages[0];
    const url = fakeUrlFor(page.render.asset);
    for (const props of [{ editable: true }, { guides: true }, { plain: true }]) {
      const { container, unmount } = render(<ComicPageView doc={doc} page={page} imageUrl={url} {...props} />);
      expect(container.querySelector('[data-testid="page-plate"]')).toBeNull();
      unmount();
    }
    const legacy = makeSampleDoc();
    const a = render(<ComicPageView doc={legacy} page={legacy.pages[0]} imageUrl={url} />).container.innerHTML;
    const b = render(<ComicPageView doc={{ ...legacy, pageDesign: { id: 'classic' } }} page={legacy.pages[0]} imageUrl={url} />).container.innerHTML;
    expect(a).not.toContain('page-plate');
    expect(b).toBe(a);
  });

  it('a words-in-the-picture book keeps every line in the art (no band)', () => {
    const doc = designed('picturebook', (d) => (d.format.lettering = 'in_art'));
    const page = doc.pages[0];
    const { container } = render(<ComicPageView doc={doc} page={page} imageUrl={fakeUrlFor(page.render.asset)} />);
    expect(container.querySelector('[data-testid="page-plate"]')).not.toBeNull();
    expect(container.querySelector('svg[data-plate="words"]')).toBeNull();
  });

  it('fits the plate in a box a host forces to another shape (letterboxed, centred)', () => {
    const plate = { aspect: 0.5, live: { x: 0.1, y: 0.1, w: 0.8, h: 0.6 } };
    expect(fitPlate(plate, 400, 400)).toEqual({ x: 100, y: 0, w: 200, h: 400, liveW: 160, liveH: 240 });
    expect(fitPlate(plate, 200, 800)).toEqual({ x: 0, y: 200, w: 200, h: 400, liveW: 160, liveH: 240 });
  });
});

describe('the print document on its plate', () => {
  const html = (doc: ComicDoc) => {
    const { sheets, skipped } = collectPrintSheets(doc, fakeUrlFor);
    return { sheets, out: buildPrintHtml(doc, sheets, { skipped, measure: estimateMeasure, origin: 'https://studio.test', urlFor: fakeUrlFor }) };
  };

  it('sizes the page box to the plate, puts the page in the live rect and draws the same plate nodes', () => {
    const doc = designed('editorial');
    const { sheets, out } = html(doc);
    const sheet = sheets.find((s) => s.kind === 'page')!;
    const plate = platePage(doc, sheet.page!, sheet.aspect, { measure: estimateMeasure })!;
    expect(out).toContain(`data-plate="editorial"`);
    expect(out).toContain('<div class="live" style="left:');
    expect(out).toContain('.page > .live { position: absolute; }');
    expect(out).toContain(plateLayerMarkup(plate, 'under'));
    expect(out).toContain(plateLayerMarkup(plate, 'over'));
    // The band's lines are not lettered again as balloons over the art.
    const live = out.slice(out.indexOf('<div class="live"'), out.indexOf('data-plate="over"'));
    expect(live).not.toMatch(/OLD DELHI/);
    expect(live).toMatch(/GRAB/);
  });

  it('a book without a design prints exactly as before (no plate rules, no live rect)', () => {
    const { out } = html(makeSampleDoc());
    expect(out).not.toContain('class="live"');
    expect(out).not.toContain('.page > .live');
    expect(out).not.toContain('data-plate');
  });
});

describe('downloads on their plate', () => {
  let made: FakeCtx[] = [];
  beforeEach(() => {
    made = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      const f = fakeContext(this.width, this.height);
      made.push(f);
      return f.ctx as never;
    } as never);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, cb: BlobCallback, type?: string) {
      cb(new Blob([`${this.width}x${this.height}`], { type: type || 'image/png' }));
    });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(String(url), { status: 200, headers: { 'content-type': 'image/png' } })));
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async (blob: Blob) => {
        const url = await blob.text();
        const m = /-(\d+)x(\d+)\.png$/.exec(url);
        return { width: m ? Number(m[1]) : 1000, height: m ? Number(m[2]) : 1500, url, close: () => undefined };
      })
    );
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  const opts = { measure: estimateMeasure, makePath: fakePath, createLayer: fakeLayers().createLayer, urlForPath: fakePathUrl };
  const texts = (f: FakeCtx) => f.calls.filter((c) => c.name === 'fillText').map((c) => String(c.args[0]));

  it('a drawn page: paper first, the picture in the live rect, its balloons, then the plate words and page number', async () => {
    const doc = designed('editorial');
    const page = doc.pages[0];
    await renderPageToBlob(doc, page, fakeUrlFor(page.render.asset)!, opts);
    const f = made[0];
    const canvas = f.ctx.canvas as unknown as { width: number; height: number };
    const plate = platePage(doc, page, 2 / 3, { measure: estimateMeasure })!;
    expect(canvas.width).toBe(Math.round(1000 / plate.live.w));
    expect(canvas.width / canvas.height).toBeCloseTo(plate.aspect, 2);
    const fills = f.calls.filter((c) => c.name === 'fillRect');
    expect(fills[1].state.fillStyle).toBe(PAPER_TONES.white);
    const img = f.calls.find((c) => c.name === 'drawImage')!;
    const [, x, y, w] = img.args as number[];
    expect(x).toBeCloseTo(plate.live.x * canvas.width, 3);
    expect(y).toBeCloseTo(plate.live.y * canvas.height, 3);
    expect(w).toBeCloseTo(plate.live.w * canvas.width, 3);
    const all = texts(f);
    expect(all).toContain('1'); // the page number
    expect(all.join(' ')).toContain('Old Delhi.');
    expect(all.join(' ')).not.toMatch(/OLD DELHI/); // set once, in the band
    expect(all.join(' ')).toContain('GRAB');
  });

  it('a page shown in its frames is drawn inside the live rect, at the same resolution', async () => {
    const doc = framedDoc();
    doc.pageDesign = { id: 'studio' };
    const page = doc.pages[0];
    await renderPageToBlob(doc, page, fakeUrlFor(page.render.asset)!, opts);
    const f = made[0];
    const canvas = f.ctx.canvas as unknown as { width: number; height: number };
    const plate = platePage(doc, page, 2 / 3, { measure: estimateMeasure })!;
    expect(canvas.width).toBe(Math.round(page.render.asset!.w! / plate.live.w));
    const frames = f.calls.filter((c) => c.name === 'drawImage');
    expect(frames.length).toBeGreaterThan(0);
    for (const c of frames) expect(c.state.matrix[4]).toBeCloseTo(plate.live.x * canvas.width, 3);
    expect(texts(f)).toContain('1');
    expect(PLATE_W).toBe(1000);
  });
});
