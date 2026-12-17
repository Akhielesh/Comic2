// One-panel fixes (fix_panel; pro plan §4.4 B8; docs/features/pro-edit.md § Fix one panel).
//
// fix_panel is a SPEND that runs on the core spend pipeline in jobs.ts (startSpend: validation, the lock, keys, plan
// access, the quote, the gate — a stale chip quote re-gates, budgets hold, BYOK is flagged; then the money-safe
// preflight, the reservation and RenderRun.panelFix). jobs.ts calls the hooks below at each step:
//   fixPanelProblem   before anything (null = go; a sentence = blocked, nothing spent)
//   fixPanelJobs      what the quote prices ('panel' jobs: the locked model one step down + one check run; the
//                     client's chips price the same list: shared/comic/panelFix.ts panelFixJobs)
//   compileFixPanel   the image job (prompts.compilePanelFix: Image 1 `__panel__` crop, Image 2 `__page__`, then the
//                     panel's sheets and, when drawings lead, the best drawing)
//   finishFixPanel    the model's panel → the page raster to store (raster.pasteIntoCut into a COPY of the page)
//   fixPanelMeta      the new version's meta (the parent's cuts and shape; parts with this panel's current when the
//                     redraw drew its plan — VIS-1's redrawMeta — and today's spec hash once nothing is left out of
//                     date; the parent's check scoped to this panel and marked pending — shared pendingPanelCheck — so the frames
//                     hold while the page check runs once, scoped to this panel, for the price the quote already holds)
// A panel is fixed only inside a verified rectangle (shared panelEditBounds: user-confirmed cuts, the layout guide's
// cuts on a rectangular cell, or a measured rectangle); anything else is refused here with the editor's own reason,
// before any spend.
// "Redraw panel N to fit" (mode 'extend', LAY-3; page-compositions.md § Shape it by hand): a panel whose frame was
// reshaped by hand past its drawing is drawn again into its cut grown to the frame's shape (shared extendBox: inside
// the drawing, clear of every other panel's cut). The paste goes into exactly that rectangle and the new version's cut
// for the panel becomes it, so the frame shows its whole picture again (panelFixBounds is the one box rule).

import type { Box, ComicDoc, Page, VersionMeta } from '../../../../shared/comic/doc.js';
import { findPage } from '../../../../shared/comic/doc.js';
import type { ImageJobKind } from '../../../../shared/comic/models.js';
import { panelEditBounds, type PanelEditBounds } from '../../../../shared/comic/panelEdit.js';
import { extendBox } from '../../../../shared/comic/panelize/reach.js';
import { nameCutsOp } from '../../../../shared/comic/editor/scene.js';
import { PANEL_FIX_SAYS, panelFixJobs, pendingPanelCheck } from '../../../../shared/comic/panelFix.js';
import { panelRedrawMeta } from '../../../../shared/comic/direct/redrawMeta.js';
import { sanitizePicks } from '../../../../shared/comic/direct/vocab.js';
import { canServeToOwner } from '../../../../shared/comic/safety.js';
import type { ActionHandler } from '../extensions.js';
import type { FixPanelAction } from '../jobs.js';
import { pasteIntoCut } from '../panelize/raster.js';
import { compilePanelFix, type CompileOptions } from '../prompts.js';
import { StudioError, type CompiledImageJob } from '../types.js';

/**
 * The redraw drew the panel's plan: the Panel sheet's "Redraw panel N" (mode 'redraw', its instruction compiled from
 * what changed, and the vocabulary picks that name those changes). Any other fix repairs the drawing as it is.
 */
export const coversPlan = (action: Pick<FixPanelAction, 'mode' | 'picks'>): boolean => action.mode === 'redraw' && sanitizePicks(action.picks).length > 0;

/** fix_panel is a core spend (jobs.ts), so no registry handler: the registry list stays empty. */
export const PANEL_FIX_ACTIONS: ActionHandler[] = [];

/** Longest instruction a panel fix sends (the job bounds it again; the route screens the same text). */
export const FIX_PANEL_INSTRUCTION_MAX = 2000;

const words = (s: unknown): string => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, FIX_PANEL_INSTRUCTION_MAX) : '');

const finiteBox = (b: unknown): b is Box =>
  !!b && typeof b === 'object' && ['x', 'y', 'w', 'h'].every((k) => typeof (b as Record<string, unknown>)[k] === 'number' && Number.isFinite((b as Record<string, number>)[k]));

/** `inner` lies inside `outer` (a hair of rounding allowed). */
const inside = (inner: Box, outer: Box): boolean =>
  inner.w > 0 && inner.h > 0 && inner.x >= outer.x - 0.0005 && inner.y >= outer.y - 0.0005 &&
  inner.x + inner.w <= outer.x + outer.w + 0.0005 && inner.y + inner.h <= outer.y + outer.h + 0.0005;

/**
 * The rectangle of the page's drawing this fix crops, draws and pastes into: the panel's verified rectangle
 * (panelEditBounds), or for "Redraw panel N to fit" its cut grown to the frame's shape (extendBox).
 */
export function panelFixBounds(doc: ComicDoc, page: Page, action: Pick<FixPanelAction, 'mode' | 'panelId'>): PanelEditBounds {
  if (action.mode === 'extend') {
    const r = extendBox(doc, page, action.panelId);
    return r.ok === false ? { ok: false, reason: r.reason } : { ok: true, box: r.box };
  }
  const panel = page.panels.find((p) => p.id === action.panelId);
  return panel ? panelEditBounds(page, panel.n) : { ok: false, reason: 'That panel is no longer on the page.' };
}

/** Why this fix can't run now (a sentence for the user), or null. Pure: the doc as it is. */
export function fixPanelProblem(doc: ComicDoc, action: FixPanelAction): string | null {
  const page = findPage(doc, action.pageId);
  if (!page) return 'That page is no longer in the plan.';
  const panel = page.panels.find((p) => p.id === action.panelId);
  if (!panel) return 'That panel is no longer on the page.';
  const asset = page.render.asset;
  if (page.render.status !== 'ready' || !asset?.path) return PANEL_FIX_SAYS.notDrawn(page.n);
  // Reference gate (safety.md §3.2): a blocked or quarantined take is never sent to a model, not even to fix it.
  if (!canServeToOwner(asset)) return PANEL_FIX_SAYS.notServable(page.n);
  if (action.mode === 'draw') return `Panel ${panel.n} already has art. Fix it or draw it again instead. Nothing was drawn or charged.`;
  if (action.mode !== 'fix' && action.mode !== 'redraw' && action.mode !== 'extend') return 'Say how to fix the panel.';
  if (action.mode === 'fix' && !words(action.instruction)) return `Say what to fix in panel ${panel.n}.`;
  if (action.mode === 'extend' && action.region !== undefined) return `Redrawing panel ${panel.n} to fit takes the whole panel. Nothing was drawn or charged.`;
  const bounds = panelFixBounds(doc, page, action);
  if (bounds.ok === false) return bounds.reason;
  if (action.region !== undefined && (!finiteBox(action.region) || !inside(action.region, bounds.box))) {
    return `Mark an area inside panel ${panel.n}.`;
  }
  return null;
}

/** The image jobs the quote prices: the shared list the client's chips price too (shared/comic/panelFix.ts). */
export function fixPanelJobs(_doc: ComicDoc, _action: FixPanelAction): { kind: ImageJobKind; count: number; label: string }[] {
  return panelFixJobs();
}

export interface FixPanelCompileOptions extends CompileOptions {
  /** The panel's verified rectangle on the current drawing (panelEditBounds). */
  panelBox: Box;
  /** The crop sent as Image 1: the box plus its context, clipped at the page (raster.panelContextBox). */
  panelCrop: Box;
  /** A marked area inside the panel is outlined on the page reference. */
  hasRegion?: boolean;
  /** VIS-3: pinned spots are numbered on the page reference (`__spots__`), with the person's doodles for them. */
  spots?: boolean;
  guides?: { path: string; spot: number }[];
}

/** The compiled image job for this fix (prompts.compilePanelFix). Throws a sentence when the page or panel is gone. */
export function compileFixPanel(doc: ComicDoc, action: FixPanelAction, opts: FixPanelCompileOptions): CompiledImageJob {
  const page = findPage(doc, action.pageId);
  const panel = page?.panels.find((p) => p.id === action.panelId);
  if (!page || !panel) throw new StudioError('BAD_REQUEST', 'That panel is no longer on the page.', { status: 400 });
  const mode = action.mode === 'redraw' ? 'redraw' : action.mode === 'extend' ? 'extend' : 'fix';
  const { panelBox, panelCrop, hasRegion, spots, guides, ...compile } = opts;
  return compilePanelFix(doc, page, { ...compile, panelN: panel.n, mode, instruction: words(action.instruction), panelBox, panelCrop, hasRegion: !!hasRegion, ...(spots ? { spots } : {}), ...(guides?.length ? { guides } : {}) });
}

export interface FixPanelFinishInput {
  doc: ComicDoc;
  action: FixPanelAction;
  /** What the model drew (the panel with its context). */
  drawn: string;
  /** The page's drawing the fix started from (loaded on demand). */
  base: () => Promise<string>;
  /** The panel's rectangle the crop was made from. */
  box?: Box;
  /** The context the crop was made with (raster.PANEL_CROP_CONTEXT). */
  context?: number;
  /** The shape asked of the model for the crop. */
  aspect?: string;
}

/**
 * The page raster to store as the new version: the drawn crop pasted into exactly the panel of a copy of the page
 * (lossless; gutters, borders, other panels and the lettering space untouched). Null when it can't be made (the job
 * then fails honestly: paid, nothing on the page changed).
 */
export async function finishFixPanel(input: FixPanelFinishInput): Promise<string | null> {
  const page = findPage(input.doc, input.action.pageId);
  const panel = page?.panels.find((p) => p.id === input.action.panelId);
  const bounds = page && panel ? panelFixBounds(input.doc, page, input.action) : undefined;
  const box = input.box ?? (bounds?.ok ? bounds.box : undefined);
  if (!box) return null;
  const base = await input.base();
  return pasteIntoCut({ base, drawn: input.drawn, box, ...(input.context !== undefined ? { context: input.context } : {}), ...(input.aspect ? { aspect: input.aspect } : {}) });
}

/**
 * The new version's extra meta: the parent's cuts and page shape (the frames did not move; the crop's shape is never
 * the page's, so a parent without a stored shape leaves the version without one too), parts that certify only this
 * panel and only when the redraw drew its plan (coversPlan; a parent without parts stays without: one panel never
 * certifies the others), today's spec hash once nothing is left out of date — and the parent's check scoped to this
 * panel and marked pending (pendingPanelCheck):
 * the frames it measured stay, so the panel's checked edges hold from the moment the fix lands. The page check that
 * runs next (letterPage `panel`) replaces that report with its scoped reading.
 */
export function fixPanelMeta(doc: ComicDoc, action: FixPanelAction, box?: Box): Partial<VersionMeta> {
  const page = findPage(doc, action.pageId);
  const panel = page?.panels.find((p) => p.id === action.panelId);
  if (!page || !panel) return {};
  const parent = page.render;
  const cuts = action.mode === 'extend' && box ? extendedCuts(page, panel.id, box) : parent.cuts;
  // VIS-1 (shared/comic/direct/redrawMeta.ts): only this panel's entry can change, and only when the redraw drew the
  // panel's plan (the Panel sheet's redraw: mode 'redraw' with its picks). A fix that repairs the drawing keeps the
  // parent's entry, so the panel keeps what is still out of date. The page takes today's spec hash only when nothing is
  // left out of date; else it keeps the parent's, and with it exactly the remaining reasons.
  const { parts, specHash } = panelRedrawMeta(doc, page, parent, [panel.id], coversPlan(action));
  return {
    ...(cuts ? { cuts } : {}),
    // Always set (undefined clears it): the compiled job's shape is the crop's, which versionMeta wrote first.
    aspect: parent.aspect,
    parts,
    ...(specHash ? { specHash } : {}),
    qc: pendingPanelCheck(parent.qc, panel.n),
    // VIS-2: a directed take (it drew the person's picks): the Change card and the take's own Undo read it.
    ...(coversPlan(action) ? { change: { kind: 'direct' as const, panelIds: [panel.id], picks: sanitizePicks(action.picks) } } : {})
  };
}

/**
 * "Redraw panel N to fit": the parent's cuts with this panel's cut moved to the rectangle it was drawn into (every cut
 * named by the panel that shows it first, so no picture slides to another panel). Undefined when the page has no cuts.
 */
function extendedCuts(page: Page, panelId: string, box: Box): VersionMeta['cuts'] {
  const named = nameCutsOp(page);
  const cuts = named && named.op === 'page_cuts' ? named.cuts : page.render.cuts;
  if (!cuts) return undefined;
  const ownIndex = cuts.cuts.findIndex((c) => c.panelId === panelId);
  const index = ownIndex >= 0 ? ownIndex : cuts.cuts.some((c) => c.panelId) ? -1 : page.panels.findIndex((p) => p.id === panelId);
  if (index < 0 || !cuts.cuts[index]) return cuts;
  return { ...cuts, cuts: cuts.cuts.map((c, i) => (i === index ? { ...c, panelId, box: { ...box } } : c)) };
}
