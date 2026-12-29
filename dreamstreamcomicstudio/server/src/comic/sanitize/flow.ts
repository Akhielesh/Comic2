// The client patch pages_flow (shared/comic/pagesFlow.ts): the comic back in the format and the pages it had, or in its
// new ones again. It names pages and panels the comic has, so no panel can be made, lost or written in here. What a page
// says about itself, its layout and its frames go through the checks of the ops that write each of them alone.

import { DOC_LIMITS } from '../../../../shared/comic/limits.js';
import { normalizeErrorDetail, normalizePageContinuity, trashOf, type ComicDoc, type Page, type PanelSize } from '../../../../shared/comic/doc.js';
import { applyOp, SAFE_ID_RE, type DocOp } from '../../../../shared/comic/ops.js';
import { flowedPages, type FlowDrawing, type FlowPage, type FlowPanel, type PagesFlowOp } from '../../../../shared/comic/pagesFlow.js';
import type { SanitizeCtx } from '../extensions.js';
import { StudioError } from '../types.js';
import { PANEL_SIZES } from './panels.js';
import { enteredText } from './text.js';
import { pageCapFor } from './timeline.js';

const bad = (message: string) => new StudioError('BAD_REQUEST', message, { status: 400 });
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const idOf = (v: unknown, what: string): string => {
  if (typeof v !== 'string' || !SAFE_ID_RE.test(v)) throw bad(`Invalid ${what} id.`);
  return v;
};
const listOf = (v: unknown, max: number, what: string, min = 1): unknown[] => {
  if (!Array.isArray(v) || v.length < min || v.length > max) throw bad(`Invalid ${what}.`);
  return v;
};
const panelOf = (v: unknown): FlowPanel => {
  if (!isObject(v)) return idOf(v, 'panel');
  if (v.size !== undefined && !PANEL_SIZES.includes(v.size as PanelSize)) throw bad('Invalid panel size.');
  return { id: idOf(v.id, 'panel'), ...(v.size !== undefined ? { size: v.size as PanelSize } : {}), ...(v.frame !== undefined ? { frame: v.frame as never } : {}) };
};

/** That a page's last drawing failed, and why: its words, bounded. Nothing here names a picture. */
const drawingOf = (v: unknown, now: number): FlowDrawing => {
  if (!isObject(v) || (v.status !== 'none' && v.status !== 'failed')) throw bad('Invalid page drawing.');
  const count = (n: unknown, max: number) => (typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= max ? n : undefined);
  const attempts = count(v.attempts, 99);
  const updatedAt = count(v.updatedAt, now);
  const errorDetail = normalizeErrorDetail(v.errorDetail);
  return {
    status: v.status,
    ...(typeof v.error === 'string' && v.error ? { error: enteredText(v.error, 1000) } : {}),
    ...(errorDetail ? { errorDetail } : {}),
    ...(attempts !== undefined ? { attempts } : {}),
    ...(updatedAt !== undefined ? { updatedAt } : {})
  };
};

/** A page's continuity without somebody, or a scene, taken out of the comic since: their going is no reason to keep the
 *  whole comic from going back. */
const stillHere = (doc: ComicDoc, v: FlowPage['continuity']): FlowPage['continuity'] => {
  if (!isObject(v)) return v;
  const { sceneId, cast, ...rest } = v;
  return {
    ...rest,
    ...(sceneId !== undefined && doc.scenes?.some((s) => s.id === sceneId) ? { sceneId } : {}),
    ...(isObject(cast) ? { cast: Object.fromEntries(Object.entries(cast).filter(([id]) => doc.cast.some((c) => c.id === id))) } : cast === undefined ? {} : { cast })
  } as FlowPage['continuity'];
};

const PAGE_WORDS = ['summary', 'layout', 'turnHook', 'chapterTitle', 'readerNote'] as const;

/** `checked`: the same batch rules for the smaller ops (jobs.ts sanitizePatchOps), on the comic given. */
export function sanitizePagesFlow(doc: ComicDoc, raw: Record<string, unknown>, ctx: SanitizeCtx | undefined, checked: (on: ComicDoc, ops: DocOp[]) => DocOp[]): PagesFlowOp {
  if (doc.handmade) throw bad('A handmade book keeps the pages as they were drawn.');
  const entries = listOf(raw.pages, DOC_LIMITS.pages, 'pages').map((v) => {
    if (!isObject(v)) throw bad('Invalid page.');
    // A page the person added and has not filled yet has no panels.
    return { ...v, id: idOf(v.id, 'page'), ...(v.panels !== undefined ? { panels: listOf(v.panels, DOC_LIMITS.panelsPerPage, 'panels', 0).map(panelOf) } : {}) } as FlowPage;
  });
  const gone = raw.gone === undefined ? [] : listOf(raw.gone, DOC_LIMITS.pages, 'pages').map((v) => idOf(v, 'page'));
  if (entries.length > Math.max(pageCapFor(ctx), doc.pages.length)) throw new StudioError('LIMIT', `A comic can have up to ${pageCapFor(ctx)} pages.`, { status: 409 });
  if (entries.some((e) => trashOf(doc).some((t) => t.page.id === e.id))) throw bad('A page with that id already exists.');

  // Where the panels go, before anything is said about a page: refused as a whole when the pages changed since.
  const plain: PagesFlowOp = {
    op: 'pages_flow',
    pages: entries.map((e): FlowPage => ({
      id: e.id,
      ...(e.panels ? { panels: e.panels.map((p): FlowPanel => (typeof p === 'string' ? p : { id: p.id, ...(p.size ? { size: p.size } : {}), ...(p.frame === null ? { frame: null } : {}) })) } : {}),
      ...(doc.pages.some((p) => p.id === e.id) ? {} : { summary: '', layout: '', ...(e.drawing !== undefined ? { drawing: drawingOf(e.drawing, ctx?.now ?? Date.now()) } : {}) })
    })),
    ...(gone.length ? { gone } : {})
  };
  if (!flowedPages(doc, { ...plain, pages: entries })) throw new StudioError('CONFLICT', 'The pages changed since, so this can’t be put back on its own.', { status: 409 });
  let on = applyOp(doc, plain);
  const out: PagesFlowOp = { op: 'pages_flow', pages: plain.pages, ...(gone.length ? { gone } : {}) };
  /** One smaller op through its own check, then onto the page. */
  const pass = <K extends DocOp['op']>(op: Extract<DocOp, { op: K }>): Extract<DocOp, { op: K }> => {
    const [clean] = checked(on, [op]);
    on = applyOp(on, clean);
    return clean as Extract<DocOp, { op: K }>;
  };
  if (raw.format !== undefined) {
    if (!isObject(raw.format)) throw bad('Invalid format.');
    const { patch } = pass<'format'>({ op: 'format', patch: raw.format });
    out.format = Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, v ?? null])) as never;
  }
  out.pages = entries.map((entry, i): FlowPage => {
    const next: FlowPage = { ...plain.pages[i] };
    const pageId = entry.id;
    const words = Object.fromEntries(PAGE_WORDS.filter((k) => entry[k] !== undefined).map((k) => [k, entry[k]]));
    if (Object.keys(words).length) {
      const { patch } = pass<'page'>({ op: 'page', id: pageId, patch: words as Partial<Page> });
      for (const k of Object.keys(words)) (next as unknown as Record<string, unknown>)[k] = (patch as Record<string, unknown>)[k] ?? (k === 'summary' || k === 'layout' ? '' : null);
    }
    if (entry.continuity !== undefined) {
      const { patch } = pass<'continuity'>({ op: 'continuity', pageId, patch: stillHere(doc, entry.continuity) });
      next.continuity = (patch && normalizePageContinuity(patch)) || null;
    }
    const framed = (entry.panels ?? []).filter((p): p is Exclude<FlowPanel, string> => typeof p !== 'string' && !!p.frame);
    if (framed.length || entry.frameStyle !== undefined) {
      const clean = pass<'page_frames'>({ op: 'page_frames', pageId, moveBalloons: false, ...(framed.length ? { frames: framed.map((p) => ({ panelId: p.id, frame: p.frame! })) } : {}), ...(entry.frameStyle !== undefined ? { frameStyle: entry.frameStyle } : {}) });
      if (entry.frameStyle !== undefined) next.frameStyle = clean.frameStyle ?? null;
      const frames = new Map((clean.frames ?? []).map((f) => [f.panelId, f.frame]));
      next.panels = next.panels?.map((p) => {
        const id = typeof p === 'string' ? p : p.id;
        return frames.has(id) ? { ...(typeof p === 'string' ? { id } : p), frame: frames.get(id) } : p;
      });
    }
    if (entry.composition !== undefined) {
      const page = on.pages.find((p) => p.id === pageId)!;
      // `restore`: this puts a layout back that the page had, so nothing is picked anew.
      next.composition = pass<'page_composition'>({ op: 'page_composition', pageId, composition: entry.composition, restore: { layout: page.layout, sizes: page.panels.map((p) => p.size) } }).composition;
    }
    return next;
  });
  return out;
}
