// The Director's per-page layout choice (LAY-1; docs/features/page-compositions.md): one seeded Viterbi pass over the
// book's pages picks, for every undrawn page the Director may change, the drawable composition that best serves the
// page's beat and words, in the book's family and variety, under hard rules:
//   1. never overfull while any composition with the page's panel count fits its words;
//   2. never the same page twice in a row (signature.ts `differs`, owner decision 14), and a rare composition (a
//      splash, a montage burst) at most once in COMPOSE_LIMITS.rareEvery pages;
//   3. a page that opens a new place starts on a picture that fills the view (across the page, or nearly half of it);
//   4. kids stay in the Picture book, Quiet and Classic families (and a strip's or webtoon's own family) at energy
//      COMPOSE_LIMITS.kidsEnergy or less.
// Below those, taste (pacing.ts): the page's star takes the biggest picture, each picture's shape suits its shot, a
// layout does not come back while others are fresh, and after two plain pages the next one breaks the grid.
// Pages the person chose, drawn pages, pages drawing now and pages laid out by hand are never changed: they only
// constrain their neighbours (a page the person asks about again is reopened: ChooseOptions.reopen). Deterministic for
// a doc id (the seed). Pure.

import type { Box, ComicDoc, CompositionParams, LayoutBeat, LayoutFamilyId, LayoutVariety, Page, PageComposition, PanelSize } from '../doc.js';
import { artModeOf, LAYOUT_BEATS } from '../doc.js';
import { needMeter, type NeedMeter } from '../density.js';
import { hashString } from '../hash.js';
import { COMPOSE_LIMITS } from '../limits.js';
import { drawnLayoutBoxes } from '../pageGeometry.js';
import { COMPOSITIONS, compositionById, drawableFor, inFamily, isCellsEntry, suitsAspect, suitsKind, type CompositionEntry } from './catalog.js';
import { aspectValue, familiesFor, isComposed, kidsFamiliesFor } from './family.js';
import { compositionFit } from './fit.js';
import { differs } from './signature.js';
import { plannedCellsFor, plannedFrame } from './ops.js';
import { breaksGrid, fillsTheView, shapeOf, shotMismatch, starFor, starOf, type PageShape } from './pacing.js';
import { cellsLayout, compositionBoxes, compositionLayout, layoutFor } from './solve.js';

/** Hard-rule weights: each dominates everything below it over a whole book (≤ 40 pages × the soft scores). */
const OVERFULL = 1e7;
const REPEAT = 1e5;
const RARE = 1e5;
const ESTABLISH = 1e3;

export interface ChooseOptions {
  /** Kids layouts (layoutAudienceOf). */
  kids?: boolean;
  /** Only these pages may change (default: every page the Director may change). */
  pageIds?: readonly string[];
  /** The writer's beat, optional composition hint and star panel (1-based: the panel the page is about) per page id. */
  hints?: Readonly<Record<string, { beat?: LayoutBeat; id?: string; star?: number }>>;
  /** Override the book's family / variety (arrange_book, the family sheet's preview). */
  family?: LayoutFamilyId;
  variety?: LayoutVariety;
  /**
   * Pages the person asked about again (Shuffle, a family change's "re-lay these", the sheet's Director's pick): a
   * layout they picked or laid out by hand may change there. Drawn pages, pages drawing now and pages whose panels are
   * drawn one by one never reopen.
   */
  reopen?: readonly string[];
  /** Avoid these composition ids on these pages (Shuffle: a different one). */
  avoid?: Readonly<Record<string, readonly string[]>>;
  meter?: NeedMeter;
  /** LAY-2: the book's pages are drawn into cells for this person (cells.ts cellsOn): cells entries are candidates.
   *  false: they are not, and the pages are marked to draw from their row sentence (PageComposition.plain). */
  cells?: boolean;
}

export interface CompositionChoice {
  pageId: string;
  composition: PageComposition;
  layout: string;
  sizes: PanelSize[];
  /** LAY-2: a cells entry's planned frames (one per panel); absent: a row-safe entry (no frames). */
  frames?: Box[];
  /** Each planned frame's place in the drawing order, when the layout names one (null: reading order). */
  z?: (number | null)[];
}

export interface Candidate {
  entry: CompositionEntry;
  params?: CompositionParams;
  boxes: Box[];
}

/** The page is drawing now (queued or drawing): its layout waits until the drawing is done. */
export const isDrawingNow = (page: Pick<Page, 'render'>): boolean => page.render?.status === 'queued' || page.render?.status === 'rendering';

/**
 * The person re-laid the page out by hand after a composition was picked (the page editor's layout, a resize): the
 * page still names a drawable composition with its panel count, but its layout is neither reading direction's solve
 * of it. A panel added or removed makes the composition stale instead (the Director may lay the page out again).
 */
export const isHandLaidOut = (page: Page): boolean => {
  const c = page.composition;
  const entry = c ? compositionById(c.id) : undefined;
  // A cells entry on a page (LAY-2) is read by its fallback's sentence, whoever's flag put it there.
  if (!c || !entry || !drawableFor(entry, isCellsEntry(entry)) || entry.panels !== page.panels.length) return false;
  const ltr = layoutFor(entry, { rtl: false, params: c.params }, true);
  const rtl = layoutFor(entry, { rtl: true, params: c.params }, true);
  return !!ltr && !!rtl && page.layout !== ltr.layout && page.layout !== rtl.layout;
};

/** A page whose layout can never change under the Director: it is drawn, drawing now, or its panels are drawn one by one. */
export const isLockedPage = (page: Page): boolean => !!page.render?.asset?.path || isDrawingNow(page) || artModeOf(page) === 'panels';

/**
 * A page the chooser never changes: locked (above), the person chose its layout, or they laid it out by hand. `reopen`
 * names pages the person asked about again: their own pick or hand layout may change there, never a locked page.
 */
export const isStickyPage = (page: Page, reopen?: ReadonlySet<string> | readonly string[]): boolean => {
  if (isLockedPage(page)) return true;
  const asked = !!reopen && (reopen instanceof Set ? reopen.has(page.id) : (reopen as readonly string[]).includes(page.id));
  return !asked && (page.composition?.by === 'person' || isHandLaidOut(page));
};

/** The composition suits the book's kind and page shape (a webtoon stacks, a strip is one row). */
export const suitsBook = (doc: Pick<ComicDoc, 'format'>, entry: CompositionEntry): boolean =>
  suitsKind(entry, doc.format?.kind ?? 'comic') && suitsAspect(entry, aspectValue(doc.format?.pageAspect));

const isRareBoxes = (page: Page): boolean => page.panels.length === 1 || page.panels.some((p) => p.size === 'splash');

/** The drawable compositions for a page's panel count in this book (family, variety, kind, aspect, audience). */
export function candidatesFor(doc: ComicDoc, n: number, opts: Pick<ChooseOptions, 'kids' | 'family' | 'variety' | 'cells'> = {}): Candidate[] {
  const kind = doc.format?.kind ?? 'comic';
  const aspect = aspectValue(doc.format?.pageAspect);
  const rtl = doc.format?.readingDirection === 'rtl';
  const family = opts.family ?? doc.format?.layoutFamily ?? 'classic';
  let families = familiesFor(family, opts.variety ?? doc.format?.layoutVariety ?? 'varied');
  if (opts.kids) {
    const calmFamilies = kidsFamiliesFor(kind);
    const kept = families.filter((f) => calmFamilies.includes(f));
    families = kept.length ? kept : [...calmFamilies];
  }
  const base = COMPOSITIONS.filter((c) => !c.hold && drawableFor(c, !!opts.cells) && c.panels === n && suitsKind(c, kind) && suitsAspect(c, aspect));
  const calm = (c: CompositionEntry) => !opts.kids || c.energy <= COMPOSE_LIMITS.kidsEnergy;
  let pool = base.filter((c) => calm(c) && families.some((f) => inFamily(c, f)));
  // A family with nothing for this panel count: Classic's (calm first for kids), then anything drawable.
  if (!pool.length) pool = base.filter((c) => calm(c) && inFamily(c, 'classic'));
  if (!pool.length) pool = base.filter((c) => inFamily(c, 'classic'));
  if (!pool.length) pool = base;
  const plain = new Set(pool.filter((c) => c.twin).map((c) => c.fallback));
  const out: Candidate[] = [];
  for (const entry of pool) {
    if (plain.has(entry.id)) continue;
    out.push({ entry, boxes: compositionBoxes(entry, { rtl, kind, aspect }) });
    if (entry.params.mirror) out.push({ entry, params: { mirror: true }, boxes: compositionBoxes(entry, { rtl, kind, aspect, params: { mirror: true } }) });
  }
  return out;
}

const BEAT_ENERGY: Readonly<Record<LayoutBeat, number>> = {
  open: 3, establish: 2, talk: 2, build: 3, action: 4.5, reveal: 4, quiet: 1.5, montage: 4, turn: 3, climax: 5, close: 1.5
};

const placeOf = (page: Page | undefined, last: boolean): string | undefined => {
  if (!page?.panels.length) return undefined;
  return (last ? page.panels[page.panels.length - 1] : page.panels[0]).placeId;
};

/** The page opens somewhere new: its first panel is an establishing shot, or it is somewhere the page before was not. */
export const opensNewPlace = (page: Page, prev: Page | undefined): boolean => {
  const first = page.panels[0];
  if (!first) return false;
  if (first.shot === 'establishing') return true;
  const here = placeOf(page, false);
  const before = placeOf(prev, true);
  return !!here && !!before && here !== before;
};

/** The star in the page's biggest picture costs nothing; in a smaller one it costs more the smaller it is. An inset is
 *  for a glance, so a star tucked into a corner costs more than a few plain pages, and more than any run of them when
 *  the writer named the star (`told`), whose word counts for more than a guess from the sizes. */
const starCost = (boxes: readonly Box[], star: number, told: boolean): number => {
  if (star < 0 || boxes.length < 2 || !boxes[star]) return 0;
  const areas = boxes.map((b) => b.w * b.h);
  const top = Math.max(...areas);
  const share = areas[star] / top;
  const weight = told ? 1.5 : 1;
  if (areas[star] < top - 1e-6) return weight * (2.5 + 2 * (1 - share)) + (share < 0.25 ? (told ? 60 : 14) : 0);
  return top > 1.25 * Math.min(...areas) ? 0 : weight;
};

/** The frames a laid-out page has, or undefined when no layout of the catalog's is on it. */
const laidBoxes = (doc: ComicDoc, page: Page): Box[] | undefined => {
  const entry = compositionOf(doc, page);
  return entry ? compositionBoxes(entry, { rtl: doc.format?.readingDirection === 'rtl', kind: doc.format?.kind, aspect: aspectValue(doc.format?.pageAspect), params: page.composition?.params }) : undefined;
};

/** The page's beat: the writer's hint, else what the page already carries. */
const beatOf = (page: Page, opts: ChooseOptions): LayoutBeat | undefined => {
  const hint = opts.hints?.[page.id]?.beat;
  if (hint && (LAYOUT_BEATS as readonly string[]).includes(hint)) return hint;
  return page.composition?.beat;
};

const jitter = (seed: string, pageId: string, id: string, mirror: boolean): number => (parseInt(hashString(`${seed}|${pageId}|${id}|${mirror ? 'm' : ''}`).slice(0, 6), 16) / 0xffffff) * 0.35;

interface Scored {
  cand: Candidate | null;
  boxes: Box[];
  rare: boolean;
  cost: number;
  /** The layout's id ('' for a page laid out by hand or before layouts) and its shape at a glance. */
  key: string;
  shape: PageShape;
}

interface Layer {
  page: Page;
  fixed: boolean;
  cands: Scored[];
}

/** One way through the book so far (its keys and shapes, oldest first). */
interface Run {
  cost: number;
  ci: number;
  since: number;
  from: Run | null;
  keys: readonly string[];
  shapes: readonly PageShape[];
}
/** Histories kept per state. */
const HISTORIES = 6;

const runOf = (from: Run | null, cand: Scored, ci: number, since: number, cost: number): Run => ({
  cost,
  ci,
  since,
  from,
  keys: [...(from?.keys ?? []), cand.key],
  shapes: [...(from?.shapes ?? []), cand.shape]
});

/** What the pages before make of this one: the same layout again soon, the same shape again, and a grid that has run
 *  long enough to break. Below every hard rule, above taste. */
const memoryCost = (run: Run, key: string, shape: PageShape): number => {
  const { keys, shapes } = run;
  let cost = 0;
  if (key) keys.forEach((k, i) => (cost += k === key ? (keys.length - i <= 4 ? 6 : 3) : 0));
  const last = shapes[shapes.length - 1];
  if (last === shape) cost += 3;
  if (shapes.slice(-4).filter((s) => s === shape).length >= 2) cost += 2;
  let plain = 0;
  while (plain < shapes.length && !breaksGrid(shapes[shapes.length - 1 - plain])) plain += 1;
  if (!breaksGrid(shape)) cost += plain >= 4 ? 5 : plain === 3 ? 2 : 0;
  else if (plain >= 2) cost -= 2.5;
  else if (breaksGrid(last)) cost += 1.2;
  return cost;
};

/** A picture down the reading end beside a stack of others: the eye meets it before the stack is read. */
const tallAtTheEnd = (e: CompositionEntry, params?: CompositionParams): boolean =>
  e.id === 'tall-right-two' || (e.layout?.mode === 'rows' && e.layout.rows.some((r) => r.t === 'span' && r.stacked > 1 && (r.tall === 'end') !== !!params?.mirror));

const fixedLayer = (doc: ComicDoc, page: Page): Layer => {
  const boxes = drawnLayoutBoxes(doc, page);
  const entry = compositionOf(doc, page);
  const planned = entry ? plannedCellsFor(doc, page, entry, page.composition?.params) : null;
  const shape = entry && planned ? shapeOf(planned.boxes, entry) : shapeOf(boxes);
  return { page, fixed: true, cands: [{ cand: null, boxes, rare: isRareBoxes(page), cost: 0, key: entry?.id ?? '', shape }] };
};

/**
 * The compositions for the book's free pages, chosen together. Returns only pages whose layout, sizes or composition
 * change. Empty for a book without a layout family (older comics, handmade books).
 */
export function chooseCompositions(doc: ComicDoc, opts: ChooseOptions = {}): CompositionChoice[] {
  if (!isComposed(doc) && !opts.family) return [];
  if (doc.handmade) return [];
  const pages = [...doc.pages].sort((a, b) => a.n - b.n);
  if (!pages.length) return [];
  const allowed = opts.pageIds ? new Set(opts.pageIds) : null;
  const meter = opts.meter ?? needMeter(doc);
  const family = opts.family ?? doc.format.layoutFamily ?? 'classic';
  const seed = doc.id;
  const aspect = aspectValue(doc.format.pageAspect);
  const reopen = new Set(opts.reopen ?? []);
  const free = (page: Page): boolean => !isStickyPage(page, reopen) && page.panels.length > 0 && (!allowed || allowed.has(page.id));
  const layers: Layer[] = pages.map((page, i) => {
    if (!free(page)) return fixedLayer(doc, page);
    const beat = beatOf(page, opts);
    const hint = opts.hints?.[page.id]?.id;
    const avoid = new Set(opts.avoid?.[page.id] ?? []);
    const newPlace = opensNewPlace(page, pages[i - 1]);
    const cands = candidatesFor(doc, page.panels.length, { kids: opts.kids, family: opts.family, variety: opts.variety, cells: opts.cells });
    if (!cands.length) return fixedLayer(doc, page);
    const told = opts.hints?.[page.id]?.star;
    // A page asked for another beat ("make page 3 feel like the reveal") finds its star for that beat afresh.
    const retold = !!page.composition?.beat && !!beat && beat !== page.composition.beat;
    const star = told && told >= 1 && told <= page.panels.length ? told - 1 : retold ? starFor(beat, page.panels.length) : starOf(page, beat, laidBoxes(doc, page));
    const scored = cands.map((cand) => {
      const e = cand.entry;
      const fit = compositionFit(doc, page, e, cand.params, meter);
      let cost = 0;
      if (fit) cost += fit.worst === 'overfull' ? OVERFULL : fit.worst === 'tight' ? 3 : 0;
      if (fit) cost += Math.min(2, fit.worstFit * 4) + fit.small * 0.75;
      if (beat) {
        const at = e.beats.indexOf(beat);
        cost += at === 0 ? 0 : at > 0 ? 0.8 : 6;
        cost += Math.abs(BEAT_ENERGY[beat] - e.energy) * 0.7;
      } else cost += 1;
      cost += inFamily(e, family) ? 0 : 1.5;
      cost += starCost(cand.boxes, star, !!told);
      cost += 1.5 * shotMismatch(page, cand.boxes, aspect);
      if (tallAtTheEnd(e, cand.params)) cost += 5;
      if (hint && hint === e.id) cost -= 3;
      if (avoid.has(e.id)) cost += 50;
      if (newPlace && !fillsTheView(cand.boxes[0])) cost += ESTABLISH;
      cost += jitter(seed, page.id, e.id, !!cand.params?.mirror);
      return { cand, boxes: cand.boxes, rare: !!e.rare, cost, key: e.id, shape: shapeOf(cand.boxes, e) };
    });
    return { page, fixed: false, cands: scored };
  });

  // K-best Viterbi over (candidate, pages since the last rare page): each state keeps its few cheapest histories, so the
  // book's memory (a layout or a shape that comes back too soon, a grid nobody breaks) can look past the last page.
  const CAP = COMPOSE_LIMITS.rareEvery;
  let front: Run[] = [];
  layers.forEach((layer, li) => {
    const states = new Map<number, Run[]>();
    layer.cands.forEach((cand, ci) => {
      const step = (from: Run | null) => {
        const since = from?.since ?? CAP;
        let cost = (from?.cost ?? 0) + cand.cost;
        // The first page has no page before it: a rare page may open the book.
        if (cand.rare && since + 1 < CAP) cost += RARE;
        if (from) {
          if (!differs(layers[li - 1].cands[from.ci].boxes, cand.boxes)) cost += REPEAT;
          cost += memoryCost(from, cand.key, cand.shape);
        }
        const next = cand.rare ? 0 : Math.min(CAP, since + 1);
        const state = ci * (CAP + 1) + next;
        const held = states.get(state);
        if (!held) {
          states.set(state, [runOf(from, cand, ci, next, cost)]);
          return;
        }
        if (held.length >= HISTORIES && cost >= held[held.length - 1].cost - 1e-9) return;
        const at = held.findIndex((r) => cost < r.cost - 1e-9);
        held.splice(at < 0 ? held.length : at, 0, runOf(from, cand, ci, next, cost));
        if (held.length > HISTORIES) held.pop();
      };
      if (!li) step(null);
      else for (const from of front) step(from);
    });
    front = [...states.values()].flat();
  });
  const picks: number[] = new Array(layers.length).fill(0);
  let at = front.reduce<Run | null>((best, r) => (!best || r.cost < best.cost - 1e-9 ? r : best), null);
  for (let li = layers.length - 1; li >= 0 && at; li--) {
    picks[li] = at.ci;
    at = at.from;
  }

  const rtl = doc.format.readingDirection === 'rtl';
  const out: CompositionChoice[] = [];
  layers.forEach((layer, li) => {
    if (layer.fixed) return;
    const pick = layer.cands[picks[li]]?.cand;
    if (!pick) return;
    const solved = layoutFor(pick.entry, { rtl, kind: doc.format.kind, params: pick.params }, !!opts.cells);
    if (!solved) return;
    const beat = beatOf(layer.page, opts);
    const page = layer.page;
    const planned = plannedCellsFor(doc, page, pick.entry, pick.params);
    const composition: PageComposition = {
      id: pick.entry.id,
      v: 1,
      by: 'director',
      ...(beat ? { beat } : {}),
      ...(pick.params ? { params: { ...pick.params } } : {}),
      ...(planned?.shapes ? { shapes: planned.shapes } : {}),
      ...(planned?.edges ? { edges: planned.edges } : {}),
      ...(planned?.shadow ? { shadow: planned.shadow } : {}),
      ...(opts.cells === false ? { plain: true as const } : {})
    };
    const same =
      page.layout === solved.layout &&
      page.panels.every((p, i) => p.size === solved.sizes[i]) &&
      JSON.stringify(page.composition ?? null) === JSON.stringify(composition) &&
      (!planned || page.panels.every((p, i) => JSON.stringify(p.frame?.box ?? null) === JSON.stringify(planned.boxes[i]) && (p.frame?.z ?? null) === (planned.z?.[i] ?? null)));
    if (!same) out.push({ pageId: page.id, composition, layout: solved.layout, sizes: solved.sizes, ...(planned ? { frames: planned.boxes, ...(planned.z ? { z: planned.z } : {}) } : {}) });
  });
  return out;
}

/**
 * A page's composition entry when its layout still agrees with it (the person may have re-laid it out by hand since)
 * and it still suits the book (a format change to a webtoon or a strip leaves page compositions that do not).
 */
export function compositionOf(doc: Pick<ComicDoc, 'format'>, page: Page): CompositionEntry | undefined {
  const c = page.composition;
  const entry = c ? compositionById(c.id) : undefined;
  if (!c || !entry || entry.panels !== page.panels.length) return undefined;
  if (!suitsBook(doc, entry)) return undefined;
  const ctx = { rtl: doc.format?.readingDirection === 'rtl', kind: doc.format?.kind, params: c.params };
  // LAY-2: a cells entry already on a page is its composition while its fallback's sentence still holds.
  const solved = drawableFor(entry) ? compositionLayout(entry, ctx) : isCellsEntry(entry) ? cellsLayout(entry, ctx) : null;
  return solved && solved.layout === page.layout ? entry : undefined;
}

/**
 * Apply choices to pages (the writer's plan, before it is committed): layout, sizes and composition together, and
 * (LAY-2) a cells entry's planned frames; a row-safe choice on a page that held a cells plan drops its planned frames.
 */
export const withChoices = <P extends Page>(pages: readonly P[], choices: readonly CompositionChoice[]): P[] => {
  const by = new Map(choices.map((c) => [c.pageId, c]));
  return pages.map((p) => {
    const c = by.get(p.id);
    if (!c) return p;
    const held = p.composition ? compositionById(p.composition.id) : undefined;
    const dropFrames = !c.frames && !!held && isCellsEntry(held) && artModeOf(p) !== 'panels';
    return {
      ...p,
      layout: c.layout,
      composition: c.composition,
      panels: p.panels.map((panel, i) => {
        let next = panel.size === c.sizes[i] ? panel : { ...panel, size: c.sizes[i] };
        if (c.frames?.[i]) next = { ...next, frame: plannedFrame(next.frame, c.frames[i], c.z?.[i]) };
        else if (dropFrames && next.frame) {
          const { frame: _planned, ...rest } = next;
          next = rest as typeof next;
        }
        return next;
      })
    };
  });
};
