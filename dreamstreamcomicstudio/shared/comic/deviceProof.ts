// Phone proof (dr-eye; docs/features/comic-studio-v4.md § Review my comic): what a drawn page will look like on a
// phone, a tablet and a desktop, checked from stored data alone ($0, no vision call, no network). Pure.
//
//   small_type    a spoken line or caption that reads under the 9 px floor on a 375 px phone even with its panel
//                 zoomed to the phone's width (the reader's Guided view): too small to read without pinching.
//   overflow      words that don't fit their balloon at the smallest size (plan.overflow), or a balloon that had no
//                 room in its panel and sits beside it (crowdedReason 'outside').
//   guided_order  two panels in one row read against the book's reading direction: Guided view jumps backwards.
//   wide_page     a spread-shaped page (wider than 1.3:1): upright on a phone it shows at about a third of its size.
//   sfx_contrast  a sound effect whose colour is close to its outline's, or a mid tone with no outline at all: it
//                 sinks into the art on a small screen.
//
// Balloons are measured with the shared lettering plan (planLettering, the server's estimate measure), so the studio
// and the Director read the same notes. A page whose words are painted in the art (format.lettering 'in_art') gets
// only the layout checks.

import type { ComicDoc, LineKind, Page } from './doc.js';
import { MIN_LETTER_FONT_PX } from './textLayout.js';
import { estimateMeasure, letteringAspect, planLettering, PLAN_W, type LetterPlan, type Measure } from './lettering/layout.js';
import { contrastRatio } from './lettering/speakers.js';
import { panelBoxesFor } from './pageGeometry.js';

/** The three frames the Review screen shows the real reader in (CSS px, portrait for the handhelds). */
export const DEVICE_FRAMES = {
  phone: { w: 375, h: 667, label: 'Phone' },
  tablet: { w: 820, h: 1180, label: 'Tablet' },
  desktop: { w: 1440, h: 900, label: 'Desktop' }
} as const;
export type DeviceId = keyof typeof DEVICE_FRAMES;

/** How far Guided view zooms one panel on a phone at most. */
export const GUIDED_MAX_ZOOM = 3;
/** The phone's reading stage height (the frame minus the reader's chrome). */
const PHONE_STAGE_H = 560;
/** A page this much wider than tall is a spread. */
export const WIDE_PAGE_ASPECT = 1.3;
/** A sound effect needs this much contrast against its outline. */
export const SFX_MIN_CONTRAST = 3;
/** With no outline, a colour whose best contrast against black or white is under this is a mid tone (art is mostly
 *  mid tones, so it sinks). Every colour reaches about 4.6 against one of them, so this marks the middle band. */
export const SFX_MID_TONE = 6;

export type DeviceProofKind = 'small_type' | 'overflow' | 'guided_order' | 'wide_page' | 'sfx_contrast';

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
  /** Major notes block nothing but rank first: text that overflows, a backwards Guided view. */
  severity: 'major' | 'minor';
  /** One plain sentence for the creator. */
  text: string;
}

const READ_KINDS: ReadonlySet<LineKind> = new Set<LineKind>(['speech', 'thought', 'whisper', 'shout', 'caption']);

const round1 = (n: number) => Math.round(n * 10) / 10;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A page the reader shows: drawn (or out of date) art that is not held back. */
export const proofablePage = (page: Page): boolean =>
  !!page?.render?.asset?.path && !page.render.withheld && (page.render.status === 'ready' || page.render.status === 'stale');

/**
 * The size (CSS px) a plan's letters read at on a 375 px phone with its panel zoomed to the phone's width in
 * Guided view (never past GUIDED_MAX_ZOOM, and the panel's height must fit the phone's stage).
 */
export const phonePx = (plan: Pick<LetterPlan, 'fontSize'>, panel: { w: number; h: number } | undefined, aspect: number): number => {
  const phoneW = DEVICE_FRAMES.phone.w;
  const pageScale = phoneW / PLAN_W; // the whole page fit to the phone's width
  if (!panel || !(panel.w > 0) || !(panel.h > 0)) return plan.fontSize * pageScale;
  const pageH = phoneW / (aspect > 0 ? aspect : 2 / 3);
  const byWidth = 1 / panel.w;
  const byHeight = PHONE_STAGE_H / Math.max(1, panel.h * pageH);
  const zoom = Math.max(1, Math.min(GUIDED_MAX_ZOOM, byWidth, byHeight));
  return plan.fontSize * pageScale * zoom;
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

/** Consecutive panels (reading order) in one row whose order runs against the reading direction. */
export const backwardsPanels = (boxes: readonly { x: number; y: number; w: number; h: number }[], rtl: boolean): number[] => {
  const out: number[] = [];
  for (let i = 1; i < boxes.length; i += 1) {
    const a = boxes[i - 1];
    const b = boxes[i];
    if (!a || !b) continue;
    const overlap = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    // One row: they share most of the shorter one's height.
    if (overlap < 0.5 * Math.min(a.h, b.h)) continue;
    const ax = a.x + a.w / 2;
    const bx = b.x + b.w / 2;
    if (rtl ? bx > ax + 0.02 : bx < ax - 0.02) out.push(i + 1);
  }
  return out;
};

export interface DeviceProofOptions {
  /** The lettering plans of a page (default: planLettering with the shared estimate measure). */
  plansFor?: (page: Page) => LetterPlan[];
  measure?: Measure;
}

/** The phone-proof notes of one page, in a fixed order (overflow, guided order, small type, sound effects, spread). */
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

  const backwards = backwardsPanels(boxes, rtl);
  if (backwards.length) {
    out.push({
      kind: 'guided_order',
      ...at,
      devices: ['phone'],
      lineIds: [],
      panel: backwards[0],
      severity: 'major',
      text: `Page ${page.n}: panel ${backwards[0]} comes ${rtl ? 'right of' : 'left of'} the panel before it, so Guided view on a phone jumps backwards.`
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
      text: `Page ${page.n}: on a phone, ${plural(small.length, 'balloon')} ${small.length === 1 ? 'reads' : 'read'} at about ${round1(least.px)} px, under the ${MIN_LETTER_FONT_PX} px floor, even zoomed to the panel.`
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

  if (aspect >= WIDE_PAGE_ASPECT && doc.format?.kind !== 'strip' && doc.format?.kind !== 'webtoon') {
    out.push({
      kind: 'wide_page',
      ...at,
      devices: ['phone'],
      lineIds: [],
      severity: 'minor',
      text: `Page ${page.n} is a wide spread: on a phone held upright it shows at about a third of its size. It reads best turned sideways.`
    });
  }
  return out;
}

/** Every drawn page's phone-proof notes, in page order. */
export function deviceProof(doc: ComicDoc, opts: DeviceProofOptions = {}): DeviceProofNote[] {
  if (!doc || !Array.isArray(doc.pages)) return [];
  return [...doc.pages].sort((a, b) => a.n - b.n).flatMap((page) => pageProof(doc, page, opts));
}
