// What this device finds about a photo of a handmade book, before it is sent: the page (or both pages of a spread),
// how sure it is, what is wrong in words-to-be, how much it looks like a cover, and a cleaned preview. The same
// shared code as the server's flat (shared/comic/handmade), run in the worker (handmade.worker.ts) or, without one,
// on the main thread in small chunks. Nothing here talks to the network.

import { cleanupPage } from '../../../shared/comic/handmade/cleanup';
import { coverScore, detectPage, pageFlags, type Side } from '../../../shared/comic/handmade/detect';
import type { Rgba, YieldFn } from '../../../shared/comic/handmade/image';
import { defaultRecipe } from '../../../shared/comic/handmade/recipe';
import type { CleanupFlag, CleanupRecipe, Quad } from '../../../shared/comic/handmade/types';

/** Long edge the worker analyses at (the main-thread fallback uses FALLBACK_EDGE). */
export const WORKER_EDGE = 1024;
export const FALLBACK_EDGE = 768;

export interface AnalyzedPage {
  recipe: CleanupRecipe;
  quad: Quad;
  /** What is wrong with this page: a spread's pages share the light and the focus, never each other's cut side. */
  flags: CleanupFlag[];
  cutSides: Side[];
}

export interface AnalyzeResult {
  /** One page, or the left and right pages of a spread. */
  pages: AnalyzedPage[];
  confidence: number;
  /** Of the first page's cleaned preview. */
  coverScore: number;
  paperScore: number;
  /** The first page cleaned (WebP/PNG), or null when the browser cannot encode. */
  preview: Blob | null;
  /** Where the page sits on the preview (px), for the lift animation. */
  frame: { x: number; y: number; w: number; h: number; canvasW: number; canvasH: number } | null;
}

export type EncodeFn = (img: Rgba) => Promise<Blob | null>;

/** Finds the page(s) in `src` and cleans a preview of the first one. */
export async function analyzeRgba(src: Rgba, opts: { previewLong: number; tick?: YieldFn; encode: EncodeFn }): Promise<AnalyzeResult> {
  const found = await detectPage(src, opts.tick);
  const recipes = found.pages.map((p): CleanupRecipe => ({ ...defaultRecipe('text', p.quad), ...(p.half ? { half: p.half } : {}) }));
  const res = await cleanupPage(src, recipes[0], { long: opts.previewLong, ...(opts.tick ? { tick: opts.tick } : {}) });
  const score = await coverScore(res.image);
  // A likely cover is cleaned as art (chroma and paper texture kept); the server flat follows the recipe sent.
  const pages = found.pages.map((p, i): AnalyzedPage => ({
    quad: p.quad,
    recipe: score >= 0.3 ? { ...recipes[i], mode: 'art' } : recipes[i],
    flags: [...new Set<CleanupFlag>([...pageFlags(found, p), ...res.flags])],
    cutSides: p.cutSides
  }));
  return {
    pages,
    confidence: found.confidence,
    coverScore: score,
    paperScore: found.paperScore,
    preview: await opts.encode(res.image),
    frame: { ...res.page, canvasW: res.image.w, canvasH: res.image.h }
  };
}

/** A preview of `src` cleaned with `recipe` (the corner editor: geometry only while dragging, everything on release). */
export async function previewRgba(src: Rgba, recipe: CleanupRecipe, opts: { long: number; tick?: YieldFn; encode: EncodeFn }): Promise<Blob | null> {
  const res = await cleanupPage(src, recipe, { long: opts.long, ...(opts.tick ? { tick: opts.tick } : {}) });
  return opts.encode(res.image);
}

/** The size that fits inside a long edge (never enlarged). */
export const fitInside = (w: number, h: number, long: number): { w: number; h: number } => {
  const s = Math.min(1, long / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
};
