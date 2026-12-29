// One layout change, the same everywhere (LAY-1; docs/features/page-compositions.md): the Layout sheet, the family
// sheet and the Director's layout tools build their ops, their card and their Undo here, so a page laid out by a tap
// and one laid out in chat are the same change with the same exact inverse. Pure.

import type { ComicDoc, ComicKind, LayoutBeat, LayoutChangeCard, LayoutFamilyId, LayoutSnapshot, LayoutVariety, Page, PageComposition, PageDesign } from '../doc.js';
import { artModeOf, LAYOUT_BEATS, letterStyleOf } from '../doc.js';
import type { DocOp } from '../ops.js';
import { compositionById, drawableFor, type CompositionEntry } from './catalog.js';
import { chooseCompositions, compositionOf, isDrawingNow, isHandLaidOut, suitsBook, type CompositionChoice } from './choose.js';
import { kidsFamiliesFor } from './family.js';
import { solvedFor, type CompositionOp } from './ops.js';
import { whyLine } from './why.js';

/** Why a page's layout can't change here (null: it can). A page drawing now waits for its drawing; drawn pages change
 *  only through a redraw; hand-cut frames in the editor. */
export type LayoutLock = 'drawing' | 'drawn' | 'frames' | 'empty' | null;

export const layoutLockOf = (page: Page): LayoutLock =>
  isDrawingNow(page) ? 'drawing' : page.render?.asset?.path ? 'drawn' : artModeOf(page) === 'panels' ? 'frames' : page.panels.length ? null : 'empty';

/** The words for a lock, page by number. */
export const layoutLockWords = (lock: Exclude<LayoutLock, null>, n: number): string =>
  lock === 'drawing'
    ? `Page ${n} is drawing now, so its layout waits. Ask again when the drawing is done.`
    : lock === 'drawn'
      ? `Page ${n} is drawn, so its layout stays. Open Layout on its tile to see another and redraw the page to it.`
      : lock === 'frames'
        ? `Page ${n}'s frames were placed by hand in the editor, so its layout stays as you set it.`
        : `Page ${n} has no panels yet.`;

/** A page's layout as it is now (the card's before/after and the exact Undo): with its frame boxes when any panel has
 *  one (LAY-2: a cells layout's planned frames), so a page without frames snapshots exactly as before. */
export const snapshotOf = (page: Page): LayoutSnapshot => ({
  layout: page.layout,
  sizes: page.panels.map((p) => p.size),
  ...(page.composition ? { composition: { ...page.composition, ...(page.composition.params ? { params: { ...page.composition.params } } : {}) } } : {}),
  ...(page.panels.some((p) => !!p.frame?.box) ? { frames: page.panels.map((p) => (p.frame?.box ? { ...p.frame.box } : null)) } : {}),
  ...(page.panels.some((p) => p.frame?.z !== undefined) ? { z: page.panels.map((p) => p.frame?.z ?? null) } : {})
});

/** A beat named in words ("action", "a quiet moment") or as the enum. */
export const beatOf = (raw: unknown): LayoutBeat | undefined => {
  const t = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!t) return undefined;
  if ((LAYOUT_BEATS as readonly string[]).includes(t)) return t as LayoutBeat;
  return LAYOUT_BEATS.find((b) => new RegExp(`\\b${b}`).test(t));
};

/** A page's own composition marked the person's (the sheet and the person's asks in chat). */
const byPerson = (c: PageComposition): PageComposition => ({ ...c, by: 'person' });

/** The one op that lays a page out in `composition` (null when the catalog can't draw it on this page). */
export const compositionOpFor = (doc: ComicDoc, page: Page, composition: PageComposition): DocOp | null =>
  solvedFor(doc, page, composition) ? { op: 'page_composition', pageId: page.id, composition } : null;

/** The page laid out in catalog entry `entry`, the person's pick (null: not drawable here, another panel count, or not
 *  for this book's kind and page shape). */
export function pickComposition(doc: ComicDoc, page: Page, entry: CompositionEntry, params?: PageComposition['params'], cells = false): DocOp | null {
  if (!drawableFor(entry, cells) || entry.panels !== page.panels.length || !suitsBook(doc, entry)) return null;
  const beat = page.composition?.beat;
  return compositionOpFor(doc, page, { id: entry.id, v: 1, by: 'person', ...(beat ? { beat } : {}), ...(params ? { params } : {}), ...(cells ? {} : { plain: true as const }) });
}

/**
 * Another layout for these pages (Shuffle, "make page 3 feel like action"): the chooser again, away from what each page
 * has now (`shuffle`), or for a beat. The result is the person's pick. Locked pages are skipped (the caller says why).
 */
export function rechoosePages(doc: ComicDoc, pageIds: readonly string[], opts: { kids?: boolean; beat?: LayoutBeat; shuffle?: boolean; cells?: boolean } = {}): CompositionChoice[] {
  const ids = new Set(pageIds.filter((id) => {
    const p = doc.pages.find((x) => x.id === id);
    return !!p && !layoutLockOf(p);
  }));
  if (!ids.size) return [];
  const avoid: Record<string, string[]> = {};
  const hints: Record<string, { beat?: LayoutBeat }> = {};
  for (const id of ids) {
    const page = doc.pages.find((p) => p.id === id)!;
    if (opts.shuffle && page.composition?.id) avoid[id] = [page.composition.id];
    if (opts.beat) hints[id] = { beat: opts.beat };
  }
  const family = doc.format.layoutFamily ?? 'classic';
  // The pages asked about are open again: the person's earlier pick or hand layout there may change.
  return chooseCompositions(doc, { pageIds: [...ids], reopen: [...ids], avoid, hints, kids: opts.kids, family, cells: opts.cells }).map((c) => ({ ...c, composition: byPerson(c.composition) }));
}

/**
 * The whole book paced again in the family it has: the chooser over every page the Director laid out (undrawn, not
 * drawing, not the person's pick or hand layout), as one op per page that changes. `skip`: pages that wait for an
 * approval, whose price names the drawing they have now.
 */
export function repaceOps(doc: ComicDoc, opts: { kids?: boolean; cells?: boolean; skip?: ReadonlySet<string> } = {}): { ops: DocOp[]; choices: CompositionChoice[] } {
  if (doc.handmade || !doc.format.layoutFamily) return { ops: [], choices: [] };
  const pageIds = doc.pages.filter((p) => !opts.skip?.has(p.id)).map((p) => p.id);
  const choices = chooseCompositions(doc, { pageIds, kids: opts.kids, cells: opts.cells });
  return { ops: choices.map((c): DocOp => ({ op: 'page_composition', pageId: c.pageId, composition: c.composition })), choices };
}

/** A family the audience may use (kids: Picture book, Quiet, Classic, and a strip's or webtoon's own family). */
export const familyAllowed = (family: LayoutFamilyId, kids: boolean, kind?: ComicKind): boolean => !kids || kidsFamiliesFor(kind).includes(family);

/**
 * The book's family and variety changed, and every page the Director laid out (undrawn, not drawing, not the person's
 * pick, not laid out or cut by hand) laid out again in it: one format op and one page_composition op per page that
 * changes.
 */
export function familyChangeOps(doc: ComicDoc, family: LayoutFamilyId, variety: LayoutVariety, kids = false, cells = false): { ops: DocOp[]; choices: CompositionChoice[] } {
  const next: ComicDoc = { ...doc, format: { ...doc.format, layoutFamily: family, layoutVariety: variety } };
  const choices = doc.handmade ? [] : chooseCompositions(next, { kids, family, variety, cells });
  const formatOp: DocOp = { op: 'format', patch: { layoutFamily: family, layoutVariety: variety } };
  return { ops: [formatOp, ...choices.map((c): DocOp => ({ op: 'page_composition', pageId: c.pageId, composition: c.composition }))], choices };
}

/** The pages a family change leaves as they are, counted for the reply ("2 drawn pages and 1 you chose keep theirs"):
 *  `chosen` counts the person's picks and the pages they laid out by hand. */
export function keptPages(doc: ComicDoc): { drawn: number; chosen: number; frames: number; drawing: number } {
  let drawn = 0;
  let chosen = 0;
  let frames = 0;
  let drawing = 0;
  for (const p of doc.pages) {
    const lock = layoutLockOf(p);
    if (lock === 'drawing') drawing += 1;
    else if (lock === 'drawn') drawn += 1;
    else if (lock === 'frames') frames += 1;
    else if (lock === null && (p.composition?.by === 'person' || isHandLaidOut(p))) chosen += 1;
  }
  return { drawn, chosen, frames, drawing };
}

/** The card for a change: each page whose layout moved, before and after; `family` for a family change. */
export function layoutChangeCardFor(
  id: string,
  before: ComicDoc,
  after: ComicDoc,
  pageIds: readonly string[],
  family?: LayoutChangeCard['family'],
  design?: LayoutChangeCard['design']
): LayoutChangeCard | null {
  const changes: LayoutChangeCard['changes'] = [];
  for (const pageId of pageIds) {
    const a = before.pages.find((p) => p.id === pageId);
    const b = after.pages.find((p) => p.id === pageId);
    if (!a || !b) continue;
    const was = snapshotOf(a);
    const now = snapshotOf(b);
    if (JSON.stringify(was) === JSON.stringify(now)) continue;
    changes.push({ pageId, n: b.n, before: was, after: now });
  }
  if (!changes.length && !family && !design) return null;
  return { type: 'layout_change', id, changes, ...(family ? { family } : {}), ...(design ? { design } : {}) };
}

const sameSnapshot = (page: Page, snap: LayoutSnapshot): boolean => JSON.stringify(snapshotOf(page)) === JSON.stringify(snap);

/** The stored page design, compared by value (the card holds a copy). */
const sameDesign = (a: PageDesign | null | undefined, b: PageDesign | null | undefined): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The card's Undo is still exact: every page is as the change left it (and the family and the page design too). */
export const layoutChangeIsCurrent = (doc: ComicDoc, card: LayoutChangeCard): boolean =>
  card.changes.every((c) => {
    const page = doc.pages.find((p) => p.id === c.pageId);
    return !!page && sameSnapshot(page, c.after);
  }) &&
  (!card.family || (doc.format.layoutFamily === card.family.after && (card.family.variety === undefined || doc.format.layoutVariety === card.family.variety))) &&
  (!card.design || (sameDesign(doc.pageDesign, card.design.after) && (!card.design.letterAfter || letterStyleOf(doc).presetId === card.design.letterAfter)));

/**
 * The ops that put a change back exactly (the card's Undo). A family the book never had is cleared (null). LAY-2: when
 * either side held frames (a cells layout's planned frames), the earlier frames come back too, null per panel that had
 * none, so a layout never keeps another layout's frames.
 */
export function undoLayoutChange(card: LayoutChangeCard): DocOp[] {
  const ops: DocOp[] = card.changes.map((c) => {
    const restore: NonNullable<CompositionOp['restore']> = { layout: c.before.layout, sizes: [...c.before.sizes] };
    if (c.before.frames || c.after.frames) restore.frames = c.before.frames ? c.before.frames.map((b) => (b ? { ...b } : null)) : c.before.sizes.map(() => null);
    if (restore.frames && (c.before.z || c.after.z)) restore.z = c.before.z ? [...c.before.z] : c.before.sizes.map(() => null);
    return { op: 'page_composition', pageId: c.pageId, composition: c.before.composition ?? null, restore };
  });
  if (card.family) {
    const patch = { layoutFamily: card.family.before ?? null, layoutVariety: card.family.beforeVariety ?? null } as unknown as Partial<ComicDoc['format']>;
    ops.unshift({ op: 'format', patch });
  }
  // LAY-5: the design the comic had (a cleared one comes back as a restore, which works with designs off), then the
  // lettering look the pick replaced.
  if (card.design) {
    ops.unshift({ op: 'page_design', design: card.design.before ? { ...card.design.before } : null, ...(card.design.before ? { restore: true as const } : {}) });
    if (card.design.letterBefore && card.design.letterBefore !== card.design.letterAfter) {
      ops.push({ op: 'letter_style', patch: { presetId: card.design.letterBefore, keepOverrides: true, auto: null } });
    }
  }
  return ops;
}

/** The catalog entry a name or id means ("big-reveal", "Big reveal"), for this page's panel count when given. */
export const entryByWords = (words: unknown, entries: readonly CompositionEntry[]): CompositionEntry | undefined => {
  if (typeof words !== 'string') return undefined;
  const key = words.trim().toLowerCase().replace(/[\s_]+/g, '-');
  if (!key) return undefined;
  return compositionById(key) ?? entries.find((e) => e.name.toLowerCase().replace(/\s+/g, '-') === key || (e.kidName ?? '').toLowerCase().replace(/\s+/g, '-') === key);
};

/** A page's layout in words for its tile, wireframe or plan row: "Big reveal: one big picture, two small reactions, for
 *  the reveal" (null: no catalog layout on the page now, e.g. re-laid out by hand). Kids read the plain name and why. */
export const layoutCaptionOf = (doc: Pick<ComicDoc, 'format'>, page: Page, kids = false): string | null => {
  const entry = compositionOf(doc, page);
  return entry ? whyLine(entry, page.composition?.beat, kids) : null;
};
