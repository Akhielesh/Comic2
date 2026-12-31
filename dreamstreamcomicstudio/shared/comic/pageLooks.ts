// "Page 1 in 4 looks" before it is drawn (docs/features/comic-studio-v4.md § Choosing a look): which page the looks are
// shown on, and which looks they are. Named here, by one rule, so the chip, the panels, the approval and the server all
// speak about the same four pictures at the same price. Pure.

import type { ComicDoc, Page } from './doc.js';
import { getStylePreset, pageLookPresets } from './stylePresets.js';
import { samplesLed } from './style/sampleSet.js';

/** One page in several looks: the set drawn when no number is named. */
export const PAGE_LOOKS = 4;

export interface PageLooks {
  type: 'render_style_options';
  pageId: string;
  presetIds: string[];
}

const busy = (render: { status: string }): boolean => render.status === 'queued' || render.status === 'rendering';

/**
 * The page the looks can be shown on: page 1, once it is written, while no page is drawn. Never in a handmade book, or
 * while the person's own drawings lead the look: those already say what the pages look like.
 */
export const lookPageOf = (doc: ComicDoc): Page | undefined => {
  if (doc.handmade || samplesLed(doc, true) || doc.planStatus === 'none') return undefined;
  const page = doc.pages.find((p) => p.n === 1);
  return page?.panels.length && !doc.pages.some((p) => busy(p.render) || p.render.asset?.path) ? page : undefined;
};

/** That page in four looks: the comic's own look first, then the ones the app has a drawing of, best fit first (pageLookPresets). */
export const pageLooksOf = (doc: ComicDoc): PageLooks | null => {
  const page = lookPageOf(doc);
  return page ? { type: 'render_style_options', pageId: page.id, presetIds: pageLookPresets(doc, PAGE_LOOKS) } : null;
};

/** The same page in looks it has not been shown in yet; null when none is left (fewer than two is no choice). */
export const otherPageLooksOf = (doc: ComicDoc, pageId: string): PageLooks | null => {
  if (lookPageOf(doc)?.id !== pageId) return null;
  const seen = new Set(doc.style.options.filter((o) => o.pageId === pageId).map((o) => o.name));
  const presetIds = pageLookPresets(doc, Number.MAX_SAFE_INTEGER)
    .filter((id) => !seen.has(getStylePreset(id)?.name ?? ''))
    .slice(0, PAGE_LOOKS);
  return presetIds.length > 1 ? { type: 'render_style_options', pageId, presetIds } : null;
};

/** What a look panel offers next: page 1 in four looks, or, once it was shown in some, in the ones it was not. */
export const nextPageLooksOf = (doc: ComicDoc): PageLooks | null => {
  const page = lookPageOf(doc);
  if (!page) return null;
  return doc.style.options.some((o) => o.pageId === page.id) ? otherPageLooksOf(doc, page.id) : pageLooksOf(doc);
};

/** Another look for one of an offered set, in the same place; a look that is in the set already changes nothing. */
export const swapLook = (doc: Pick<ComicDoc, 'brief' | 'format' | 'style'>, presetIds: readonly string[], out: string, into: string): string[] =>
  getStylePreset(into) && !presetIds.includes(into) ? presetIds.map((id) => (id === out ? into : id)) : [...presetIds];
