// Changing how pages are built, in words (docs/features/comic-studio-v4.md § Change the structure): swap, move, add,
// remove, merge and split panels, split and join pages, one big picture. Pure and free: a planner over the ops the
// comic already has, so every change has the exact Undo those ops have.
//
// Two promises the planner checks on its own result before it hands it over:
//   • no words are lost. Every line, its translations and its balloon are still in the comic, unless the edit said to
//     delete that panel's lines.
//   • a drawn page is never changed quietly. `art` names every page with a drawing the change touches; the caller shows
//     it as a proposal and spends nothing until it is approved.
//
// Numbers in an edit are the book as it is now, before any of the edits (they are read into ids first), so "swap 1 and 2,
// then delete page 4" means what the person sees.

import type { Balloon, BalloonGeometryOverride, Box, ComicDoc, CompositionParams, LayoutBeat, Line, Page, PageComposition, Panel, PanelSize, ShotType } from '../doc.js';
import { artModeOf, newId as makeId, resolveCharacter } from '../doc.js';
import { DOC_LIMITS } from '../limits.js';
import { applyOp, type DocOp } from '../ops.js';
import { candidatesFor, chooseCompositions, isDrawingNow } from '../composition/choose.js';
import { compositionById, drawableFor } from '../composition/catalog.js';
import { plannedCellsFor, solvedFor } from '../composition/ops.js';
import { compositionName } from '../composition/why.js';
import { suitsBook } from '../composition/choose.js';
import { drawnLayoutBoxes, panelBoxesFor, synthesizeLayout } from '../pageGeometry.js';

export { pageStamp } from './stamp.js';

/** One change, as the person says it: page and panel numbers as the book is now. */
export type StructureEdit =
  | { do: 'swap_panels'; page: number; a: number; b: number }
  /** `to`: the place the panel takes, counted on the page it lands on. */
  | { do: 'move_panel'; page: number; panel: number; toPage?: number; to: number }
  /** `after`: 0 puts it first. */
  | { do: 'add_panel'; page: number; after: number; action: string; shot?: ShotType; cast?: string[] }
  | { do: 'remove_panel'; page: number; panel: number; lines: 'move' | 'delete' }
  | { do: 'merge_panels'; page: number; panels: number[] }
  | { do: 'split_panel'; page: number; panel: number; second: string }
  /** `at`: the panel that starts the new page. */
  | { do: 'split_page'; page: number; at: number }
  | { do: 'join_pages'; pages: [number, number] }
  | { do: 'make_splash'; page: number; panel: number; rest: 'new_page' | 'merge' }
  | { do: 'insert_splash'; after: number; action: string; cast?: string[] };

/** The same change by id: what a staged proposal keeps, so it still means the same pages once others have moved. */
export type PlacedEdit =
  | { do: 'swap_panels'; pageId: string; a: string; b: string }
  | { do: 'move_panel'; pageId: string; panelId: string; toPageId: string; to: number }
  | { do: 'add_panel'; pageId: string; afterId: string | null; action: string; shot?: ShotType; castIds: string[] }
  | { do: 'remove_panel'; pageId: string; panelId: string; lines: 'move' | 'delete' }
  | { do: 'merge_panels'; pageId: string; panelIds: string[] }
  | { do: 'split_panel'; pageId: string; panelId: string; second: string }
  | { do: 'split_page'; pageId: string; panelId: string }
  | { do: 'join_pages'; pageId: string; withId: string }
  | { do: 'make_splash'; pageId: string; panelId: string; rest: 'new_page' | 'merge' }
  | { do: 'insert_splash'; afterId: string | null; action: string; castIds: string[] }
  /** Another layout for the page as it is after the other edits (set_page_layout, a picked version, an idea). */
  | { do: 'set_layout'; pageId: string; layout: string; params?: CompositionParams; beat?: LayoutBeat; by?: 'person' };

/** The kinds the Director's edit_structure takes (a layout goes through set_page_layout). */
export const STRUCTURE_EDIT_KINDS = [
  'swap_panels', 'move_panel', 'add_panel', 'remove_panel', 'merge_panels', 'split_panel', 'split_page', 'join_pages', 'make_splash', 'insert_splash'
] as const;
/** Edits in one ask. */
export const MAX_STRUCTURE_EDITS = 6;
const CAST_PER_PANEL = 12;
const ACTION_CHARS = 2000;
const SUMMARY_CHARS = 200;

export interface StructurePlan {
  ok: true;
  ops: DocOp[];
  /** The edits by id (what a staged proposal keeps). */
  placed: PlacedEdit[];
  /** Every page the change touches: as it was (`before`) and as it is after (`after`), in reading order. */
  before: string[];
  after: string[];
  /** Touched pages that have a drawing (also one that goes to Trash): the change waits for Approve when there is any. */
  art: string[];
  /** Pages to draw once a staged change is approved: the ones left without a drawing that matches. */
  draw: string[];
  /** A panel after the change → the panels it was before (none: it is new). */
  from: Record<string, string[]>;
  /** The panels the person asked to move, by their id after the change. */
  moved: string[];
  /** "Swapped panels 1 and 2 on page 3." */
  note: string;
  /** "Swap panels 1 and 2 on page 3" (a proposal's words). */
  ask: string;
  /** Things worth saying with it ("Page 4 had only that panel, so it went to Trash."). */
  notes: string[];
}
export interface StructureRefusal {
  ok: false;
  reason: string;
  suggestion?: StructureEdit;
}
export type StructureResult = StructurePlan | StructureRefusal;

export interface StructureOptions {
  /** Page layouts are on for this person (composition/family.ts composedLayoutsOn): a layout is kept by name. */
  composed?: boolean;
  /** Cells pages are on for this book (composition/cells.ts cellsOn). */
  cells?: boolean;
  /** Kids layouts (layoutAudienceOf). */
  kids?: boolean;
  /** This person's page limit (StudioCaps.maxPages). */
  maxPages?: number;
  now: number;
  newId?: (prefix: string) => string;
}

class Refuse extends Error {
  suggestion?: StructureEdit;
  constructor(reason: string, suggestion?: StructureEdit) {
    super(reason);
    this.suggestion = suggestion;
  }
}

const list = (words: readonly (string | number)[]): string => (words.length <= 1 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);
const clip = (s: string, max: number): string => {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};
const drawn = (page: Page | undefined): boolean => !!page?.render?.asset?.path;
const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

// ── Numbers to ids ───────────────────────────────────────────────────────────

const pageAt = (doc: ComicDoc, n: number): Page => {
  const page = doc.pages.find((p) => p.n === n);
  if (!page) throw new Refuse(doc.pages.length ? `There is no page ${n}. This comic has ${plural(doc.pages.length, 'page')}.` : 'This comic has no pages yet.');
  return page;
};
const panelAt = (page: Page, n: number): Panel => {
  const panel = page.panels.find((p) => p.n === n);
  if (!panel) throw new Refuse(page.panels.length ? `Page ${page.n} has ${plural(page.panels.length, 'panel')}, so there is no panel ${n}.` : `Page ${page.n} has no panels yet.`);
  return panel;
};
const castOf = (doc: ComicDoc, names: readonly string[] | undefined, action: string): string[] => {
  if (names?.length) {
    const ids = names.map((name) => {
      const c = doc.cast.find((x) => x.id === name) ?? resolveCharacter(doc, name);
      if (!c) throw new Refuse(`"${clip(name, 40)}" isn't in the cast yet. Add them first, or leave them out.`);
      return c.id;
    });
    return [...new Set(ids)].slice(0, CAST_PER_PANEL);
  }
  // Nobody named: whoever the picture's own words name.
  const text = ` ${action.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ')} `;
  return doc.cast.filter((c) => c.name.trim() && text.includes(` ${c.name.trim().toLowerCase()} `)).map((c) => c.id).slice(0, CAST_PER_PANEL);
};
const actionOf = (raw: string, what: string): string => {
  const action = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim().slice(0, ACTION_CHARS) : '';
  if (!action) throw new Refuse(`Say what ${what} shows.`);
  return action;
};

const place = (doc: ComicDoc, e: StructureEdit): PlacedEdit => {
  switch (e.do) {
    case 'swap_panels': {
      const page = pageAt(doc, e.page);
      const a = panelAt(page, e.a);
      const b = panelAt(page, e.b);
      if (a.id === b.id) throw new Refuse('Name two different panels to swap.');
      return { do: e.do, pageId: page.id, a: a.id, b: b.id };
    }
    case 'move_panel': {
      const page = pageAt(doc, e.page);
      const panel = panelAt(page, e.panel);
      const target = e.toPage === undefined ? page : pageAt(doc, e.toPage);
      return { do: e.do, pageId: page.id, panelId: panel.id, toPageId: target.id, to: Math.max(1, Math.round(e.to) || 1) };
    }
    case 'add_panel': {
      const page = pageAt(doc, e.page);
      const action = actionOf(e.action, 'the new panel');
      return { do: e.do, pageId: page.id, afterId: e.after > 0 ? panelAt(page, e.after).id : null, action, ...(e.shot ? { shot: e.shot } : {}), castIds: castOf(doc, e.cast, action) };
    }
    case 'remove_panel': {
      const page = pageAt(doc, e.page);
      return { do: e.do, pageId: page.id, panelId: panelAt(page, e.panel).id, lines: e.lines === 'delete' ? 'delete' : 'move' };
    }
    case 'merge_panels': {
      const page = pageAt(doc, e.page);
      const ns = [...new Set(e.panels)].sort((x, y) => x - y);
      const ids = ns.map((n) => panelAt(page, n).id);
      if (ids.length < 2) throw new Refuse('Name two or more panels to merge.');
      return { do: e.do, pageId: page.id, panelIds: ids };
    }
    case 'split_panel': {
      const page = pageAt(doc, e.page);
      return { do: e.do, pageId: page.id, panelId: panelAt(page, e.panel).id, second: actionOf(e.second, 'the second half') };
    }
    case 'split_page': {
      const page = pageAt(doc, e.page);
      if (page.panels.length < 2) throw new Refuse(`Page ${page.n} has ${plural(page.panels.length, 'panel')}, so there is nothing to split.`);
      if (e.at < 2) throw new Refuse(`Say which panel starts the new page (2 to ${page.panels.length}).`);
      return { do: e.do, pageId: page.id, panelId: panelAt(page, e.at).id };
    }
    case 'join_pages': {
      const [x, y] = [...e.pages].sort((p, q) => p - q);
      const a = pageAt(doc, x);
      const b = pageAt(doc, y);
      if (a.id === b.id) throw new Refuse('Name two different pages to join.');
      return { do: e.do, pageId: a.id, withId: b.id };
    }
    case 'make_splash': {
      const page = pageAt(doc, e.page);
      return { do: e.do, pageId: page.id, panelId: panelAt(page, e.panel).id, rest: e.rest === 'merge' ? 'merge' : 'new_page' };
    }
    case 'insert_splash': {
      const action = actionOf(e.action, 'the big picture');
      const after = Math.max(0, Math.min(doc.pages.length, Math.round(e.after) || 0));
      return { do: e.do, afterId: after > 0 ? pageAt(doc, after).id : null, action, castIds: castOf(doc, e.cast, action) };
    }
  }
};

/** The edits read into ids, or why one can't be. */
export function placeEdits(doc: ComicDoc, edits: readonly StructureEdit[]): { ok: true; placed: PlacedEdit[] } | StructureRefusal {
  try {
    return { ok: true, placed: edits.slice(0, MAX_STRUCTURE_EDITS).map((e) => place(doc, e)) };
  } catch (err) {
    if (err instanceof Refuse) return { ok: false, reason: err.message, ...(err.suggestion ? { suggestion: err.suggestion } : {}) };
    throw err;
  }
}

/** The pages an edit names (for telling apart edits that touch a drawing from ones that don't). */
export const pagesOfEdit = (e: PlacedEdit): string[] => {
  switch (e.do) {
    case 'move_panel':
      return e.toPageId === e.pageId ? [e.pageId] : [e.pageId, e.toPageId];
    case 'join_pages':
      return [e.pageId, e.withId];
    case 'insert_splash':
      return [];
    default:
      return [e.pageId];
  }
};

// ── The planner ──────────────────────────────────────────────────────────────

/** Widest first: a merged picture keeps the widest view of the ones it was. */
const SHOT_WIDTH: readonly ShotType[] = ['establishing', 'wide', 'full', 'over_shoulder', 'medium', 'pov', 'close_up', 'insert', 'extreme_close_up'];
const widest = (shots: readonly ShotType[]): ShotType => [...shots].sort((a, b) => SHOT_WIDTH.indexOf(a) - SHOT_WIDTH.indexOf(b))[0] ?? 'medium';

interface Work {
  doc: ComicDoc;
  ops: DocOp[];
  /** Pages this change made. */
  fresh: Set<string>;
  touched: Set<string>;
  from: Map<string, string[]>;
  moved: Set<string>;
  /** Layouts the person asked for by name. */
  layouts: Map<string, Extract<PlacedEdit, { do: 'set_layout' }>>;
  /** A line's id before → its id now, when it had to be copied (its page went to Trash whole). */
  renamed: Map<string, string>;
  /** Lines the person asked to delete. */
  cut: Set<string>;
  notes: string[];
}

const run = (w: Work, ops: readonly DocOp[]): void => {
  for (const op of ops) {
    const next = applyOp(w.doc, op);
    if (next === w.doc) continue;
    w.doc = next;
    w.ops.push(op);
  }
};
const livePage = (w: Work, id: string): Page => {
  const page = w.doc.pages.find((p) => p.id === id);
  if (!page) throw new Refuse('One of those pages is no longer in the comic.');
  if (isDrawingNow(page)) throw new Refuse(`Page ${page.n} is drawing. Ask again when it lands.`);
  return page;
};
const livePanel = (page: Page, id: string): Panel => {
  const panel = page.panels.find((p) => p.id === id);
  if (!panel) throw new Refuse(`One of those panels is no longer on page ${page.n}.`);
  return panel;
};
const touch = (w: Work, ...ids: string[]): void => ids.forEach((id) => w.touched.add(id));
const origin = (w: Work, id: string): string[] => w.from.get(id) ?? [id];

/** The ops that carry these lines' translations over to their ids on another page. */
const translationOps = (doc: ComicDoc, ids: readonly [from: string, to: string][]): DocOp[] => {
  const out: DocOp[] = [];
  for (const [lang, edition] of Object.entries(doc.i18n?.editions ?? {})) {
    for (const [from, to] of ids) {
      const line = edition.lines?.[from];
      const balloon = edition.balloons?.[from];
      if (line) out.push({ op: 'translation', lang, lineId: to, patch: { ...line } } as DocOp);
      if (balloon) out.push({ op: 'edition_balloon', lang, lineId: to, patch: { ...balloon } } as DocOp);
    }
  }
  return out;
};
/** The balloons of these lines, added to the page they are on now (their place is set at the end, with every page's). */
const balloonOps = (page: Page, balloons: readonly Balloon[], ids: readonly [from: string, to: string][]): DocOp[] => {
  const to = new Map(ids);
  const carried = balloons.filter((b) => to.has(b.lineId)).map((b): Balloon => {
    const next: Balloon = { ...b, lineId: to.get(b.lineId)! };
    if (next.linkTo) {
      if (to.has(next.linkTo)) next.linkTo = to.get(next.linkTo)!;
      else delete next.linkTo;
    }
    return next;
  });
  return carried.length ? [{ op: 'balloons', pageId: page.id, balloons: [...page.balloons, ...carried] }] : [];
};
/** A panel as it goes to another page: its own words, camera and people; never the frame it had on the old one. */
const unframed = (panel: Panel): Panel => {
  const { frame: _frame, ...rest } = panel;
  return rest as Panel;
};

/** Move panels to the end or a place on another page, keeping their ids. The source page keeps at least one panel. */
const carryPanels = (w: Work, fromId: string, panelIds: readonly string[], toId: string, at?: number): void => {
  panelIds.forEach((id, i) => {
    const source = w.doc.pages.find((p) => p.id === fromId)!;
    const panel = livePanel(source, id);
    const target = w.doc.pages.find((p) => p.id === toId)!;
    if (target.panels.length >= DOC_LIMITS.panelsPerPage) throw new Refuse(`Page ${target.n} already has ${DOC_LIMITS.panelsPerPage} panels, the most a page can hold.`);
    const ids = panel.lines.map((l): [string, string] => [l.id, l.id]);
    const words = translationOps(w.doc, ids);
    const balloons = source.balloons;
    run(w, [
      { op: 'panel_remove', pageId: fromId, id },
      { op: 'panel_add', pageId: toId, panel: unframed(panel), index: at === undefined ? target.panels.length : at + i }
    ]);
    run(w, [...words, ...balloonOps(w.doc.pages.find((p) => p.id === toId)!, balloons, ids)]);
    w.moved.add(id);
  });
  touch(w, fromId, toId);
};

/** Put every panel of a page on another page and send the page to Trash whole (its drawing and words stay there). */
const foldPage = (w: Work, fromId: string, toId: string, at: number | undefined, opts: StructureOptions): void => {
  const source = livePage(w, fromId);
  const id = opts.newId ?? makeId;
  run(w, [{ op: 'page_delete', id: fromId, deletedAt: opts.now }]);
  if (w.doc.pages.some((p) => p.id === fromId)) throw new Refuse(`Page ${source.n} can't be moved right now.`);
  source.panels.forEach((panel, i) => {
    const lines = panel.lines.map((l): Line => ({ ...l, id: id('l') }));
    const ids = panel.lines.map((l, k): [string, string] => [l.id, lines[k].id]);
    const panelId = id('pn');
    const target = w.doc.pages.find((p) => p.id === toId)!;
    run(w, [{ op: 'panel_add', pageId: toId, panel: { ...unframed(panel), id: panelId, lines }, index: at === undefined ? target.panels.length : at + i }]);
    run(w, [...translationOps(w.doc, ids), ...balloonOps(w.doc.pages.find((p) => p.id === toId)!, source.balloons, ids)]);
    w.from.set(panelId, origin(w, panel.id));
    w.moved.add(panelId);
    for (const [a, b] of ids) w.renamed.set(a, b);
  });
  touch(w, fromId, toId);
};

/** Everything in `ids` becomes one picture, `keep`: every line in reading order, everyone in it, the widest view. */
const mergeInto = (w: Work, pageId: string, ids: readonly string[], keepId: string): void => {
  const page = livePage(w, pageId);
  const parts = page.panels.filter((p) => ids.includes(p.id));
  const lines = parts.flatMap((p) => p.lines);
  if (lines.length > DOC_LIMITS.linesPerPanel) {
    const spare = lines.length - DOC_LIMITS.linesPerPanel;
    throw new Refuse(
      `Together those panels hold ${lines.length} lines, and a panel holds ${DOC_LIMITS.linesPerPanel}. Cut ${plural(spare, 'line')} first, or merge fewer panels.`,
      parts.length > 2 ? { do: 'merge_panels', page: page.n, panels: parts.slice(0, 2).map((p) => p.n) } : undefined
    );
  }
  const keep = parts.find((p) => p.id === keepId)!;
  const others = parts.filter((p) => p.id !== keepId);
  const action = clip([keep, ...others].map((p) => p.action.trim().replace(/[.\s]+$/, '')).filter(Boolean).map((a) => `${a}.`).join(' '), ACTION_CHARS);
  const castIds = [...new Set([keep, ...others].flatMap((p) => p.castIds))].slice(0, CAST_PER_PANEL);
  const before = parts.slice(0, parts.indexOf(keep));
  let at = 0;
  for (const p of before) {
    run(w, [{ op: 'panel_remove', pageId, id: p.id, linesTo: keepId, ...(p.lines.length ? { lineHomes: p.lines.map((l, i) => ({ lineId: l.id, panelId: keepId, index: at + i })) } : {}) }]);
    at += p.lines.length;
  }
  for (const p of parts.slice(parts.indexOf(keep) + 1)) run(w, [{ op: 'panel_remove', pageId, id: p.id, linesTo: keepId }]);
  const shot = widest(parts.map((p) => p.shot));
  run(w, [{ op: 'panel', pageId, id: keepId, patch: { action, castIds, ...(shot !== keep.shot ? { shot } : {}) } }]);
  w.from.set(keepId, parts.flatMap((p) => origin(w, p.id)));
  touch(w, pageId);
};

const roomForPage = (w: Work, opts: StructureOptions, suggestion?: StructureEdit): void => {
  const max = Math.min(DOC_LIMITS.pages, opts.maxPages && opts.maxPages > 0 ? opts.maxPages : DOC_LIMITS.pages);
  if (w.doc.pages.length >= max) throw new Refuse(`This comic already has ${plural(max, 'page')}, the most it can hold.`, suggestion);
};
const insertPage = (w: Work, after: number, summary: string, opts: StructureOptions): string => {
  const id = (opts.newId ?? makeId)('pg');
  run(w, [{ op: 'page_insert', id, after, patch: { summary: clip(summary, SUMMARY_CHARS) } }]);
  if (!w.doc.pages.some((p) => p.id === id)) throw new Refuse('There is no room for another page.');
  w.fresh.add(id);
  touch(w, id);
  return id;
};
const pageOfNow = (w: Work, id: string): Page => w.doc.pages.find((p) => p.id === id)!;

const applyEdit = (w: Work, e: PlacedEdit, opts: StructureOptions): { done: string; ask: string } => {
  const id = opts.newId ?? makeId;
  switch (e.do) {
    case 'swap_panels': {
      const page = livePage(w, e.pageId);
      const [a, b] = [livePanel(page, e.a), livePanel(page, e.b)];
      const order = page.panels.map((p) => (p.id === a.id ? b.id : p.id === b.id ? a.id : p.id));
      run(w, [{ op: 'panels_order', pageId: page.id, order }]);
      touch(w, page.id);
      w.moved.add(a.id).add(b.id);
      const what = `panels ${list([a.n, b.n].sort((x, y) => x - y))} on page ${page.n}`;
      return { done: `Swapped ${what}.`, ask: `Swap ${what}` };
    }
    case 'move_panel': {
      const page = livePage(w, e.pageId);
      const panel = livePanel(page, e.panelId);
      if (e.toPageId === e.pageId) {
        const order = page.panels.map((p) => p.id).filter((x) => x !== panel.id);
        const to = Math.min(order.length + 1, Math.max(1, e.to));
        if (to === panel.n) throw new Refuse(`Panel ${panel.n} is already there.`);
        order.splice(to - 1, 0, panel.id);
        run(w, [{ op: 'panels_order', pageId: page.id, order }]);
        touch(w, page.id);
        w.moved.add(panel.id);
        const where = to === 1 ? 'first' : to === order.length ? 'last' : `to panel ${to}`;
        return { done: `Moved panel ${panel.n} ${where} on page ${page.n}.`, ask: `Move panel ${panel.n} ${where} on page ${page.n}` };
      }
      const target = livePage(w, e.toPageId);
      if (target.panels.length >= DOC_LIMITS.panelsPerPage) {
        throw new Refuse(`Page ${target.n} already has ${DOC_LIMITS.panelsPerPage} panels, the most a page can hold. Split it first.`, { do: 'split_page', page: target.n, at: Math.ceil(target.panels.length / 2) + 1 });
      }
      const words = `panel ${panel.n} from page ${page.n} to page ${target.n}`;
      const at = Math.min(target.panels.length, Math.max(0, e.to - 1));
      if (page.panels.length === 1) {
        foldPage(w, page.id, target.id, at, opts);
        w.notes.push(`Page ${page.n} had only that panel, so the page is in Trash.`);
      } else carryPanels(w, page.id, [panel.id], target.id, at);
      return { done: `Moved ${words}.`, ask: `Move ${words}` };
    }
    case 'add_panel': {
      const page = livePage(w, e.pageId);
      if (page.panels.length >= DOC_LIMITS.panelsPerPage) {
        throw new Refuse(`Page ${page.n} already has ${DOC_LIMITS.panelsPerPage} panels, the most a page can hold. Split it into two pages first.`, { do: 'split_page', page: page.n, at: Math.ceil(page.panels.length / 2) + 1 });
      }
      const at = e.afterId ? page.panels.indexOf(livePanel(page, e.afterId)) + 1 : 0;
      const near = page.panels[Math.max(0, at - 1)];
      const panelId = id('pn');
      run(w, [
        {
          op: 'panel_add',
          pageId: page.id,
          index: at,
          panel: { id: panelId, n: 0, size: 'medium', shot: e.shot ?? 'medium', action: e.action, castIds: e.castIds, ...(near?.placeId ? { placeId: near.placeId } : {}), lines: [] }
        }
      ]);
      w.from.set(panelId, []);
      touch(w, page.id);
      return { done: `Added a panel to page ${page.n}, as panel ${at + 1}.`, ask: `Add a panel to page ${page.n}, as panel ${at + 1}` };
    }
    case 'remove_panel': {
      const page = livePage(w, e.pageId);
      const panel = livePanel(page, e.panelId);
      if (page.panels.length === 1) throw new Refuse(`Panel ${panel.n} is the only one on page ${page.n}. Delete the page instead.`);
      const i = page.panels.indexOf(panel);
      const words = `panel ${panel.n} from page ${page.n}`;
      if (e.lines === 'delete' || !panel.lines.length) {
        for (const l of panel.lines) w.cut.add(l.id);
        run(w, [{ op: 'panel_remove', pageId: page.id, id: panel.id }]);
        touch(w, page.id);
        const gone = panel.lines.length ? ` and its ${plural(panel.lines.length, 'line')}` : '';
        return { done: `Removed ${words}${gone}.`, ask: `Remove ${words}${gone}` };
      }
      // Its words go to the panel before it (the one after it for the first), wherever there is room.
      const near = [page.panels[i - 1], page.panels[i + 1]].filter((p): p is Panel => !!p);
      const home = near.find((p) => p.lines.length + panel.lines.length <= DOC_LIMITS.linesPerPanel);
      if (!home) throw new Refuse(`The panels beside panel ${panel.n} have no room for its ${plural(panel.lines.length, 'line')}. Move or cut some lines first, or say to delete them too.`);
      const first = page.panels.indexOf(home) > i;
      run(w, [
        {
          op: 'panel_remove',
          pageId: page.id,
          id: panel.id,
          linesTo: home.id,
          ...(first ? { lineHomes: panel.lines.map((l, k) => ({ lineId: l.id, panelId: home.id, index: k })) } : {})
        }
      ]);
      touch(w, page.id);
      return { done: `Removed ${words}. Its words are in panel ${pageOfNow(w, page.id).panels.find((p) => p.id === home.id)!.n} now.`, ask: `Remove ${words}, keep its words` };
    }
    case 'merge_panels': {
      const page = livePage(w, e.pageId);
      const parts = page.panels.filter((p) => e.panelIds.includes(p.id));
      if (parts.length < 2) throw new Refuse(`Those panels are no longer on page ${page.n}.`);
      mergeInto(w, page.id, parts.map((p) => p.id), parts[0].id);
      const words = `panels ${list(parts.map((p) => p.n))} on page ${page.n}`;
      return { done: `Merged ${words} into one picture, with every line.`, ask: `Merge ${words}` };
    }
    case 'split_panel': {
      const page = livePage(w, e.pageId);
      const panel = livePanel(page, e.panelId);
      if (page.panels.length >= DOC_LIMITS.panelsPerPage) {
        throw new Refuse(`Page ${page.n} already has ${DOC_LIMITS.panelsPerPage} panels, the most a page can hold. Split the page first.`, { do: 'split_page', page: page.n, at: Math.ceil(page.panels.length / 2) + 1 });
      }
      const panelId = id('pn');
      const lines = panel.lines.slice(Math.ceil(panel.lines.length / 2));
      const shot: ShotType = panel.shot === 'close_up' || panel.shot === 'extreme_close_up' ? 'medium' : 'close_up';
      run(w, [
        {
          op: 'panel_add',
          pageId: page.id,
          index: page.panels.indexOf(panel) + 1,
          panel: { id: panelId, n: 0, size: panel.size === 'splash' || panel.size === 'large' ? 'medium' : panel.size, shot, action: e.second, castIds: panel.castIds, ...(panel.placeId ? { placeId: panel.placeId } : {}), ...(panel.mood ? { mood: panel.mood } : {}), lines }
        }
      ]);
      w.from.set(panelId, origin(w, panel.id));
      touch(w, page.id);
      return { done: `Split panel ${panel.n} on page ${page.n} into two.`, ask: `Split panel ${panel.n} on page ${page.n} into two` };
    }
    case 'split_page': {
      const page = livePage(w, e.pageId);
      const at = page.panels.indexOf(livePanel(page, e.panelId));
      if (at < 1) throw new Refuse(`Panel ${page.panels[0]?.n ?? 1} already starts page ${page.n}.`);
      roomForPage(w, opts);
      const moving = page.panels.slice(at);
      const next = insertPage(w, page.n, moving[0].action, opts);
      carryPanels(w, page.id, moving.map((p) => p.id), next);
      return { done: `Split page ${page.n} into pages ${page.n} and ${page.n + 1}, from panel ${at + 1} on.`, ask: `Split page ${page.n} into two, from panel ${at + 1} on` };
    }
    case 'join_pages': {
      const a = livePage(w, e.pageId);
      const b = livePage(w, e.withId);
      const total = a.panels.length + b.panels.length;
      if (total > DOC_LIMITS.panelsPerPage) {
        const spare = total - DOC_LIMITS.panelsPerPage;
        throw new Refuse(`Together pages ${a.n} and ${b.n} have ${total} panels, and a page holds ${DOC_LIMITS.panelsPerPage}. Merge or remove ${plural(spare, 'panel')} first.`);
      }
      const summary = clip([a.summary, b.summary].filter((s) => s.trim()).join(' '), 600);
      foldPage(w, b.id, a.id, undefined, opts);
      if (summary && summary !== a.summary) run(w, [{ op: 'page', id: a.id, patch: { summary, ...(!a.chapterTitle && b.chapterTitle ? { chapterTitle: b.chapterTitle } : {}) } }]);
      const words = `pages ${a.n} and ${b.n}`;
      return { done: `Joined ${words}. The old page ${b.n} is in Trash.`, ask: `Join ${words} into one` };
    }
    case 'make_splash': {
      const page = livePage(w, e.pageId);
      const panel = livePanel(page, e.panelId);
      if (page.panels.length === 1) throw new Refuse(`Page ${page.n} is already one big picture.`);
      if (e.rest === 'merge') {
        mergeInto(w, page.id, page.panels.map((p) => p.id), panel.id);
        return { done: `Page ${page.n} is one big picture now, with every line on it.`, ask: `Make page ${page.n} one big picture, with every line on it` };
      }
      const at = page.panels.indexOf(panel);
      const later = page.panels.slice(at + 1).map((p) => p.id);
      const tail = page.panels[at + 1]?.action ?? '';
      const merge: StructureEdit = { do: 'make_splash', page: page.n, panel: panel.n, rest: 'merge' };
      let splashN = page.n;
      let splashId = page.id;
      if (at > 0) {
        roomForPage(w, opts, merge);
        splashId = insertPage(w, page.n, panel.action, opts);
        splashN = page.n + 1;
        carryPanels(w, page.id, [panel.id], splashId);
      }
      if (later.length) {
        roomForPage(w, opts, merge);
        const rest = insertPage(w, splashN, tail, opts);
        carryPanels(w, page.id, later, rest);
      }
      touch(w, splashId);
      const others = at > 0 && later.length ? ', and the panels around it have their own pages' : ', and the others have their own page';
      return { done: `Panel ${panel.n} fills page ${splashN} now${others}.`, ask: `Give panel ${panel.n} of page ${page.n} a whole page${others}` };
    }
    case 'set_layout': {
      const page = livePage(w, e.pageId);
      const entry = compositionById(e.layout);
      if (!page.panels.length) throw new Refuse(`Page ${page.n} has no panels to lay out yet.`);
      if (!entry) throw new Refuse("That layout isn't one this comic can use.");
      w.layouts.set(page.id, e);
      touch(w, page.id);
      const name = compositionName(entry, opts.kids);
      const why = (opts.kids ? entry.kidWhy ?? entry.why : entry.why).replace(/\.$/, '');
      return { done: `Page ${page.n} is laid out as ${name} now: ${why}.`, ask: `Lay page ${page.n} out as ${name}` };
    }
    case 'insert_splash': {
      const after = e.afterId ? livePageAny(w, e.afterId).n : 0;
      roomForPage(w, opts);
      const near = after ? pageOfN(w, after)?.panels.slice(-1)[0] : undefined;
      const pageId = insertPage(w, after, e.action, opts);
      const panelId = id('pn');
      run(w, [
        {
          op: 'panel_add',
          pageId,
          index: 0,
          panel: { id: panelId, n: 0, size: 'splash', shot: 'wide', action: e.action, castIds: e.castIds, ...(near?.placeId ? { placeId: near.placeId } : {}), lines: [] }
        }
      ]);
      w.from.set(panelId, []);
      const where = after ? `after page ${after}` : 'at the start';
      return { done: `Added a full-page picture ${where}, as page ${after + 1}.`, ask: `Add a full-page picture ${where}` };
    }
  }
};
/** A page an insert goes after may be drawing: it isn't changed. */
const livePageAny = (w: Work, id: string): Page => {
  const page = w.doc.pages.find((p) => p.id === id);
  if (!page) throw new Refuse('That page is no longer in the comic.');
  return page;
};
const pageOfN = (w: Work, n: number): Page | undefined => w.doc.pages.find((p) => p.n === n);

// ── Laying the changed pages out ─────────────────────────────────────────────

/** A page seen without its drawing: what the chooser would lay out there (a drawn page is drawn again to it). */
export const openPages = (doc: ComicDoc, ids: ReadonlySet<string>): ComicDoc => ({
  ...doc,
  pages: doc.pages.map((p) => {
    if (!ids.has(p.id)) return p;
    const { asset: _asset, ...render } = p.render;
    const { artMode: _mode, ...rest } = p;
    return { ...rest, render: render as Page['render'] } as Page;
  })
});

/** The sentence and sizes for a page the chooser has nothing for: its own sizes made to agree with its rows. */
const plainLayout = (doc: ComicDoc, page: Page): { layout: string; sizes: PanelSize[] } => {
  const n = page.panels.length;
  const sizes = page.panels.map((p): PanelSize => (n === 1 ? 'splash' : p.size === 'splash' ? 'large' : p.size));
  return { layout: synthesizeLayout(sizes.map((size) => ({ size })), doc.format), sizes };
};

/** Set a page's rows and sizes: in one composition op where page layouts are on, else the page's sentence and sizes. */
const layOut = (w: Work, page: Page, next: { layout: string; sizes: PanelSize[]; composition?: Page['composition'] }, opts: StructureOptions): void => {
  if (opts.composed && next.composition) return run(w, [{ op: 'page_composition', pageId: page.id, composition: next.composition }]);
  if (opts.composed && page.composition) {
    return run(w, [{ op: 'page_composition', pageId: page.id, composition: null, restore: { layout: next.layout, sizes: next.sizes, frames: page.panels.map(() => null) } }]);
  }
  const framed = page.panels.filter((p) => !!p.frame);
  if (framed.length) run(w, [{ op: 'page_frames', pageId: page.id, frames: framed.map((p) => ({ panelId: p.id, frame: null })), moveBalloons: false }]);
  if (page.layout !== next.layout) run(w, [{ op: 'page', id: page.id, patch: { layout: next.layout } }]);
  page.panels.forEach((p, i) => {
    if (p.size !== next.sizes[i]) run(w, [{ op: 'panel', pageId: page.id, id: p.id, patch: { size: next.sizes[i] } }]);
  });
};

/** The panels traded places and nothing else: each place keeps its size, so the page keeps its layout. */
const keepPlaces = (w: Work, was: Page, page: Page, opts: StructureOptions): void => {
  const sizes = was.panels.map((p) => p.size);
  const c = page.composition;
  if (opts.composed && c && compositionById(c.id) && solvedFor(w.doc, page, c)) return run(w, [{ op: 'page_composition', pageId: page.id, composition: c }]);
  const boxes = was.panels.map((p) => p.frame?.box ?? null);
  if (boxes.some(Boolean)) {
    run(w, [
      {
        op: 'page_frames',
        pageId: page.id,
        frames: page.panels.map((p, i) => ({ panelId: p.id, frame: boxes[i] ? { ...(p.frame ?? {}), box: { ...boxes[i]! } } : null })),
        moveBalloons: false
      }
    ]);
  }
  page.panels.forEach((p, i) => {
    if (p.size !== sizes[i]) run(w, [{ op: 'panel', pageId: page.id, id: p.id, patch: { size: sizes[i] } }]);
  });
};

/** The layout asked for by name, as rows and sizes for the page as it is now. */
const askedLayout = (w: Work, page: Page, e: Extract<PlacedEdit, { do: 'set_layout' }>, opts: StructureOptions): { layout: string; sizes: PanelSize[]; composition: PageComposition } => {
  const entry = compositionById(e.layout);
  const cells = !!opts.composed && !!opts.cells;
  if (!entry || !drawableFor(entry, cells) || !suitsBook(w.doc, entry)) throw new Refuse("That layout isn't one this comic can use.");
  const name = compositionName(entry, opts.kids);
  if (entry.panels !== page.panels.length) throw new Refuse(`"${name}" has ${plural(entry.panels, 'picture')}, and page ${page.n} has ${page.panels.length}.`);
  const planned = cells ? plannedCellsFor(w.doc, page, entry, e.params) : null;
  const composition: PageComposition = {
    id: entry.id,
    v: 1,
    by: e.by ?? 'director',
    ...(e.beat ? { beat: e.beat } : {}),
    ...(e.params && Object.keys(e.params).length ? { params: e.params } : {}),
    ...(planned?.shapes ? { shapes: planned.shapes } : {}),
    ...(planned?.edges ? { edges: planned.edges } : {}),
    ...(planned?.shadow ? { shadow: planned.shadow } : {}),
    // Not drawn into frames: no guide picture goes with it (doc.ts PageComposition.plain).
    ...(cells ? {} : { plain: true as const })
  };
  const solved = solvedFor(w.doc, page, composition);
  if (!solved) throw new Refuse("That layout isn't one this comic can use.");
  return { ...solved, composition };
};

/** The box around all of these. */
const around = (boxes: readonly Box[]): Box => {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
};
const overlap = (a: Box, b: Box): number => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  const both = w > 0 && h > 0 ? w * h : 0;
  return both / (a.w * a.h + b.w * b.h - both || 1);
};

/** Two layouts this close move the pictures about as much. */
const NEAR_ENOUGH = 0.2;

/**
 * A page that lost or joined panels and gained none: the layout where the pictures left move the least. A joined picture
 * takes the room its parts had, so merging the top two gives one wide picture up there and leaves the rest alone.
 */
const nearestLayout = (w: Work, was: Page | undefined, before: ComicDoc, page: Page, opts: StructureOptions): Parameters<typeof layOut>[2] | null => {
  if (!was || page.panels.length >= was.panels.length) return null;
  const old = panelBoxesFor(before, was);
  const homes: Box[] = [];
  for (const p of page.panels) {
    const boxes = origin(w, p.id).map((id) => old[was.panels.findIndex((x) => x.id === id)]);
    if (!boxes.length || boxes.some((b) => !b)) return null;
    homes.push(around(boxes));
  }
  const score = (boxes: readonly Box[]): number => boxes.reduce((sum, b, i) => sum + overlap(b, homes[i]), 0);
  const all = candidatesFor(w.doc, page.panels.length, { kids: opts.kids, cells: !!opts.composed && !!opts.cells, ...(opts.kids ? {} : { variety: 'bold' as const }) })
    .map((c) => ({ c, score: score(c.boxes) }));
  if (!all.length) return null;
  // The plainest of the near ones: the catalog lists them in that order.
  const top = Math.max(...all.map((x) => x.score));
  const best = all.find((x) => x.score >= top - NEAR_ENOUGH)!;
  const rows = plainLayout(w.doc, page);
  const inRows = panelBoxesFor(w.doc, { layout: rows.layout, panels: page.panels.map((p, i) => ({ size: rows.sizes[i] })) } as Page);
  if (score(inRows) > best.score + NEAR_ENOUGH) return rows;
  const beat = was.composition?.beat;
  return askedLayout(w, page, { do: 'set_layout', pageId: page.id, layout: best.c.entry.id, ...(best.c.params ? { params: best.c.params } : {}), ...(beat ? { beat } : {}) }, opts);
};

const layPagesOut = (w: Work, before: ComicDoc, opts: StructureOptions): void => {
  const again: string[] = [];
  for (const id of w.touched) {
    const page = w.doc.pages.find((p) => p.id === id);
    if (!page?.panels.length) continue;
    if (artModeOf(page) === 'panels') {
      // Shown in its frames: the frames were cut for the old panels, so the page goes back to one drawing of the whole page.
      run(w, [{ op: 'page_frames', pageId: id, artMode: null, moveBalloons: false }]);
      if (drawn(page)) w.notes.push(`Page ${page.n} was shown panel by panel. It goes back to one drawing of the whole page.`);
    }
    const asked = w.layouts.get(id);
    if (asked) {
      const now = w.doc.pages.find((p) => p.id === id)!;
      layOut(w, now, askedLayout(w, now, asked, opts), opts);
      continue;
    }
    const was = before.pages.find((p) => p.id === id);
    const same = !!was && was.panels.length === page.panels.length && page.panels.every((p) => was.panels.some((x) => x.id === p.id));
    if (same) keepPlaces(w, was, w.doc.pages.find((p) => p.id === id)!, opts);
    else again.push(id);
  }
  if (!again.length) return;
  const ids = new Set(again);
  const open = openPages(w.doc, ids);
  const choices = new Map(
    chooseCompositions(open, { pageIds: again, reopen: again, kids: opts.kids, family: open.format.layoutFamily ?? 'classic', cells: !!opts.composed && !!opts.cells }).map((c) => [c.pageId, c])
  );
  for (const id of again) {
    const page = w.doc.pages.find((p) => p.id === id)!;
    const near = nearestLayout(w, before.pages.find((p) => p.id === id), before, page, opts);
    const choice = near ?? choices.get(id);
    layOut(w, page, choice ? { layout: choice.layout, sizes: choice.sizes, ...(choice.composition ? { composition: choice.composition } : {}) } : plainLayout(w.doc, page), opts);
  }
};

// ── Balloons ─────────────────────────────────────────────────────────────────

const r4 = (n: number): number => Math.round(n * 10000) / 10000;
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

type BalloonPlace = Pick<BalloonGeometryOverride, 'x' | 'y' | 'w' | 'tailX' | 'tailY'>;

/** Where a balloon goes when its panel's place changes: only what it had set (a translation may set part of it). `wide`:
 *  its width when it has none of its own. */
const placeIn = (b: BalloonPlace, from: Box, to: Box, wide = 0): BalloonPlace => {
  const x = (v: number) => r4(to.x + ((v - from.x) / from.w) * to.w);
  const y = (v: number) => r4(to.y + ((v - from.y) / from.h) * to.h);
  const next: BalloonPlace = {};
  if (typeof b.w === 'number') next.w = r4(clamp(b.w, 0.04, Math.max(0.08, to.w)));
  if (typeof b.x === 'number') next.x = r4(clamp(x(b.x), 0, Math.max(0, 1 - (next.w ?? wide))));
  if (typeof b.y === 'number') next.y = r4(clamp(y(b.y), 0, 0.98));
  if (typeof b.tailX === 'number') next.tailX = r4(clamp(x(b.tailX), 0, 1));
  if (typeof b.tailY === 'number') next.tailY = r4(clamp(y(b.tailY), 0, 1));
  return next;
};
const movesIt = (b: BalloonPlace, next: BalloonPlace): boolean => (Object.keys(next) as (keyof BalloonPlace)[]).some((k) => next[k] !== b[k]);

/**
 * Every balloon the person placed goes with its panel, in the original language and in every translation: the same spot
 * in the panel's new place. Panels that became one picture are read as the one box they filled together, so their
 * balloons keep their places beside each other.
 */
const followBalloons = (w: Work, before: ComicDoc): void => {
  const editions = Object.values(before.i18n?.editions ?? {});
  const placed = new Set([...before.pages.flatMap((p) => p.balloons.map((b) => b.lineId)), ...editions.flatMap((e) => Object.keys(e.balloons ?? {}))]);
  const oldBox = new Map<string, { pageId: string; box: Box }>();
  /** A line's id now → the panel it was in. */
  const wasIn = new Map<string, string>();
  for (const page of before.pages) {
    if (!page.panels.some((panel) => panel.lines.some((l) => placed.has(l.id)))) continue;
    const boxes = panelBoxesFor(before, page);
    page.panels.forEach((panel, i) => {
      if (!(boxes[i]?.w > 0) || !(boxes[i].h > 0)) return;
      oldBox.set(panel.id, { pageId: page.id, box: boxes[i] });
      for (const l of panel.lines) if (placed.has(l.id)) wasIn.set(w.renamed.get(l.id) ?? l.id, panel.id);
    });
  }
  if (!wasIn.size) return;
  for (const id of w.touched) {
    const page = w.doc.pages.find((p) => p.id === id);
    if (!page) continue;
    const boxes = drawnLayoutBoxes(w.doc, page);
    const moves = new Map<string, { from: Box; to: Box }>();
    page.panels.forEach((panel, i) => {
      const lines = panel.lines.filter((l) => wasIn.has(l.id));
      if (!boxes[i] || !lines.length) return;
      const parts = [...new Set([...origin(w, panel.id), ...lines.map((l) => wasIn.get(l.id)!)])].flatMap((x) => oldBox.get(x) ?? []);
      const together = new Set(parts.map((p) => p.pageId)).size === 1 ? around(parts.map((p) => p.box)) : null;
      for (const l of lines) moves.set(l.id, { from: together ?? oldBox.get(wasIn.get(l.id)!)!.box, to: boxes[i] });
    });
    const balloons = page.balloons.map((b): Balloon => {
      const m = moves.get(b.lineId);
      return m ? { ...b, ...placeIn(b, m.from, m.to) } : b;
    });
    if (JSON.stringify(balloons) !== JSON.stringify(page.balloons)) run(w, [{ op: 'balloons', pageId: id, balloons }]);
    for (const [lang, edition] of Object.entries(w.doc.i18n?.editions ?? {})) {
      for (const [lineId, m] of moves) {
        const own = edition.balloons?.[lineId];
        const patch = own && placeIn(own, m.from, m.to, balloons.find((b) => b.lineId === lineId)?.w);
        if (own && patch && movesIt(own, patch)) run(w, [{ op: 'edition_balloon', lang, lineId, patch }]);
      }
    }
  }
};

// ── The promise about words ──────────────────────────────────────────────────

/** What the change would lose, in words ("a line on page 2"); empty when nothing is lost. */
export function lostWords(before: ComicDoc, after: ComicDoc, opts: { cut?: ReadonlySet<string>; renamed?: ReadonlyMap<string, string> } = {}): string[] {
  const now = new Map<string, Line>();
  const balloons = new Set<string>();
  for (const page of after.pages) {
    for (const panel of page.panels) for (const l of panel.lines) now.set(l.id, l);
    for (const b of page.balloons) balloons.add(b.lineId);
  }
  const lost: string[] = [];
  for (const page of before.pages) {
    for (const panel of page.panels) {
      for (const l of panel.lines) {
        if (opts.cut?.has(l.id)) continue;
        const id = opts.renamed?.get(l.id) ?? l.id;
        const there = now.get(id);
        if (!there || there.text !== l.text || there.kind !== l.kind || (there.speakerId ?? '') !== (l.speakerId ?? '')) {
          lost.push(`a line on page ${page.n}`);
          continue;
        }
        if (page.balloons.some((b) => b.lineId === l.id) && !balloons.has(id)) lost.push(`a balloon on page ${page.n}`);
        for (const [lang, edition] of Object.entries(before.i18n?.editions ?? {})) {
          if (edition.lines?.[l.id] && after.i18n?.editions?.[lang]?.lines?.[id]?.text !== edition.lines[l.id].text) lost.push(`a translation on page ${page.n}`);
        }
      }
    }
  }
  return lost;
}

// ── Plan ─────────────────────────────────────────────────────────────────────

/** The ops for edits already read into ids, or why they can't be done. Never throws for a change that can't be made. */
export function planPlaced(doc: ComicDoc, placed: readonly PlacedEdit[], opts: StructureOptions): StructureResult {
  if (doc.handmade) return { ok: false, reason: "The pages of this book are the child's own drawings, so they stay as they are." };
  if (!placed.length) return { ok: false, reason: 'Say what to change.' };
  const w: Work = { doc, ops: [], fresh: new Set(), touched: new Set(), from: new Map(), moved: new Set(), layouts: new Map(), renamed: new Map(), cut: new Set(), notes: [] };
  const said: { done: string; ask: string }[] = [];
  try {
    for (const e of placed) said.push(applyEdit(w, e, opts));
    layPagesOut(w, doc, opts);
    followBalloons(w, doc);
  } catch (err) {
    if (err instanceof Refuse) return { ok: false, reason: err.message, ...(err.suggestion ? { suggestion: err.suggestion } : {}) };
    throw err;
  }
  if (!w.ops.length) return { ok: false, reason: 'That is already how it is.' };
  if (lostWords(doc, w.doc, { cut: w.cut, renamed: w.renamed }).length) return { ok: false, reason: "I couldn't do that without losing some of the words, so nothing changed." };
  const had = (id: string) => doc.pages.find((p) => p.id === id);
  const has = (id: string) => w.doc.pages.find((p) => p.id === id);
  const byN = (pages: (Page | undefined)[]) => pages.filter((p): p is Page => !!p).sort((a, b) => a.n - b.n).map((p) => p.id);
  const before = byN([...w.touched].map(had));
  const after = byN([...w.touched].map(has));
  const art = before.filter((id) => drawn(had(id)));
  const from: Record<string, string[]> = {};
  for (const id of after) for (const panel of has(id)!.panels) from[panel.id] = origin(w, panel.id);
  const usual = doc.format.kind === 'storybook' ? 3 : 0;
  for (const id of after) {
    const page = has(id)!;
    if (usual && page.panels.length > usual && (had(id)?.panels.length ?? 0) <= usual) w.notes.push(`Page ${page.n} has ${page.panels.length} pictures now. Picture books read best with ${usual} or fewer.`);
  }
  return {
    ok: true,
    ops: w.ops,
    placed: [...placed],
    before,
    after,
    art,
    draw: art.length ? after : [],
    from,
    moved: [...w.moved].filter((id) => id in from),
    note: said.map((s) => s.done).join(' '),
    ask: said.map((s) => s.ask).join('; '),
    notes: [...new Set(w.notes)]
  };
}

/** Plan edits as the person said them (numbers), on the doc as it is now. */
export function planStructure(doc: ComicDoc, edits: readonly StructureEdit[], opts: StructureOptions): StructureResult {
  const read = placeEdits(doc, edits);
  return read.ok === false ? read : planPlaced(doc, read.placed, opts);
}
