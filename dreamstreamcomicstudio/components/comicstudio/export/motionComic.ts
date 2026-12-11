// Motion comic export — a "guided view" video of the comic for TikTok / Reels / Shorts.
//
// The camera opens on the cover (with its overlay title when the cover is textless), shows the book's
// plates as title cards (title page, "The End", back cover), and for every drawn page shows the whole
// page for a beat and glides panel to panel (using the vision pass's measured panel boxes when
// available), popping each balloon in at reading speed, with a slow Ken Burns push on every shot, and
// ends on a "Made with DreamStream" card (switchable: `outro`). Everything runs in the browser at no cost.
//
// AV-0 (av.md §7, F4/F5/F9/F10): panels play in the page's VISUAL reading order — the same rule as the
// reader's Guided View (shared/comic/readingOrder.ts), so a right-to-left book plays right to left and a
// drawing whose panels came out in another arrangement plays as drawn. Each panel holds at least its shot
// type's minimum (an establishing shot 3.5 s, a splash +1 s), so a silent panel is a beat, not a blink;
// the reading clock still decides when the lines need longer. Colours are the reader-room tokens (the
// same in both themes and every skin), never literals. Each export sends ONE telemetry event — counts,
// timings and enums only, never a title, a line or a file name.
//
// Lettering is the shared engine's LetterPlans drawn by canvasDraw.ts (the board's own drawing), after
// the exact faces loaded; the title card wraps with the script-aware wrapper (textLayout) and sets
// ctx.direction, so a Telugu or Urdu edition reads right. Frames are a pure function of time
// (`drawFrame(ms)`), encoded frame-by-frame with WebCodecs + mediabunny (MPL-2.0, unmodified) into
// MP4/H.264 — faster than real time, identical on every run, fine in a background tab. Browsers without
// WebCodecs fall back to recording the canvas in real time with MediaRecorder. The timeline and camera
// math are pure (unit-tested); only the exporter touches the DOM.

import type { TelemetryEventInput } from '../../../apiTypes';
import type { Box, ComicDoc, Page, Panel, PanelSize, ShotType } from '../../../shared/comic/doc';
import { bookSequence } from '../../../shared/comic/book';
import { panelReadingOrder } from '../../../shared/comic/readingOrder';
import { canServeToOwner } from '../../../shared/comic/safety';
import { dirOf, sameLanguage } from '../../../shared/comic/languages';
import { planLettering, type LetterPlan, type Measure } from '../../../shared/comic/lettering/layout';
import { wrapLines } from '../../../shared/comic/textLayout';
import { downloadBlob } from '../../../services/download';
import { captureEvent } from '../../../services/telemetry';
import { panelBoxesFor } from '../board/pageLayout';
import { PLATE_COLORS, plateLayout, type PlateKind } from '../timeline/plates';
import { isExtrasSlot } from '../../../shared/comic/book';
import { defaultLayerFactory, drawLetteringOnPage, drawSvgNodes } from './canvasDraw';
import { coverTitleNodes } from './coverTitle';
import { CANCELLED, ExportError } from './errors';
import { exportFileStem } from './filenames';
import { prepareExportFonts, titleFaceFor } from './fonts';
import { drawPlate } from './plateDraw';
import { loadExportImage, pageAspectFor, type LoadedImage } from './rasterize';
import { localizedFor } from './sequence';
import type { ExportProgress, UrlFor } from './zipExport';

export type MotionAspect = '9:16' | '1:1' | '16:9';

export const MOTION_SIZES: Record<MotionAspect, { width: number; height: number }> = {
  '9:16': { width: 1080, height: 1920 },
  '1:1': { width: 1080, height: 1080 },
  '16:9': { width: 1920, height: 1080 }
};

export interface MotionShot {
  kind: 'cover' | 'plate' | 'page' | 'panel' | 'outro';
  /** Title page / "The End" / back cover card (kind 'plate'). */
  plate?: PlateKind;
  pageId?: string;
  panelN?: number;
  /** Page-normalized region the camera frames (whole page for cover/page shots). */
  box: Box;
  startMs: number;
  durationMs: number;
  /** Balloons on screen during this shot, in reveal order, with their reveal offset (ms into the shot). */
  reveals: { lineId: string; atMs: number }[];
  /** Balloons already revealed by earlier shots on the same page (stay visible). */
  carried: string[];
}

export interface MotionTimeline {
  shots: MotionShot[];
  totalMs: number;
}

export interface TimelineOptions {
  /** Minimum time on a panel. */
  minPanelMs?: number;
  maxPanelMs?: number;
  /** Lettering read speed. */
  wordsPerMinute?: number;
  pageOverviewMs?: number;
  coverMs?: number;
  /** Time on a title / end / back-cover card. */
  plateMs?: number;
  outroMs?: number;
  /** Include the book's plates as title cards (default true). */
  plates?: boolean;
  /**
   * End on the "Made with DreamStream" card (default true). Owner decision D17: on for free users, off for
   * people on their own key, always switchable — the caller decides; the exporter only obeys.
   */
  outro?: boolean;
  /**
   * Hold each panel at least its shot type's minimum (SHOT_MIN_HOLD_MS, +SIZE_HOLD_BONUS_MS for splash and large
   * panels; default true). false = today's flat `minPanelMs` floor only (the PE goldens' "equals today except
   * panel order" reading).
   */
  shotHolds?: boolean;
}

const FULL: Box = { x: 0, y: 0, w: 1, h: 1 };
const words = (text: string) => (text.match(/\S+/g) || []).length;

/** How long a reader needs for a line (ms), never under a beat. */
export const readMs = (text: string, wpm = 210): number => Math.max(650, Math.round((words(text) * 60_000) / wpm));

/**
 * The least time a panel stays on screen, by its planned shot (av.md §5.3). A wide or establishing shot needs time
 * to be looked at even with nothing to read; an insert or an extreme close-up is a quick beat. Reading time still
 * wins when the lines need longer, and `maxPanelMs` still caps every panel.
 */
export const SHOT_MIN_HOLD_MS: Readonly<Record<ShotType, number>> = {
  establishing: 3500,
  wide: 3000,
  full: 2600,
  medium: 2200,
  close_up: 2200,
  extreme_close_up: 1800,
  over_shoulder: 2200,
  insert: 1800,
  pov: 2200
};

/** Extra hold for the big panels a page is built around (av.md §5.3 "splash and large add 1 s"). */
export const SIZE_HOLD_BONUS_MS: Readonly<Partial<Record<PanelSize, number>>> = { splash: 1000, large: 1000 };

/** True only for a table's OWN key: an inherited name ('constructor', 'toString') must not read as a shot or size. */
const ownKey = (table: object, key: unknown): boolean => typeof key === 'string' && Object.prototype.hasOwnProperty.call(table, key);

/**
 * A panel's minimum hold (ms) from its shot and size. An unknown shot (old or hand-edited docs, or an inherited
 * object name) gets the medium hold and an unknown size no bonus, so a duration is never NaN.
 */
export const panelHoldMs = (panel: Pick<Panel, 'shot' | 'size'>): number =>
  (ownKey(SHOT_MIN_HOLD_MS, panel.shot) ? SHOT_MIN_HOLD_MS[panel.shot] : SHOT_MIN_HOLD_MS.medium) +
  (ownKey(SIZE_HOLD_BONUS_MS, panel.size) ? (SIZE_HOLD_BONUS_MS[panel.size] ?? 0) : 0);

/**
 * The shot list, in book order (cover → title card → pages → "The End" → back cover → outro).
 * Panels play in the page's visual reading order (right to left for an RTL book), the order Guided View
 * reads them in. Overlay-lettered pages reveal their balloons panel by panel; in-art pages (text is part
 * of the drawing) simply hold each panel long enough to read. Every panel holds at least its shot's
 * minimum. Withheld (safety-blocked) art never appears.
 */
export function buildMotionTimeline(doc: ComicDoc, opts: TimelineOptions = {}): MotionTimeline {
  const minPanel = opts.minPanelMs ?? 1800;
  const maxPanel = opts.maxPanelMs ?? 7500;
  const wpm = opts.wordsPerMinute ?? 210;
  const overview = opts.pageOverviewMs ?? 1300;
  const shotHolds = opts.shotHolds !== false;
  const rtl = doc.format.readingDirection === 'rtl';
  const shots: MotionShot[] = [];
  let t = 0;
  const push = (shot: Omit<MotionShot, 'startMs'>) => {
    shots.push({ ...shot, startMs: t });
    t += shot.durationMs;
  };
  const overlay = doc.format.lettering === 'overlay';

  for (const slot of bookSequence(doc, { audience: 'studio' })) {
    if (slot.kind === 'cover') {
      const a = doc.cover.render.asset;
      if (a?.path && canServeToOwner(a)) push({ kind: 'cover', box: FULL, durationMs: opts.coverMs ?? 2600, reveals: [], carried: [] });
      continue;
    }
    // Meet the cast is a page of the book, not a title card: the motion comic goes from the title card to page 1.
    if (slot.kind === 'cast') continue;
    // The Extras (PUB-4: alternate covers, sketches, Behind the pages) are back matter to read, not title cards.
    if (isExtrasSlot(slot.kind)) continue;
    // An issue's Previously… recap (PUB-2) is a title card of its own, right after the title.
    if (slot.kind === 'title' || slot.kind === 'previously' || slot.kind === 'end' || slot.kind === 'back_cover') {
      if (opts.plates !== false) push({ kind: 'plate', plate: slot.kind, box: FULL, durationMs: opts.plateMs ?? 2400, reveals: [], carried: [] });
      continue;
    }
    const page = slot.page;
    if (!page || page.render.status !== 'ready' || !page.render.asset?.path || !canServeToOwner(page.render.asset)) continue;
    push({ kind: 'page', pageId: page.id, box: FULL, durationMs: overview, reveals: [], carried: [] });
    const boxes = panelBoxesFor(doc, page);
    const carried: string[] = [];
    for (const i of panelReadingOrder(boxes, page.panels.length, rtl)) {
      const panel = page.panels[i];
      const b = boxes[i];
      const box = b && b.w > 0 && b.h > 0 ? b : FULL;
      const lines = panel.lines.filter((l) => l.text.trim());
      let at = 450; // let the camera settle first
      const reveals = overlay
        ? lines.map((l) => {
            const reveal = { lineId: l.id, atMs: at };
            at += readMs(l.text, wpm);
            return reveal;
          })
        : [];
      const reading = lines.reduce((ms, l) => ms + readMs(l.text, wpm), 0);
      const floor = shotHolds ? Math.max(minPanel, panelHoldMs(panel)) : minPanel;
      const durationMs = Math.min(maxPanel, Math.max(floor, 450 + reading + 500));
      push({ kind: 'panel', pageId: page.id, panelN: panel.n, box, durationMs, reveals, carried: [...carried] });
      carried.push(...reveals.map((r) => r.lineId));
    }
  }

  if (opts.outro !== false) push({ kind: 'outro', box: FULL, durationMs: opts.outroMs ?? 2200, reveals: [], carried: [] });
  return { shots, totalMs: t };
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Source rectangle (page px) that frames `box` at the output aspect, with breathing room.
 * The frame is expanded (never cropped tighter) to match the output aspect, and kept on
 * the page where it fits.
 */
export function cameraRect(box: Box, pageW: number, pageH: number, outAspect: number, pad = 0.06): Rect {
  let w = box.w * pageW * (1 + 2 * pad);
  let h = box.h * pageH * (1 + 2 * pad);
  const cx = (box.x + box.w / 2) * pageW;
  const cy = (box.y + box.h / 2) * pageH;
  if (w / h > outAspect) h = w / outAspect;
  else w = h * outAspect;
  let x = cx - w / 2;
  let y = cy - h / 2;
  // Keep the frame on the page when it can fit; otherwise centre it (the rest is background).
  if (w <= pageW) x = Math.min(Math.max(0, x), pageW - w);
  else x = (pageW - w) / 2;
  if (h <= pageH) y = Math.min(Math.max(0, y), pageH - h);
  else y = (pageH - h) / 2;
  return { x, y, w, h };
}

export const lerpRect = (a: Rect, b: Rect, t: number): Rect => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
  w: a.w + (b.w - a.w) * t,
  h: a.h + (b.h - a.h) * t
});

/** Slow push-in: shrink the frame around its centre by up to `amount` over the shot. */
export const kenBurns = (r: Rect, progress: number, amount = 0.05): Rect => {
  const s = 1 - amount * Math.min(1, Math.max(0, progress));
  const w = r.w * s;
  const h = r.h * s;
  return { x: r.x + (r.w - w) / 2, y: r.y + (r.h - h) / 2, w, h };
};

export const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

/**
 * The timeline without the shots `keep` rejects, re-timed back to back — used to drop the shots whose
 * art could not be loaded, so the video never holds a blank frame where a page should be.
 */
export function keepShots(timeline: MotionTimeline, keep: (shot: MotionShot) => boolean): MotionTimeline {
  let t = 0;
  const shots = timeline.shots.filter(keep).map((shot) => {
    const out = { ...shot, startMs: t };
    t += shot.durationMs;
    return out;
  });
  return { shots, totalMs: t };
}

/** Best recording container this browser supports (MP4 first: it plays everywhere social). */
export const pickRecorderMime = (isSupported: (mime: string) => boolean): { mime: string; ext: 'mp4' | 'webm' } | null => {
  const candidates: { mime: string; ext: 'mp4' | 'webm' }[] = [
    { mime: 'video/mp4;codecs=avc1.640028', ext: 'mp4' },
    { mime: 'video/mp4;codecs=avc1', ext: 'mp4' },
    { mime: 'video/mp4', ext: 'mp4' },
    { mime: 'video/webm;codecs=vp9', ext: 'webm' },
    { mime: 'video/webm;codecs=vp8', ext: 'webm' },
    { mime: 'video/webm', ext: 'webm' }
  ];
  return candidates.find((c) => {
    try {
      return isSupported(c.mime);
    } catch {
      return false;
    }
  }) || null;
};

// ── Rendering (browser) ──────────────────────────────────────────────────────

export interface MotionExportOptions {
  aspect?: MotionAspect;
  /** Export this edition of `doc` (localized here; the file name gets "-te"). Default: the doc as given. */
  lang?: string;
  onProgress?: (progress: ExportProgress) => void;
  signal?: AbortSignal;
  download?: (blob: Blob, fileName: string) => void;
  timeline?: TimelineOptions;
}

export interface MotionExportResult {
  fileName: string;
  durationMs: number;
  mimeType: string;
  skipped: string[];
  /** webcodecs = deterministic offline encode; realtime = MediaRecorder fallback. */
  engine: 'webcodecs' | 'realtime';
  /** Set when a lettering face didn't load (the video may use a fallback face). */
  notice?: string;
}

export const MOTION_FPS = 30;

/** The video's two colours: the room behind the art (and every fade) and the paper of the outro's words. */
export interface MotionPalette {
  room: string;
  paper: string;
}

/**
 * The design tokens the video is painted with: the reader-room tokens, which index.css keeps identical in both
 * themes and which no skin restyles (page content, not chrome), so one comic exports the same video for everyone.
 */
export const MOTION_COLOR_TOKENS = { room: '--ds-reader-room', paper: '--ds-reader-paper-back' } as const;

/** A `--ds-*` token's value on the document root ('' when there is no document or no stylesheet). */
export const readCssToken = (name: string): string => {
  try {
    if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') return '';
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  } catch {
    return '';
  }
};

/**
 * The palette for one export, read once (frames stay a pure function of time). Without the app's stylesheet (a
 * test, a bare page) it falls back to the plate palette the title cards are already drawn in.
 */
export const motionPalette = (read: (name: string) => string = readCssToken): MotionPalette => ({
  room: read(MOTION_COLOR_TOKENS.room) || PLATE_COLORS.ink,
  paper: read(MOTION_COLOR_TOKENS.paper) || PLATE_COLORS.paper
});

// ── Telemetry (F10): one event per export, never content ────────────────────

export const MOTION_EXPORT_EVENT = 'motion_comic_export';

export type MotionExportOutcome = 'done' | 'failed' | 'cancelled';

/** Where an export got to (a failure's stage says what broke without quoting its message). */
export type MotionExportStage = 'setup' | 'loading' | 'fonts' | 'encoding' | 'saving' | 'done';

/** Everything the event carries: counts, timings, booleans and fixed enums. No title, line, name, URL or language. */
export interface MotionExportStats {
  aspect: MotionAspect;
  stage: MotionExportStage;
  engine?: MotionExportResult['engine'];
  /** Length of the video (ms). */
  videoMs: number;
  pages: number;
  panels: number;
  /** Pages whose art could not be loaded (count only). */
  skipped: number;
  rtl: boolean;
  overlay: boolean;
  /** A translated edition was exported. */
  edition: boolean;
  outro: boolean;
  /** A lettering face fell back. */
  fontFallback: boolean;
}

/** The telemetry event for one export (pure; `exportMotionComic` sends exactly one, whatever the outcome). */
export const motionExportEvent = (outcome: MotionExportOutcome, stats: MotionExportStats, elapsedMs: number): TelemetryEventInput => ({
  eventType: MOTION_EXPORT_EVENT,
  severity: outcome === 'failed' ? 'warn' : 'info',
  source: 'comic_studio',
  message: `Motion comic export ${outcome}`,
  metadata: { outcome, ...stats, elapsedMs: Math.max(0, Math.round(elapsedMs)) }
});

const nowMs = (): number => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());

/**
 * Draw `text` centred, wrapped to `maxW` with the script-aware wrapper (graphemes, kinsoku, never a
 * broken syllable), in the language's direction, starting at `y`; returns the y after the block.
 */
export const centeredText = (ctx: CanvasRenderingContext2D, text: string, lang: string, cx: number, y: number, maxW: number, lineH: number): number => {
  if ('direction' in ctx) (ctx as CanvasRenderingContext2D & { direction: CanvasDirection }).direction = dirOf(lang);
  ctx.textAlign = 'center';
  const lines = wrapLines(text, lang, maxW, (s) => ctx.measureText(s).width);
  lines.forEach((l, i) => ctx.fillText(l, cx, y + i * lineH));
  return y + lines.length * lineH;
};

export async function exportMotionComic(doc: ComicDoc, urlFor: UrlFor, opts: MotionExportOptions = {}): Promise<MotionExportResult> {
  const startedAt = nowMs();
  const stats: MotionExportStats = {
    aspect: opts.aspect || '9:16',
    stage: 'setup',
    videoMs: 0,
    pages: 0,
    panels: 0,
    skipped: 0,
    rtl: doc.format?.readingDirection === 'rtl',
    overlay: doc.format?.lettering === 'overlay',
    edition: Boolean(opts.lang && !sameLanguage(opts.lang, doc.format?.language || 'en')),
    outro: opts.timeline?.outro !== false,
    fontFallback: false
  };
  let outcome: MotionExportOutcome = 'failed';
  try {
    const result = await renderMotionComic(doc, urlFor, opts, stats);
    outcome = 'done';
    return result;
  } catch (err) {
    if (opts.signal?.aborted || (err instanceof ExportError && err.message === CANCELLED)) outcome = 'cancelled';
    throw err;
  } finally {
    // Exactly one event per export, sent through the batched telemetry queue (no request of its own).
    captureEvent(motionExportEvent(outcome, stats, nowMs() - startedAt));
  }
}

async function renderMotionComic(doc: ComicDoc, urlFor: UrlFor, opts: MotionExportOptions, stats: MotionExportStats): Promise<MotionExportResult> {
  if (typeof document === 'undefined') throw new ExportError('Video export runs in the browser.');
  const book = localizedFor(doc, opts.lang);
  const size = MOTION_SIZES[opts.aspect || '9:16'];
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const lang = book.format.language || 'en';
  canvas.setAttribute('lang', lang);
  canvas.setAttribute('dir', dirOf(lang));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new ExportError('This browser can’t draw video frames.');

  const planned = buildMotionTimeline(book, opts.timeline);
  const pageShots = planned.shots.filter((s) => s.kind === 'page');
  if (!pageShots.length) throw new ExportError('Nothing to animate yet — draw at least one page first.');
  stats.stage = 'loading';

  // Load art up front (bounded by the comic's size; pages are reused across shots).
  const skipped: string[] = [];
  const images = new Map<string, LoadedImage>();
  const labelOf = (key: string) => (key === 'cover' ? 'Cover' : `Page ${book.pages.find((p) => p.id === key)?.n ?? '?'}`);
  const load = async (key: string, url: string | undefined, report: boolean) => {
    if (images.has(key)) return;
    if (!url) {
      // Honest, never a silent blank: the shot is dropped and the reason reported.
      if (report) skipped.push(`${labelOf(key)} (image link not ready yet)`);
      return;
    }
    try {
      images.set(key, await loadExportImage(url, opts.signal));
    } catch (err) {
      if (opts.signal?.aborted) throw new ExportError(CANCELLED);
      skipped.push(`${labelOf(key)} (${(err as Error).message})`);
    }
  };
  try {
    opts.onProgress?.({ done: 0, total: 1, label: 'Loading pages…' });
    const coverAsset = book.cover.render.asset;
    const coverShot = planned.shots.some((s) => s.kind === 'cover');
    const wantsCover = coverShot || planned.shots.some((s) => s.plate === 'back_cover');
    if (wantsCover && coverAsset && canServeToOwner(coverAsset)) await load('cover', urlFor(coverAsset), coverShot);
    for (const shot of pageShots) {
      const page = book.pages.find((p) => p.id === shot.pageId)!;
      await load(page.id, urlFor(page.render.asset), true);
    }
    // Drop the shots whose art didn't arrive (the back cover keeps its placeholder vignette).
    const timeline = keepShots(planned, (s) => (s.kind === 'cover' ? images.has('cover') : s.kind === 'page' || s.kind === 'panel' ? images.has(s.pageId || '') : true));
    stats.skipped = skipped.length;
    stats.pages = timeline.shots.filter((s) => s.kind === 'page').length;
    stats.panels = timeline.shots.filter((s) => s.kind === 'panel').length;
    stats.videoMs = timeline.totalMs;
    if (!stats.pages) {
      throw new ExportError(`Couldn’t load any pages for the video.${skipped.length ? ` ${skipped.join('; ')}.` : ''}`);
    }
    stats.stage = 'fonts';
    const title = book.cover.title || book.brief.title || 'Untitled comic';
    const face = titleFaceFor(lang);
    const fonts = await prepareExportFonts([book], { extra: [{ id: face.id, weight: face.weight, text: title }] });
    stats.fontFallback = Boolean(fonts.notice);
    const drawFrame = createFrameDrawer(book, timeline, images, ctx, size, fonts.measure, motionPalette());
    const suffix = opts.lang && !sameLanguage(opts.lang, doc.format?.language || 'en') ? opts.lang : undefined;
    const stem = `${exportFileStem(book, suffix)}-motion-${(opts.aspect || '9:16').replace(':', 'x')}`;

    stats.stage = 'encoding';
    const encoded = (await encodeWithWebCodecs(canvas, drawFrame, timeline.totalMs, opts)) || (await recordRealtime(canvas, drawFrame, timeline.totalMs, opts));
    stats.engine = encoded.engine;
    if (!encoded.blob.size) throw new ExportError('The video came out empty. Try again.');
    stats.stage = 'saving';
    const fileName = `${stem}.${encoded.ext}`;
    (opts.download || downloadBlob)(encoded.blob, fileName);
    stats.stage = 'done';
    opts.onProgress?.({ done: timeline.totalMs, total: timeline.totalMs, label: 'Done' });
    return { fileName, durationMs: timeline.totalMs, mimeType: encoded.blob.type, skipped, engine: encoded.engine, ...(fonts.notice ? { notice: fonts.notice } : {}) };
  } finally {
    images.forEach((img) => img.release());
  }
}

interface Encoded {
  blob: Blob;
  ext: 'mp4' | 'webm';
  engine: MotionExportResult['engine'];
}

const newCanvas = (w: number, h: number): HTMLCanvasElement => {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
};

/** Frame renderer: a pure function of time over the loaded art. */
function createFrameDrawer(
  doc: ComicDoc,
  timeline: MotionTimeline,
  images: Map<string, LoadedImage>,
  ctx: CanvasRenderingContext2D,
  size: { width: number; height: number },
  measure: Measure,
  palette: MotionPalette
): (ms: number) => void {
  const lang = doc.format.language || 'en';
  /** The room colour over the whole frame at `alpha` (fades in from the room). */
  const veil = (alpha: number) => {
    if (alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha = Math.min(1, alpha);
    ctx.fillStyle = palette.room;
    ctx.fillRect(0, 0, size.width, size.height);
    ctx.restore();
  };
  // Plans per page (planned once at the art's own aspect; frames only filter what is revealed).
  const plansByPage = new Map<string, LetterPlan[]>();
  const plansFor = (page: Page, art: LoadedImage): LetterPlan[] => {
    let plans = plansByPage.get(page.id);
    if (!plans) {
      plans = doc.format.lettering === 'overlay' ? planLettering(doc, page, pageAspectFor(doc, page, art.width, art.height), measure) : [];
      plansByPage.set(page.id, plans);
    }
    return plans;
  };
  // A lettered copy of each page per revealed-balloon set (only rebuilt when it changes).
  const lettered = new Map<string, { key: string; canvas: HTMLCanvasElement }>();
  const letteredPage = (page: Page, visible: Set<string>): CanvasImageSource | undefined => {
    const art = images.get(page.id);
    if (!art) return undefined;
    const plans = plansFor(page, art).filter((p) => visible.has(p.lineId));
    if (!plans.length) return art.source;
    const key = plans.map((p) => p.lineId).sort().join('|');
    const cached = lettered.get(page.id);
    if (cached?.key === key) return cached.canvas;
    const c = cached?.canvas || newCanvas(art.width, art.height);
    const cx = c.getContext('2d');
    if (!cx) return art.source;
    cx.setTransform(1, 0, 0, 1, 0, 0);
    cx.clearRect(0, 0, c.width, c.height);
    cx.drawImage(art.source, 0, 0, c.width, c.height);
    drawLetteringOnPage(cx, plans, { x: 0, y: 0, width: c.width, height: c.height }, { createLayer: defaultLayerFactory });
    lettered.set(page.id, { key, canvas: c });
    return c;
  };
  // The cover, with its overlay title when the cover is textless (drawn once).
  let coverSource: CanvasImageSource | undefined;
  const cover = (): CanvasImageSource | undefined => {
    if (coverSource) return coverSource;
    const art = images.get('cover');
    if (!art) return undefined;
    const nodes = coverTitleNodes(doc, art.width / art.height, measure);
    if (!nodes.length) return (coverSource = art.source);
    const c = newCanvas(art.width, art.height);
    const cx = c.getContext('2d');
    if (!cx) return (coverSource = art.source);
    cx.drawImage(art.source, 0, 0, c.width, c.height);
    cx.save();
    cx.scale(c.width / 1000, c.width / 1000);
    drawSvgNodes(cx, nodes);
    cx.restore();
    return (coverSource = c);
  };
  // Plates as title cards, drawn once at a size that fits the frame.
  const plates = new Map<PlateKind, HTMLCanvasElement | null>();
  const plateSource = (kind: PlateKind): HTMLCanvasElement | null => {
    if (plates.has(kind)) return plates.get(kind)!;
    const layout = plateLayout(doc, kind);
    const scale = Math.min(size.width / layout.width, size.height / layout.height);
    const c = newCanvas(layout.width * scale, layout.height * scale);
    const cx = c.getContext('2d');
    if (!cx) {
      plates.set(kind, null);
      return null;
    }
    cx.scale(c.width / layout.width, c.width / layout.width);
    const art = layout.art ? images.get('cover') : undefined;
    drawPlate(cx, layout, art ? { source: art.source, width: art.width, height: art.height } : null);
    plates.set(kind, c);
    return c;
  };

  const outAspect = size.width / size.height;
  const rectFor = (shot: MotionShot): Rect | null => {
    const key = shot.kind === 'cover' ? 'cover' : shot.pageId;
    const img = key ? images.get(key) : undefined;
    if (!img) return null;
    return cameraRect(shot.box, img.width, img.height, outAspect, shot.kind === 'panel' ? 0.06 : 0.02);
  };
  const face = titleFaceFor(lang);

  return (ms: number) => {
    ctx.fillStyle = palette.room;
    ctx.fillRect(0, 0, size.width, size.height);
    const i = timeline.shots.findIndex((s) => ms >= s.startMs && ms < s.startMs + s.durationMs);
    const index = i === -1 ? timeline.shots.length - 1 : i;
    const shot = timeline.shots[index];
    const local = ms - shot.startMs;
    const progress = local / shot.durationMs;

    if (shot.kind === 'outro') {
      ctx.fillStyle = palette.paper;
      ctx.font = face.font(Math.round(size.width * 0.07));
      const end = centeredText(ctx, doc.cover.title || doc.brief.title || 'Untitled comic', lang, size.width / 2, size.height * 0.42, size.width * 0.84, size.width * 0.08);
      if ('direction' in ctx) (ctx as CanvasRenderingContext2D & { direction: CanvasDirection }).direction = 'ltr';
      ctx.font = `600 ${Math.round(size.width * 0.032)}px Inter, system-ui, sans-serif`;
      ctx.fillText('Made with DreamStream Comic Studio', size.width / 2, end + size.width * 0.05);
      ctx.save();
      ctx.globalAlpha = 0.6;
      ctx.font = `500 ${Math.round(size.width * 0.026)}px Inter, system-ui, sans-serif`;
      ctx.fillText('dreamstreamstudio.ai', size.width / 2, end + size.width * 0.1);
      ctx.restore();
      return;
    }

    if (shot.kind === 'plate' && shot.plate) {
      const plate = plateSource(shot.plate);
      if (!plate) return;
      // A slow push-in on the card, centred, with a fade in.
      const s = 1 + 0.03 * Math.min(1, Math.max(0, progress));
      const w = plate.width * s;
      const h = plate.height * s;
      ctx.drawImage(plate, (size.width - w) / 2, (size.height - h) / 2, w, h);
      if (local < 350) veil(1 - local / 350);
      return;
    }

    const key = shot.kind === 'cover' ? 'cover' : shot.pageId!;
    const page = shot.pageId ? doc.pages.find((p) => p.id === shot.pageId) : undefined;
    const visible = new Set<string>(shot.carried);
    shot.reveals.forEach((r) => local >= r.atMs && visible.add(r.lineId));
    const source = shot.kind === 'cover' ? cover() : page ? letteredPage(page, visible) : undefined;
    const target = rectFor(shot);
    if (!source || !target) return;

    // Glide from the previous shot's frame on the same image, then push in slowly.
    const prev = timeline.shots[index - 1];
    const prevKey = prev ? (prev.kind === 'cover' ? 'cover' : prev.pageId) : undefined;
    const prevRect = prev && prevKey === key && prev.kind !== 'plate' ? rectFor(prev) : null;
    const glide = Math.min(1, local / 450);
    let rect = prevRect ? lerpRect(kenBurns(prevRect, 1, 0.04), target, easeInOut(glide)) : target;
    rect = kenBurns(rect, progress, shot.kind === 'panel' ? 0.04 : 0.025);
    ctx.drawImage(source, rect.x, rect.y, rect.w, rect.h, 0, 0, size.width, size.height);

    // Fade in when the image changes (page turn / cover → page 1).
    if (!prevRect && local < 350) veil(1 - local / 350);
  };
}

/** Offline, deterministic encode (WebCodecs + mediabunny). Null when the browser can't. */
async function encodeWithWebCodecs(
  canvas: HTMLCanvasElement,
  drawFrame: (ms: number) => void,
  totalMs: number,
  opts: MotionExportOptions
): Promise<Encoded | null> {
  if (typeof VideoEncoder === 'undefined') return null;
  const mb = await import('mediabunny');
  const codec = await mb.getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], { width: canvas.width, height: canvas.height, quality: mb.QUALITY_HIGH });
  if (!codec) return null;
  const mp4 = codec === 'avc';
  const target = new mb.BufferTarget();
  const output = new mb.Output({ format: mp4 ? new mb.Mp4OutputFormat({ fastStart: 'in-memory' }) : new mb.WebMOutputFormat(), target });
  const source = new mb.CanvasSource(canvas, { codec, quality: mb.QUALITY_HIGH, keyFrameInterval: 2 });
  output.addVideoTrack(source, { frameRate: MOTION_FPS });
  await output.start();
  const frames = Math.max(1, Math.ceil((totalMs / 1000) * MOTION_FPS));
  try {
    for (let f = 0; f < frames; f += 1) {
      if (opts.signal?.aborted) throw new ExportError(CANCELLED);
      drawFrame((f * 1000) / MOTION_FPS);
      await source.add(f / MOTION_FPS, 1 / MOTION_FPS);
      if (f % 15 === 0) opts.onProgress?.({ done: f, total: frames, label: `Rendering video… ${Math.round((f / frames) * 100)}%` });
    }
    await output.finalize();
  } catch (err) {
    await output.cancel().catch(() => undefined);
    throw err;
  }
  if (!target.buffer) return null;
  return { blob: new Blob([target.buffer], { type: mp4 ? 'video/mp4' : 'video/webm' }), ext: mp4 ? 'mp4' : 'webm', engine: 'webcodecs' };
}

/** Real-time fallback: animate the canvas and record it with MediaRecorder. */
async function recordRealtime(
  canvas: HTMLCanvasElement,
  drawFrame: (ms: number) => void,
  totalMs: number,
  opts: MotionExportOptions
): Promise<Encoded> {
  const capture = (canvas as HTMLCanvasElement & { captureStream?: (fps?: number) => MediaStream }).captureStream;
  if (typeof MediaRecorder === 'undefined' || typeof capture !== 'function') {
    throw new ExportError('This browser can’t record video. Try Chrome, Edge or Safari 17+.');
  }
  const format = pickRecorderMime((m) => MediaRecorder.isTypeSupported(m));
  if (!format) throw new ExportError('This browser can’t record MP4 or WebM video.');
  const stream = capture.call(canvas, MOTION_FPS);
  const recorder = new MediaRecorder(stream, { mimeType: format.mime, videoBitsPerSecond: 8_000_000 });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const stopped = new Promise<void>((resolve) => (recorder.onstop = () => resolve()));
  drawFrame(0);
  recorder.start(1000);
  const startedAt = performance.now();
  try {
    await new Promise<void>((resolve, reject) => {
      const tick = () => {
        if (opts.signal?.aborted) return reject(new ExportError(CANCELLED));
        const ms = performance.now() - startedAt;
        drawFrame(Math.min(ms, totalMs - 1));
        opts.onProgress?.({ done: Math.min(ms, totalMs), total: totalMs, label: `Recording… ${Math.round((ms / totalMs) * 100)}% (keep this tab open)` });
        if (ms >= totalMs) resolve();
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  } finally {
    if (recorder.state !== 'inactive') recorder.stop();
    stream.getTracks().forEach((t) => t.stop());
  }
  await stopped;
  return { blob: new Blob(chunks, { type: format.mime.split(';')[0] }), ext: format.ext, engine: 'realtime' };
}
