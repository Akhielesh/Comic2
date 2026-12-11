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

// ── The whole file's memory ──────────────────────────────────────────────────
//
// A PDF is built in the browser and held whole until it is saved: every page's pictures stay in it, and saving writes a
// second copy. So the budget is checked for the WHOLE file before anything is drawn (as the ZIP export does,
// components/comicstudio/export/zipMemory.ts): the bytes every page leaves in the file, plus the one page being drawn.
// The budget is the ZIP's (bytes the file holds once; the save's copy is the "about twice" it already allows for).

/**
 * Bytes a pixel each picture leaves in the file (pessimistic): the art as a q0.92 JPEG (painted art runs ~0.25–0.45),
 * a software plate as a PNG (flat colour; the booklet keeps plates as PNG), and a lettered page's words as a PNG over the
 * art (mostly transparent).
 */
export const PRINT_FILE_BYTES = Object.freeze({ jpeg: 0.45, png: 0.6, words: 0.1 });
/** The one page being drawn: its art, its words layer and the bleed canvas, RGBA. */
export const PRINT_CANVAS_BYTES_PER_PIXEL = 12;

export interface PrintMemoryPlan {
  /** The dpi every page is drawn at. */
  dpi: number;
  /** Estimated bytes held at that dpi (the file's pictures plus one page's canvases). */
  bytes: number;
  budget: number;
  /** false: too big even at the lowest dpi; the export refuses in words before any work. */
  fits: boolean;
}

export interface PrintMemoryInput {
  /** The print's pages: 'page' (art, maybe words), 'plate' (software), 'notes' (drawn by the PDF: no pixels). */
  pages: readonly { kind: 'page' | 'plate' | 'notes' }[];
  /** Square inches one printed picture covers (the shop's trim + bleed; the booklet's half sheet). */
  areaIn2: number;
  budget: number;
  /** The dpi to start at and the lowest one allowed (steps of 25). */
  target: number;
  min: number;
  /** How a plate is kept in this file: 'jpeg' (the shop PDF composes every page into a JPEG) or 'png' (the booklet). */
  plateAs: 'jpeg' | 'png';
}

/** The highest dpi (target, stepping down by 25, never below min) whose whole file fits the budget. */
export function planPrintMemory(input: PrintMemoryInput): PrintMemoryPlan {
  const pages = input.pages.filter((p) => p.kind === 'page').length;
  const plates = input.pages.filter((p) => p.kind === 'plate').length;
  const perPicture = pages * (PRINT_FILE_BYTES.jpeg + PRINT_FILE_BYTES.words) + plates * PRINT_FILE_BYTES[input.plateAs];
  const area = Math.max(0, input.areaIn2);
  const at = (dpi: number) => Math.round(area * dpi * dpi * (perPicture + PRINT_CANVAS_BYTES_PER_PIXEL));
  const min = Math.max(1, Math.min(input.min, input.target));
  for (let dpi = input.target; ; dpi = Math.max(min, dpi - 25)) {
    const bytes = at(dpi);
    if (bytes <= input.budget) return { dpi, bytes, budget: input.budget, fits: true };
    if (dpi === min) return { dpi, bytes, budget: input.budget, fits: false };
  }
}

/** Square inches of one print-shop page (trim + bleed). */
export const shopAreaIn2 = (trim: PrintTrim): number => {
  const t = TRIM_SPECS[trim];
  return (t.w + 2 * BLEED_IN) * (t.h + 2 * BLEED_IN);
};

/** The print-shop PDF's plan: 300 dpi, stepped down (never below 200) until the whole file fits this device. */
export const planShopMemory = (trim: PrintTrim, pages: PrintMemoryInput['pages'], budget: number): PrintMemoryPlan =>
  planPrintMemory({ pages, areaIn2: shopAreaIn2(trim), budget, target: TARGET_PRINT_DPI, min: MIN_PRINT_DPI, plateAs: 'jpeg' });

/** The largest trim smaller than `trim` whose whole file fits, for the refusal's advice (none: nothing smaller fits). */
export const smallerTrimThatFits = (trim: PrintTrim, pages: PrintMemoryInput['pages'], budget: number): PrintTrim | undefined =>
  [...PRINT_TRIMS]
    .filter((t) => shopAreaIn2(t) < shopAreaIn2(trim))
    .sort((a, b) => shopAreaIn2(b) - shopAreaIn2(a))
    .find((t) => planShopMemory(t, pages, budget).fits);
