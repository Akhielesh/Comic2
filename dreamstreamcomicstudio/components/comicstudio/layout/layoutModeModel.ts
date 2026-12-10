// Layout mode's words and rules (LAY-3; docs/features/pro-edit.md § Layout mode, page-compositions.md § Shape it by
// hand). Pure, so every state is tested without a screen:
//
//   • the panel bar's tools, in one list (VIS-4 adds "Draw it" to it, never a second bar); kids see Bigger · Split ·
//     Join on the bar and the rest behind More;
//   • handle sizes (44 px; 56 px round handles for kids), keyboard steps (arrows 1 %, Shift 5 %) and the handle cycle;
//   • how the bar is presented (phones: docked above the safe area, a 300 px right rail in landscape; tablets and
//     desktops: a popover beside the panel);
//   • the fit words on a drawn page ("Fits the drawing" / "Needs a redraw to fit" / "May look soft") from the shared
//     cropReach ($0), and which "Redraw … to fit" asks the page offers.
//
// Every edit is a shared pure edit (shared/comic/editor/frames.ts and handLayout.ts) wrapped by handEdit, so a page
// with a layout becomes the person's own and one Undo puts frames and layout back together.

import type { Box, ComicDoc, Page } from '../../../shared/comic/doc';
import { aspectValue } from '../../../shared/comic/composition/family';
import type { Handle } from '../../../shared/comic/editor/transform';
import { joinFramesEdit, makeBiggestEdit, splitFrameEdit, type SplitDir } from '../../../shared/comic/editor/frames';
import { handEdit, straightFramesOf, type HandOpts } from '../../../shared/comic/editor/handLayout';
import { refuse, type EditResult } from '../../../shared/comic/editor/scene';
import { cropReach, type CropReach } from '../../../shared/comic/panelize/reach';
import { recropWord, type RecropWord } from '../board/cellsModel';
import { keyStep } from '../board/layoutPresentation';

// The light half (the editor reads it before this chunk loads): sizes, steps, presentation and words.
export { handlePx, keyStep, layoutWords, PAGE_MIN_SHARE, presentationFor, RAIL_PX, type LayoutPresentation } from '../board/layoutPresentation';

// ── The tools (one list) ───────────────────────────────────────────────────────────────────────────────────────

export type LayoutToolId = 'bigger' | 'split' | 'join' | 'edge' | 'more';

export interface LayoutTool {
  id: LayoutToolId;
  label: string;
  /** The words kids read (plain; never a design term). */
  kids: string;
  /** On the kids' bar itself (the rest sit behind More). */
  kidsBar: boolean;
  /** Needs a panel picked. */
  needsPanel: boolean;
}

/** Layout mode's tools, in bar order. One list: a later tool ("Draw it") joins here, never a second bar. */
export const LAYOUT_TOOLS: readonly LayoutTool[] = [
  { id: 'bigger', label: 'Bigger', kids: 'Bigger', kidsBar: true, needsPanel: true },
  { id: 'split', label: 'Split', kids: 'Split', kidsBar: true, needsPanel: true },
  { id: 'join', label: 'Join', kids: 'Join', kidsBar: true, needsPanel: true },
  { id: 'edge', label: 'Edge', kids: 'Edges', kidsBar: false, needsPanel: true },
  { id: 'more', label: 'More', kids: 'More', kidsBar: true, needsPanel: false }
];

/** The tools on the bar for this person (kids: Bigger, Split, Join and More; Edges and Shadow behind More). */
export const barToolsFor = (kids: boolean): LayoutTool[] => LAYOUT_TOOLS.filter((t) => !kids || t.kidsBar);

export type MoreItem = 'edge' | 'shadow' | 'breathe' | 'mirror';
/** What More holds (kids: Edges first, then Shadow and the rest). */
export const moreItemsFor = (kids: boolean): MoreItem[] => (kids ? ['edge', 'shadow', 'breathe', 'mirror'] : ['shadow', 'breathe', 'mirror']);

// ── Handles and keys (sizes, steps and presentation: board/layoutPresentation.ts) ──────────────────────────────

/** The frame handles Enter cycles through (corner resizes), in order; undefined = the frame itself (arrows move it). */
export const FRAME_HANDLES: readonly Handle[] = ['se', 'sw', 'nw', 'ne'];
export const nextFrameHandle = (h: Handle | undefined): Handle | undefined => {
  if (!h) return FRAME_HANDLES[0];
  const i = FRAME_HANDLES.indexOf(h);
  return i < 0 || i === FRAME_HANDLES.length - 1 ? undefined : FRAME_HANDLES[i + 1];
};
const HANDLE_WORD: Record<Handle, string> = { n: 'top', s: 'bottom', e: 'right', w: 'left', ne: 'top right', nw: 'top left', se: 'bottom right', sw: 'bottom left' };
export const handleWord = (h: Handle): string => `${HANDLE_WORD[h]} corner`;

/** An arrow key's step on a gutter, in page units along its axis (null: not an arrow for this axis). */
export const gutterKeyDelta = (key: string, shift: boolean, axis: 'x' | 'y'): number | null => {
  const step = keyStep(shift);
  if (key === 'PageUp') return -0.05;
  if (key === 'PageDown') return 0.05;
  if (axis === 'x') return key === 'ArrowRight' ? step : key === 'ArrowLeft' ? -step : null;
  return key === 'ArrowDown' ? step : key === 'ArrowUp' ? -step : null;
};

/** An arrow key's move in page units (x, y), or null. */
export const arrowDelta = (key: string, shift: boolean): { dx: number; dy: number } | null => {
  const s = keyStep(shift);
  if (key === 'ArrowLeft') return { dx: -s, dy: 0 };
  if (key === 'ArrowRight') return { dx: s, dy: 0 };
  if (key === 'ArrowUp') return { dx: 0, dy: -s };
  if (key === 'ArrowDown') return { dx: 0, dy: s };
  return null;
};

// ── Fit words ──────────────────────────────────────────────────────────────────────────────────────────────────

export type FitWordText = RecropWord | 'The picture fits' | 'Needs drawing again to fit';
/** The fit word, adult or kid. */
export const fitWordFor = (fits: boolean, kids: boolean): FitWordText => (kids ? (fits ? 'The picture fits' : 'Needs drawing again to fit') : recropWord(fits ? 1 : 0));

export interface FitView extends CropReach {
  word: FitWordText;
  panelN: number;
}

/** The fit words for one panel at `box` (default its frame), or null (no picture, nothing to say). $0, from shared cropReach. */
export function fitViewOf(doc: ComicDoc, page: Page, panelId: string, kids: boolean, box?: Box): FitView | null {
  const reach = cropReach(doc, page, panelId, box);
  const panel = page.panels.find((p) => p.id === panelId);
  if (!reach || !panel) return null;
  return { ...reach, word: fitWordFor(reach.fits, kids), panelN: panel.n };
}

/** Whether a box goes past the drawing's reach (by more than a hair). */
export const pastReach = (box: Box, reach: Box): boolean =>
  box.x < reach.x - 0.002 || box.y < reach.y - 0.002 || box.x + box.w > reach.x + reach.w + 0.002 || box.y + box.h > reach.y + reach.h + 0.002;

/** "Redraw page 3 to fit" (whole page into its frames) and "Redraw panel 2 to fit" (one panel). */
export const redrawPageLabel = (n: number, kids: boolean): string => (kids ? `Draw page ${n} again to fit` : `Redraw page ${n} to fit`);
export const redrawPanelLabel = (n: number, kids: boolean): string => (kids ? `Draw picture ${n} again to fit` : `Redraw panel ${n} to fit`);

/**
 * The redraw asks a drawn page offers in Layout mode: the panel's own ("Redraw panel N to fit", fix_panel extend) when
 * its frame no longer fits its drawing; the page's ("Redraw page N to fit") only where the page draws into its frames
 * (cells pages on for this person and book), so the redraw draws the layout shown.
 */
export const redrawAsksFor = (o: { drawn: boolean; compose: boolean; fits: boolean | null }): { panel: boolean; page: boolean } => ({
  panel: o.drawn && o.fits === false,
  page: o.drawn && o.compose && o.fits === false
});

// ── Edits the bar makes (shared pure edits, wrapped so a laid-out page becomes the person's own) ───────────────

/** Split a frame across its longer side: a wide frame side by side ("down"), a tall one stacked ("across"). */
export const splitDirFor = (doc: Pick<ComicDoc, 'format'>, box: Box): SplitDir => {
  const aspect = aspectValue(doc.format.pageAspect);
  return box.w * aspect >= box.h ? 'down' : 'across';
};

export const biggerEdit = (doc: ComicDoc, page: Page, panelId: string, opts: HandOpts): EditResult =>
  handEdit(doc, page, (d, p) => makeBiggestEdit(d, p, panelId), opts);

export const splitEdit = (doc: ComicDoc, page: Page, panelId: string, opts: HandOpts): EditResult => {
  const i = page.panels.findIndex((p) => p.id === panelId);
  if (i < 0) return refuse('That panel is not on this page.');
  const box = straightFramesOf(doc, page)[i];
  const dir = splitDirFor(doc, box);
  return handEdit(doc, page, (d, p) => splitFrameEdit(d, p, panelId, dir), opts);
};

/**
 * Join a panel with a neighbour: the next panel in reading order first, then the one before, then any other that joins
 * cleanly. The first refusal's words when none can.
 */
export function joinEdit(doc: ComicDoc, page: Page, panelId: string, opts: HandOpts): EditResult {
  const me = page.panels.find((p) => p.id === panelId);
  if (!me) return refuse('That panel is not on this page.');
  if (page.panels.length < 2) return refuse('There is no other panel to join it with.');
  const order = [...page.panels].filter((p) => p.id !== panelId).sort((a, b) => {
    const da = a.n === me.n + 1 ? -2 : a.n === me.n - 1 ? -1 : Math.abs(a.n - me.n);
    const db = b.n === me.n + 1 ? -2 : b.n === me.n - 1 ? -1 : Math.abs(b.n - me.n);
    return da - db;
  });
  let first: EditResult | null = null;
  for (const other of order) {
    const r = handEdit(doc, page, (d, p) => joinFramesEdit(d, p, panelId, other.id), opts);
    if (r.ok) return r;
    first ??= r;
  }
  return first ?? refuse('There is no other panel to join it with.');
}

/** The Undo toast's words for an edit ("Panel 2 split · Undo"): the edit's own label. */
export const toastWords = (r: Extract<EditResult, { ok: true }>): string => r.label;
