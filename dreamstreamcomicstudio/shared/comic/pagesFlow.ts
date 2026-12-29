// The pages_flow op (docs/features/comic-studio-v4.md § Reshape the book): the comic's format and which panels stand on
// which page, changed together, with an exact inverse. One op, because half of it is never right: a format without its
// pages, or a page taken away before its panels have moved.
//
// Panels are named by id and moved as they are now, so words written since go along and none is ever carried twice. The
// op says what changes and nothing else. It is all or nothing: when the book is not the one it was made for (a page or
// a panel added since, a page drawn, lettered or drawing now), the comic stays exactly as it is.

import { emptyRender, type ComicDoc, type Format, type Page, type PageComposition, type PageContinuity, type Panel, type PanelFrame, type PanelSize, type FrameStyle, type RenderState } from './doc.js';
import { DOC_LIMITS } from './limits.js';

/** A panel on its page: its id, or its id with the size or the frame it takes there (null: no frame). */
export type FlowPanel = string | { id: string; size?: PanelSize; frame?: PanelFrame | null };

/** What a page says about itself. Left out: as it is. null: none. */
export interface FlowWords {
  summary?: string;
  layout?: string;
  turnHook?: string | null;
  chapterTitle?: string | null;
  readerNote?: string | null;
  continuity?: PageContinuity | null;
  composition?: PageComposition | null;
  frameStyle?: Partial<FrameStyle> | null;
}

/** What a drawing that came to nothing leaves on a page: that it failed, and why. Never a picture. */
export type FlowDrawing = Pick<RenderState, 'status' | 'error' | 'errorDetail' | 'attempts' | 'updatedAt'>;
const DRAWING = ['status', 'error', 'errorDetail', 'attempts', 'updatedAt'] as const;

/** One page of the book, in its new place. Only an id: the page stays as it is. A new page brings its panels, its
 *  summary and its layout. */
export interface FlowPage extends FlowWords {
  id: string;
  /** Every panel on it, in order. Left out: the panels it has. */
  panels?: FlowPanel[];
  /** A new page only: its last drawing failed. */
  drawing?: FlowDrawing;
}

export type PagesFlowOp = {
  op: 'pages_flow';
  /** Only what changes (null clears a choice nobody has made). */
  format?: Partial<Format>;
  /** Every page of the book, in order. */
  pages: FlowPage[];
  /** The pages it takes away. Their panels stand on another page. */
  gone?: string[];
};

export const FLOW_CLIENT_OPS = ['pages_flow'] as const;

const WORDS = ['summary', 'layout', 'turnHook', 'chapterTitle', 'readerNote', 'continuity', 'composition', 'frameStyle'] as const;

const busy = (p: Page): boolean => p.render.status === 'queued' || p.render.status === 'rendering';
const drawn = (p: Page): boolean => !!p.render.asset?.path || p.render.history.length > 0;

/** No picture, no picture on its way, and nothing placed or marked on the page itself: its panels can move. */
const canGiveUpPanels = (p: Page): boolean =>
  !drawn(p) && !busy(p) && !p.balloons.length && !p.layers?.length && !p.motion && p.artMode !== 'panels' && !p.pins?.length && !p.guides?.length && !p.readerAlt;

/** Nothing on it but its script: nothing styled by hand either. */
export const isLoosePage = (p: Page): boolean => canGiveUpPanels(p) && !p.panels.some((x) => x.lines.some((l) => l.styleId || l.src));

const same = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const idOf = (p: FlowPanel): string => (typeof p === 'string' ? p : p.id);
const changes = (p: FlowPage): boolean => Object.keys(p).some((k) => k !== 'id');

/** The op that turns the comic `from` into `to`'s format and pages. */
export function pagesFlowOp(from: Pick<ComicDoc, 'format' | 'pages'>, to: { format: Format; pages: readonly Page[] }): PagesFlowOp {
  const format: Record<string, unknown> = {};
  for (const k of new Set([...Object.keys(from.format), ...Object.keys(to.format)]) as Set<keyof Format>) if (!same(from.format[k], to.format[k])) format[k] = to.format[k] ?? null;
  const was = new Map(from.pages.map((p) => [p.id, p]));
  const panels = new Map(from.pages.flatMap((p) => p.panels.map((x) => [x.id, x] as const)));
  const pages = to.pages.map((page): FlowPage => {
    const old = was.get(page.id);
    const out: Record<string, unknown> = { id: page.id };
    const list = page.panels.map((x): FlowPanel => {
      const now = panels.get(x.id);
      const size = now?.size === x.size ? {} : { size: x.size };
      const frame = same(now?.frame, x.frame) ? {} : { frame: x.frame ?? null };
      return Object.keys(size).length || Object.keys(frame).length ? { id: x.id, ...size, ...frame } : x.id;
    });
    // A layout is drawn for its panels, so a page that takes one names them: a panel added since is noticed.
    if (!old || !same(list, old.panels.map((x) => x.id)) || !same(old.layout, page.layout) || !same(old.composition, page.composition)) out.panels = list;
    for (const k of WORDS) if (!same(old?.[k], page[k])) out[k] = page[k] ?? null;
    if (!old) {
      Object.assign(out, { summary: page.summary, layout: page.layout });
      const drawing = Object.fromEntries(DRAWING.filter((k) => page.render[k] !== undefined).map((k) => [k, page.render[k]]));
      if (!same(drawing, { status: 'none' })) out.drawing = drawing;
    }
    return out as unknown as FlowPage;
  });
  const stays = new Set(to.pages.map((p) => p.id));
  const gone = from.pages.filter((p) => !stays.has(p.id)).map((p) => p.id);
  return { op: 'pages_flow', ...(Object.keys(format).length ? { format: format as Partial<Format> } : {}), pages, ...(gone.length ? { gone } : {}) };
}

/** The panels, or null when they are not exactly the ones that are free to move. */
const placed = (free: readonly Panel[], entries: readonly FlowPage[]): Map<string, Panel> | null => {
  const byId = new Map(free.map((p) => [p.id, p]));
  const named = entries.flatMap((e) => (e.panels ?? []).map(idOf));
  if (byId.size !== free.length || named.length !== free.length || new Set(named).size !== named.length || !named.every((id) => byId.has(id))) return null;
  return byId;
};

const withWords = (page: Page, entry: FlowPage): Page => {
  const next = { ...page } as unknown as Record<string, unknown>;
  for (const k of WORDS) {
    const v = entry[k];
    if (v === undefined) continue;
    if (k === 'summary' || k === 'layout') next[k] = String(v ?? '');
    else if (v === null) delete next[k];
    else next[k] = v;
  }
  return next as unknown as Page;
};

const asPlaced = (panel: Panel, entry: FlowPanel, n: number): Panel => {
  const { size, frame } = typeof entry === 'string' ? { size: undefined, frame: undefined } : entry;
  if (panel.n === n && (!size || size === panel.size) && (frame === undefined || same(frame, panel.frame))) return panel;
  const next: Panel = { ...panel, n, ...(size ? { size } : {}) };
  if (frame === null) delete next.frame;
  else if (frame) next.frame = frame;
  return next;
};

/** The page list the op leaves, or null when this is not the book it was made for. */
export function flowedPages(doc: Pick<ComicDoc, 'pages'>, op: PagesFlowOp): Page[] | null {
  const entries = Array.isArray(op.pages) ? op.pages : [];
  const gone = Array.isArray(op.gone) ? op.gone : [];
  if (!entries.length || entries.length > DOC_LIMITS.pages) return null;
  const was = new Map(doc.pages.map((p) => [p.id, p]));
  const named = [...entries.map((e) => e?.id), ...gone];
  if (named.some((id) => typeof id !== 'string' || !id) || new Set(named).size !== named.length) return null;
  // Every page the book has now is accounted for, and a page it does not have is a whole new one.
  if (doc.pages.some((p) => !named.includes(p.id)) || gone.some((id) => !was.has(id))) return null;
  if (entries.some((e) => !was.has(e.id) && !(e.panels && typeof e.summary === 'string' && typeof e.layout === 'string'))) return null;
  const moving = [...entries.filter((e) => e.panels && was.has(e.id)).map((e) => e.id), ...gone].map((id) => was.get(id)!);
  const touched = entries.filter((e) => was.has(e.id) && changes(e)).map((e) => was.get(e.id)!);
  if (![...moving, ...touched].every(canGiveUpPanels)) return null;
  const panels = placed(moving.flatMap((p) => p.panels), entries);
  if (!panels) return null;
  return entries.map((entry, i): Page => {
    const page: Page = was.get(entry.id) ?? { id: entry.id, n: i + 1, summary: '', layout: '', panels: [], render: { ...emptyRender(), ...entry.drawing }, balloons: [] };
    const list = entry.panels?.map((p, k) => asPlaced(panels.get(idOf(p))!, p, k + 1));
    const moved = !!list && (list.length !== page.panels.length || list.some((p, k) => p !== page.panels[k]));
    const told = WORDS.some((k) => entry[k] !== undefined && !same(entry[k], page[k]));
    if (was.has(entry.id) && page.n === i + 1 && !moved && !told) return page;
    const next = { ...page, n: i + 1, ...(moved ? { panels: list! } : {}) };
    return told ? withWords(next, entry) : next;
  });
}

export const applyPagesFlowOp = (doc: ComicDoc, op: PagesFlowOp): ComicDoc => {
  const pages = flowedPages(doc, op);
  if (!pages) return doc;
  const format = Object.fromEntries(Object.entries({ ...doc.format, ...op.format }).filter(([, v]) => v !== null && v !== undefined)) as unknown as Format;
  const still = pages.length === doc.pages.length && pages.every((p, i) => p === doc.pages[i]);
  return still && same(format, doc.format) ? doc : { ...doc, format, pages };
};

/** Whether the op no longer fits the book: something the person did since would be lost. A book that is already as the
 *  op leaves it is not outdated: there is nothing left to do. */
export const flowRefused = (doc: Pick<ComicDoc, 'format' | 'pages'>, op: PagesFlowOp): boolean => !flowedPages(doc, op) && !asLeft(doc, op);

const asLeft = (doc: Pick<ComicDoc, 'format' | 'pages'>, op: PagesFlowOp): boolean =>
  same(doc.pages.map((p) => p.id), op.pages.map((p) => p.id)) &&
  op.pages.every((e, i) => {
    const page = doc.pages[i];
    const panels = !e.panels || (e.panels.length === page.panels.length && e.panels.every((p, k) => idOf(p) === page.panels[k].id && asPlaced(page.panels[k], p, k + 1) === page.panels[k]));
    return panels && WORDS.every((k) => e[k] === undefined || same(e[k], page[k]));
  }) &&
  (Object.keys(op.format ?? {}) as Array<keyof Format>).every((k) => same(op.format![k], doc.format[k]));
