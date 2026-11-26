// Page editor model (mobile.md §5.6; P2-EDITOR). Pure: no DOM, so every rule here is unit-tested and the
// page editor, its bottom toolbar and its tools sheet agree on one answer.
//
//  - editorLayoutFor(): which of the six editor layouts a window gets (phone, phone landscape, tablet
//    portrait, desktop / tablet landscape, and the two foldable postures).
//  - toolsSheetHeights() / nextToolsDetent(): the tools sheet's detents (peek = Edit with AI,
//    half = actions, quality check and versions, full = the script).
//  - editorImageWidth(): which image variant the editor stage asks for (contract §13.4 "Variants").
//  - editionViewDoc() / editionOps(): editing a translated edition. The art is shared; text edits
//    become `translation` ops and geometry becomes `edition_balloon` ops, so the source dialogue and
//    the source balloon positions are never overwritten from another language.
//  - swipeTurn(): a horizontal swipe on the editor header turns the page on phones.

import type { Balloon, BalloonGeometryOverride, ComicDoc, Line, Page } from '../../../../shared/comic/doc';
import type { DocOp } from '../../../../shared/comic/ops';
import { i18nOf, lineSourceHash, localizeDoc } from '../../../../shared/comic/i18n';
import { sameLanguage } from '../../../../shared/comic/languages';
import type { FormFactor } from '../formFactor';
import { snapDetent } from '../sheets/snap';
import { variantWidthFor } from '../media/imageVariants';

// ── Layout ───────────────────────────────────────────────────────────────────

export type EditorLayoutKind = 'phone' | 'phone-landscape' | 'tablet-portrait' | 'desktop' | 'fold-book' | 'fold-tabletop';

export interface EditorLayout {
  kind: EditorLayoutKind;
  /** Where the page tools live: a bottom sheet, a collapsible side sheet, today's aside, or the second screen. */
  tools: 'sheet' | 'side' | 'aside' | 'segment';
  /** Where Move / Mark up, undo / redo and the lettering tools live. */
  toolbar: 'bottom' | 'rail' | 'top';
  /** Width (px) of the aside or side sheet (0 for sheets and stacked segments). */
  toolsWidth: number;
  /** Edge to edge: no backdrop to tap, safe areas padded by the editor itself. */
  fullBleed: boolean;
  /**
   * Where the lettering inspector goes (fx-editor): a bottom sheet (phones; tablets in portrait, standing on the
   * collapsed tools handle), docked in the Page tools aside (tablet landscape and desktop), or floating beside the
   * page's bounds (landscape phones, foldables), never over the page.
   */
  inspector: EditorInspector;
  /** The lettering inspector is a bottom sheet (`inspector === 'sheet'`). */
  compactInspector: boolean;
  /** The mini filmstrip sits under the stage, or at the top of the tools. */
  filmstrip: 'stage' | 'tools';
  /** Dual-segment foldables: the first segment's size and the hinge gap (px). */
  split?: { axis: 'columns' | 'rows'; first: number; gap: number };
}

export type EditorInspector = 'sheet' | 'aside' | 'floating';

type LayoutInput = Pick<FormFactor, 'width' | 'height' | 'widthClass' | 'heightClass' | 'coarse' | 'orientation' | 'segments'>;

/** Below this width the editor has no room for a backdrop (it fills the window). */
export const EDITOR_INSET_MIN_WIDTH = 1024;
/** Side sheet on landscape phones (mobile.md §5.6), aside on tablets / desktop. */
export const SIDE_SHEET_W = 320;
export const ASIDE_W = 360;
export const ASIDE_W_LARGE = 400;

export function editorLayoutFor(ff: LayoutInput): EditorLayout {
  const w = Number.isFinite(ff.width) && ff.width > 0 ? ff.width : 1024;
  const h = Number.isFinite(ff.height) && ff.height > 0 ? ff.height : 768;
  const seg = ff.segments;
  if (seg && seg.count === 2 && seg.axis) {
    const hinge = seg.hinge;
    if (seg.axis === 'horizontal') {
      // Book posture: the page on the left screen, the tools on the right one.
      const first = hinge ? Math.max(0, Math.round(hinge.start)) : Math.round(w / 2);
      const gap = hinge ? Math.max(0, Math.round(hinge.end - hinge.start)) : 0;
      return { kind: 'fold-book', tools: 'segment', toolbar: 'top', toolsWidth: Math.max(0, w - first - gap), fullBleed: true, inspector: 'floating', compactInspector: false, filmstrip: 'stage', split: { axis: 'columns', first, gap } };
    }
    // Tabletop: the page on the top screen, the tools (and the mode row) on the bottom one.
    const first = hinge ? Math.max(0, Math.round(hinge.start)) : Math.round(h / 2);
    const gap = hinge ? Math.max(0, Math.round(hinge.end - hinge.start)) : 0;
    return { kind: 'fold-tabletop', tools: 'segment', toolbar: 'top', toolsWidth: 0, fullBleed: true, inspector: 'floating', compactInspector: false, filmstrip: 'tools', split: { axis: 'rows', first, gap } };
  }
  if (ff.heightClass === 'compact') {
    return { kind: 'phone-landscape', tools: 'side', toolbar: 'rail', toolsWidth: SIDE_SHEET_W, fullBleed: true, inspector: 'floating', compactInspector: false, filmstrip: 'tools' };
  }
  if (ff.widthClass === 'compact') {
    return { kind: 'phone', tools: 'sheet', toolbar: 'bottom', toolsWidth: 0, fullBleed: true, inspector: 'sheet', compactInspector: true, filmstrip: 'tools' };
  }
  const portrait = ff.orientation === 'portrait' || h > w;
  if (portrait && (w < EDITOR_INSET_MIN_WIDTH || ff.coarse)) {
    return { kind: 'tablet-portrait', tools: 'sheet', toolbar: 'top', toolsWidth: 0, fullBleed: w < EDITOR_INSET_MIN_WIDTH || ff.coarse, inspector: 'sheet', compactInspector: true, filmstrip: 'tools' };
  }
  return { kind: 'desktop', tools: 'aside', toolbar: 'top', toolsWidth: w >= 1200 ? ASIDE_W_LARGE : ASIDE_W, fullBleed: w < EDITOR_INSET_MIN_WIDTH, inspector: 'aside', compactInspector: false, filmstrip: 'stage' };
}

// ── The Pro workspace (master plan §2.7, PE-SHELL slice 1) ────────────────────

/** The tool rail (desktop, px). */
export const PRO_RAIL_W = 48;
/** The Layers / Assets rail on the left from 1440 px (px). */
export const PRO_LEFT_RAIL_W = 280;
export const PRO_LEFT_RAIL_MIN_WIDTH = 1440;

/**
 * How the Pro view lays out a window (Easy keeps today's layout):
 *  - 'docked' (desktop and tablet landscape, ≥ 1024): the 48 px rail, the canvas, and the docked inspector at the
 *    aside's width (360 px, 400 px from 1200), plus the 280 px Layers / Assets rail from 1440 px. The dock is a
 *    column of the layout, so it can never overlap the page.
 *  - 'tool-row' (tablet portrait): today's layout with the tools as a row under the top bar.
 *  - 'phone' (phones, landscape phones, foldables): today's layout; the inspector stays a bottom sheet (phones) and the
 *    thumb bar gains Layers.
 * Pure; tested.
 */
export interface ProWorkspaceLayout {
  kind: 'docked' | 'tool-row' | 'phone';
  railW: number;
  dockW: number;
  leftRailW: number;
}

export function proWorkspaceFor(layout: Pick<EditorLayout, 'kind' | 'toolsWidth'>, width: number): ProWorkspaceLayout {
  if (layout.kind === 'desktop') {
    const w = Number.isFinite(width) && width > 0 ? width : 1024;
    return { kind: 'docked', railW: PRO_RAIL_W, dockW: layout.toolsWidth || ASIDE_W, leftRailW: w >= PRO_LEFT_RAIL_MIN_WIDTH ? PRO_LEFT_RAIL_W : 0 };
  }
  if (layout.kind === 'tablet-portrait') return { kind: 'tool-row', railW: 0, dockW: 0, leftRailW: 0 };
  return { kind: 'phone', railW: 0, dockW: 0, leftRailW: 0 };
}

// ── Tools sheet detents ──────────────────────────────────────────────────────

export type ToolsDetent = 'peek' | 'half' | 'full';
export const TOOLS_DETENTS: readonly ToolsDetent[] = ['peek', 'half', 'full'];
/** Peek shows the "Edit with AI" field and its Apply button. */
export const TOOLS_PEEK_MIN_PX = 208;

/**
 * Tablets: the tools sheet collapses to its 44 px handle ("Page tools") instead of closing (they have no toolbar to
 * reopen it). The handle stands on the home-indicator inset, so on screen it is `TOOLS_HANDLE_CSS` tall.
 */
export const TOOLS_HANDLE_PX = 44;
export const TOOLS_HANDLE_CSS = `calc(${TOOLS_HANDLE_PX}px + var(--sa-bottom-eff, 0px))`;

/** Sheet heights (px) for an available body height: peek ≥ 208 px (≈ 30 %), half 50 %, full = all of it. */
export function toolsSheetHeights(avail: number): Record<ToolsDetent, number> {
  const a = Math.max(0, Math.round(Number.isFinite(avail) ? avail : 0));
  const peek = Math.min(a, Math.max(TOOLS_PEEK_MIN_PX, Math.round(a * 0.3)));
  const half = Math.min(a, Math.max(peek, Math.round(a * 0.5)));
  return { peek, half, full: a };
}

/**
 * Where a released sheet drag lands: a detent, or null to close it (only when `dismissible`).
 * `velocity` is px/s, positive = moving down (shrinking).
 */
export function nextToolsDetent(h: number, velocity: number, avail: number, dismissible: boolean): ToolsDetent | null {
  const heights = toolsSheetHeights(avail);
  const order = TOOLS_DETENTS.filter((d, i) => i === 0 || heights[d] > heights[TOOLS_DETENTS[i - 1]] + 1);
  const i = snapDetent(h, velocity, order.map((d) => heights[d]), { dismissible });
  return i < 0 ? null : order[i] ?? 'peek';
}

/** The next detent for the grabber button (peek → half → full → peek). */
export const cycleToolsDetent = (d: ToolsDetent): ToolsDetent => TOOLS_DETENTS[(TOOLS_DETENTS.indexOf(d) + 1) % TOOLS_DETENTS.length];

// ── Images ───────────────────────────────────────────────────────────────────

/**
 * The CSS width to ask `urlFor` for on the editor stage, or undefined for the original:
 * ≤ 1080w on phones at fit, the original on tablets/desktop or past 1.6× zoom, 480w under saveData
 * (1080w once zoomed). The width is divided by the (capped) DPR so `variantFor` never upgrades a
 * 1080w cap to the original on a 2× screen.
 */
export function editorImageWidth(ff: Pick<FormFactor, 'widthClass' | 'heightClass' | 'saveData'>, zoom: number, pageCssWidth: number | undefined, dpr = 1): number | undefined {
  const cap = variantWidthFor('editor', ff, zoom);
  if (!cap) return undefined;
  const ratio = Math.min(2, Math.max(1, Number.isFinite(dpr) ? dpr : 1));
  const css = pageCssWidth && pageCssWidth > 0 ? Math.min(pageCssWidth, cap / ratio) : cap / ratio;
  return Math.max(1, Math.floor(css));
}

// ── Editions ─────────────────────────────────────────────────────────────────

/** Is `lang` a translated edition of this comic (not the source)? */
export const isEditionLang = (doc: ComicDoc, lang?: string | null): lang is string =>
  !!lang && !sameLanguage(lang, doc.format.language) && !!i18nOf(doc).editions[lang];

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/**
 * The doc as the `lang` edition draws — exactly what a reader and the export of that edition draw:
 * `localizeDoc` (shared/comic/i18n), which applies the edition's balloon overrides over stored source
 * balloons AND appends the edition's own positions for software-placed lines (no stored source balloon).
 * The source language (or a language with no edition) is the doc itself.
 */
export function editionViewDoc(doc: ComicDoc, lang: string): ComicDoc {
  return isEditionLang(doc, lang) ? localizeDoc(doc, lang) : doc;
}

const GEOMETRY_KEYS = ['x', 'y', 'w', 'tailX', 'tailY'] as const;
const SHARED_BALLOON_KEYS = ['z', 'locked', 'linkTo'] as const;

/** Same position, size and tail (absent and present differ: dropping a tail is a change). */
const sameGeometry = (a: Partial<Balloon>, b: Partial<Balloon>): boolean =>
  GEOMETRY_KEYS.every((k) => {
    const x = a[k];
    const y = b[k];
    if (!finite(x) || !finite(y)) return !finite(x) && !finite(y);
    return Math.abs(x - y) < 1e-9;
  });

const findLine = (doc: ComicDoc, pageId: string, lineId: string): Line | undefined => {
  const page = doc.pages.find((p) => p.id === pageId);
  for (const panel of page?.panels || []) {
    const l = panel.lines.find((x) => x.id === lineId);
    if (l) return l;
  }
  return undefined;
};

/** The source's stored balloon of a line (undefined for a software-placed line). */
const storedBalloon = (doc: ComicDoc, pageId: string, lineId: string): Balloon | undefined =>
  doc.pages.find((p) => p.id === pageId)?.balloons.find((b) => b.lineId === lineId);

/**
 * The shared keys this patch CHANGES against the stored source balloon (every present one for a line
 * with none). Ops that send the whole balloon (Reset position, Tail on) carry the stored z / linkTo /
 * locked unchanged — that is not the user asking to restack, lock or link.
 */
const sharedChanges = (patch: Partial<Balloon>, src: Balloon | undefined): Partial<Balloon> => {
  const out: Partial<Balloon> = {};
  for (const k of SHARED_BALLOON_KEYS) {
    if (!(k in patch) || patch[k] === src?.[k]) continue;
    (out as Record<string, unknown>)[k] = patch[k];
  }
  return out;
};

const geometryOf = (patch: Partial<Balloon>): BalloonGeometryOverride => {
  const out: BalloonGeometryOverride = {};
  for (const k of GEOMETRY_KEYS) {
    const v = patch[k];
    if (finite(v)) out[k] = v;
  }
  if (typeof patch.pinned === 'boolean') out.pinned = patch.pinned;
  return out;
};

/**
 * The `translation` op for a typed edition text (the server forces status/at/sourceHash too). Null for a
 * "don't translate" line: every edition draws its original text, so a translation would never show.
 */
export function translationEditOp(doc: ComicDoc, lang: string, pageId: string, lineId: string, text: string, now = Date.now()): DocOp | null {
  const line = findLine(doc, pageId, lineId);
  const t = text.trim();
  if (!line || !t || line.noTranslate === true) return null;
  return { op: 'translation', lang, lineId, patch: { text: t, status: 'edited', sourceHash: lineSourceHash(line), at: now } };
}

/**
 * Rewrite lettering ops made on an edition's view so they land in that edition:
 *  - "Link to previous" (a `balloon` op that CHANGES `linkTo`) drops the whole batch, counted: the
 *    connector belongs to the original, like Unlink below — and the batch's pin of the previous balloon
 *    must not freeze that balloon in the edition either;
 *  - `balloon` geometry (x, y, w, tail, pinned: a drag, a nudge, "Keep here", Reset position, Tail on)
 *    → `edition_balloon`;
 *  - a `balloon` that CHANGES a SHARED key (stacking `z`, `locked`) is the user's whole intent: it goes to
 *    the shared source balloon when that is stored, and is dropped (counted) when it is not — inventing a
 *    default source balloon would move the original. Geometry riding along with it (the full resolved
 *    balloon `balloonOp` carries for a software-placed line, Lock's implied pin) is NEVER written into the
 *    edition: that would freeze the balloon there as a side effect (bug hunt LE-3). A shared key that is
 *    merely carried with its stored value (Reset position and Tail on send the whole balloon) is no
 *    intent: the geometry is the change, and it lands in the edition;
 *  - `balloons` (a whole-page replace) → one `edition_balloon` per balloon whose geometry differs from what
 *    the edition draws now (Tidy on this language). A replace that only changes shared keys (Unlink) moves
 *    nothing and is counted as dropped, so the editor says the connector belongs to the original (LE-4);
 *  - `line` text → `translation`; any other `line` change (kind, speaker, delete, move) belongs to the
 *    original and is dropped (counted, so the editor can say so);
 *  - `line_style` / `letter_style` pass through: style is shared by every language.
 */
export function editionOps(ops: readonly DocOp[], lang: string, sourceDoc: ComicDoc, now = Date.now()): { ops: DocOp[]; dropped: number } {
  // "Link to previous": the connector belongs to the original (as Unlink does). Nothing of the batch is
  // written — not the link on the original, not the previous balloon's pin into this edition.
  if (ops.some((o) => o.op === 'balloon' && !!o.patch && 'linkTo' in sharedChanges(o.patch, storedBalloon(sourceDoc, o.pageId, o.lineId)))) return { ops: [], dropped: 1 };
  const out: DocOp[] = [];
  let dropped = 0;
  for (const op of ops) {
    switch (op.op) {
      case 'balloon': {
        const patch = op.patch || {};
        const src = storedBalloon(sourceDoc, op.pageId, op.lineId);
        const shared = sharedChanges(patch, src);
        if (Object.keys(shared).length) {
          if (src) out.push({ op: 'balloon', pageId: op.pageId, lineId: op.lineId, patch: shared });
          else dropped += 1;
          break;
        }
        const geo = geometryOf(patch);
        // Shared keys carried at their stored values with no position, size or tail (Lock on a balloon
        // that is already locked: only its implied pin is left) move nothing in this edition.
        if (SHARED_BALLOON_KEYS.some((k) => k in patch) && !GEOMETRY_KEYS.some((k) => k in geo)) break;
        if (Object.keys(geo).length) out.push({ op: 'edition_balloon', lang, lineId: op.lineId, patch: geo });
        else dropped += 1;
        break;
      }
      case 'balloons': {
        // What the edition draws now on this page (overrides applied, edition-only positions appended):
        // the array was computed from exactly this view, so an untouched balloon compares equal.
        const drawn = new Map((editionViewDoc(sourceDoc, lang).pages.find((p) => p.id === op.pageId)?.balloons || []).map((b) => [b.lineId, b]));
        let moved = 0;
        let sharedChanged = false;
        for (const b of op.balloons) {
          const prev = drawn.get(b.lineId);
          if (prev && sameGeometry(prev, b)) {
            if (SHARED_BALLOON_KEYS.some((k) => prev[k] !== b[k])) sharedChanged = true;
            continue;
          }
          const geo = geometryOf(b);
          delete geo.pinned;
          if (!Object.keys(geo).length) continue;
          out.push({ op: 'edition_balloon', lang, lineId: b.lineId, patch: geo });
          moved += 1;
        }
        if (!moved && sharedChanged) dropped += 1;
        break;
      }
      case 'line': {
        const keys = op.patch ? Object.keys(op.patch) : [];
        if (op.patch && keys.length === 1 && keys[0] === 'text' && typeof op.patch.text === 'string') {
          const t = translationEditOp(sourceDoc, lang, op.pageId, op.id, op.patch.text, now);
          if (t) out.push(t);
          else dropped += 1;
        } else dropped += 1;
        break;
      }
      case 'line_style':
      case 'letter_style':
        out.push(op);
        break;
      default:
        dropped += 1;
    }
  }
  return { ops: out, dropped };
}

// ── Gestures ─────────────────────────────────────────────────────────────────

/** A header swipe of ≥ 60 px that is mostly horizontal turns the page: -1 = previous, 1 = next. */
export const SWIPE_TURN_PX = 60;
export function swipeTurn(dx: number, dy: number, rtl = false): -1 | 0 | 1 {
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || Math.abs(dx) < SWIPE_TURN_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return 0;
  const dir: -1 | 1 = dx < 0 ? 1 : -1; // swipe left → next page (like turning a page)
  return rtl ? (dir === 1 ? -1 : 1) : dir;
}

// ── Selection vs. a covering sheet ───────────────────────────────────────────

/**
 * How many px of the stage a fixed bottom sheet covers (0 when it sits below the stage). Used to shrink
 * the stage while the phone lettering inspector is open, so the selected balloon is never under it.
 */
export const coveredByBottomSheet = (stageBottom: number, sheetTop: number): number =>
  Number.isFinite(stageBottom) && Number.isFinite(sheetTop) ? Math.max(0, Math.round(stageBottom - sheetTop)) : 0;

/**
 * Is a selection (viewport px) out of the visible stage? Judged by its centre, so a big balloon that
 * merely overhangs a zoomed view (the user zoomed in on it) is not "lost".
 */
export const selectionOutOfView = (sel: { top: number; bottom: number; left: number; right: number } | null, view: { top: number; bottom: number; left: number; right: number } | null): boolean => {
  if (!sel || !view) return false;
  const cx = (sel.left + sel.right) / 2;
  const cy = (sel.top + sel.bottom) / 2;
  return cx < view.left || cx > view.right || cy < view.top || cy > view.bottom;
};

/** localStorage: the one-time editor hint was dismissed ('1') on this device (signed out, and before fx-editor). */
export const COACH_KEY = 'cs.coach.editor';

/** The hint's dismissal, per account (fx-editor): `cs.coach.editor:<account id>`; signed out, the device key. */
export const coachKeyFor = (accountId?: string | null): string => {
  const id = (accountId ?? '').trim().toLowerCase();
  return id ? `${COACH_KEY}:${id}` : COACH_KEY;
};

/** Was the editor hint dismissed for this account (or on this device before it was remembered per account)? */
export const coachDismissed = (accountId?: string | null): boolean => readFlag(coachKeyFor(accountId)) === '1' || readFlag(COACH_KEY) === '1';
/** localStorage: the phone tools sheet was closed ('closed') or left open. */
export const TOOLS_SHEET_KEY = 'cs.editor.tools';

export const readFlag = (key: string): string | null => {
  try {
    return typeof window === 'undefined' ? null : window.localStorage.getItem(key);
  } catch {
    return null;
  }
};
export const writeFlag = (key: string, value: string): void => {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* private mode / blocked storage: the flag just doesn't stick */
  }
};

/** The page a header swipe turns to (sorted by n), or undefined at either end. */
export const turnTarget = (pages: readonly Page[], currentId: string, dir: -1 | 0 | 1): Page | undefined => {
  if (!dir) return undefined;
  const sorted = [...pages].sort((a, b) => a.n - b.n);
  const i = sorted.findIndex((p) => p.id === currentId);
  return i < 0 ? undefined : sorted[i + dir];
};
