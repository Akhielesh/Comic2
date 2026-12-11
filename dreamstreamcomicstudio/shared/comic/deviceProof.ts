// Phone proof (dr-eye; docs/features/comic-studio-v4.md § Review my comic): what a drawn page will look like on a
// phone, a tablet and a desktop, checked from stored data alone ($0, no vision call, no network). Pure.
//
//   small_type    a spoken line or caption that reads under the 9 px floor on a 375 px phone even with Guided View
//                 framing its panel (the reader's own camera, shared/comic/guidedCamera.ts): too small to read
//                 without pinching.
//   overflow      words that don't fit their balloon at the smallest size (plan.overflow), or a balloon that had no
//                 room in its panel and sits beside it (crowdedReason 'outside').
//   reading_order the panels' numbers (and so their words) run in another order than where they sit: the reader walks
//                 the panels by where they sit (shared readingOrder, as Guided View does), so readers meet the story
//                 out of order on every screen. Where the frames are the page's truth, the free fix renumbers them
//                 (Layout mode's own "Renumber the panels").
//   wide_page     a page wider than the book's own shape and spread-shaped (wider than 1.3:1): upright on a phone it
//                 fills only a slice of the screen. A book whose own pages are landscape gets one book-level note
//                 instead (bookShapeProof), never one per page.
//   sfx_contrast  a sound effect whose colour is close to its outline's, or a mid tone with no outline at all: it
//                 sinks into the art on a small screen.
//
// Balloons are measured with the shared lettering plan (planLettering, the server's estimate measure), so the studio
// and the Director read the same notes. A page whose words are painted in the art (format.lettering 'in_art') gets
// only the layout checks.

import type { ComicDoc, LineKind, Page } from './doc.js';
import type { DocOp } from './ops.js';
import { MIN_LETTER_FONT_PX } from './textLayout.js';
import { estimateMeasure, letteringAspect, planLettering, PLAN_W, type LetterPlan, type Measure } from './lettering/layout.js';
import { contrastRatio } from './lettering/speakers.js';
import { panelBoxesFor } from './pageGeometry.js';
import { panelReadingOrder } from './readingOrder.js';
import { cameraFor, fitPageRect, FOLLOW_MAX_ZOOM } from './guidedCamera.js';
import { formatAspectOf } from './panelize/space.js';
import { readingOrderNote } from './editor/handLayout.js';

/** The three frames the Review screen shows the real reader in (CSS px, portrait for the handhelds). */
export const DEVICE_FRAMES = {
  phone: { w: 375, h: 667, label: 'Phone' },
  tablet: { w: 820, h: 1180, label: 'Tablet' },
  desktop: { w: 1440, h: 900, label: 'Desktop' }
} as const;
export type DeviceId = keyof typeof DEVICE_FRAMES;

/** A page this much wider than tall is a spread. */
export const WIDE_PAGE_ASPECT = 1.3;
/** A page counts as wider than its book's own shape when it is this much wider (a little drift is the drawing's). */
export const WIDER_THAN_BOOK = 1.15;
/** A sound effect needs this much contrast against its outline. */
export const SFX_MIN_CONTRAST = 3;
/** With no outline, a colour whose best contrast against black or white is under this is a mid tone (art is mostly
 *  mid tones, so it sinks). Every colour reaches about 4.6 against one of them, so this marks the middle band. */
export const SFX_MID_TONE = 6;

export type DeviceProofKind = 'small_type' | 'overflow' | 'reading_order' | 'wide_page' | 'sfx_contrast';

export interface DeviceProofNote {
  kind: DeviceProofKind;
  pageId: string;
  /** page.n */
  page: number;
  /** The devices it shows on (the Review screen marks those frames). */
  devices: DeviceId[];
  /** The lines it is about (small_type, overflow, sfx_contrast), in plan order. */
  lineIds: string[];
  /** The panel it is about first (panel.n), when there is one. */
  panel?: number;
  /** For small_type: the smallest size a line reads at on the phone (CSS px, one decimal). */
  px?: number;
  /** Major notes block nothing but rank first: text that overflows, panels read out of story order. */
  severity: 'major' | 'minor';
  /** One plain sentence for the creator. */
  text: string;
  /** A free fix as ops (reading_order where the frames are the page's truth: renumber the panels to where they sit). */
  fix?: { label: string; ops: DocOp[] };
}

const READ_KINDS: ReadonlySet<LineKind> = new Set<LineKind>(['speech', 'thought', 'whisper', 'shout', 'caption']);

const round1 = (n: number) => Math.round(n * 10) / 10;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A page the reader shows: drawn (or out of date) art that is not held back. */
export const proofablePage = (page: Page): boolean =>
  !!page?.render?.asset?.path && !page.render.withheld && (page.render.status === 'ready' || page.render.status === 'stale');

/**
 * The size (CSS px) a plan's letters read at on a 375 × 667 phone with Guided View framing its panel: the page fit to
 * the screen, then the reader's own camera (cameraFor at FOLLOW_MAX_ZOOM, with its padding). No panel box: the whole
 * page as it fits the screen.
 */
export const phonePx = (plan: Pick<LetterPlan, 'fontSize'>, panel: { x?: number; y?: number; w: number; h: number } | undefined, aspect: number): number => {
  const { w: vw, h: vh } = DEVICE_FRAMES.phone;
  const page = fitPageRect(aspect, vw, vh);
  const pageScale = page.w / PLAN_W;
  if (!panel || !(panel.w > 0) || !(panel.h > 0)) return plan.fontSize * pageScale;
  const box = { x: panel.x ?? 0, y: panel.y ?? 0, w: panel.w, h: panel.h };
  return plan.fontSize * pageScale * cameraFor({ box }, page, vw, vh, { maxZoom: FOLLOW_MAX_ZOOM }).s;
};

/** How much of an upright phone's screen height a page of `aspect` fills, in round words ("about 40%"). */
export const phoneShareWords = (aspect: number): string => {
  const { w: vw, h: vh } = DEVICE_FRAMES.phone;
  const share = fitPageRect(aspect, vw, vh).h / vh;
  return `about ${Math.max(5, Math.round((share * 100) / 5) * 5)}%`;
};

const isHex = (c: unknown): c is string => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);

/** A sound effect that sinks into the art: its outline too close in tone, or a mid tone with no outline at all. */
export const sfxLowContrast = (plan: Pick<LetterPlan, 'style'>): boolean => {
  const text = plan.style?.textColor;
  if (!isHex(text)) return false;
  const stroke = plan.style.textStroke;
  if (stroke && isHex(stroke.color) && stroke.width > 0) return contrastRatio(text, stroke.color) < SFX_MIN_CONTRAST;
  if (plan.style.shadow && isHex(plan.style.shadow.color) && contrastRatio(text, plan.style.shadow.color) >= SFX_MIN_CONTRAST) return false;
  return Math.max(contrastRatio(text, '#ffffff'), contrastRatio(text, '#000000')) < SFX_MID_TONE;
};

/**
 * Where the reader's order (by where the panels sit: the shared readingOrder Guided View, the transcript and the video
 * export walk) first leaves the panels' own numbers: the panel index that reads too early and the one it reads before.
 * Null when they agree.
 */
export const outOfOrder = (boxes: readonly { x: number; y: number; w: number; h: number }[], panelCount: number, rtl: boolean): { early: number; before: number } | null => {
  if (panelCount < 2 || boxes.length < panelCount) return null;
  const order = panelReadingOrder(boxes.slice(0, panelCount), panelCount, rtl);
  const i = order.findIndex((k, pos) => k !== pos);
  return i < 0 ? null : { early: order[i], before: i };
};

const stripLike = (doc: ComicDoc): boolean => doc.format?.kind === 'strip' || doc.format?.kind === 'webtoon';

export interface DeviceProofOptions {
  /** The lettering plans of a page (default: planLettering with the shared estimate measure). */
  plansFor?: (page: Page) => LetterPlan[];
  measure?: Measure;
}

/** The phone-proof notes of one page, in a fixed order (overflow, reading order, small type, sound effects, wide page). */
export function pageProof(doc: ComicDoc, page: Page, opts: DeviceProofOptions = {}): DeviceProofNote[] {
  if (!proofablePage(page)) return [];
  const out: DeviceProofNote[] = [];
  const at = { pageId: page.id, page: page.n };
  const aspect = letteringAspect(doc, page);
  const rtl = doc.format?.readingDirection === 'rtl';
  let boxes: { x: number; y: number; w: number; h: number }[] = [];
  try {
    boxes = panelBoxesFor(doc, page);
  } catch {
    boxes = [];
  }
  const lettered = doc.format?.lettering !== 'in_art';
  let plans: LetterPlan[] = [];
  if (lettered) {
    try {
      plans = opts.plansFor ? opts.plansFor(page) : planLettering(doc, page, aspect, opts.measure ?? estimateMeasure);
    } catch {
      plans = [];
    }
  }

  const overflowing = plans.filter((p) => p.overflow || p.crowdedReason === 'outside');
  if (overflowing.length) {
    const outside = overflowing.filter((p) => !p.overflow).length;
    const panel = overflowing[0].panelN;
    out.push({
      kind: 'overflow',
      ...at,
      devices: ['phone', 'tablet', 'desktop'],
      lineIds: overflowing.map((p) => p.lineId),
      panel,
      severity: 'major',
      text:
        outside === overflowing.length
          ? `Page ${page.n}: ${plural(overflowing.length, 'balloon')} had no room in ${outside === 1 ? 'its panel' : 'their panels'} and ${outside === 1 ? 'sits' : 'sit'} beside it.`
          : `Page ${page.n}: the words in ${plural(overflowing.length, 'balloon')} don't fit, even at the smallest size.`
    });
  }

  const order = outOfOrder(boxes, page.panels.length, rtl);
  if (order) {
    const early = page.panels[order.early];
    const before = page.panels[order.before];
    let fix: DeviceProofNote['fix'];
    try {
      // Layout mode's own free fix, where the frames are the page's truth (never on a page shown as drawn: renumbering
      // there would move the words off the pictures they were drawn for).
      const note = readingOrderNote(doc, page);
      if (note?.fix.ops.length) fix = { label: note.fix.label, ops: note.fix.ops };
    } catch {
      fix = undefined;
    }
    out.push({
      kind: 'reading_order',
      ...at,
      devices: ['phone', 'tablet', 'desktop'],
      lineIds: [],
      panel: early.n,
      severity: 'major',
      text: `Page ${page.n}: panel ${early.n} sits before panel ${before.n}, so readers meet them out of order.`,
      ...(fix ? { fix } : {})
    });
  }

  const small: { id: string; px: number; panel: number }[] = [];
  for (const plan of plans) {
    if (!READ_KINDS.has(plan.kind)) continue;
    const box = boxes[plan.panelN - 1];
    const px = phonePx(plan, box, aspect);
    if (px < MIN_LETTER_FONT_PX) small.push({ id: plan.lineId, px, panel: plan.panelN });
  }
  if (small.length) {
    const least = small.reduce((a, b) => (b.px < a.px ? b : a));
    out.push({
      kind: 'small_type',
      ...at,
      devices: ['phone'],
      lineIds: small.map((s) => s.id),
      panel: least.panel,
      px: round1(least.px),
      severity: 'minor',
      text: `Page ${page.n}: on a phone, ${plural(small.length, 'balloon')} ${small.length === 1 ? 'reads' : 'read'} at about ${round1(least.px)} px, under the ${MIN_LETTER_FONT_PX} px floor, even with Guided View on.`
    });
  }

  const faint = plans.filter((p) => p.kind === 'sfx' && sfxLowContrast(p));
  if (faint.length) {
    out.push({
      kind: 'sfx_contrast',
      ...at,
      devices: ['phone', 'tablet'],
      lineIds: faint.map((p) => p.lineId),
      panel: faint[0].panelN,
      severity: 'minor',
      text: `Page ${page.n}: ${plural(faint.length, 'sound effect')} ${faint.length === 1 ? 'is' : 'are'} close in tone to ${faint.length === 1 ? 'its' : 'their'} outline and may sink into the art on a small screen.`
    });
  }

  // A page wider than the book's own shape (a landscape book's pages are its shape: bookShapeProof says that once).
  if (aspect >= WIDE_PAGE_ASPECT && aspect >= formatAspectOf(doc) * WIDER_THAN_BOOK && !stripLike(doc)) {
    out.push({
      kind: 'wide_page',
      ...at,
      devices: ['phone'],
      lineIds: [],
      severity: 'minor',
      text: `Page ${page.n} is wider than the book's other pages: on a phone held upright it fills only ${phoneShareWords(aspect)} of the screen. It reads best turned sideways.`
    });
  }
  return out;
}

/** The book-level note: a book whose own page shape is landscape (once, never one per page). */
export interface BookProofNote {
  kind: 'landscape_book';
  devices: DeviceId[];
  severity: 'minor';
  text: string;
}

/** One note when the book's own pages are landscape and at least one is drawn; else null. */
export function bookShapeProof(doc: ComicDoc): BookProofNote | null {
  if (!doc || !Array.isArray(doc.pages) || stripLike(doc)) return null;
  const aspect = formatAspectOf(doc);
  if (!(aspect >= WIDE_PAGE_ASPECT) || !doc.pages.some(proofablePage)) return null;
  return {
    kind: 'landscape_book',
    devices: ['phone'],
    severity: 'minor',
    text: `This book's pages are landscape: on a phone held upright a page fills only ${phoneShareWords(aspect)} of the screen, so it reads best with the phone turned sideways.`
  };
}

/** Every drawn page's phone-proof notes, in page order. */
export function deviceProof(doc: ComicDoc, opts: DeviceProofOptions = {}): DeviceProofNote[] {
  if (!doc || !Array.isArray(doc.pages)) return [];
  return [...doc.pages].sort((a, b) => a.n - b.n).flatMap((page) => pageProof(doc, page, opts));
}
