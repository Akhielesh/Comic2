// Same hand on every page (style-from-drawings.md § Same hand), the client's pure half: the Style check chat card's view
// ("Your drawings ↔ Page 1", its words and its three buttons), a page tile's status and Redraw closer, the Look card's
// "Characters in your drawings" rows, and the exact Undo of a figure the person adopted. Every price is the one render
// quote the server gates with (board/boardModel.ts pageDrawUsd → plan.ts quoteRenderPages) and travels with the tap as
// `quotedUsd`; a governed person reads it as a share of their usage, never a dollar. Words only, never colour alone.

import type { Character, ComicDoc, Page, RefAsset, StyleCheckCard, StyleFigure } from '../../../shared/comic/doc';
import type { DocOp, StudioAction } from '../../../shared/comic/ops';
import type { PriceBook } from '../../../shared/comic/modelLock';
import { pageStyleState, redrawFlagsOf, stylePilotOf, type PageStyleState } from '../../../shared/comic/style/check';
import { handSamplesOf, sampleSet } from '../../../shared/comic/style/sampleSet';
import { inverseOps } from '../../../shared/comic/undo';
import { pageDrawUsd } from '../board/boardModel';
import type { CostFormat } from '../conversation/cost';
import { buttonPrice, type PricedButton } from '../handmade/drawModel';
import { cropOf, type CropStyle } from './lookModel';

export const SAME_HAND_COPY = {
  drawings: 'Your drawings',
  title: (n: number) => `Your drawings ↔ Page ${n}`,
  name: (n: number) => `Your drawings beside page ${n}`,
  waits: 'The rest waits for you: nothing else was started, and nothing more was used.',
  redraw: (n: number) => `Redraw page ${n} closer`,
  keep: 'Keep going',
  keepNote: (n: number, pages: number, cover: boolean) => {
    const what = pages > 0 ? `the other ${pages === 1 ? 'page' : `${pages} pages`}${cover ? ' and the cover' : ''}` : cover ? 'the cover' : '';
    return what ? `Keep going keeps page ${n} as it is and draws ${what} under the approval you already gave.` : `Keep going keeps page ${n} as it is.`;
  },
  change: 'Change the look',
  redrawing: (n: number) => `Drawing page ${n} again, closer to your drawings…`,
  matches: (n: number) => `Page ${n} now reads as the same hand as your drawings.`,
  problem: 'That didn’t go through. Nothing was spent; you can try again.',
  redrawCloser: 'Redraw closer to your drawings',
  figuresTitle: 'Characters in your drawings',
  figuresNote: 'Use one exactly as you drew it: it is never drawn again. Free, with Undo.',
  thisIs: 'This is…',
  thisIsName: (name: string) => `This is ${name}`,
  someoneNew: 'Someone new',
  asDrawn: 'Drawn by you: used exactly as drawn',
  adopted: (name: string) => `${name} is drawn by you now: used exactly as drawn.`,
  undone: 'Back as it was.',
  kind: { person: 'Someone', animal: 'An animal', creature: 'A creature' } as Record<StyleFigure['kind'], string>
} as const;

const isBusy = (p: Pick<Page, 'render'>) => p.render.status === 'queued' || p.render.status === 'rendering';

// ── Redraw closer (one page, drawn again with its drift named) ──────────────────────────────────

export interface QuoteOpts {
  byok: boolean;
  prices?: PriceBook;
}

/**
 * "Redraw … closer": the page drawn again (force, never the cover) with the flags its check found as the styleNote
 * (flag ids only; the server words them). The price is the page's own render quote and travels as `quotedUsd`.
 */
export const redrawCloserAction = (doc: ComicDoc, page: Page, opts: QuoteOpts): { usd: number; action: Extract<StudioAction, { type: 'render_pages' }> } => {
  const usd = pageDrawUsd(doc, page.id, opts.byok, opts.prices);
  return { usd, action: { type: 'render_pages', pageIds: [page.id], force: true, includeCover: false, styleNote: redrawFlagsOf(page.render.qc), quotedUsd: usd } };
};

const priced = (cost: CostFormat, words: string, usd: number): PricedButton => ({ label: `${words} · ${buttonPrice(cost, usd)}`, spoken: `${words}, ${cost.spoken(usd)}`, usd });

// ── The Style check card ('style_check') ────────────────────────────────────────────────────────

export type StyleCheckState = 'miss' | 'redrawing' | 'kept' | 'pass';

export interface StyleCheckChatView {
  page: Page;
  /** The best drawing (the one the check read beside page 1). */
  sample?: RefAsset;
  state: StyleCheckState;
  /** What the check found, in words ("Lines are thinner than yours; added shading; colours match."). */
  words: string;
  /** [Redraw page 1 closer · ≈x]: a direct ask that states its cost. */
  redraw: PricedButton & { action: StudioAction };
  /** What Keep going draws under the approval already given (no amount: it was approved). */
  keep: { pages: number; cover: boolean };
  /** The drawings lead Exactly (Inspired never pauses, so a card only shows for Exactly; kept for older cards). */
  exact: boolean;
}

export const styleCheckChatView = (doc: ComicDoc, card: Pick<StyleCheckCard, 'pageId' | 'rest' | 'cover'>, cost: CostFormat, opts: QuoteOpts): StyleCheckChatView | null => {
  const page = doc.pages.find((p) => p.id === card.pageId);
  if (!page) return null;
  const sampleItem = sampleSet(doc)[0];
  const sample = sampleItem?.ref ?? (doc.style.refs ?? []).find((r) => r.path === sampleItem?.path);
  const pilot = stylePilotOf(doc);
  const mine = pilot?.pageId === page.id ? pilot : undefined;
  const s: PageStyleState | null = pageStyleState(doc, page, true);
  const state: StyleCheckState = isBusy(page) ? 'redrawing' : mine?.verdict === 'kept' ? 'kept' : mine?.verdict === 'pass' || s?.state === 'same' ? 'pass' : 'miss';
  const words =
    state === 'redrawing'
      ? SAME_HAND_COPY.redrawing(page.n)
      : state === 'pass'
        ? SAME_HAND_COPY.matches(page.n)
        : (s?.note ?? 'It doesn’t read as the same hand as your drawings.');
  const { usd, action } = redrawCloserAction(doc, page, opts);
  const known = new Set(doc.pages.map((p) => p.id));
  return {
    page,
    ...(sample ? { sample } : {}),
    state,
    words,
    redraw: { ...priced(cost, SAME_HAND_COPY.redraw(page.n), usd), action },
    keep: { pages: (card.rest ?? []).filter((id) => typeof id === 'string' && known.has(id)).length, cover: card.cover === true },
    exact: doc.style.strength !== 'inspired'
  };
};

// ── A page tile's status ────────────────────────────────────────────────────────────────────────

export interface TileStyleView extends PageStyleState {
  /** Drifting, Exactly, not drawing now: [Redraw closer to your drawings · ≈x]. Inspired: the words only. */
  redraw?: { usd: number; action: StudioAction };
}

export const tileStyleView = (doc: ComicDoc, page: Page, on: boolean, opts: QuoteOpts): TileStyleView | null => {
  const s = pageStyleState(doc, page, on);
  if (!s) return null;
  if (s.state !== 'drifting' || doc.style.strength === 'inspired' || isBusy(page)) return s;
  return { ...s, redraw: redrawCloserAction(doc, page, opts) };
};

// ── Characters in your drawings ─────────────────────────────────────────────────────────────────

export interface FigureRow {
  key: string;
  figure: StyleFigure;
  ref: RefAsset;
  /** "Drawing 2". */
  n: number;
  crop: CropStyle;
  alt: string;
  /** "Someone", "An animal", "A creature". */
  kind: string;
  /** A cast member this figure already is (its sheet is the crop of this drawing). */
  adoptedBy?: { id: string; name: string };
}

const ARTWORK = (r: RefAsset) => r.subject === 'artwork' && r.addedBy === 'import';

/** The read's figures the person can use as drawn: their drawing still in Style and not hidden. */
export const figureRows = (doc: ComicDoc): FigureRow[] => {
  const hand = handSamplesOf(doc);
  const byPath = new Map(hand.map((r, i) => [r.path, { ref: r, n: i + 1 }]));
  return (doc.style.profile?.figures ?? []).flatMap((figure, i) => {
    const at = byPath.get(figure.sample);
    if (!at) return [];
    const kind = SAME_HAND_COPY.kind[figure.kind] ?? SAME_HAND_COPY.kind.person;
    // A character whose drawing came from this sample's crop (the server stores derivedFrom).
    const who = doc.cast.find((c) => c.artSource === 'artwork' && c.refs.some((r) => ARTWORK(r) && r.derivedFrom === figure.sample && c.sheet.asset?.path === r.path));
    return [
      {
        key: `${figure.sample}#${figure.box.join(',')}#${i}`,
        figure,
        ref: at.ref,
        n: at.n,
        crop: cropOf(figure.box, at.ref.w, at.ref.h),
        alt: `${kind} in drawing ${at.n}`,
        kind,
        ...(who ? { adoptedBy: { id: who.id, name: who.name } } : {})
      }
    ];
  });
};

/** The cast a figure can be ("This is… ▸ name"): every named character but the extras. */
export const figureCast = (doc: ComicDoc): Pick<Character, 'id' | 'name'>[] => doc.cast.filter((c) => c.tier !== 'extra' && c.name.trim()).map((c) => ({ id: c.id, name: c.name }));

/**
 * The exact Undo of an adoption, as patches to send in order. Someone new: the character goes. An existing character:
 * it goes, then comes back exactly as it was before the tap (its refs, its sheet and the panels it was in), because a
 * live character's sheet is never patched by a client and a sheet that had no picture has no picture to switch back to.
 */
export const adoptUndoSteps = (before: ComicDoc, characterId: string, isNew: boolean): DocOp[][] => {
  const remove: DocOp = { op: 'character_remove', id: characterId };
  if (isNew) return [[remove]];
  if (!before.cast.some((c) => c.id === characterId)) return [];
  return [[remove], inverseOps(before, [remove])];
};
