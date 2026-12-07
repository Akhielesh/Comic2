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
//   fixPanelMeta      the new version's meta (the parent's cuts and shape, parts with this panel's current, and the
//                     parent's check scoped to this panel and marked pending — shared pendingPanelCheck — so the frames
//                     hold while the page check runs once, scoped to this panel, for the price the quote already holds)
// A panel is fixed only inside a verified rectangle (shared panelEditBounds: user-confirmed cuts or a measured
// rectangle); anything else is refused here with the editor's own reason, before any spend.

import type { Box, ComicDoc, VersionMeta } from '../../../../shared/comic/doc.js';
import { findPage } from '../../../../shared/comic/doc.js';
import type { ImageJobKind } from '../../../../shared/comic/models.js';
import { panelEditBounds } from '../../../../shared/comic/panelEdit.js';
import { PANEL_FIX_SAYS, panelFixJobs, pendingPanelCheck } from '../../../../shared/comic/panelFix.js';
import { partsOf } from '../../../../shared/comic/parts.js';
import { canServeToOwner } from '../../../../shared/comic/safety.js';
import type { ActionHandler } from '../extensions.js';
import type { FixPanelAction } from '../jobs.js';
import { pasteIntoCut } from '../panelize/raster.js';
import { compilePanelFix, type CompileOptions } from '../prompts.js';
import { StudioError, type CompiledImageJob } from '../types.js';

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
  if (action.mode === 'extend') return `Redrawing a panel to a new shape isn't available yet. Nothing was drawn or charged.`;
  if (action.mode !== 'fix' && action.mode !== 'redraw') return 'Say how to fix the panel.';
  if (action.mode === 'fix' && !words(action.instruction)) return `Say what to fix in panel ${panel.n}.`;
  const bounds = panelEditBounds(page, panel.n);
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
}

/** The compiled image job for this fix (prompts.compilePanelFix). Throws a sentence when the page or panel is gone. */
export function compileFixPanel(doc: ComicDoc, action: FixPanelAction, opts: FixPanelCompileOptions): CompiledImageJob {
  const page = findPage(doc, action.pageId);
  const panel = page?.panels.find((p) => p.id === action.panelId);
  if (!page || !panel) throw new StudioError('BAD_REQUEST', 'That panel is no longer on the page.', { status: 400 });
  const mode = action.mode === 'redraw' ? 'redraw' : 'fix';
  const { panelBox, panelCrop, hasRegion, ...compile } = opts;
  return compilePanelFix(doc, page, { ...compile, panelN: panel.n, mode, instruction: words(action.instruction), panelBox, panelCrop, hasRegion: !!hasRegion });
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
  const bounds = page && panel ? panelEditBounds(page, panel.n) : undefined;
  const box = input.box ?? (bounds?.ok ? bounds.box : undefined);
  if (!box) return null;
  const base = await input.base();
  return pasteIntoCut({ base, drawn: input.drawn, box, ...(input.context !== undefined ? { context: input.context } : {}), ...(input.aspect ? { aspect: input.aspect } : {}) });
}

/**
 * The new version's extra meta: the parent's cuts and page shape (the frames did not move; the crop's shape is never
 * the page's, so a parent without a stored shape leaves the version without one too), parts that certify only this
 * panel — the parent's parts with this panel's current fingerprint (a parent without parts stays without: one panel
 * never certifies the others) — and the parent's check scoped to this panel and marked pending (pendingPanelCheck):
 * the frames it measured stay, so the panel's checked edges hold from the moment the fix lands. The page check that
 * runs next (letterPage `panel`) replaces that report with its scoped reading.
 */
export function fixPanelMeta(doc: ComicDoc, action: FixPanelAction): Partial<VersionMeta> {
  const page = findPage(doc, action.pageId);
  const panel = page?.panels.find((p) => p.id === action.panelId);
  if (!page || !panel) return {};
  const parent = page.render;
  const mine = partsOf(doc, page).panels?.[panel.id];
  const parts = parent.parts
    ? { ...parent.parts, panels: { ...(parent.parts.panels ?? {}), ...(mine ? { [panel.id]: mine } : {}) } }
    : undefined;
  return {
    ...(parent.cuts ? { cuts: parent.cuts } : {}),
    // Always set (undefined clears it): the compiled job's shape is the crop's, which versionMeta wrote first.
    aspect: parent.aspect,
    parts,
    qc: pendingPanelCheck(parent.qc, panel.n)
  };
}
