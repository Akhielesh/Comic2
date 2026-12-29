// The Layout sheet, the family sheet and the layout card in words (LAY-1; docs/features/page-compositions.md). Pure:
// every choice comes from shared/comic/composition (the one catalog, the one chooser, the one `differs` rule, the one
// change with its exact Undo), so a layout picked here is the same change the Director makes in chat.
//
// The sheet lists the Director's pick first, then the page's layout now, then the rest of the book's family for the
// page's panel count, each with its fit word ("Fits", "Tight", "Too full") and a "Same as page N" note when it would
// repeat a neighbour (owner decision 14: signature.ts `differs`). More layouts adds every other drawable one. Kids
// (layoutAudienceOf) get three big cards and Shuffle, plain names, no fit jargon and no beats.
//
// LAY-2: where cells pages are on (`cells`: composition/cells.ts cellsOn), cells layouts are offered too. A drawn page
// made editable (shown in its frames) re-crops: every layout with its panel count, each with "Fits the drawing" or
// "Needs a redraw to fit" (composition/cells.ts recropKeep: the least share of a panel's picture its new frame keeps).

import type { Box, CellShadow, ComicDoc, CompositionParams, LayoutBeat, LayoutFamilyId, LayoutVariety, Page, PageComposition, Panel } from '../../../shared/comic/doc';
import { artModeOf, LAYOUT_FAMILY_IDS } from '../../../shared/comic/doc';
import { cellsOf, recropKeep } from '../../../shared/comic/composition/cells';
import { plannedCellsFor } from '../../../shared/comic/composition/ops';
import { recropWord, type RecropWord } from '../board/cellsModel';
import type { LayoutChangeCard, LayoutSnapshot } from '../../../shared/comic/doc';
import { needMeter } from '../../../shared/comic/density';
import { drawnLayoutBoxes } from '../../../shared/comic/pageGeometry';
import { COMPOSITIONS, compositionById, drawableFor, inFamily, isCellsEntry, suitsAspect, suitsKind, type CompositionEntry } from '../../../shared/comic/composition/catalog';
import { candidatesFor, chooseCompositions, compositionOf } from '../../../shared/comic/composition/choose';
import { familyChangeOps, keptPages, layoutLockOf, type LayoutLock } from '../../../shared/comic/composition/change';
import { aspectValue, familyWords, kidsFamiliesFor, LAYOUT_FAMILIES, VARIETY_WORDS } from '../../../shared/comic/composition/family';
import { compositionFit, fitWord } from '../../../shared/comic/composition/fit';
import { differs } from '../../../shared/comic/composition/signature';
import { compositionBoxes, compositionCells, heroChoices } from '../../../shared/comic/composition/solve';
import { compositionName, whyLine } from '../../../shared/comic/composition/why';
import type { DocOp } from '../../../shared/comic/ops';
import { insetHostsOf, type ThumbCell } from './thumbShapes';

export type FitWord = ReturnType<typeof fitWord>;

/** Kids see three big cards. */
export const KIDS_CARDS = 3;

export interface LayoutOption {
  /** The catalog id (one card per entry; mirror and the star picture are settings of the chosen card). */
  key: string;
  entry: CompositionEntry;
  params?: CompositionParams;
  boxes: Box[];
  /** The layout as the thumb draws it: outlines, bleeds, insets and shadows included. */
  thumb: ThumbView;
  name: string;
  /** "Big reveal: one big picture, two small reactions, for the reveal". */
  why: string;
  /** The why without the name: "one big picture, two small reactions, for the reveal". */
  reason: string;
  /** How the page's own words fit (null: the counts differ). Kids never see "Tight". */
  fit: FitWord | null;
  /** The neighbouring page this layout would repeat (owner decision 14), or null. */
  sameAs: number | null;
  /** The Director's pick for this page. */
  pick: boolean;
  /** The page's layout now. */
  current: boolean;
  /** In the book's family (false: one of More layouts). */
  inBook: boolean;
  /** Re-crop (a drawn page in its frames): how the drawing fits the new frames. */
  drawing?: { keep: number; word: RecropWord };
}

/** What a thumb draws (CompositionThumb): the cells in reading order and the book's offset shadow. */
export interface ThumbView {
  cells: ThumbCell[];
  shadow?: CellShadow;
}

export interface LayoutSheetView {
  n: number;
  /** Why the page's layout can't change here (drawn pages can: through a redraw). */
  lock: LayoutLock;
  /** A drawn page shown in its frames: picking a layout re-crops it, free (LAY-2). */
  recrop: boolean;
  beat?: LayoutBeat;
  options: LayoutOption[];
  /** How many more layouts More layouts would add (0: none, or kids). */
  more: number;
}

const ctxOf = (doc: Pick<ComicDoc, 'format'>) => ({ rtl: doc.format.readingDirection === 'rtl', kind: doc.format.kind, aspect: aspectValue(doc.format.pageAspect) });

/** A composition's frames on this book's pages (page fractions, reading order). */
export const boxesFor = (doc: Pick<ComicDoc, 'format'>, entry: CompositionEntry, params?: CompositionParams): Box[] =>
  compositionBoxes(entry, { ...ctxOf(doc), ...(params ? { params } : {}) });

/** A composition as its thumb draws it on this book's pages. */
export const thumbFor = (doc: Pick<ComicDoc, 'format'>, entry: CompositionEntry, params?: CompositionParams): ThumbView => {
  const { boxes, shapes, edges } = compositionCells(entry, { ...ctxOf(doc), ...(params ? { params } : {}) });
  return {
    cells: boxes.map((box, i) => ({
      box,
      ...(shapes[i] ? { shape: shapes[i] } : {}),
      ...(edges[i] ? { edge: edges[i] } : {}),
      ...(entry.z?.[i] !== undefined ? { z: entry.z[i] } : {})
    })),
    ...(entry.shadow ? { shadow: entry.shadow } : {})
  };
};

/** A page as it is laid out now, drawn as a thumb (its own frames where it has them). */
export const thumbOfPage = (doc: Pick<ComicDoc, 'format'>, page: Page): ThumbView => ({
  cells: cellsOf(doc, page).map((c, i) => {
    const z = page.panels[i]?.frame?.z;
    return { box: c.box, ...(c.shape ? { shape: c.shape } : {}), ...(c.edge ? { edge: c.edge } : {}), ...(typeof z === 'number' ? { z } : {}) };
  }),
  ...(page.composition?.shadow ? { shadow: page.composition.shadow } : {})
});

/** The frames a page would get from a composition (a cells entry's planned cells, else its boxes): the re-crop's frames. */
export const framesFor = (doc: Pick<ComicDoc, 'format'>, page: Pick<Page, 'panels'>, entry: CompositionEntry, params?: CompositionParams): Box[] =>
  plannedCellsFor(doc, page, entry, params)?.boxes ?? boxesFor(doc, entry, params);

/** A layout as a page carries it, drawn as frames: the card's before and after. Its planned frames when every panel
 *  has one (a cells layout, LAY-2), else its sentence and sizes. */
export const snapshotBoxes = (doc: Pick<ComicDoc, 'format'>, snap: Pick<LayoutSnapshot, 'layout' | 'sizes' | 'frames'>): Box[] =>
  snap.frames && snap.frames.length === snap.sizes.length && snap.frames.every((b): b is Box => !!b)
    ? snap.frames.map((b) => ({ ...b }))
    : drawnLayoutBoxes(doc, { layout: snap.layout, panels: snap.sizes.map((size) => ({ size })) as unknown as Panel[] });

/** The same snapshot as its thumb draws it: a catalog layout drawn into cells keeps its outlines and drawing order. */
const snapshotThumb = (doc: Pick<ComicDoc, 'format'>, snap: LayoutSnapshot): ThumbView => {
  const entry = compositionById(snap.composition?.id);
  if (entry && isCellsEntry(entry) && snap.frames?.length === entry.panels) return thumbFor(doc, entry, snap.composition?.params);
  return { cells: snapshotBoxes(doc, snap).map((box, i) => ({ box, ...(typeof snap.z?.[i] === 'number' ? { z: snap.z[i]! } : {}) })) };
};

const pagesInOrder = (doc: ComicDoc): Page[] => [...doc.pages].sort((a, b) => a.n - b.n);

/** The page with its art set aside: what the chooser would lay out there now (a drawn page redraws to it). */
const openView = (doc: ComicDoc, page: Page): ComicDoc => {
  const { asset: _asset, ...render } = page.render;
  const open: Page = { ...page, render: render as Page['render'] };
  return { ...doc, pages: doc.pages.map((p) => (p.id === page.id ? open : p)) };
};

/** The Director's pick for this page: what the chooser lays out here when the page is open to it (deterministic). The
 *  person's own pick or hand layout there is reopened (ChooseOptions.reopen), never a page drawing now or hand-cut. */
export function directorPickOf(doc: ComicDoc, page: Page, kids = false, cells = false): PageComposition | undefined {
  const lock = layoutLockOf(page);
  if (!page.panels.length || lock === 'frames' || lock === 'drawing') return undefined;
  // A drawn page in its frames keeps its drawing: the chooser has no pick for it (the sheet re-crops).
  if (artModeOf(page) === 'panels') return undefined;
  const family = doc.format.layoutFamily ?? 'classic';
  const [choice] = chooseCompositions(openView(doc, page), { pageIds: [page.id], reopen: [page.id], kids, family, cells });
  if (choice) return choice.composition;
  return compositionOf(doc, page) && page.composition ? page.composition : undefined;
}

/** The sheet for one page. */
export function layoutSheetView(doc: ComicDoc, page: Page, opts: { kids?: boolean; calm?: boolean; more?: boolean; cells?: boolean } = {}): LayoutSheetView {
  const kids = !!opts.kids;
  // A book for children made by a grown-up: the calm layouts lead, in the usual words, with all the others after them.
  const calm = kids || !!opts.calm;
  const cells = !!opts.cells;
  const lock = layoutLockOf(page);
  const beat = page.composition?.beat;
  const recrop = lock === 'drawn' && artModeOf(page) === 'panels';
  if (lock === 'frames' || lock === 'empty' || lock === 'drawing') return { n: page.n, lock, recrop: false, ...(beat ? { beat } : {}), options: [], more: 0 };
  const count = page.panels.length;
  const pick = directorPickOf(doc, page, calm, cells);
  const current = compositionOf(doc, page) || (recrop && page.composition) ? page.composition : undefined;
  const pool: CompositionEntry[] = [];
  for (const c of candidatesFor(doc, count, { kids: calm, cells })) if (!pool.includes(c.entry)) pool.push(c.entry);
  // The Director's pick and the page's layout now are always among the options shown (one picked from More layouts,
  // or set in chat outside the family, included), so the selection and the preview land on what the page really has.
  for (const id of [pick?.id, current?.id]) {
    const e = compositionById(id);
    if (e && !pool.includes(e)) pool.unshift(e);
  }
  const kind = doc.format.kind ?? 'comic';
  const aspect = aspectValue(doc.format.pageAspect);
  const others = kids ? [] : COMPOSITIONS.filter((c) => drawableFor(c, cells) && c.panels === count && suitsKind(c, kind) && suitsAspect(c, aspect) && !pool.includes(c));
  const order = pagesInOrder(doc);
  const at = order.findIndex((p) => p.id === page.id);
  const neighbours = [order[at - 1], order[at + 1]].filter((p): p is Page => !!p && p.panels.length > 0).map((p) => ({ n: p.n, boxes: drawnLayoutBoxes(doc, p) }));
  const meter = needMeter(doc);
  const optionOf = (entry: CompositionEntry, inBook: boolean): LayoutOption => {
    const params = pick?.id === entry.id ? pick.params : current?.id === entry.id ? current.params : undefined;
    const boxes = boxesFor(doc, entry, params);
    const fit = compositionFit(doc, page, entry, params, meter);
    const same = neighbours.find((nb) => !differs(boxes, nb.boxes));
    const name = compositionName(entry, kids);
    const why = whyLine(entry, beat, kids);
    const keep = recrop ? recropKeep(doc, page, framesFor(doc, page, entry, params)) : null;
    return {
      key: entry.id,
      entry,
      ...(params ? { params } : {}),
      boxes,
      thumb: thumbFor(doc, entry, params),
      name,
      why,
      reason: why.slice(name.length + 2),
      fit: fit ? fitWord(fit.worst) : null,
      sameAs: same ? same.n : null,
      pick: pick?.id === entry.id,
      current: current?.id === entry.id,
      inBook,
      ...(keep !== null ? { drawing: { keep, word: recropWord(keep) } } : {})
    };
  };
  const rank = (o: LayoutOption): number[] => [
    o.pick ? 0 : 1,
    o.current ? 0 : 1,
    // A re-crop: the layouts the drawing fits come first.
    o.drawing && o.drawing.word !== 'Fits the drawing' ? 1 : 0,
    o.sameAs !== null ? 1 : 0,
    o.fit === 'Too full' ? 2 : o.fit === 'Tight' ? 1 : 0,
    beat && o.entry.beats.includes(beat) ? o.entry.beats.indexOf(beat) : 9
  ];
  const byRank = (a: LayoutOption, b: LayoutOption) => {
    const ra = rank(a);
    const rb = rank(b);
    for (let i = 0; i < ra.length; i++) if (ra[i] !== rb[i]) return ra[i] - rb[i];
    return COMPOSITIONS.indexOf(a.entry) - COMPOSITIONS.indexOf(b.entry);
  };
  let options = pool.map((e) => optionOf(e, true)).sort(byRank);
  if (kids) options = options.slice(0, KIDS_CARDS);
  if (opts.more) options = [...options, ...others.map((e) => optionOf(e, false)).sort(byRank)];
  return { n: page.n, lock, recrop, ...(beat ? { beat } : {}), options, more: opts.more ? 0 : others.length };
}

/** The panels that can be the star of a layout (1-based); empty when the layout has no star. */
export const starChoicesFor = (doc: Pick<ComicDoc, 'format'>, entry: CompositionEntry): number[] => heroChoices(entry, ctxOf(doc));

// ── The page editor's Layout panel ──────────────────────────────────────────────────────────────────────────────

/** What makes a layout feel different: the panel groups by it, most different first. */
export type LayoutGroupId = 'suggested' | 'moment' | 'slanted' | 'inset' | 'edge' | 'rows';

export interface LayoutGroup {
  id: LayoutGroupId;
  name: string;
  options: LayoutOption[];
}

export const LAYOUT_GROUP_NAMES: Readonly<Record<LayoutGroupId, string>> = {
  suggested: 'Best for this page',
  moment: 'One big moment',
  slanted: 'Slanted',
  inset: 'Small pictures on a big one',
  edge: 'To the edge of the page',
  rows: 'Even rows'
};

const areaOf = (b: Pick<Box, 'w' | 'h'>): number => b.w * b.h;
/** A picture this much of the page or more is the page's moment. */
const MOMENT_SHARE = 0.4;
/** Layouts shown first: the Director's pick, the one on the page, then the best of the rest. */
const SUGGESTED = 4;

/** The one group a layout belongs to, by what you see first in it. */
export const groupOfLayout = (cells: readonly ThumbCell[]): Exclude<LayoutGroupId, 'suggested'> => {
  if (insetHostsOf(cells).some((on) => on.length > 0)) return 'inset';
  if (cells.some((c) => c.edge === 'slant' || !!c.shape)) return 'slanted';
  if (cells.some((c) => c.edge === 'bleed')) return 'edge';
  if (cells.length > 1 && cells.some((c) => areaOf(c.box) >= MOMENT_SHARE)) return 'moment';
  return 'rows';
};

/** Every layout the page can take, in groups; each appears once. `options` arrive best first (layoutSheetView). */
export function layoutGroupsOf(options: readonly LayoutOption[]): LayoutGroup[] {
  const first = options.filter((o) => o.pick || o.current);
  const rest = options.filter((o) => !first.includes(o));
  const suggested = [...first, ...rest.filter((o) => o.inBook && o.sameAs === null && o.fit !== 'Too full')].slice(0, Math.max(SUGGESTED, first.length));
  const groups: LayoutGroup[] = [{ id: 'suggested', name: LAYOUT_GROUP_NAMES.suggested, options: suggested }];
  for (const id of ['moment', 'slanted', 'inset', 'edge', 'rows'] as const) {
    groups.push({ id, name: LAYOUT_GROUP_NAMES[id], options: options.filter((o) => !suggested.includes(o) && groupOfLayout(o.thumb.cells) === id) });
  }
  return groups.filter((g) => g.options.length > 0);
}

export interface ResizeChoice {
  entry: CompositionEntry;
  params?: CompositionParams;
}

/**
 * The layout that makes one panel bigger or smaller and moves the others least: the next step up or down in size among
 * the layouts this page can take, the panel as their star where they have one. Null when none does.
 */
export function resizeChoice(doc: ComicDoc, page: Page, index: number, dir: 'bigger' | 'smaller', opts: { kids?: boolean; calm?: boolean; cells?: boolean } = {}): ResizeChoice | null {
  const now = drawnLayoutBoxes(doc, page);
  const mine = now[index];
  if (!mine || page.panels.length < 2) return null;
  const from = areaOf(mine);
  const { options } = layoutSheetView(doc, page, { ...opts, more: true });
  let best: { choice: ResizeChoice; cost: number } | null = null;
  for (const o of options) {
    if (o.current && !o.entry.params.hero) continue;
    const heroes = o.entry.params.hero && starChoicesFor(doc, o.entry).includes(index + 1) ? [index + 1] : [];
    for (const hero of [undefined, ...heroes]) {
      const params: CompositionParams | undefined = hero ? { hero } : undefined;
      const boxes = boxesFor(doc, o.entry, params);
      const box = boxes[index];
      if (!box) continue;
      const change = areaOf(box) / from;
      if (dir === 'bigger' ? change < 1.15 : change > 0.87) continue;
      // The nearest step wins; a layout the words do not fit, or that shuffles the rest of the page, costs more.
      const others = boxes.reduce((sum, b, i) => sum + (i === index || !now[i] ? 0 : Math.abs(b.x - now[i].x) + Math.abs(b.y - now[i].y)), 0) / boxes.length;
      const cost = Math.abs(Math.log(change)) + others * 0.8 + (o.fit === 'Too full' ? 2 : o.fit === 'Tight' ? 0.4 : 0) + (o.inBook ? 0 : 0.15);
      if (!best || cost < best.cost) best = { choice: { entry: o.entry, ...(params ? { params } : {}) }, cost };
    }
  }
  return best?.choice ?? null;
}

/** The words a screen reader hears for a card: "Big reveal. Your Director's pick. Fits. Same as page 3." */
export const spokenLabelOf = (o: LayoutOption, kids = false): string =>
  [o.name, o.pick ? (kids ? 'The Director picked this one' : "The Director's pick") : '', o.current ? 'On the page now' : '', o.drawing ? o.drawing.word : '', !kids && o.fit ? o.fit : kids && o.fit === 'Too full' ? 'Too many words for it' : '', o.sameAs !== null ? `Same as page ${o.sameAs}` : '']
    .filter(Boolean)
    .join('. ');

export { layoutCaptionOf } from '../../../shared/comic/composition/change';

/** The book row: "Pages: Cinematic, varied". */
export const bookLayoutWords = (doc: Pick<ComicDoc, 'format'>): string | null => {
  const w = familyWords(doc.format);
  return w ? `Pages: ${w}` : null;
};

// ── Family sheet ────────────────────────────────────────────────────────────────────────────────────────────────

export interface FamilyRow {
  id: LayoutFamilyId;
  name: string;
  blurb: string;
  current: boolean;
  /** A page in this family for the card's picture (its home three-panel page where it has one). */
  sample?: ThumbView & { entry: CompositionEntry };
}

/** The families the person may pick (kids: Picture book, Quiet and Classic, and a strip's or webtoon's own family). */
export function familyRows(doc: ComicDoc, kids = false, cells = false): FamilyRow[] {
  const ids = kids ? kidsFamiliesFor(doc.format.kind) : LAYOUT_FAMILY_IDS;
  const kind = doc.format.kind ?? 'comic';
  const aspect = aspectValue(doc.format.pageAspect);
  const rows = ids.map((id): FamilyRow => {
    const fits = COMPOSITIONS.filter((c) => !c.hold && drawableFor(c, cells) && inFamily(c, id) && suitsKind(c, kind) && suitsAspect(c, aspect));
    // Where pages are drawn into cells, a family shows one of its own shaped pages, not the row page it shares.
    const home = fits.filter((c) => c.families[0] === id).sort((a, b) => Number(isCellsEntry(b)) - Number(isCellsEntry(a)));
    const entry = home.find((c) => c.panels === 3) ?? home[0] ?? fits.find((c) => c.panels === 3) ?? fits[0];
    const fam = LAYOUT_FAMILIES[id];
    return { id, name: fam.name, blurb: fam.blurb, current: doc.format.layoutFamily === id, ...(entry ? { sample: { entry, ...thumbFor(doc, entry) } } : {}) };
  });
  // A family with no page for this kind of book (Webtoon on a page comic) would lay out nothing of its own.
  return rows.filter((r) => r.sample || r.current);
}

export const VARIETIES: readonly LayoutVariety[] = ['steady', 'varied', 'bold'];
export const varietyWords = (v: LayoutVariety) => VARIETY_WORDS[v];

export interface FamilyPreview {
  ops: DocOp[];
  /** Pages laid out again. */
  changes: number;
  /** "Lays out 4 pages again. 2 drawn pages and 1 you chose stay as they are." */
  words: string;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What picking a family and variety would do (the same ops the Director's arrange_book commits). */
export function familyPreview(doc: ComicDoc, family: LayoutFamilyId, variety: LayoutVariety, kids = false, cells = false): FamilyPreview {
  const { ops, choices } = familyChangeOps(doc, family, variety, kids, cells);
  // A book that never had a family is being laid out for the first time, not again.
  const head = !choices.length ? 'No page changes.' : doc.format.layoutFamily ? `Lays out ${plural(choices.length, 'page')} again.` : `Lays out ${plural(choices.length, 'page')}.`;
  return { ops, changes: choices.length, words: head + keptWords(doc) };
}

/** " 2 drawn pages and 1 you chose stay as they are." (empty when nothing is kept). */
export function keptWords(doc: ComicDoc): string {
  const kept = keptPages(doc);
  const keep: string[] = [];
  if (kept.drawn) keep.push(plural(kept.drawn, 'drawn page'));
  if (kept.chosen) keep.push(`${kept.chosen} you chose`);
  if (kept.frames) keep.push(plural(kept.frames, 'page', 'pages') + ' you laid out by hand');
  if (kept.drawing) keep.push(plural(kept.drawing, 'page') + ' drawing now');
  const one = kept.drawn + kept.chosen + kept.frames + kept.drawing === 1;
  return keep.length ? ` ${keep.join(' and ')} ${one ? 'stays as it is' : 'stay as they are'}.` : '';
}

// ── The layout card in chat ─────────────────────────────────────────────────────────────────────────────────────

export interface LayoutChangeRow {
  pageId: string;
  n: number;
  before: { name: string } & ThumbView;
  after: { name: string } & ThumbView;
}

const snapName = (snap: LayoutSnapshot, kids: boolean): string => {
  const entry = compositionById(snap.composition?.id);
  return entry ? compositionName(entry, kids) : 'As planned';
};

/** Each page the change moved, before and after, as words and frames. */
export const layoutChangeRows = (doc: Pick<ComicDoc, 'format'>, card: LayoutChangeCard, kids = false): LayoutChangeRow[] =>
  card.changes.map((c) => ({
    pageId: c.pageId,
    n: c.n,
    before: { name: snapName(c.before, kids), ...snapshotThumb(doc, c.before) },
    after: { name: snapName(c.after, kids), ...snapshotThumb(doc, c.after) }
  }));

/** "Pages: Classic → Cinematic, varied" for a family change. */
export const familyChangeWords = (card: LayoutChangeCard): string | null => {
  if (!card.family) return null;
  const before = card.family.before ? LAYOUT_FAMILIES[card.family.before].name : 'As planned';
  const after = familyWords({ layoutFamily: card.family.after, layoutVariety: card.family.variety }) ?? LAYOUT_FAMILIES[card.family.after].name;
  return `Pages: ${before} → ${after}`;
};
