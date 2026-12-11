// Print & keep (PUB-4; docs/features/publishing-releases.md § Print & keep): the print profiles. Trim sizes, bleed, the
// lettering safe area, the shop's page multiple and the home papers, plus the pure geometry every print export shares
// (where the art sits on a trimmed page, how many pixels a page gets). Pure, no DOM, no network: the client exports
// (components/comicstudio/export/printEdition.ts, booklet.ts) and the preflight (preflight.ts) read the same numbers.

/** The print-shop trims, inches. */
export const PRINT_TRIMS = ['comic', 'digest', 'a5', 'square'] as const;
export type PrintTrim = (typeof PRINT_TRIMS)[number];

export interface TrimSpec {
  id: PrintTrim;
  label: string;
  /** Trimmed page, inches. */
  w: number;
  h: number;
  /** As the radio says it ("6.625 × 10.25 in"). */
  size: string;
}

export const TRIM_SPECS: Readonly<Record<PrintTrim, TrimSpec>> = Object.freeze({
  comic: { id: 'comic', label: 'Comic book', w: 6.625, h: 10.25, size: '6.625 × 10.25 in' },
  digest: { id: 'digest', label: 'Digest', w: 5.5, h: 8.5, size: '5.5 × 8.5 in' },
  a5: { id: 'a5', label: 'A5', w: 148 / 25.4, h: 210 / 25.4, size: '148 × 210 mm' },
  square: { id: 'square', label: 'Square', w: 8, h: 8, size: '8 × 8 in' }
});

/** Bleed on every edge: 0.125 in (3 mm), what print shops ask for. */
export const BLEED_IN = 0.125;
/** Lettering stays this far inside the trim (0.25 in): the shop's cut can wander. */
export const SAFE_IN = 0.25;
/** A stapled comic's pages come in fours (one folded sheet = 4 pages). */
export const SHOP_MULTIPLE = 4;
/** Crop marks sit outside the bleed: this much room is added around the bleed box when marks are on. */
export const MARK_ROOM_IN = 0.25;
/** PDF points per inch. */
export const PT_PER_IN = 72;

/** Home printer papers (portrait size, inches). The booklet prints two pages side by side on the sheet turned landscape. */
export const HOME_PAPERS = ['a4', 'letter'] as const;
export type HomePaper = (typeof HOME_PAPERS)[number];
export const PAPER_SPECS: Readonly<Record<HomePaper, { id: HomePaper; label: string; w: number; h: number }>> = Object.freeze({
  a4: { id: 'a4', label: 'A4', w: 210 / 25.4, h: 297 / 25.4 },
  letter: { id: 'letter', label: 'Letter', w: 8.5, h: 11 }
});

/** Which paper a person most likely has: Letter where it is the usual size (US, Canada, Mexico, the Philippines, by the locale's region), A4 everywhere else. */
export const defaultPaperFor = (locale?: string): HomePaper => (/-(US|CA|MX|PH)\b/i.test(locale || '') ? 'letter' : 'a4');

export const isPrintTrim = (v: unknown): v is PrintTrim => (PRINT_TRIMS as readonly unknown[]).includes(v);
export const isHomePaper = (v: unknown): v is HomePaper => (HOME_PAPERS as readonly unknown[]).includes(v);

/** Pages padded up to the next multiple (a 13-page book prints as 16). Never below one multiple. */
export const padCount = (pages: number, multiple = SHOP_MULTIPLE): number => {
  const n = Math.max(1, Math.floor(pages) || 1);
  return Math.ceil(n / multiple) * multiple;
};

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** The PDF boxes of one print-shop page, in points (PDF origin bottom-left). */
export interface PrintBoxes {
  /** The whole PDF page (MediaBox): trim + bleed, plus room for crop marks when they are on. */
  media: { width: number; height: number };
  /** BleedBox: trim + bleed on every edge. */
  bleed: { x: number; y: number; width: number; height: number };
  /** TrimBox: the finished page. */
  trim: { x: number; y: number; width: number; height: number };
}

/** The PDF boxes for a trim (marks add room around the bleed for the crop marks). */
export function printBoxes(trim: PrintTrim, marks = false): PrintBoxes {
  const t = TRIM_SPECS[trim];
  const room = marks ? MARK_ROOM_IN : 0;
  const bleedW = (t.w + 2 * BLEED_IN) * PT_PER_IN;
  const bleedH = (t.h + 2 * BLEED_IN) * PT_PER_IN;
  const off = room * PT_PER_IN;
  return {
    media: { width: r3(bleedW + 2 * off), height: r3(bleedH + 2 * off) },
    bleed: { x: r3(off), y: r3(off), width: r3(bleedW), height: r3(bleedH) },
    trim: { x: r3(off + BLEED_IN * PT_PER_IN), y: r3(off + BLEED_IN * PT_PER_IN), width: r3(t.w * PT_PER_IN), height: r3(t.h * PT_PER_IN) }
  };
}

/**
 * Where a page's art sits on the trimmed page (0..1 of the trim). Art within 6% of the trim's shape fills the trim
 * ('cover': a sliver of the long side goes into the bleed, which the preflight's safe area accounts for); anything
 * else is placed whole on the paper ('contain'), never cut.
 */
export interface ArtFit {
  mode: 'cover' | 'contain';
  /** The art's box in trim units (may run past 0..1 when it covers). */
  x: number;
  y: number;
  w: number;
  h: number;
}

export const COVER_TOLERANCE = 0.06;

export function fitArt(artAspect: number, trim: PrintTrim): ArtFit {
  const t = TRIM_SPECS[trim];
  const trimAspect = t.w / t.h;
  const a = artAspect > 0 && Number.isFinite(artAspect) ? artAspect : trimAspect;
  const off = Math.abs(Math.log(a / trimAspect));
  if (off <= Math.log(1 + COVER_TOLERANCE)) {
    // Cover: scale so the art fills both sides; the overflow is centred.
    if (a > trimAspect) {
      const w = a / trimAspect;
      return { mode: 'cover', x: r3((1 - w) / 2), y: 0, w: r3(w), h: 1 };
    }
    const h = trimAspect / a;
    return { mode: 'cover', x: 0, y: r3((1 - h) / 2), w: 1, h: r3(h) };
  }
  if (a > trimAspect) {
    const h = trimAspect / a;
    return { mode: 'contain', x: 0, y: r3((1 - h) / 2), w: 1, h: r3(h) };
  }
  const w = a / trimAspect;
  return { mode: 'contain', x: r3((1 - w) / 2), y: 0, w: r3(w), h: 1 };
}

/** The art's resolution on the trimmed page (pixels per inch), for art `px` wide placed as `fit` says. */
export const artDpi = (artPxW: number, fit: Pick<ArtFit, 'w'>, trim: PrintTrim): number => {
  const inches = fit.w * TRIM_SPECS[trim].w;
  return inches > 0 && artPxW > 0 ? Math.round(artPxW / inches) : 0;
};

/** Pixel size of a rendered print page (trim + bleed) at `dpi`. */
export const printPagePx = (trim: PrintTrim, dpi: number): { width: number; height: number } => {
  const t = TRIM_SPECS[trim];
  return { width: Math.max(1, Math.round((t.w + 2 * BLEED_IN) * dpi)), height: Math.max(1, Math.round((t.h + 2 * BLEED_IN) * dpi)) };
};

/** Print-ready target: 300 dpi; under memory pressure an export may step down, never below MIN_PRINT_DPI. */
export const TARGET_PRINT_DPI = 300;
export const MIN_PRINT_DPI = 200;

/**
 * The dpi a print export renders at: 300 unless the device's budget (bytes) cannot hold one page's canvases (art + words
 * layer + the bleed canvas, ~4 bytes a pixel each) at that size; then the largest dpi that fits, never below 200. One page
 * is drawn at a time, so the budget is per page, whatever the book's length.
 */
export function printDpiFor(trim: PrintTrim, budgetBytes: number): number {
  const perPixel = 4 * 3;
  for (let dpi = TARGET_PRINT_DPI; dpi > MIN_PRINT_DPI; dpi -= 25) {
    const { width, height } = printPagePx(trim, dpi);
    if (width * height * perPixel <= budgetBytes) return dpi;
  }
  return MIN_PRINT_DPI;
}
