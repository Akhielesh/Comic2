// Reshaping a whole comic (docs/features/comic-studio-v4.md § Reshape the book): another format, or another length, for a
// comic that is already planned and may be partly drawn. Pure, no model.
//
// The one promise both keep: a page that is drawn, drawing, or worked on by hand is never touched. It keeps its id, its
// panels, its words and its picture; everything else is arranged around it. A panel is never lost or rewritten here:
// a format change moves panels between pages, a new length says which pages are to be written.

import { emptyRender, type AspectRatio, type ComicDoc, type ComicKind, type Format, type Page, type Panel } from './doc.js';
import { compositionOpFor } from './composition/change.js';
import { applyOps, type DocOp } from './ops.js';
import { synthesizeLayout } from './pageGeometry.js';
import { PANEL_LIMITS, panelCountProblem, panelCountRule } from './panelRules.js';
import { checkPagePlan } from './pagePlanCheck.js';
import { i18nOf } from './i18nState.js';
import { inferStoryShape, shapesOffered } from './storyShape.js';
import { inverseOps } from './undo.js';

/** The page shape each kind starts from, and the ones it can keep (the Format panel's own choices). */
const SHAPES: Readonly<Record<ComicKind, readonly AspectRatio[]>> = {
  comic: ['2:3', '3:4', '4:5', '1:1'],
  manga: ['2:3', '3:4'],
  webtoon: ['9:16', '1:4'],
  strip: ['4:1', '21:9', '16:9', '1:1'],
  storybook: ['4:3', '3:2', '1:1', '4:5', '3:4']
};

const busy = (p: Page): boolean => p.render.status === 'queued' || p.render.status === 'rendering';
const drawn = (p: Page): boolean => !!p.render.asset?.path || p.render.history.length > 0;

/** Nothing on it but its script: no picture, no picture on its way, nothing placed, marked or styled by hand. */
export const isLoosePage = (p: Page): boolean =>
  !drawn(p) && !busy(p) && !p.balloons.length && !p.layers?.length && !p.motion && p.artMode !== 'panels' && !p.pins?.length && !p.guides?.length &&
  !p.readerAlt && !p.panels.some((x) => x.lines.some((l) => l.styleId || l.src));

const inOrder = (pages: readonly Page[]): Page[] => [...pages].sort((a, b) => a.n - b.n);
const numbered = (pages: Page[]): Page[] => pages.map((p, i) => (p.n === i + 1 ? p : { ...p, n: i + 1 }));

// ── Another format ──────────────────────────────────────────────────────────

export interface ReshapeTo {
  kind?: ComicKind;
  aspect?: AspectRatio;
  readingDirection?: 'ltr' | 'rtl';
}

export interface Reflow {
  format: Partial<Format>;
  pages: Page[];
  /** Pages kept exactly as they are (page numbers in the new order). */
  kept: number[];
  /** How many pages were regrouped, before and after. */
  regrouped: { from: number; to: number };
}

/** What the format becomes: a page shape and a reading direction that suit the new kind, unless they were named. */
export const formatFor = (doc: Pick<ComicDoc, 'format' | 'brief'>, to: ReshapeTo): Partial<Format> => {
  const was = doc.format;
  const kind = to.kind ?? was.kind;
  const patch: Partial<Format> = {};
  if (kind !== was.kind) patch.kind = kind;
  const aspect = to.aspect ?? (SHAPES[kind].includes(was.pageAspect) ? was.pageAspect : SHAPES[kind][0]);
  if (aspect !== was.pageAspect) patch.pageAspect = aspect;
  const reading = to.readingDirection ?? (kind === was.kind ? was.readingDirection : kind === 'manga' ? 'rtl' : was.kind === 'manga' ? 'ltr' : was.readingDirection);
  if (reading !== was.readingDirection) patch.readingDirection = reading;
  // The pace goes with the format unless the person picked one the new format can keep.
  if (was.storyShape && kind !== was.kind && (was.storyShapeBy !== 'person' || !shapesOffered(kind).some((s) => s.id === was.storyShape))) {
    patch.storyShape = inferStoryShape({ brief: doc.brief, format: { ...was, kind } });
    if (was.storyShapeBy) patch.storyShapeBy = null as never;
  }
  return patch;
};

/** "tall panel on the left" becomes "on the right"; "left to right" is a direction, not a side, and stays. */
const mirrored = (layout: string): string =>
  layout.replace(/\b(left to right|right to left)\b|\b(left|right)\b/gi, (m, direction, side) => (direction ? m : side.toLowerCase() === 'left' ? 'right' : 'left'));

/** How much of a page a panel takes, in medium panels. */
const WEIGHT: Partial<Record<Panel['size'], number>> = { small: 0.7, wide: 1.2, tall: 1.4, large: 1.6, splash: 3 };
const weightOf = (p: Panel): number => WEIGHT[p.size] ?? 1;

interface Piece {
  panel: Panel;
  page: Page;
  first: boolean;
  last: boolean;
  newScene: boolean;
}

/** Page numbers, chapters and what changes from a page on belong to where that page begins. */
const startsHere = (p: Page): boolean => !!p.chapterTitle || !!p.continuity || !!p.readerNote;

/** The panels of one run of loose pages, regrouped into pages of the new format: the cheapest set of cuts. */
const regroup = (doc: ComicDoc, run: Page[], tight: number): Piece[][] => {
  const pieces: Piece[] = [];
  let place: string | undefined;
  for (const page of run) {
    page.panels.forEach((panel, i) => {
      const newScene = !!panel.placeId && !!place && panel.placeId !== place;
      if (panel.placeId) place = panel.placeId;
      pieces.push({ panel, page, first: i === 0, last: i === page.panels.length - 1, newScene });
    });
  }
  const { format } = doc;
  const rule = panelCountRule(format);
  const scroll = format.kind === 'webtoon';
  // A scroll segment is two to four panels; a page holds what its kind usually does.
  const most = scroll ? Math.min(4, rule.max) : Math.min(rule.max + (rule.fast ? 1 : 0), PANEL_LIMITS.codeMax);
  const usual = Math.min(most, rule.typical + tight);
  const cost = (from: number, to: number): number => {
    const group = pieces.slice(from, to);
    const weight = group.reduce((sum, p) => sum + (scroll ? 1 : weightOf(p.panel)), 0);
    let c = Math.abs(weight - usual) + (group.length < rule.min ? 1.5 : 0);
    if (panelCountProblem(format, group.map((p) => p.panel))) c += 40;
    if (group.some((p, i) => i > 0 && p.first && startsHere(p.page))) c += 1000;
    // A scene is not cut into, and not run into the next one, when it can be helped; an old page's end was a pause.
    c += group.slice(1).filter((p) => p.newScene).length * 2;
    const next = pieces[to];
    if (next && !next.newScene) c += pieces[to - 1].last ? 0.3 : 1;
    if (group.length > 1 && checkPagePlan(doc, pageOf(doc, group, group[0].page.id, 1), { fixLayout: false }).state === 'overfull') c += 8 * (group.length - 1);
    return c;
  };
  const best: { cost: number; from: number }[] = [{ cost: 0, from: 0 }];
  for (let to = 1; to <= pieces.length; to++) {
    best[to] = { cost: Infinity, from: to - 1 };
    for (let from = Math.max(0, to - most); from < to; from++) {
      const total = best[from].cost + cost(from, to);
      if (total < best[to].cost) best[to] = { cost: total, from };
    }
  }
  const groups: Piece[][] = [];
  for (let to = pieces.length; to > 0; to = best[to].from) groups.unshift(pieces.slice(best[to].from, to));
  return groups;
};

const firstSentence = (text: string): string => (/^[\s\S]*?[.!?](?=\s|$)/.exec(text.trim())?.[0] ?? text.trim()).slice(0, 200);

const pageOf = (doc: ComicDoc, group: Piece[], id: string, n: number): Page => {
  const panels = group.map((p, i) => {
    const { frame: _frame, ...panel } = p.panel;
    return { ...panel, n: i + 1 };
  });
  // A page's sentence goes with the group that holds most of it; a group with none is told by its first panel.
  const sources = [...new Set(group.map((p) => p.page))];
  const mine = sources.filter((page) => group.filter((p) => p.page === page).length * 2 > page.panels.length || (group.some((p) => p.page === page && p.first) && group.filter((p) => p.page === page).length * 2 === page.panels.length));
  const summary = mine.map((p) => p.summary.trim()).filter(Boolean).join(' ') || firstSentence(group[0].panel.action || group[0].page.summary);
  const opens = group[0].first ? group[0].page : null;
  const ends = group[group.length - 1];
  return {
    id, n, summary, layout: synthesizeLayout(panels, doc.format), panels, render: emptyRender(), balloons: [],
    ...(ends.last && ends.page.turnHook ? { turnHook: ends.page.turnHook } : {}),
    ...(opens?.chapterTitle ? { chapterTitle: opens.chapterTitle } : {}),
    ...(opens?.continuity ? { continuity: opens.continuity } : {}),
    ...(opens?.readerNote ? { readerNote: opens.readerNote } : {})
  };
};

/**
 * The comic in another format. Panels keep their order, words and ids. A scroll takes the loose pages as segments of two
 * to four panels cut where scenes change; a paged comic takes a scroll's panels by weight; a new reading direction
 * mirrors the layouts. Null when nothing would change.
 */
export function reflowBook(doc: ComicDoc, to: ReshapeTo, newPageId: () => string, maxPages = 40): Reflow | null {
  const format = formatFor(doc, to);
  if (!Object.keys(format).length) return null;
  const next: ComicDoc = { ...doc, format: { ...doc.format, ...format } };
  const before = inOrder(doc.pages);
  const paged = (kind: ComicKind) => kind === 'comic' || kind === 'manga';
  const regroups = !!format.kind && !(paged(format.kind) && paged(doc.format.kind));
  const mirror = !!format.readingDirection;
  if (!regroups) {
    const pages = before.map((p) => (mirror && isLoosePage(p) && p.layout ? { ...p, layout: mirrored(p.layout) } : p));
    return { format, pages, kept: pages.filter((p) => !isLoosePage(p)).map((p) => p.n), regrouped: { from: 0, to: 0 } };
  }
  const fits = (p: Page) => isLoosePage(p) && p.panels.length > 0;
  const lay = (tight: number): { pages: Page[]; from: number; to: number } => {
    const pages: Page[] = [];
    let from = 0;
    let to = 0;
    for (let i = 0; i < before.length; ) {
      if (!fits(before[i])) {
        pages.push(before[i]);
        i += 1;
        continue;
      }
      let end = i;
      while (end < before.length && fits(before[end])) end += 1;
      const run = before.slice(i, end);
      const groups = regroup(next, run, tight);
      groups.forEach((group, k) => {
        const page = pageOf(next, group, run[k]?.id ?? newPageId(), 0);
        // The same free re-choice of rows the plan check offers, when the words fit only that way.
        const fix = checkPagePlan(next, page).layoutFix;
        pages.push(fix ? { ...page, layout: fix.layout } : page);
      });
      from += run.length;
      to += groups.length;
      i = end;
    }
    return { pages: numbered(pages), from, to };
  };
  let laid = lay(0);
  for (let tight = 1; laid.pages.length > maxPages && tight <= 3; tight++) laid = lay(tight);
  if (laid.pages.length !== doc.format.pageCount) format.pageCount = laid.pages.length;
  return { format, pages: laid.pages, kept: laid.pages.filter((p) => !fits(p)).map((p) => p.n), regrouped: { from: laid.from, to: laid.to } };
}

const words = (v: string | undefined): string => v ?? '';

/** What a page says about itself beside its panels, set to what `to` says (null clears). */
const tellPage = (was: Page | undefined, to: Page): DocOp[] => {
  const patch: Record<string, string | null> = {};
  if (was && was.summary !== to.summary) patch.summary = to.summary;
  if (was && was.layout !== to.layout) patch.layout = to.layout;
  if (was && words(was.chapterTitle) !== words(to.chapterTitle)) patch.chapterTitle = to.chapterTitle || null;
  if (words(was?.turnHook) !== words(to.turnHook)) patch.turnHook = to.turnHook || null;
  if (words(was?.readerNote) !== words(to.readerNote)) patch.readerNote = to.readerNote || null;
  const ops: DocOp[] = Object.keys(patch).length ? [{ op: 'page', id: to.id, patch: patch as never }] : [];
  if (JSON.stringify(was?.continuity) !== JSON.stringify(to.continuity)) {
    if (was?.continuity) ops.push({ op: 'continuity', pageId: to.id, patch: null });
    if (to.continuity) ops.push({ op: 'continuity', pageId: to.id, patch: to.continuity });
  }
  return ops;
};

const freshPage = (page: Page, after: number): DocOp => ({
  op: 'page_insert', id: page.id, after, patch: { summary: page.summary, layout: page.layout, ...(page.chapterTitle ? { chapterTitle: page.chapterTitle } : {}) }
});

/**
 * A reflow as edits the person can undo, with their exact inverse. The whole-plan op has no Undo, so the panels are
 * moved one by one: off the page they leave, onto the page they join, their translations with them.
 */
export function reflowOps(doc: ComicDoc, flow: Reflow): { forward: DocOp[]; inverse: DocOp[] } {
  const { pageCount, ...format } = flow.format;
  const forward: DocOp[] = [];
  const inverse: DocOp[] = [];
  let cur = doc;
  const run = (ops: DocOp[], back?: DocOp[]) => {
    for (const op of ops) {
      // Adding or removing a page sets the count itself, so the count is left out of each step's inverse.
      inverse.unshift(...(back ?? inverseOps(cur, [op]).filter((o) => op.op === 'format' || o.op !== 'format')));
      forward.push(op);
      cur = applyOps(cur, [op], doc.updatedAt);
    }
  };
  if (Object.keys(format).length) run([{ op: 'format', patch: format }]);

  const target = new Map(flow.pages.map((p) => [p.id, p]));
  const pageNow = (id: string) => cur.pages.find((p) => p.id === id);
  const holds = (page: Page | undefined, panelId: string) => !!page?.panels.some((x) => x.id === panelId);
  if (flow.regrouped.from) {
    for (const page of inOrder(doc.pages).filter(isLoosePage)) {
      const to = target.get(page.id);
      // A layout made for its old panels goes first, so nothing of it is left on the new ones.
      if (page.composition) run([{ op: 'page_composition', pageId: page.id, composition: null, restore: { layout: page.layout, sizes: page.panels.map((x) => x.size), frames: page.panels.map(() => null) } }]);
      for (const panel of page.panels) if (!holds(to, panel.id)) run([{ op: 'panel_remove', pageId: page.id, id: panel.id }]);
    }
    for (const page of inOrder(doc.pages)) {
      if (target.has(page.id)) continue;
      const empty = pageNow(page.id)!;
      run([{ op: 'page_delete', id: page.id, deletedAt: 0, purge: true }], [freshPage(empty, empty.n - 1), ...tellPage(undefined, empty)]);
    }
    flow.pages.forEach((page, i) => {
      if (!pageNow(page.id)) run([freshPage(page, i)]);
    });
    const editions = Object.entries(i18nOf(doc).editions);
    for (const page of flow.pages) {
      page.panels.forEach((panel, index) => {
        if (holds(pageNow(page.id), panel.id)) return;
        run([{ op: 'panel_add', pageId: page.id, panel, index }]);
        for (const [lang, e] of editions) for (const l of panel.lines) if (e.lines[l.id]) run([{ op: 'translation', lang, lineId: l.id, patch: e.lines[l.id] }]);
      });
    }
  }
  for (const page of flow.pages) {
    const was = doc.pages.find((p) => p.id === page.id);
    if (was && !isLoosePage(was)) continue;
    // A page that keeps its panels keeps the layout chosen for it, turned to the new format when it can be drawn there.
    if (!flow.regrouped.from && was?.composition) {
      run([compositionOpFor(cur, was, was.composition) ?? { op: 'page_composition', pageId: page.id, composition: null, restore: { layout: page.layout, sizes: was.panels.map((x) => x.size), frames: was.panels.map(() => null) } }]);
      continue;
    }
    run(tellPage(pageNow(page.id), page));
  }
  if (pageCount !== undefined && cur.format.pageCount !== pageCount) run([{ op: 'format', patch: { pageCount } }]);
  if (applyOps(cur, inverse, doc.updatedAt).format.pageCount !== doc.format.pageCount) inverse.push({ op: 'format', patch: { pageCount: doc.format.pageCount } });
  return { forward, inverse };
}

// ── Another length ──────────────────────────────────────────────────────────

export type Resize =
  /** New empty pages, after the page `after` (undefined = before the first), for the writer to fill. */
  | { kind: 'longer'; after?: string; fresh: Page[] }
  /** Loose pages taken out; the ones in `rewrite` take on their beats. */
  | { kind: 'shorter'; out: string[]; rewrite: string[] }
  /** The drawn pages alone are more than that: `least` is the shortest it can be. */
  | { kind: 'held'; least: number };

/** Which pages a new length adds or takes out. `after`: the page number new pages follow (absent = the last one). */
export function planResize(doc: Pick<ComicDoc, 'pages'>, wanted: number, newPageId: () => string, after?: number): Resize | null {
  const pages = inOrder(doc.pages);
  const by = wanted - pages.length;
  if (!by || !pages.length) return null;
  if (by > 0) {
    const at = Math.min(pages.length, Math.max(0, Math.round(after ?? pages.length)));
    const fresh = Array.from({ length: by }, (_, i): Page => ({ id: newPageId(), n: at + i + 1, summary: '', layout: '', panels: [], render: emptyRender(), balloons: [] }));
    return { kind: 'longer', ...(at > 0 ? { after: pages[at - 1].id } : {}), fresh };
  }
  const loose = pages.filter(isLoosePage);
  if (loose.length < -by) return { kind: 'held', least: Math.max(1, pages.length - loose.length) };
  const out = new Set<string>();
  const last = pages[pages.length - 1].id;
  for (let left = -by; left > 0; left--) {
    // From the longest stretch of loose pages, its lightest page; the book's last page only when nothing else is left.
    const runs: Page[][] = [];
    let run: Page[] = [];
    for (const p of pages) {
      if (out.has(p.id)) continue;
      if (isLoosePage(p)) run.push(p);
      else if (run.length) {
        runs.push(run);
        run = [];
      }
    }
    if (run.length) runs.push(run);
    const longest = runs.sort((a, b) => b.length - a.length)[0];
    const pick = [...longest].sort((a, b) => Number(a.id === last) - Number(b.id === last) || a.panels.length - b.panels.length || b.n - a.n)[0];
    out.add(pick.id);
  }
  // The loose pages beside the ones taken out carry their beats: every loose page of the same stretch.
  const rewrite = new Set<string>();
  let stretch: Page[] = [];
  const settle = () => {
    if (stretch.some((p) => out.has(p.id))) for (const p of stretch) if (!out.has(p.id)) rewrite.add(p.id);
    stretch = [];
  };
  for (const p of pages) {
    if (isLoosePage(p)) stretch.push(p);
    else settle();
  }
  settle();
  return { kind: 'shorter', out: pages.filter((p) => out.has(p.id)).map((p) => p.id), rewrite: pages.filter((p) => rewrite.has(p.id)).map((p) => p.id) };
}

/** The page list with that change made, on the comic as it is now: a page drawn meanwhile is not taken out. */
export function applyResize(pages: readonly Page[], change: Exclude<Resize, { kind: 'held' }>): Page[] {
  const now = inOrder(pages);
  if (change.kind === 'shorter') return numbered(now.filter((p) => !change.out.includes(p.id) || !isLoosePage(p)));
  const at = change.after ? now.findIndex((p) => p.id === change.after) + 1 || now.length : 0;
  return numbered([...now.slice(0, at), ...change.fresh.filter((f) => !now.some((p) => p.id === f.id)), ...now.slice(at)]);
}
