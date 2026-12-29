// Page designs on every surface (LAY-4, page-compositions.md § Page designs): the reader's page view, the print
// document and the downloads draw the same plate (paper, furniture, words band) around the page as drawn, letter only
// the lines the band does not set, and a comic without a design takes exactly the old path. Synthetic docs only.

import { render } from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComicDoc, Page } from '../../../shared/comic/doc';
import { estimateMeasure } from '../../../shared/comic/lettering/layout';
import { PAPER_TONES } from '../../../shared/comic/composition/designs';
import { platePage, plateFocusBox, plateLayerMarkup, PLATE_W } from '../../../shared/comic/composition/plate';
import { panelBoxesFor } from '../../../shared/comic/pageGeometry';
import { fakePathUrl, framedDoc } from '../compose/__fixtures__/composeDocs';
import { StoryboardContext, type StoryboardPageProps } from '../confidence/storyboardContext';
import { fakeContext, fakeLayers, fakePath, type FakeCtx } from '../export/__fixtures__/fakeCanvas';
import { buildPrintHtml, collectPrintSheets, decoratePrintDocument } from '../export/printView';
import { renderPageToBlob } from '../export/rasterize';
import { FOLLOW_MAX_ZOOM } from '../immersive/BookStage';
import { cameraFor, spotlightRect } from '../immersive/guidedModel';
import { SlotContentView, type SlotImage } from '../immersive/ReaderSlot';
import type { ReaderItem } from '../reader/readerModel';
import { pageAspectOf } from './balloonGeometry';
import { ComicPageView } from './ComicPageView';
import { crowdedBands, fitPlate, itemAspect, itemPlate, screenPlate } from './PagePlate';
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

describe('the readers on the plate', () => {
  it('every reader gives a page on a plate the plate shape; a page without one, a cover and a plate page keep theirs', () => {
    const doc = designed('editorial');
    const page = doc.pages[0];
    const item = { kind: 'page' as const, page };
    const plate = screenPlate(doc, page, 2 / 3)!;
    expect(itemAspect(doc, item, 2 / 3)).toBeCloseTo(plate.aspect, 6);
    expect(itemAspect(doc, item, 2 / 3)).not.toBeCloseTo(2 / 3, 2);
    const legacy = makeSampleDoc();
    expect(itemAspect(legacy, { kind: 'page', page: legacy.pages[0] }, 2 / 3)).toBe(2 / 3);
    expect(itemAspect(doc, { kind: 'cover' }, 0.7)).toBe(0.7);
    expect(itemAspect(doc, { kind: 'plate' }, 0.7)).toBe(0.7);
    expect(itemAspect(doc, undefined, 0.7)).toBe(0.7);
    // A planned page in Storyboard mode reads on the plate around its own planned shape, whatever the slot's.
    const planned = itemPlate(doc, { kind: 'page', page, storyboard: true }, 1.5)!;
    expect(planned.aspect).toBeCloseTo(platePage(doc, page, pageAspectOf(doc, page), { measure: estimateMeasure })!.aspect, 2);
  });

  it('Read to me frames the band rows that set the panel being read, with the panel, inside the camera and the spotlight', () => {
    const doc = designed('editorial');
    const page = doc.pages[0];
    const plate = platePage(doc, page, 2 / 3, { measure: estimateMeasure })!;
    const routed = new Set(plate.routed);
    const i = page.panels.findIndex((p) => p.lines.some((l) => routed.has(l.id)));
    expect(i).toBeGreaterThanOrEqual(0);
    const ids = page.panels[i].lines.map((l) => l.id).filter((id) => routed.has(id));
    const panel = panelBoxesFor(doc, page)[i];
    const focus = plateFocusBox(plate, panel, ids);
    // Where the page box sits on screen at fit, and the viewport around it.
    const pageRect = { x: 40, y: 30, w: 600, h: 600 / plate.aspect };
    const vw = 680;
    const vh = pageRect.h + 60;
    const cam = cameraFor({ box: focus }, pageRect, vw, vh, { maxZoom: FOLLOW_MAX_ZOOM });
    const spot = spotlightRect(focus, pageRect, cam);
    const toScreenY = (py: number) => (pageRect.y + (py / plate.h) * pageRect.h) * cam.s + cam.ty;
    const rows = plate.nodes.filter((n) => n.kind === 'text' && n.part === 'words' && !!n.lineId && ids.includes(n.lineId));
    expect(rows.length).toBeGreaterThan(0);
    for (const n of rows) {
      if (n.kind !== 'text') continue;
      const top = toScreenY(n.y - n.px);
      const bottom = toScreenY(n.y);
      expect(top).toBeGreaterThanOrEqual(spot.y - 0.5);
      expect(bottom).toBeLessThanOrEqual(spot.y + spot.h + 0.5);
      expect(top).toBeGreaterThanOrEqual(-0.5);
      expect(bottom).toBeLessThanOrEqual(vh + 0.5);
    }
    // The panel itself, in the live rect, is in the spotlight too.
    const live = plateFocusBox(plate, panel, []);
    expect(live.y).toBeCloseTo(plate.live.y + panel.y * plate.live.h, 6);
    expect(focus.y).toBeLessThanOrEqual(live.y);
    expect(focus.y + focus.h).toBeGreaterThanOrEqual(live.y + live.h);
    // Framing the panel alone (the old box) leaves the words it is reading out of the light.
    const alone = spotlightRect(live, pageRect, cameraFor({ box: live }, pageRect, vw, vh, { maxZoom: FOLLOW_MAX_ZOOM }));
    const shade = cameraFor({ box: live }, pageRect, vw, vh, { maxZoom: FOLLOW_MAX_ZOOM });
    const lowest = Math.max(...rows.map((n) => (n.kind === 'text' ? n.y : 0)));
    expect((pageRect.y + (lowest / plate.h) * pageRect.h) * shade.s + shade.ty).toBeGreaterThan(alone.y + alone.h);
  });

  it('a planned page in Storyboard mode sits on its plate: paper, the page in the live rect, then the band with its lines', () => {
    const doc = designed('editorial');
    const page = doc.pages[0];
    const item: ReaderItem = { key: page.id, kind: 'page', label: 'Page 1', page, storyboard: true };
    const plate = itemPlate(doc, item, 2 / 3)!;
    const drawn: Page[] = [];
    const Planned: React.FC<StoryboardPageProps> = (p) => {
      drawn.push(p.page);
      return <i data-testid="planned-page" />;
    };
    const { container } = render(
      <StoryboardContext.Provider value={{ Page: Planned, onPanel: () => undefined }}>
        <SlotContentView
          doc={doc}
          content={{ kind: 'item', index: 0 }}
          reduced={false}
          items={[item]}
          width={600}
          height={600 / plate.aspect}
          contentAspect={plate.aspect}
          img={{} as SlotImage}
          prio="now"
          paper
          letteringAriaHidden={false}
        />
      </StoryboardContext.Provider>
    );
    const root = container.querySelector<HTMLElement>('[data-storyboard]')!;
    expect(root.dataset.design).toBe('editorial');
    const layers = [...root.children].map((el) => el.getAttribute('data-plate') || el.getAttribute('data-testid'));
    expect(layers).toEqual(['paper', 'storyboard-live', 'furniture', 'words']);
    const live = container.querySelector<HTMLElement>('[data-testid="storyboard-live"]')!;
    expect(parseFloat(live.style.top)).toBeCloseTo(plate.live.y * 100, 3);
    expect(live.querySelector('[data-testid="planned-page"]')).not.toBeNull();
    // The band sets its lines; the planned page does not letter them again.
    const words = root.querySelector('svg[data-plate="words"]')!;
    expect(words.textContent).toContain('Old Delhi. Before the heat.');
    const left = new Set(drawn[drawn.length - 1].panels.flatMap((p) => p.lines.map((l) => l.id)));
    for (const id of plate.routed) expect(left.has(id)).toBe(false);
  });
});

describe('crowded words under the art', () => {
  const long = 'The little fox walked all the way through the tall grass and over the river and past the old mill. ';

  it('names nothing on a quiet book, or on a design with balloons', () => {
    expect(crowdedBands(designed('picturebook'))).toEqual([]);
    expect(crowdedBands(designed('studio', (d) => (d.pages[0].panels[0].lines[0].text = long.repeat(14))))).toEqual([]);
  });

  it("names a page whose own words are crowded, and a page crowded only in an edition's longer translation", () => {
    const doc = designed('picturebook', (d) => {
      d.pages[0].panels[0].lines[0].text = long.repeat(14);
      const target = d.pages[1].panels[0].lines[0];
      d.i18n = {
        editions: {
          es: { lang: 'es', lines: { [target.id]: { text: long.repeat(14), status: 'machine', sourceHash: '', at: 0 } }, balloons: {}, register: 'everyday' }
        },
        glossary: []
      };
    });
    const own = doc.format.language;
    const list = crowdedBands(doc);
    expect(list).toContainEqual({ pageId: doc.pages[0].id, n: 1, lang: own });
    expect(list).toContainEqual({ pageId: doc.pages[1].id, n: 2, lang: 'es' });
    expect(list.find((c) => c.n === 2 && c.lang === own)).toBeUndefined();
    // Page 1 reads the same (untranslated) words in Spanish: named once, as the comic's own.
    expect(list).toHaveLength(2);
    // One page only (the page editor's).
    expect(crowdedBands(doc, doc.pages[1].id)).toEqual([{ pageId: doc.pages[1].id, n: 2, lang: 'es' }]);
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

  it("paints a plated page's sheet with the design's paper, so the trim around a plate of another shape is paper", () => {
    const doc = designed('picturebook');
    const { out } = html(doc);
    const sheets = out.match(/<section class="sheet" data-kind="page"[^>]*>/g) ?? [];
    expect(sheets.length).toBeGreaterThan(0);
    for (const tag of sheets) expect(tag).toContain(`style="background:${PAPER_TONES.cream}"`);
    // A sheet without a plate keeps the white sheet of the stylesheet.
    expect(html(makeSampleDoc()).out).not.toContain('<section class="sheet" data-kind="page" data-label="Page 1" style=');
  });

  it('a picture whose real shape differs from the recorded one is plated again around it, never stretched', () => {
    const doc = designed('picturebook', (d) => {
      for (const p of d.pages) if (p.render.asset) p.render.asset = { ...p.render.asset, w: undefined, h: undefined };
    });
    const { out } = html(doc);
    const root = new DOMParser().parseFromString(out, 'text/html');
    const pageEl = root.querySelector<HTMLElement>('.page[data-plate]')!;
    const img = pageEl.querySelector<HTMLImageElement>('.live > img')!;
    Object.defineProperty(img, 'naturalWidth', { value: 1200 });
    Object.defineProperty(img, 'naturalHeight', { value: 900 });
    const page = doc.pages.find((p) => p.id === pageEl.dataset.key)!;
    const before = platePage(doc, page, Number(pageEl.dataset.aspect), { measure: estimateMeasure })!;
    decoratePrintDocument(root, doc, estimateMeasure);
    const real = platePage(doc, page, 4 / 3, { measure: estimateMeasure })!;
    expect(real.live.h).not.toBeCloseTo(before.live.h, 2);
    expect(Number(pageEl.dataset.aspect)).toBeCloseTo(4 / 3, 3);
    const live = pageEl.querySelector<HTMLElement>(':scope > .live')!;
    expect(parseFloat(live.style.top)).toBeCloseTo(real.live.y * 100, 2);
    expect(parseFloat(live.style.height)).toBeCloseTo(real.live.h * 100, 2);
    expect(pageEl.querySelectorAll(':scope > svg[data-plate="under"]')).toHaveLength(1);
    expect(pageEl.querySelectorAll(':scope > svg[data-plate="over"]')).toHaveLength(1);
    expect(pageEl.querySelector(':scope > svg[data-plate="over"]')!.getAttribute('viewBox')).toBe(`0 0 ${real.w} ${real.h}`);
    expect([...pageEl.children].map((el) => el.getAttribute('data-plate') ?? el.className)).toEqual(['under', 'live', 'over']);
    // Again: nothing changes (idempotent).
    const html1 = pageEl.outerHTML;
    decoratePrintDocument(root, doc, estimateMeasure);
    expect(pageEl.outerHTML).toBe(html1);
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
