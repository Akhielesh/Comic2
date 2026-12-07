// Same hand on every page (style-from-drawings.md § Same hand), the client's pure half: the Style check chat card's view
// ("Your drawings ↔ Page 1", its words and its three buttons), a page tile's status and Redraw closer, the Look card's
// "Characters in your drawings" rows and their Undo (adopt_figure_undo, one server commit). Every price is the one render
// quote the server gates with (board/boardModel.ts pageDrawUsd → plan.ts quoteRenderPages) and travels with the tap as
// `quotedUsd`; a governed person reads it as a share of their usage, never a dollar. Words only, never colour alone.

import type { Character, ComicDoc, Page, RefAsset, StyleCheckCard, StyleFigure } from '../../../shared/comic/doc';
import type { StudioAction } from '../../../shared/comic/ops';
import type { PriceBook } from '../../../shared/comic/modelLock';
import { checkSampleOf, pageStyleState, redrawFlagsOf, styleCheckPlanEnded, stylePilotOf, styleRestWaiting, type PageStyleState } from '../../../shared/comic/style/check';
import { handSamplesOf } from '../../../shared/comic/style/sampleSet';
import { pageDrawUsd } from '../board/boardModel';
import type { CostFormat } from '../conversation/cost';
import { buttonPrice, type PricedButton } from '../handmade/drawModel';
import { cropOf, type CropStyle } from './lookModel';

export const SAME_HAND_COPY = {
  drawings: 'Your drawings',
  title: (n: number) => `Your drawings ↔ Page ${n}`,
  name: (n: number) => `Your drawings beside page ${n}`,
  waits: 'The rest waits for you: nothing else was started, and nothing more was used.',
  waitsPass: 'The rest still waits for you: Keep going draws it.',
  ended: 'The plan of work ended, so nothing more runs from here.',
  redraw: (n: number) => `Redraw page ${n} closer`,
  keep: 'Keep going',
  keepNote: (n: number, pages: number, cover: boolean) => {
    const what = pages > 0 ? `the other ${pages === 1 ? 'page' : `${pages} pages`}${cover ? ' and the cover' : ''}` : cover ? 'the cover' : '';
    return what ? `Keep going keeps page ${n} as it is and draws ${what} under the approval you already gave.` : `Keep going keeps page ${n} as it is.`;
  },
  /** After page 1 was drawn again closer and passed: nothing to keep, only the rest to draw. */
  keepNotePass: (pages: number, cover: boolean) => {
    const what = pages > 0 ? `the other ${pages === 1 ? 'page' : `${pages} pages`}${cover ? ' and the cover' : ''}` : 'the cover';
    return `Keep going draws ${what} under the approval you already gave.`;
  },
  change: 'Change the look',
  redrawing: (n: number) => `Drawing page ${n} again, closer to your drawings…`,
  matches: (n: number) => `Page ${n} now reads as the same hand as your drawings.`,
  problem: 'That didn’t go through. Nothing was spent; you can try again.',
  redrawCloser: 'Redraw closer to your drawings',
  /** A compact page tile's disclosure: the drift note and Redraw closer. */
  whatDrifted: 'What drifted',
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
  /** What Keep going draws under the approval already given (no amount: it was approved): what still waits of the rest. */
  keep: { pages: number; cover: boolean };
  /** Something of the rest still waits (after a pass, Keep going is the one way on). */
  restWaits: boolean;
  /** The card's run was a plan row and that plan ended: nothing more runs from the card. */
  ended: boolean;
  /** The drawings lead Exactly (Inspired never pauses, so a card only shows for Exactly; kept for older cards). */
  exact: boolean;
}

export const styleCheckChatView = (
  doc: ComicDoc,
  card: Pick<StyleCheckCard, 'pageId' | 'rest' | 'cover' | 'force' | 'at' | 'planId'>,
  cost: CostFormat,
  opts: QuoteOpts
): StyleCheckChatView | null => {
  const page = doc.pages.find((p) => p.id === card.pageId);
  if (!page) return null;
  const sampleItem = checkSampleOf(doc);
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
  const waiting = styleRestWaiting(doc, card, mine?.at);
  const keep = { pages: waiting.rest?.length ?? 0, cover: waiting.cover === true };
  return {
    page,
    ...(sample ? { sample } : {}),
    state,
    words,
    redraw: { ...priced(cost, SAME_HAND_COPY.redraw(page.n), usd), action },
    keep,
    restWaits: keep.pages > 0 || keep.cover,
    ended: styleCheckPlanEnded(doc, card),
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
  /** A cast member this figure already is (its sheet is this figure's crop); `path`: the crop (what Undo names). */
  adoptedBy?: { id: string; name: string; path: string };
}

const ARTWORK = (r: RefAsset) => r.subject === 'artwork' && r.addedBy === 'import';

/** A crop's figure box is this figure's (the server's own match: within 2 per mille). */
const sameBox = (a: readonly number[] | undefined, b: readonly number[]): boolean => !!a && a.length === 4 && a.every((n, i) => Math.abs(n - b[i]) <= 2);

/**
 * The read's figures the person can use as drawn: their drawing still in Style, not hidden, not only an inspiration.
 * None when the drawings look like published art (they lead only as an inspiration, owner decision 10).
 */
export const figureRows = (doc: ComicDoc): FigureRow[] => {
  if (doc.style.profile?.published) return [];
  const hand = handSamplesOf(doc);
  const byPath = new Map(hand.map((r, i) => [r.path, { ref: r, n: i + 1 }]));
  return (doc.style.profile?.figures ?? []).flatMap((figure, i) => {
    const at = byPath.get(figure.sample);
    if (!at) return [];
    const kind = SAME_HAND_COPY.kind[figure.kind] ?? SAME_HAND_COPY.kind.person;
    // A character whose picture is this very figure's crop (the crop records its drawing and its box): another figure
    // of the same drawing is still free.
    const own = (r: RefAsset) => ARTWORK(r) && r.derivedFrom === figure.sample && sameBox(r.figure?.box, figure.box);
    const who = doc.cast.find((c) => c.artSource === 'artwork' && c.refs.some((r) => own(r) && c.sheet.asset?.path === r.path));
    const crop = who?.refs.find((r) => own(r) && who.sheet.asset?.path === r.path);
    return [
      {
        key: `${figure.sample}#${figure.box.join(',')}#${i}`,
        figure,
        ref: at.ref,
        n: at.n,
        crop: cropOf(figure.box, at.ref.w, at.ref.h),
        alt: `${kind} in drawing ${at.n}`,
        kind,
        ...(who && crop ? { adoptedBy: { id: who.id, name: who.name, path: crop.path } } : {})
      }
    ];
  });
};

/** The cast a figure can be ("This is… ▸ name"): every named character but the extras. */
export const figureCast = (doc: ComicDoc): Pick<Character, 'id' | 'name'>[] => doc.cast.filter((c) => c.tier !== 'extra' && c.name.trim()).map((c) => ({ id: c.id, name: c.name }));
