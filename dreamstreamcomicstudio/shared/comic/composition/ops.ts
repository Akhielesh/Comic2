// The composition op (LAY-1): one `page_composition` sets a page's composition, its layout sentence and its panel sizes
// together, with an exact inverse. Without `restore` the sentence and sizes are solved from the catalog (the op carries
// no free text); with `restore` (only an inverse writes it) the page's earlier sentence and sizes come back exactly.
// Pure; the server's sanitizer is server/src/comic/sanitize/panels.ts.

import { normalizePageComposition, type ComicDoc, type Page, type PageComposition, type PanelSize } from '../doc.js';
import type { DocOp } from '../ops.js';
import { aspectValue } from './family.js';
import { compositionById, drawableFor, suitsAspect, suitsKind } from './catalog.js';
import { compositionLayout } from './solve.js';

export type CompositionOp = {
  op: 'page_composition';
  pageId: string;
  /** The page's composition (null clears it). */
  composition: PageComposition | null;
  /** The exact sentence and sizes to put back (an inverse); absent: solved from the catalog. */
  restore?: { layout: string; sizes: PanelSize[] };
};

export const COMPOSITION_CLIENT_OPS = ['page_composition'] as const;

const PANEL_SIZES: ReadonlySet<string> = new Set(['small', 'medium', 'large', 'wide', 'tall', 'splash']);

/** The sentence and sizes a composition writes on this page, or null when it cannot (unknown, not drawable, wrong count,
 *  or not for this book's kind and page shape: a webtoon stacks, a strip is one row). */
export const solvedFor = (doc: Pick<ComicDoc, 'format'>, page: Pick<Page, 'panels'>, composition: PageComposition): { layout: string; sizes: PanelSize[] } | null => {
  const entry = compositionById(composition.id);
  if (!entry || !drawableFor(entry) || entry.panels !== page.panels.length) return null;
  if (!suitsKind(entry, doc.format?.kind ?? 'comic') || !suitsAspect(entry, aspectValue(doc.format?.pageAspect))) return null;
  return compositionLayout(entry, { rtl: doc.format?.readingDirection === 'rtl', kind: doc.format?.kind, params: composition.params });
};

const withPage = (doc: ComicDoc, pageId: string, fn: (p: Page) => Page): ComicDoc => {
  let hit = false;
  const pages = doc.pages.map((p) => {
    if (p.id !== pageId) return p;
    hit = true;
    return fn(p);
  });
  return hit ? { ...doc, pages } : doc;
};

export const applyCompositionOp = (doc: ComicDoc, op: CompositionOp): ComicDoc => {
  const page = doc.pages.find((p) => p.id === op.pageId);
  if (!page) return doc;
  const composition = op.composition ? normalizePageComposition(op.composition, page.panels.length) : undefined;
  if (op.composition && !composition) return doc;
  let layout = page.layout;
  let sizes: PanelSize[] | undefined;
  if (op.restore) {
    if (typeof op.restore.layout !== 'string') return doc;
    layout = op.restore.layout;
    const s = Array.isArray(op.restore.sizes) ? op.restore.sizes : [];
    if (s.length === page.panels.length && s.every((v) => PANEL_SIZES.has(v))) sizes = s;
  } else if (composition) {
    const solved = solvedFor(doc, page, composition);
    if (!solved) return doc;
    layout = solved.layout;
    sizes = solved.sizes;
  }
  return withPage(doc, page.id, (p) => {
    const next: Page = { ...p, layout };
    if (sizes) next.panels = p.panels.map((panel, i) => (panel.size === sizes![i] ? panel : { ...panel, size: sizes![i] }));
    if (composition) next.composition = composition;
    else delete next.composition;
    return next;
  });
};

/** The exact inverse: the page's composition, sentence and sizes as they are now. */
export const invertCompositionOp = (doc: ComicDoc, op: CompositionOp): DocOp[] | null => {
  const page = doc.pages.find((p) => p.id === op.pageId);
  if (!page) return [];
  return [{ op: 'page_composition', pageId: page.id, composition: page.composition ? { ...page.composition } : null, restore: { layout: page.layout, sizes: page.panels.map((p) => p.size) } }];
};
