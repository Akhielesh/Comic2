// The Director's per-page layout in a page plan (LAY-1; docs/features/page-compositions.md). In composition mode (the
// book has a layout family, shared/comic/composition/family.ts isComposed) the writer names each page's beat and may
// hint one composition from a short MENU; this module turns those hints into each page's layout through the one
// chooser (shared/comic/composition/choose.ts), so a plan's pages never repeat and rare pages stay rare. Free: no model
// call, no image. Books without a family never come here: their prompt, schema and layouts are as before.

import type { ComicDoc, LayoutBeat, Page } from '../../../shared/comic/doc.js';
import { CUSTOM_COMPOSITION, LAYOUT_BEATS } from '../../../shared/comic/doc.js';
import { cellsComposition } from '../../../shared/comic/composition/cells.js';
import { COMPOSE_LIMITS } from '../../../shared/comic/limits.js';
import { panelCountRule } from '../../../shared/comic/panelRules.js';
import type { NeedMeter } from '../../../shared/comic/density.js';
import {
  candidatesFor,
  chooseCompositions,
  compositionById,
  compositionOf,
  drawableFor,
  isStickyPage,
  LAYOUT_FAMILIES,
  solvedFor,
  withChoices,
  type CompositionEntry
} from '../../../shared/comic/composition/index.js';

/**
 * The plan's one thinking line (the writer's own, for as long as the writer runs): a book the Director lays out says
 * the layouts come in the same step. Choosing them is free (no model call, no picture) and takes no time of its own,
 * so it never gets a line that would open and close in the same moment.
 */
export const planActivityLabel = (rewriting: boolean, composed: boolean): string =>
  rewriting ? (composed ? 'Rewriting pages and their layouts' : 'Rewriting pages') : composed ? 'Writing the page plan and its layouts' : 'Writing the page plan';

/** `star`: the panel the page is about (1-based). */
export type LayoutHint = { beat?: LayoutBeat; id?: string; star?: number };

const clean = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** The writer's beat, composition hint and star panel for one raw page: a known beat; a drawable catalog id with its
 *  panel count; a panel of this page (0, or anything else: none leads). */
export const layoutHintOf = (raw: Record<string, unknown>, panels: number, cells = false): LayoutHint => {
  const beat = clean(raw.beat).toLowerCase();
  const id = clean(raw.composition).toLowerCase();
  const entry = id ? compositionById(id) : undefined;
  return {
    ...((LAYOUT_BEATS as readonly string[]).includes(beat) ? { beat: beat as LayoutBeat } : {}),
    ...(entry && drawableFor(entry, cells) && entry.panels === panels ? { id: entry.id } : {}),
    ...(Number.isInteger(raw.star) && (raw.star as number) >= 1 && (raw.star as number) <= panels ? { star: raw.star as number } : {})
  };
};

/**
 * The writer's MENU: at most COMPOSE_LIMITS.menuIds drawable compositions this book can use, for the panel counts its
 * format allows. Home-family shapes first, then one per beat so the menu covers the story's moments. Deterministic.
 */
export const layoutMenu = (doc: ComicDoc, kids = false, cells = false): CompositionEntry[] => {
  const rule = panelCountRule(doc.format);
  const lo = rule.exact ?? rule.min;
  const hi = rule.exact ?? rule.max;
  const seen = new Set<string>();
  const all: CompositionEntry[] = [];
  for (let n = lo; n <= hi; n++) {
    for (const c of candidatesFor(doc, n, { kids, cells })) {
      if (seen.has(c.entry.id)) continue;
      seen.add(c.entry.id);
      all.push(c.entry);
    }
  }
  const family = doc.format.layoutFamily;
  const ordered = [...all].sort((a, b) => Number(b.families[0] === family) - Number(a.families[0] === family));
  const menu: CompositionEntry[] = [];
  const beats = new Set<LayoutBeat>();
  for (const e of ordered) {
    if (menu.length >= COMPOSE_LIMITS.menuIds) break;
    if (beats.has(e.beats[0])) continue;
    beats.add(e.beats[0]);
    menu.push(e);
  }
  for (const e of ordered) {
    if (menu.length >= COMPOSE_LIMITS.menuIds) break;
    if (!menu.includes(e)) menu.push(e);
  }
  return menu;
};

/** The beat sets how many panels a page has, in books where the count is the writer's to choose. */
const pacingRule = (doc: ComicDoc): string[] =>
  panelCountRule(doc.format).exact === undefined && (doc.format.kind === 'comic' || doc.format.kind === 'manga')
    ? ['- Vary the panel count with the beat: a reveal 1 or 2, a quiet page 2, a conversation 3 or 4, action 4 or 5 with almost no words. Never the same count three pages running.']
    : [];

/** The composition-mode lines of the writer's PAGES section (they replace the row-vocabulary rule). */
export const compositionRules = (doc: ComicDoc, kids = false, cells = false): string[] => {
  const fam = LAYOUT_FAMILIES[doc.format.layoutFamily ?? 'classic'];
  const menu = layoutMenu(doc, kids, cells);
  // A webtoon's pictures are all full width and a strip has one row, so only pages choose one picture to be big.
  const onePage = doc.format.kind !== 'webtoon' && doc.format.kind !== 'strip';
  return [
    `- beat: the page's moment, one of ${LAYOUT_BEATS.join(', ')}. The Director lays out every page for its beat; ${fam.name} pages: ${fam.pacing}.`,
    `- composition: "" (usual: the Director chooses), or one MENU id when the page plainly needs that shape and has its panel count. MENU: ${menu
      .map((e) => `${e.id} (${e.panels}, ${e.name})`)
      .join('; ')}.`,
    '- star: the number of the one panel this page is about (the reveal, the hit, the face that matters); 0 when no panel leads. It gets the page\'s biggest picture.',
    `- Panel sizes say how much room the moment needs: small = a glance, medium = a beat, wide = a view or a group, tall = a long vertical moment, large = the moment that matters, splash = the whole page.${onePage ? ' At most one panel per page is large, tall or splash.' : ''}`,
    ...pacingRule(doc)
  ];
};

/**
 * Drop a composition the page's layout no longer agrees with (a fit pass or a split re-laid it out): never a stale name.
 * A cells plan's planned frames go with it (LAY-2, as withChoices drops them), so the editor never shows the old cells
 * as the plan of a page that now draws to its new row sentence. A page set to show its frames keeps them.
 */
export const withoutStaleComposition = (doc: Pick<ComicDoc, 'format'>, page: Page): Page => {
  if (!page.composition || compositionOf(doc, page)) return page;
  // LAY-3: a page laid out by hand keeps its layout while every panel still has its frame.
  if (page.composition.id === CUSTOM_COMPOSITION && cellsComposition(page)) return page;
  const { composition: stale, ...rest } = page;
  const entry = compositionById(stale.id);
  if (!entry || entry.rowSafe || page.artMode === 'panels' || !page.panels.some((p) => !!p.frame)) return rest;
  return {
    ...rest,
    panels: page.panels.map((p) => {
      if (!p.frame) return p;
      const { frame: _planned, ...panel } = p;
      return panel as typeof p;
    })
  };
};

/**
 * Lay out a plan's pages (all of `pages`, or only `only`): the chooser runs over the whole book (a revision: with the
 * book's other pages around it), so a page never repeats its neighbours. A revised page keeps the layout the person
 * chose for it when its panel count still matches. Pages the person chose and drawn pages are never touched. Pure.
 */
export const composePlanPages = (
  doc: ComicDoc,
  pages: Page[],
  opts: { targets?: Page[] | null; hints?: ReadonlyMap<string, LayoutHint>; kids?: boolean; meter?: NeedMeter; only?: readonly string[]; cells?: boolean } = {}
): Page[] => {
  const byTarget = new Map((opts.targets ?? []).map((t) => [t.id, t]));
  const kept = pages.map((page) => {
    const chosen = byTarget.get(page.id)?.composition;
    if (chosen?.by !== 'person' || page.composition) return page;
    const solved = solvedFor(doc, page, chosen);
    if (!solved || solved.sizes.length !== page.panels.length) return page;
    return { ...page, composition: chosen, layout: solved.layout, panels: page.panels.map((p, i) => (p.size === solved.sizes[i] ? p : { ...p, size: solved.sizes[i] })) };
  });
  // A revision sits between the book's other pages; a whole new plan replaces them.
  const returned = new Set(kept.map((p) => p.id));
  const book = opts.targets ? [...doc.pages.filter((p) => !returned.has(p.id)), ...kept] : kept;
  const ids = (opts.only ?? kept.map((p) => p.id)).filter((id) => {
    const page = kept.find((p) => p.id === id);
    return !!page && !isStickyPage(page);
  });
  if (!ids.length) return kept;
  const hints: Record<string, LayoutHint> = {};
  for (const [id, h] of opts.hints ?? []) hints[id] = h;
  const choices = chooseCompositions({ ...doc, pages: book }, { kids: opts.kids, pageIds: ids, hints, cells: opts.cells, ...(opts.meter ? { meter: opts.meter } : {}) });
  return withChoices(kept, choices);
};
