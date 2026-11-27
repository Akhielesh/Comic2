// The Draw step's view model (pure, tested): the approval card's words and its two priced buttons, the Style check
// beside the cover, a drifted page's redraw, and "Their page" for the reader. Every price comes from the one render
// quote (shared/comic/handmade/draw.ts quoteHandmadeDraw → plan.ts quoteRenderPages, the server's own) at the person's
// PriceBook, and is worded through their CostFormat: a governed person reads a share of their usage, never a dollar.

import type { ComicDoc, Page } from '../../../shared/comic/doc';
import type { StudioAction } from '../../../shared/comic/ops';
import type { PriceBook } from '../../../shared/comic/modelLock';
import { quoteRenderPages } from '../../../shared/comic/plan';
import { shownAssetOf } from '../../../shared/comic/handmade/book';
import { buildSource, type SourceBook } from '../../../shared/comic/handmade/source';
import {
  drawWhatWords,
  drawablePages,
  handmadeCheckWords,
  handmadeDrawGate,
  isDrawnPage,
  lookChipsOn,
  quoteHandmadeDraw,
  theirPagesOf,
  type LookChipId
} from '../../../shared/comic/handmade/draw';
import type { CostFormat } from '../conversation/cost';

export interface DrawQuoteOpts {
  byok: boolean;
  cost: CostFormat;
  prices?: PriceBook;
}

/** A price on a button: "≈0.5%" for a governed person (the heading says "of your usage"), "≈$0.07" otherwise. */
export const buttonPrice = (cost: CostFormat, usd: number): string => (cost.governed ? cost.badge(usd).replace(/\s+of your usage$/, '') : cost.badge(usd));

export interface PricedButton {
  label: string;
  spoken: string;
  usd: number;
}

const priced = (cost: CostFormat, words: string, usd: number): PricedButton => ({ label: `${words} · ${buttonPrice(cost, usd)}`, spoken: `${words}, ${cost.spoken(usd)}`, usd });

// ── The approval card (page 1 first, or every page) ─────────────────────────

export interface DrawCardView {
  /** "Draw your comic: 15 pages and 2 character cards · ≈8% of your usage". */
  title: string;
  reason: string;
  /** The gate's own Approve: page 1 first (its quote is the gate's). */
  first: PricedButton;
  /** Every page at once, on the same card: a priced click that is its own confirmation. */
  all: PricedButton & { action: StudioAction };
}

export const DRAW_REASON = 'Nothing is drawn until you approve. The cover is the artist’s own drawing and is never drawn; the people they drew need no character cards.';

export const drawCardOf = (doc: ComicDoc, gateUsd: number, opts: DrawQuoteOpts): DrawCardView => {
  const all = quoteHandmadeDraw(doc, 'all', opts);
  const pages = all.pageIds.length;
  return {
    title: `Draw your comic: ${drawWhatWords(pages, all.sheetIds.length)} · ${opts.cost.approx(all.estimate.usd)}`,
    reason: DRAW_REASON,
    first: priced(opts.cost, 'Draw page 1 first', gateUsd),
    all: {
      ...priced(opts.cost, pages === 1 ? 'Draw the page' : `Draw all ${pages} pages`, all.estimate.usd),
      action: { type: 'render_pages', pageIds: all.pageIds, includeCover: false, quotedUsd: all.estimate.usd }
    }
  };
};

// ── The Style check ─────────────────────────────────────────────────────────

export interface StyleCheckView {
  page: Page;
  /** The page's drawing (path) and the cover's (path). */
  pagePath?: string;
  coverPath?: string;
  check: { ok: boolean | null; text: string };
  /** The rest, waiting on its own card: "Looks like the cover: draw the other 14 · ≈7%" approves it. */
  approve: (PricedButton & { gateId: string }) | null;
  /** No card yet (the family closed it, or it is on its way): "Get the price for the other 14" (free). */
  others: number;
  verdict?: 'looks_right' | 'not_quite';
  chips: LookChipId[];
  /** "Redraw page 1 · ≈0.5%": a direct ask that states its cost. */
  redraw: PricedButton & { action: StudioAction };
}

/** A page drawn again (force) at the person's prices, never the cover. */
export const redrawOf = (doc: ComicDoc, page: Page, words: string, opts: DrawQuoteOpts): PricedButton & { action: StudioAction } => {
  const q = quoteRenderPages(doc, { pageIds: [page.id], force: true, includeCover: false, byok: opts.byok, tier: doc.settings.quality, modelOverride: doc.settings.imageModelOverride, ...(opts.prices ? { prices: opts.prices } : {}) });
  return { ...priced(opts.cost, words, q.usd), action: { type: 'handmade_redraw', pageId: page.id, quotedUsd: q.usd } };
};

export const styleCheckOf = (doc: ComicDoc, opts: DrawQuoteOpts): StyleCheckView | null => {
  const pilot = doc.handmade?.pilot;
  const page = pilot ? doc.pages.find((p) => p.id === pilot.pageId) : undefined;
  if (!pilot || !page || !isDrawnPage(page)) return null;
  const rest = handmadeDrawGate(doc);
  const others = drawablePages(doc).filter((p) => p.id !== page.id && !p.render.asset?.path).length;
  return {
    page,
    pagePath: page.render.asset?.path,
    coverPath: doc.cover.render.asset?.path,
    check: handmadeCheckWords(page.render.qc?.handmade),
    approve:
      rest?.kind === 'rest'
        ? { ...priced(opts.cost, `Looks like the cover: draw the other ${rest.pageIds.length}`, rest.gate.estimateUsd), gateId: rest.gate.id }
        : null,
    others,
    ...(pilot.verdict ? { verdict: pilot.verdict } : {}),
    chips: lookChipsOn(doc.style),
    redraw: redrawOf(doc, page, `Redraw page ${page.n}`, opts)
  };
};

// ── "Their page" (the owner's reader only) ──────────────────────────────────

/**
 * Page id → the cleaned handwritten pages its words came from (paths), for the owner's reader. Empty when the comic is
 * not a handmade book or its photos were removed (their flats are gone): the button is never shown then.
 */
export const theirPagesMap = (doc: ComicDoc, source?: SourceBook | null): Record<string, string[]> => {
  const book = doc.handmade;
  if (!book) return {};
  const src = source === undefined ? buildSource(book) : source;
  const out: Record<string, string[]> = {};
  for (const page of doc.pages) {
    const paths = theirPagesOf(book, src, page)
      .map((p) => shownAssetOf(p)?.path)
      .filter((p): p is string => !!p);
    if (paths.length) out[page.id] = paths;
  }
  return out;
};
