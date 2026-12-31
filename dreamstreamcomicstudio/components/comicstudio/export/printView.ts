// Print / PDF export (lettering.md §6.3).
//
// Opens a print-ready document in a new window: one comic sheet per page (@page at the book's trim,
// zero margin) in reading order — cover, title page, pages, "The End", back cover. Each page is the
// full-resolution art plus ONE inline SVG of its lettering, drawn from the shared engine's plans
// (`planLettering` → `letteringSvgMarkup`) and measured in the opener after the exact faces loaded —
// so "Save as PDF" keeps crisp vector lettering that matches the board line for line. The print
// window gets the same self-hosted faces (`fontFaceCss`), script faces included; nothing comes from a third party.
// Every author text is escaped (SVG text nodes and attributes), and only http(s)/blob/data-image URLs
// are ever written into the document.
//
// A page that composes (shown in its panel frames, or carrying overlays) gets ONE more inline SVG drawn from the page
// node tree (compose/pageNodes.ts, the tree the board draws): in panels mode it replaces the <img> (paper, frames,
// borders, overlays); in page mode it holds the overlays over the <img>. Guide-only overlays never print. Every other
// page is written exactly as before (compose/legacyGolden.test.tsx). A picture whose link isn't signed yet is left
// out and said so in the bar's "Not included" list (and PrintResult.skipped); the effect drawings load before the
// document is written.
//
// A page design (LAY-4, page-compositions.md § Page designs) prints the page on its plate: the page box takes the
// plate's shape, the paper is one SVG under the page, the page (picture, frames, balloons) sits in the plate's live rect
// exactly as above, and the running head, page number and words band are one SVG over it — the nodes the reader and the
// downloads draw (shared/comic/composition/plate.ts). A book without a design prints byte for byte as before.

import type { ComicDoc, Page } from '../../../shared/comic/doc';
import { estimateMeasure, planLettering, type LetterPlan, type Measure } from '../../../shared/comic/lettering/layout';
import { FONT_REGISTRY, fontsForDoc } from '../../../shared/comic/lettering/fonts';
import type { FontId } from '../../../shared/comic/lettering/style';
import { appDir, appLanguage } from '../../../shared/appLanguage';
import { dirOf } from '../../../shared/comic/languages';
import { fieldLanguage } from '../reader/readerModel';
import { libAssetUrl } from '../../../shared/comic/assets/index';
import { pageComposes } from '../../../shared/comic/panelize/compose';
import { platePage, plateLayerMarkup, withoutBandLines, type Plate } from '../../../shared/comic/composition/plate';
import { composeScene, composeSvgNodes, ensureFxDrawings, fxDrawingsPending } from '../compose/pageNodes';
import { fontFaceCss, preloadFontFiles } from '../lettering/fontLoader';
import { letteringSvgMarkup, nodesToMarkup } from '../lettering/svgMarkup';
import { plateLayout, type PlateKind } from '../timeline/plates';
import { coverTitleSvgMarkup, coverTitleText } from './coverTitle';
import { exportFaces, prepareExportFonts } from './fonts';
import { escapeHtml, safeImageUrl } from './html';
import { plateSvgMarkup } from './plateDraw';
import { collectExportSlots, localizedFor, trimAspectOf, type UrlFor as SlotUrlFor } from './sequence';

export { escapeHtml } from './html';
export type UrlFor = SlotUrlFor;

export interface PrintSheet {
  key: string;
  kind: 'cover' | 'page' | 'plate';
  label: string;
  /** Art URL (cover and pages). */
  imageUrl?: string;
  page?: Page;
  plate?: PlateKind;
  /** "Behind the pages" spans several plates: which one this sheet is. */
  part?: number;
  /** Width / height of the art. */
  aspect: number;
}

export interface PrintResult {
  pages: number;
  /** Pages left out, with the reason. */
  skipped: string[];
  /** Images that failed to load in the print window. */
  failedImages: string[];
  /** Set when a lettering face didn't load (the print may use a fallback face). */
  notice?: string;
}

export class PrintError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PrintError';
  }
}

/** Long edge of a printed sheet, in inches (US comic trim is 6.625 × 10.25). */
const SHEET_LONG_EDGE_IN = 10.5;
const CSS_PX_PER_IN = 96;

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** Physical sheet for an aspect ratio: the long edge is 10.5in. */
export const printPageSize = (aspect: number): { widthIn: number; heightIn: number } => {
  const a = aspect > 0 && Number.isFinite(aspect) ? aspect : 2 / 3;
  return a <= 1 ? { widthIn: round3(SHEET_LONG_EDGE_IN * a), heightIn: SHEET_LONG_EDGE_IN } : { widthIn: SHEET_LONG_EDGE_IN, heightIn: round3(SHEET_LONG_EDGE_IN / a) };
};

/** The largest box of `aspect` that fits a sheet (inches). */
export const fitBox = (sheetW: number, sheetH: number, aspect: number): { w: number; h: number } => {
  if (!(aspect > 0)) return { w: sheetW, h: sheetH };
  return aspect >= sheetW / sheetH ? { w: round3(sheetW), h: round3(sheetW / aspect) } : { w: round3(sheetH * aspect), h: round3(sheetH) };
};

/** What will print (reading order: cover, plates, drawn pages) and what can't yet. */
export const collectPrintSheets = (doc: ComicDoc, urlFor: UrlFor): { sheets: PrintSheet[]; skipped: string[] } => {
  const { slots, skipped } = collectExportSlots(doc, urlFor);
  const sheets: PrintSheet[] = [];
  for (const s of slots) {
    if (s.plate) {
      sheets.push({ key: s.key, kind: 'plate', label: s.label, plate: s.plate, aspect: trimAspectOf(doc), ...(s.part ? { part: s.part } : {}) });
      continue;
    }
    const url = safeImageUrl(s.url);
    if (!url) {
      skipped.push(`${s.label} (image link not ready yet)`);
      continue;
    }
    sheets.push({ key: s.key, kind: s.kind === 'cover' ? 'cover' : 'page', label: s.label, imageUrl: url, ...(s.page ? { page: s.page } : {}), aspect: s.aspect });
  }
  return { sheets, skipped };
};

export interface PrintHtmlOptions {
  skipped?: string[];
  /** Measure prepared after fonts loaded (default: registry estimates). */
  measure?: Measure;
  /** Origin the self-hosted font files are served from (the opener's). */
  origin?: string;
  /** Signed URL for a storage path (the back cover's art vignette). */
  urlFor?: UrlFor;
  /** The language the title is written in (the edition's when it translated it, else the source's): the bar says so. */
  titleLang?: string;
}

/**
 * Weights the print CSS declares for a script face (the set the Google CSS2 href asked for before PE-FONTS): regular
 * captions, bold dialogue, the shout preset and SFX. A CJK weight is about 124 unicode-range rules, so declaring all six
 * shipped weights would write about 0.5 MB of CSS per face into the print window. Latin and Pro faces keep every
 * shipped weight (a few rules each).
 */
const PRINT_SCRIPT_WEIGHTS = [400, 700, 800, 900];
const isScriptFace = (id: FontId): boolean => id.startsWith('noto-');

/** Faces the print document must declare: every resolved lettering face plus the plans' faces. */
const printFontIds = (doc: ComicDoc): FontId[] => {
  const ids = new Set<FontId>(fontsForDoc(doc));
  for (const f of exportFaces([doc]).faces) ids.add(f.id);
  return [...ids];
};

/** The sheet's note in the "Not included" list when a picture on its composed page had no link yet. */
export const pictureLeftOutNote = (label: string): string => `${label} (a picture wasn’t ready — it’s left out)`;
/** The sheet's note when its effects' drawings couldn't be loaded. */
export const effectsLeftOutNote = (label: string): string => `${label} (its effects weren’t ready — they’re left out)`;

const printScene = (doc: ComicDoc, page: Page, rasterUrl: string | undefined, opts: Pick<PrintHtmlOptions, 'urlFor'>, origin: string) =>
  composeScene(doc, page, {
    resolve: {
      rasterUrl,
      urlForPath: (path) => safeImageUrl(opts.urlFor?.(path)),
      libUrl: (ref) => (origin ? safeImageUrl(`${origin}${libAssetUrl(ref)}`) : undefined)
    }
  });

/**
 * The composed page's SVG (frames and/or overlays) for a print sheet, or '' for a page that does not compose. Every
 * picture URL is checked (safeImageUrl); stickers resolve against the opener's origin (the print window is blank).
 * `missing`: a picture had no URL, so the sheet prints without it (a blank frame, no overlay).
 */
const composedMarkup = (
  doc: ComicDoc,
  page: Page,
  rasterUrl: string | undefined,
  label: string,
  i: number,
  opts: PrintHtmlOptions,
  origin: string
): { markup: string; framed: boolean; missing: boolean } => {
  if (!pageComposes(page)) return { markup: '', framed: false, missing: false };
  const scene = printScene(doc, page, rasterUrl, opts, origin);
  const framed = scene.mode === 'panels';
  const a11y = framed ? ` role="img" aria-label="${escapeHtml(label)}"` : ' aria-hidden="true"';
  const body = nodesToMarkup(composeSvgNodes(scene, `cp${i}`));
  return {
    framed,
    missing: scene.missing.length > 0,
    markup: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 ${scene.H}" preserveAspectRatio="none" data-compose="${scene.mode}" style="overflow:hidden"${a11y}>${body}</svg>`
  };
};

/** Notes for the sheets that print without a picture (no link yet), in sheet order: what buildPrintHtml lists. */
export const printPicturesNotReady = (doc: ComicDoc, sheets: readonly PrintSheet[], opts: Pick<PrintHtmlOptions, 'urlFor' | 'origin'> = {}): string[] => {
  const origin = opts.origin ?? (typeof location !== 'undefined' ? location.origin : '');
  return sheets
    .filter((s) => s.kind === 'page' && s.page && pageComposes(s.page) && printScene(doc, s.page, safeImageUrl(s.imageUrl), opts, origin).missing.length > 0)
    .map((s) => pictureLeftOutNote(s.label));
};

/** A plate layer as its own SVG over the whole page box (under: the paper; over: furniture and the words band). */
const plateSvg = (plate: Plate, layer: 'under' | 'over'): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${plate.w} ${plate.h}" preserveAspectRatio="none" data-plate="${layer}"${layer === 'under' ? ' aria-hidden="true"' : ''}>${plateLayerMarkup(plate, layer)}</svg>`;

const pct = (n: number) => Math.round(n * 100000) / 1000;

/** The page as drawn (`inner`) on its plate: paper, the page in the live rect, then furniture and words. */
const platedMarkup = (plate: Plate, inner: string): string =>
  `${plateSvg(plate, 'under')}<div class="live" style="left:${pct(plate.live.x)}%;top:${pct(plate.live.y)}%;width:${pct(plate.live.w)}%;height:${pct(plate.live.h)}%">${inner}</div>${plateSvg(plate, 'over')}`;

/** The plate's paper tone (its first node), for the sheet around it. A page number alone brings no paper: nothing. */
const plateBg = (plate: Plate): string => {
  const paper = plate.nodes.find((n) => n.kind === 'rect' && n.part === 'paper');
  if (!paper) return '';
  return paper?.kind === 'rect' && /^#[0-9a-f]{3,8}$/i.test(paper.fill) ? paper.fill : '#fff';
};

/** Only a document with a plated page carries these rules (a book without a design prints byte for byte as before). */
const PLATE_CSS = `
.page > .live { position: absolute; }
.live > img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: fill; display: block; }
.live > svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }`;

/** Lettering plans for a page sheet (overlay comics only). */
const pagePlans = (doc: ComicDoc, page: Page, aspect: number, measure: Measure): LetterPlan[] =>
  doc.format.lettering === 'overlay' ? planLettering(doc, page, aspect, measure) : [];

/** The print document (pure: string in, string out). */
export const buildPrintHtml = (doc: ComicDoc, sheets: PrintSheet[], opts: PrintHtmlOptions = {}): string => {
  const measure = opts.measure ?? estimateMeasure;
  const { widthIn, heightIn } = printPageSize(trimAspectOf(doc));
  // The document is the app's (English: the bar, "N pages", Print, the status and each sheet's name); the comic's own
  // words say their language: the lettering per balloon, the cover title per block, and the title in the bar.
  const lang = doc.format.language || 'en';
  const titleLang = opts.titleLang || lang;
  const titleText = doc.cover.title || doc.brief.title || 'Comic';
  const title = escapeHtml(titleText);
  const origin = opts.origin ?? (typeof location !== 'undefined' ? location.origin : '');
  const ids = printFontIds(doc);
  const faceCss = origin
    ? [fontFaceCss(ids.filter((id) => !isScriptFace(id)), origin), fontFaceCss(ids.filter(isScriptFace), origin, PRINT_SCRIPT_WEIGHTS)].filter(Boolean).join('\n')
    : '';
  // A standalone print document: the app's --ds-* tokens do not exist here, so the bar's print button
  // spells the Atlas light ink (#0a0a0a, --ds-ink) and the 8 px control radius (--ds-radius-control).
  const css = `
@page { size: ${widthIn}in ${heightIn}in; margin: 0; }
* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
html, body { margin: 0; padding: 0; background: #e9e7e1; }
body { font-family: system-ui, -apple-system, "Segoe UI", sans-serif; color: #1a1915; }
.bar { position: sticky; top: 0; z-index: 10; display: flex; gap: 12px; align-items: center; flex-wrap: wrap; padding: 10px 16px; background: rgba(250,249,245,0.96); border-bottom: 1px solid rgba(0,0,0,0.1); font-size: 13px; }
.bar strong { font-weight: 600; overflow-wrap: anywhere; }
.bar button { font: inherit; font-weight: 600; color: #fff; background: #0a0a0a; border: 0; border-radius: 8px; min-height: 44px; padding: 7px 16px; cursor: pointer; }
.bar .muted { color: #6e6a60; overflow-wrap: anywhere; }
.sheet { position: relative; width: ${widthIn}in; height: ${heightIn}in; margin: 18px auto; overflow: hidden; background: #fff; box-shadow: 0 4px 24px rgba(0,0,0,0.18); break-after: page; page-break-after: always; }
.sheet:last-of-type { break-after: auto; page-break-after: auto; }
.frame { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; }
.page { position: relative; flex: none; }
.page > img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: fill; display: block; }
.page > svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
.plate > svg { display: block; width: 100%; height: 100%; }
@media print {
  html, body { background: #fff; }
  .bar { display: none; }
  .sheet { margin: 0; box-shadow: none; zoom: 1 !important; }
}`;
  const leftOut = [...(opts.skipped ?? [])];
  let plated = false;
  const body = sheets
    .map((s, i) => {
      const label = escapeHtml(s.label);
      if (s.kind === 'plate' && s.plate) {
        const layout = plateLayout(doc, s.plate, s.part ?? 0);
        const artUrl = layout.art ? safeImageUrl(opts.urlFor?.(layout.art.path)) : undefined;
        // Meet the cast: each figure's sheet through the same url resolver (a missing link keeps the calm frame).
        const figureUrl = (path: string) => safeImageUrl(opts.urlFor?.(path));
        return `<section class="sheet" data-kind="plate" data-label="${label}"><div class="frame plate">${plateSvgMarkup(layout, artUrl, `pl${i}`, figureUrl)}</div></section>`;
      }
      const plate = s.kind === 'page' && s.page ? platePage(doc, s.page, s.aspect, { measure }) : null;
      if (plate) plated = true;
      const box = fitBox(widthIn, heightIn, plate ? plate.aspect : s.aspect);
      const url = safeImageUrl(s.imageUrl);
      const alt = s.kind === 'cover' ? `Cover of ${titleText}` : s.label;
      let lettering = '';
      if (s.kind === 'page' && s.page) {
        // On a plate the band sets its lines; the balloons letter the rest over the live rect.
        const plans = pagePlans(doc, plate ? withoutBandLines(s.page, plate.routed) : s.page, s.aspect, measure);
        const artWidthIn = box.w * (plate ? plate.live.w : 1);
        if (plans.length) lettering = letteringSvgMarkup(plans, { aspect: s.aspect, widthPx: artWidthIn * CSS_PX_PER_IN, idPrefix: `pg${i}`, docLang: lang, ariaHidden: false });
      } else if (s.kind === 'cover') {
        lettering = coverTitleSvgMarkup(doc, s.aspect, measure);
      }
      const coverText = s.kind === 'cover' ? coverTitleText(doc, s.aspect, measure) : '';
      const composed = s.kind === 'page' && s.page ? composedMarkup(doc, s.page, url, alt, i, opts, origin) : { markup: '', framed: false, missing: false };
      if (composed.missing && !leftOut.includes(pictureLeftOutNote(s.label))) leftOut.push(pictureLeftOutNote(s.label));
      const img = url && !composed.framed ? `<img src="${escapeHtml(url)}" alt="${escapeHtml(coverText ? `${alt}: ${coverText}` : alt)}">` : '';
      const inner = `${img}${composed.markup}${lettering}`;
      const plateAttr = plate ? ` data-plate="${plate.design.id}"` : '';
      // A plated page's sheet is the design's paper edge to edge: the trim around a plate of another shape is paper too.
      const sheetPaper = plate && plateBg(plate) ? ` style="background:${plateBg(plate)}"` : '';
      return `<section class="sheet" data-kind="${s.kind}" data-label="${label}"${sheetPaper}><div class="frame"><div class="page" data-aspect="${round3(s.aspect)}" data-key="${escapeHtml(s.key)}"${plateAttr} style="width:${box.w}in;height:${box.h}in">${plate ? platedMarkup(plate, inner) : inner}</div></div></section>`;
    })
    .join('\n');
  const skipped = leftOut.length ? `<span class="muted">Not included: ${escapeHtml(leftOut.join(', '))}</span>` : '';
  return `<!doctype html>
<html lang="${appLanguage()}" dir="${appDir()}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>${faceCss}
${css}${plated ? PLATE_CSS : ''}</style>
</head>
<body>
<div class="bar"><strong lang="${escapeHtml(titleLang)}" dir="${dirOf(titleLang)}">${title}</strong><span class="muted">${sheets.length} ${sheets.length === 1 ? 'page' : 'pages'}</span><button type="button" id="cs-print">Print / Save as PDF</button><span id="cs-status" class="muted" role="status">Preparing pages…</span>${skipped}</div>
${body}
</body>
</html>`;
};

const num = (v: string | null | undefined): number | undefined => {
  if (v === null || v === undefined || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};

/**
 * After the images load: a page whose art turns out to have another shape than recorded (an old
 * asset without a size) gets its box refitted and its lettering re-planned at the real aspect, so
 * the balloons never drift off the art. Idempotent.
 */
export const decoratePrintDocument = (root: Document, doc: ComicDoc, measure: Measure = estimateMeasure): void => {
  const pages = new Map(doc.pages.map((p) => [p.id, p]));
  root.querySelectorAll<HTMLElement>('.sheet').forEach((sheet, i) => {
    const pageEl = sheet.querySelector<HTMLElement>('.page');
    // A page on its plate is plated again around the picture's real shape (never stretched into the recorded one).
    if (pageEl?.dataset.plate) {
      replateSheet(sheet, pageEl, pages.get(pageEl.dataset.key || ''), doc, measure, i);
      return;
    }
    const img = pageEl?.querySelector('img');
    if (!pageEl || !img || !(img.naturalWidth > 0 && img.naturalHeight > 0)) return;
    const real = img.naturalWidth / img.naturalHeight;
    const planned = num(pageEl.dataset.aspect) ?? real;
    if (Math.abs(Math.log(real / planned)) <= 0.01) return;
    const rect = sheet.getBoundingClientRect();
    // The page box's own width (the lettering's outline floor scales with it), not the sheet's.
    let boxWidthPx = 0;
    if (rect.width > 0 && rect.height > 0) {
      const box = fitBox(rect.width, rect.height, real);
      pageEl.style.width = `${box.w}px`;
      pageEl.style.height = `${box.h}px`;
      boxWidthPx = box.w;
    }
    pageEl.dataset.aspect = String(round3(real));
    // The lettering is re-planned at the real aspect; a composed page's overlays (svg[data-compose]) stay.
    pageEl.querySelector(':scope > svg:not([data-compose])')?.remove();
    const page = pages.get(pageEl.dataset.key || '');
    const kind = sheet.dataset.kind;
    let markup = '';
    if (kind === 'page' && page) {
      const plans = pagePlans(doc, page, real, measure);
      if (plans.length) markup = letteringSvgMarkup(plans, { aspect: real, widthPx: boxWidthPx || 672, idPrefix: `pgd${i}`, docLang: doc.format.language, ariaHidden: false });
    } else if (kind === 'cover') markup = coverTitleSvgMarkup(doc, real, measure);
    if (markup) pageEl.insertAdjacentHTML('beforeend', markup);
  });
};

/**
 * A plated page whose picture turns out to have another shape than recorded: the plate is made again around the real
 * shape (its paper, live rect, furniture and band), the page box refitted to it and the balloons re-planned in the new
 * live rect. Idempotent (a page already at its real shape is left alone).
 */
const replateSheet = (sheet: HTMLElement, pageEl: HTMLElement, page: Page | undefined, doc: ComicDoc, measure: Measure, i: number): void => {
  const img = pageEl.querySelector<HTMLImageElement>('.live > img');
  if (!page || !img || !(img.naturalWidth > 0 && img.naturalHeight > 0)) return;
  const real = img.naturalWidth / img.naturalHeight;
  const planned = num(pageEl.dataset.aspect) ?? real;
  if (Math.abs(Math.log(real / planned)) <= 0.01) return;
  const plate = platePage(doc, page, real, { measure });
  const live = pageEl.querySelector<HTMLElement>(':scope > .live');
  if (!plate || !live) return;
  const rect = sheet.getBoundingClientRect();
  let boxWidthPx = 0;
  if (rect.width > 0 && rect.height > 0) {
    const box = fitBox(rect.width, rect.height, plate.aspect);
    pageEl.style.width = `${box.w}px`;
    pageEl.style.height = `${box.h}px`;
    boxWidthPx = box.w;
  }
  pageEl.dataset.aspect = String(round3(real));
  pageEl.querySelector(':scope > svg[data-plate="under"]')?.insertAdjacentHTML('afterend', plateSvg(plate, 'under'));
  pageEl.querySelector(':scope > svg[data-plate="under"]')?.remove();
  pageEl.querySelector(':scope > svg[data-plate="over"]')?.remove();
  pageEl.insertAdjacentHTML('beforeend', plateSvg(plate, 'over'));
  live.style.left = `${pct(plate.live.x)}%`;
  live.style.top = `${pct(plate.live.y)}%`;
  live.style.width = `${pct(plate.live.w)}%`;
  live.style.height = `${pct(plate.live.h)}%`;
  // The balloons are re-planned at the real aspect in the new live rect; a composed page's overlays stay.
  live.querySelector(':scope > svg:not([data-compose])')?.remove();
  const plans = pagePlans(doc, withoutBandLines(page, plate.routed), real, measure);
  if (plans.length)
    live.insertAdjacentHTML(
      'beforeend',
      letteringSvgMarkup(plans, { aspect: real, widthPx: (boxWidthPx || 672) * plate.live.w, idPrefix: `pgd${i}`, docLang: doc.format.language, ariaHidden: false })
    );
};

const waitForImages = (root: Document, timeoutMs: number): Promise<string[]> => {
  const imgs = Array.from(root.querySelectorAll('img'));
  const label = (img: HTMLImageElement) => img.closest<HTMLElement>('.sheet')?.dataset.label || img.alt || 'image';
  return Promise.all(
    imgs.map(
      (img) =>
        new Promise<string | null>((resolve) => {
          if (img.complete && img.naturalWidth > 0) return resolve(null);
          let settled = false;
          const done = (failed: boolean) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve(failed ? label(img) : null);
          };
          const timer = setTimeout(() => done(!(img.naturalWidth > 0)), timeoutMs);
          img.addEventListener('load', () => done(false), { once: true });
          img.addEventListener('error', () => done(true), { once: true });
        })
    )
  ).then((r) => r.filter((x): x is string => !!x));
};

/**
 * The pictures a composed page draws as SVG <image> (frames, overlays): an <img> preload of each distinct URL, bounded,
 * so printing waits for them as it does for the page images. Returns the labels of the sheets whose pictures failed.
 */
const waitForComposedPictures = (root: Document, timeoutMs: number): Promise<string[]> => {
  const byUrl = new Map<string, string>();
  root.querySelectorAll('svg[data-compose] image').forEach((el) => {
    const url = el.getAttribute('href') || el.getAttribute('xlink:href') || '';
    if (url && !byUrl.has(url)) byUrl.set(url, el.closest<HTMLElement>('.sheet')?.dataset.label || 'image');
  });
  const View = root.defaultView?.Image ?? (typeof Image !== 'undefined' ? Image : undefined);
  if (!byUrl.size || !View) return Promise.resolve([]);
  return Promise.all(
    [...byUrl].map(
      ([url, label]) =>
        new Promise<string | null>((resolve) => {
          const img = new View();
          let settled = false;
          const done = (failed: boolean) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve(failed ? label : null);
          };
          const timer = setTimeout(() => done(!(img.naturalWidth > 0)), timeoutMs);
          img.addEventListener('load', () => done(false), { once: true });
          img.addEventListener('error', () => done(true), { once: true });
          img.src = url;
        })
    )
  ).then((r) => [...new Set(r.filter((x): x is string => !!x))]);
};

/** Wait (bounded) until the print window has the faces the lettering draws with. */
const fontsReady = async (root: Document, doc: ComicDoc, timeoutMs: number) => {
  const fonts = (root as Document & { fonts?: FontFaceSet }).fonts;
  if (!fonts?.load) return;
  const loads = exportFaces([doc]).faces.flatMap((f) => {
    const family = FONT_REGISTRY[f.id]?.family;
    return family ? f.weights.map((w) => fonts.load(`${f.italic ? 'italic ' : ''}${w} 24px "${family}"`, f.sample || undefined).catch(() => [])) : [];
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([Promise.all(loads).then(() => fonts.ready), new Promise((resolve) => (timer = setTimeout(resolve, timeoutMs)))]);
  } catch {
    /* fall back to whatever loaded */
  } finally {
    if (timer) clearTimeout(timer);
  }
};

export interface OpenPrintOptions {
  /** Window to render into (tests); by default a new tab is opened. Must be opened in the click handler. */
  win?: Window | null;
  onStatus?: (status: string) => void;
  /** Per-image load timeout. */
  timeoutMs?: number;
  /** Print this edition of `doc` (localized here). Default: the doc as given. */
  lang?: string;
  /** Measure to plan with (default: prepared here after loading the faces). */
  measure?: Measure;
}

/** On a phone the on-screen preview zooms each sheet to the window width (print is unaffected). */
const fitSheetsToScreen = (win: Window) => {
  try {
    const avail = Math.max(200, (win.innerWidth || 0) - 16);
    win.document.querySelectorAll<HTMLElement>('.sheet').forEach((sheet) => {
      const w = sheet.offsetWidth;
      if (w > 0 && avail < w) sheet.style.setProperty('zoom', String(Math.round((avail / w) * 1000) / 1000));
    });
  } catch {
    /* a full-size preview still prints correctly */
  }
};

const PREPARING = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Preparing…</title></head><body style="font-family:system-ui,sans-serif;padding:24px;color:#1a1915;background:#faf9f5">Preparing your pages…</body></html>`;

/**
 * Open the print view and start printing. Call it directly from a click handler: the window opens
 * synchronously, before any await, so pop-up blockers allow it; fonts load while it shows "Preparing".
 */
export async function openPrintView(doc: ComicDoc, urlFor: UrlFor, opts: OpenPrintOptions = {}): Promise<PrintResult> {
  const book = localizedFor(doc, opts.lang);
  const { sheets, skipped } = collectPrintSheets(book, urlFor);
  if (!sheets.some((s) => s.kind !== 'plate')) {
    const firstPage = skipped.find((s) => s.startsWith('Page'));
    throw new PrintError(firstPage ? `Nothing printable yet — ${firstPage.toLowerCase()}.` : 'Nothing to print yet — draw at least one page first.');
  }
  const win = opts.win !== undefined ? opts.win : typeof window !== 'undefined' ? window.open('', '_blank') : null;
  if (!win) throw new PrintError('Your browser blocked the print window. Allow pop-ups for this site, then try again.');
  try {
    win.document.open();
    win.document.write(PREPARING);
    win.document.close();
  } catch {
    /* the real document below reports the failure */
  }
  const fonts = opts.measure ? null : await prepareExportFonts([book]);
  await preloadFontFiles(printFontIds(book)); // the print CSS declares every face the sheets letter with
  const measure = opts.measure ?? fonts!.measure;
  // Effects draw from drawings that load lazily: load them before the document is written; a page whose effects still
  // can't be drawn prints without them, and says so.
  const pages = sheets.filter((s): s is PrintSheet & { page: Page } => s.kind === 'page' && !!s.page);
  await Promise.all(pages.map((s) => ensureFxDrawings(s.page)));
  const effectsLeftOut = pages.filter((s) => fxDrawingsPending(s.page)).map((s) => effectsLeftOutNote(s.label));
  // A picture whose link isn't signed yet is left out of its sheet, and listed (it arrives on its own: try again soon).
  const picturesLeftOut = printPicturesNotReady(book, sheets, { urlFor });
  skipped.push(...picturesLeftOut, ...effectsLeftOut);
  const status = (text: string) => {
    const el = win.document.getElementById('cs-status');
    if (el) el.textContent = text;
    opts.onStatus?.(text);
  };
  try {
    win.document.open();
    win.document.write(buildPrintHtml(book, sheets, { skipped, measure, urlFor, titleLang: fieldLanguage(doc, book, (d) => d.cover.title || d.brief.title) }));
    win.document.close();
  } catch {
    throw new PrintError('Couldn’t prepare the print window. Try again, or allow pop-ups for this site.');
  }
  const artCount = sheets.filter((s) => s.kind !== 'plate').length;
  status(`Loading ${artCount} ${artCount === 1 ? 'image' : 'images'}…`);
  const failedImages = await waitForImages(win.document, opts.timeoutMs ?? 45_000);
  for (const label of await waitForComposedPictures(win.document, opts.timeoutMs ?? 45_000)) if (!failedImages.includes(label)) failedImages.push(label);
  await fontsReady(win.document, book, 6000);
  decoratePrintDocument(win.document, book, measure);
  fitSheetsToScreen(win);
  win.document.getElementById('cs-print')?.addEventListener('click', () => win.print());
  const notes: string[] = [];
  if (failedImages.length) notes.push(`Some images didn’t load (${failedImages.join(', ')}) — their links may have expired. Close this tab and print again.`);
  if (picturesLeftOut.length || effectsLeftOut.length) notes.push('Some pictures weren’t ready and are left out (see “Not included”). Try again in a moment.');
  if (fonts?.notice) notes.push(fonts.notice);
  status(notes.length ? notes.join(' ') : 'Ready. In the print dialog choose “Save as PDF” to keep a PDF.');
  try {
    win.focus();
    win.print();
  } catch {
    /* the user can still use the Print button in the window */
  }
  return { pages: sheets.length, skipped, failedImages, ...(fonts?.notice ? { notice: fonts.notice } : {}) };
}

