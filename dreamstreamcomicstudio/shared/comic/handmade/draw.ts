// Drawing a handmade book (pure, shared by the Book bench, the server's gate and its notices):
//
//   the pass rule      a page reads as the same hand when the style meter's fit is at least 0.7 and the page check's
//                      sameHand at least 0.6 (a check that could not run judges on the fit alone). A page that fails
//                      gets a note in words and a priced "Redraw closer to the cover"; nothing is ever drawn again on
//                      its own.
//   the words          what the check found, said the same way on the bench and in the chat.
//   the look chips     free words that tighten the handmade look before page 1 is drawn again.
//   the quote          page 1 first, the rest, or every page, never the cover (the child's own), through the one
//                      render quote (plan.ts quoteRenderPages): the bench's buttons and the server's gate agree.
//   "Their page"       the handwritten pages a comic page's words came from (line src → segment → photo).
//   the reveal         each page's state for the Comes Alive stage, and the one page being drawn.

import type { ComicDoc, Page, QcHandmade, StyleBible } from '../doc.js';
import type { SpendEstimate } from '../models.js';
import type { PriceBook } from '../modelLock.js';
import { quoteRenderPages } from '../plan.js';
import { HANDMADE_PRESET_ID } from '../stylePresets.js';
import { orderedPhotos, shownAssetOf } from './book.js';
import type { SourceBook } from './source.js';
import type { HandmadeFitFlag, HandmadePhoto } from './types.js';

// ── The pass rule and its words ──────────────────────────────────────────────

export const HANDMADE_PASS = { fit: 0.7, sameHand: 0.6 } as const;

/** true: the same hand; false: drifted; undefined: not checked yet. */
export const handmadePasses = (h: QcHandmade | undefined): boolean | undefined => {
  if (!h) return undefined;
  if (!(h.fit.score >= HANDMADE_PASS.fit)) return false;
  return h.sameHand === undefined || h.sameHand >= HANDMADE_PASS.sameHand;
};

export const FIT_FLAG_WORDS: Record<HandmadeFitFlag, string> = {
  thin_lines: 'lines too thin',
  too_polished: 'too smooth and polished',
  shading: 'shading the cover doesn’t have',
  off_palette: 'colours that aren’t the cover’s crayons',
  too_detailed: 'more detail than the cover'
};

export const PASS_WORDS = 'Thick marker lines and flat crayon fill match the cover.';
export const CHECKING_WORDS = 'Checking the style…';
/** A page the automatic style check never reads (another look, no measured paper or hand): the family judges it. */
export const SELF_CHECK_WORDS = 'Compare it with the cover yourself.';

const lowerFirst = (s: string) => (s ? s[0].toLowerCase() + s.slice(1) : s);
const stripEnd = (s: string) => s.replace(/[.!\s]+$/u, '');

/** The check in words. `pending`: it is still on its way (the bench shows an hourglass then, and only then). */
export interface CheckWords {
  ok: boolean | null;
  text: string;
  pending?: true;
}

/**
 * What the automatic check found, in words: passed, the specific drift, or not checked yet. `expected: false` (the
 * check never reads this page: styleCheckExpected) says so instead of "Checking the style…", which would never end.
 */
export const handmadeCheckWords = (h: QcHandmade | undefined, opts: { expected?: boolean } = {}): CheckWords => {
  const pass = handmadePasses(h);
  if (pass === undefined || !h) return opts.expected === false ? { ok: null, text: SELF_CHECK_WORDS } : { ok: null, text: CHECKING_WORDS, pending: true };
  if (pass) return { ok: true, text: PASS_WORDS };
  const parts = h.fit.flags.slice(0, 2).map((f) => FIT_FLAG_WORDS[f]);
  // The check's own note when the meter saw nothing specific (or the hand reads different).
  if ((h.sameHand !== undefined && h.sameHand < HANDMADE_PASS.sameHand) || !parts.length) {
    const note = h.drift?.find((d) => d.trim());
    if (note) parts.push(lowerFirst(stripEnd(note.trim())).slice(0, 90));
  }
  return { ok: false, text: `Drifted from the cover’s style: ${parts.length ? parts.join(', ') : 'it doesn’t read as the same hand'}.` };
};

/**
 * The book's pages are measured against the cover: its own handmade look on ruled paper, with the paper and the hand
 * measured (what the server's paper finish and style meter need: server/src/comic/handmade/paper.ts paperOfDoc).
 */
export const handmadeMeasured = (doc: Pick<ComicDoc, 'handmade' | 'style'>): boolean =>
  !!doc.handmade?.paper && doc.style?.paperGround === 'ruled' && doc.style.presetId === HANDMADE_PRESET_ID && typeof doc.handmade.hand?.strokeW === 'number';

/**
 * The automatic style check will (or did) read this drawn page: a measured book, and the page's check has not come
 * back without it (a fit-less check: the paper finish could not measure it, or a panel edit that needs a fresh check).
 */
export const styleCheckExpected = (doc: Pick<ComicDoc, 'handmade' | 'style'>, page: Page): boolean => {
  if (!handmadeMeasured(doc)) return false;
  const qc = page.render.qc;
  return !qc || !!qc.handmade;
};

/** A drawn page's check in words, on the bench (the Style check and the Comes Alive stage). */
export const pageCheckWords = (doc: Pick<ComicDoc, 'handmade' | 'style'>, page: Page): CheckWords =>
  handmadeCheckWords(page.render.qc?.handmade, { expected: styleCheckExpected(doc, page) });

// ── The look chips (free) ────────────────────────────────────────────────────

export type LookChipId = 'thicker' | 'flatter' | 'simpler' | 'closer';
export interface LookChip {
  id: LookChipId;
  label: string;
  /** The sentence the chip adds to the handmade spec (removed again by a second tap). */
  sentence: string;
}
export const LOOK_CHIPS: readonly LookChip[] = [
  { id: 'thicker', label: 'Thicker outlines', sentence: 'Outlines even thicker and bolder, like a fat marker pressed hard.' },
  { id: 'flatter', label: 'Flatter colour', sentence: 'Colour completely flat: one crayon tone per shape, no shading or blending at all.' },
  { id: 'simpler', label: 'Simpler faces', sentence: 'Faces simpler still: two dot eyes and a curved line for a smile, nothing more.' },
  { id: 'closer', label: 'More like the cover', sentence: 'Copy the STYLE BOARD’s marks exactly; when in doubt, draw less.' }
];

/** The chips on in this style (their sentence is in its spec). */
export const lookChipsOn = (style: Pick<StyleBible, 'spec'>): LookChipId[] => LOOK_CHIPS.filter((c) => (style.spec || '').includes(c.sentence)).map((c) => c.id);

/** The style patch a tap on a chip makes: its sentence added to the end of the spec, or taken out again. */
export const toggleLookChip = (style: Pick<StyleBible, 'spec'>, id: LookChipId): Pick<StyleBible, 'spec'> => {
  const chip = LOOK_CHIPS.find((c) => c.id === id);
  const spec = style.spec || '';
  if (!chip) return { spec };
  if (spec.includes(chip.sentence)) return { spec: spec.replace(` ${chip.sentence}`, '').replace(chip.sentence, '').trim() };
  return { spec: `${spec.trim()} ${chip.sentence}`.trim() };
};

// ── The quote: page 1 first, the rest, or every page (never the cover) ───────

export type DrawScope = 'first' | 'rest' | 'all';

const busy = (p: Page) => p.render.status === 'queued' || p.render.status === 'rendering';
/** Pages that can be drawn (they have panels), in reading order. */
export const drawablePages = (doc: Pick<ComicDoc, 'pages'>): Page[] => doc.pages.filter((p) => p.panels.length > 0).sort((a, b) => a.n - b.n);
/**
 * A page with a drawing that is not being drawn again: its first or a newer take. A redraw that failed keeps the last
 * drawing (the render keeps its asset), so the page is still drawn: the failure is that page's own note (redrawFailed).
 */
export const isDrawnPage = (p: Page): boolean => !!p.render.asset?.path && !busy(p);
/** A drawn page whose last redraw did not finish (its previous drawing stands). */
export const redrawFailed = (p: Page): boolean => !!p.render.asset?.path && p.render.status === 'failed';
/** Some page has a drawing or is drawing: page 1 first is behind the book (it never moves to another page). */
const drawingStarted = (doc: Pick<ComicDoc, 'pages'>): boolean => drawablePages(doc).some((p) => !!p.render.asset?.path || busy(p));

/**
 * The pages a scope draws: never drawn yet and not drawing now (a page drawn already is redrawn only by Redraw).
 * `first` is page 1 while nothing is drawn or drawing, and nothing after that (page 1 first never moves to page 2);
 * `rest` and `all` are every page still to draw, page 1 included when it never landed.
 */
export const handmadeDrawTargets = (doc: Pick<ComicDoc, 'pages' | 'handmade'>, scope: DrawScope): string[] => {
  const undrawn = drawablePages(doc).filter((p) => !p.render.asset?.path && !busy(p));
  if (scope === 'first') return drawingStarted(doc) ? [] : undrawn.slice(0, 1).map((p) => p.id);
  return undrawn.map((p) => p.id);
};

/** The scope a "what does it cost" asks for: page 1 first until drawing has started, the rest after (never moving page 1). */
export const handmadeDrawScope = (doc: Pick<ComicDoc, 'pages'>, asked?: DrawScope): 'first' | 'rest' => (asked === 'rest' || drawingStarted(doc) ? 'rest' : 'first');

export interface HandmadeDrawQuote {
  pageIds: string[];
  /** Character cards drawn first: only people who appear only in the words (the child's figures need none). */
  sheetIds: string[];
  estimate: SpendEstimate;
}

/** The one quote of a scope (the bench's buttons; the server's gate prices the same action with its PriceBook). */
export const quoteHandmadeDraw = (doc: ComicDoc, scope: DrawScope, opts: { byok: boolean; prices?: PriceBook }): HandmadeDrawQuote => {
  const pageIds = handmadeDrawTargets(doc, scope);
  if (!pageIds.length) return { pageIds, sheetIds: [], estimate: { usd: 0, imageCount: 0, model: '', lines: [] } };
  const q = quoteRenderPages(doc, {
    pageIds,
    includeCover: false,
    byok: opts.byok,
    tier: doc.settings.quality,
    modelOverride: doc.settings.imageModelOverride,
    ...(opts.prices ? { prices: opts.prices } : {})
  });
  return { pageIds: q.pageIds, sheetIds: q.sheetIds, estimate: { usd: q.usd, imageCount: q.imageCount, model: q.model, lines: q.lines } };
};

/** "15 pages and 2 character cards". */
export const drawWhatWords = (pages: number, cards: number): string =>
  `${pages === 1 ? '1 page' : `${pages} pages`}${cards ? ` and ${cards === 1 ? '1 character card' : `${cards} character cards`}` : ''}`;

/**
 * The open approval card of a handmade drawing: page 1 first (the pilot alone, nothing drawn yet), or the rest (any
 * other render_pages that never draws the cover, the pilot again included when it never landed).
 */
export const handmadeDrawGate = (doc: Pick<ComicDoc, 'gate' | 'handmade' | 'pages'>): { gate: NonNullable<ComicDoc['gate']>; kind: 'first' | 'rest'; pageIds: string[] } | null => {
  const gate = doc.gate;
  if (!doc.handmade || !gate || gate.status !== 'open' || gate.action.type !== 'render_pages') return null;
  const action = gate.action as { pageIds?: unknown; includeCover?: unknown; force?: unknown };
  if (action.includeCover !== false || action.force) return null;
  const pageIds = Array.isArray(action.pageIds) ? action.pageIds.filter((id): id is string => typeof id === 'string') : [];
  if (!pageIds.length) return null;
  const pilot = doc.handmade.pilot?.pageId;
  const first = pageIds.length === 1 && pageIds[0] === pilot && !drawablePages(doc).some((p) => !!p.render.asset?.path);
  return { gate, kind: first ? 'first' : 'rest', pageIds };
};

// ── Where the drawing is ─────────────────────────────────────────────────────

export type DrawPhase = 'none' | 'offer' | 'pilot_drawing' | 'style_check' | 'drawing' | 'more' | 'done';

/**
 * Where the drawing of a book is: nothing drawable, waiting for the first approval (`offer`), page 1 drawing, page 1
 * drawn beside the cover (`style_check`), pages drawing, some pages drawn and none drawing (`more`), or every page
 * drawn.
 */
export const drawPhaseOf = (doc: Pick<ComicDoc, 'pages' | 'handmade'>): DrawPhase => {
  const pages = drawablePages(doc);
  if (!pages.length) return 'none';
  const drawn = pages.filter(isDrawnPage);
  const drawing = pages.filter(busy);
  const pilot = doc.handmade?.pilot?.pageId;
  if (drawing.length) return drawing.every((p) => p.id === pilot) && drawn.every((p) => p.id === pilot) ? 'pilot_drawing' : 'drawing';
  if (drawn.length === pages.length) return 'done';
  if (!drawn.length) return 'offer';
  // Page 1 alone, and the rest never tried: the Style check (a page that failed on the way is "more", with its retry).
  const untouched = (p: Page) => p.render.status === 'none' && !p.render.history.length;
  if (pilot && drawn.length === 1 && drawn[0].id === pilot && pages.every((p) => p.id === pilot || untouched(p))) return 'style_check';
  return 'more';
};

// ── "Their page": the handwritten pages a comic page came from ───────────────

/** The photos (in book order, with a cleaned page to show) whose words a comic page letters. */
export const theirPagesOf = (book: ComicDoc['handmade'], source: SourceBook | null, page: Page): HandmadePhoto[] => {
  if (!book || !source) return [];
  const srcs = page.panels.flatMap((p) => p.lines.map((l) => l.src)).filter((s): s is NonNullable<typeof s> => !!s);
  if (!srcs.length) return [];
  const ids = new Set(srcs.map((s) => s.segmentId));
  const segments = source.scenes.flatMap((sc) => sc.segments);
  // By segment id, else by the token range (a source rebuilt since keeps its tokens in place).
  const hit = segments.filter((seg) => ids.has(seg.id) || srcs.some((s) => s.from < seg.to && s.to > seg.from));
  const photoIds = new Set(hit.flatMap((seg) => seg.src.map((s) => s.photoId)));
  return orderedPhotos(book).filter((p) => photoIds.has(p.id) && !!shownAssetOf(p));
};

// ── The reveal ───────────────────────────────────────────────────────────────

export interface RevealPage {
  pageId: string;
  n: number;
  state: 'waiting' | 'drawing' | 'drawn' | 'failed';
  /** The handwritten pages it came from. */
  photos: HandmadePhoto[];
  /** Their cleaned pages (paths): what shows before the drawing lands. */
  then: string[];
  /** The drawing (path), once there is one. */
  art?: string;
  /** The style check, in words (drawn pages). */
  check?: CheckWords;
  /** A redraw of this drawn page did not finish: its last drawing stands, and it can be asked for again. */
  redrawFailed?: true;
}

export interface RevealView {
  pages: RevealPage[];
  drawn: number;
  total: number;
  /** The one page the making sweep runs on (the first drawing now). */
  current?: string;
  /** "5 of 15 drawn" ("Drawing page 1…" on the stage of page 1 alone). */
  line: string;
}

/**
 * Every drawable page's state for the Comes Alive stage (stream ops update the doc; nothing here polls). `only`: the
 * stage of one page (page 1 drawing first: the rest waits for its own approval, so it is not on the stage yet).
 */
export const revealOf = (doc: Pick<ComicDoc, 'pages' | 'handmade' | 'style'>, source: SourceBook | null, opts: { only?: string } = {}): RevealView => {
  const drawable = drawablePages(doc).filter((p) => !opts.only || p.id === opts.only);
  const pages = drawable.map((p): RevealPage => {
    const state: RevealPage['state'] = busy(p) ? 'drawing' : isDrawnPage(p) ? 'drawn' : p.render.status === 'failed' ? 'failed' : 'waiting';
    const photos = theirPagesOf(doc.handmade, source, p);
    return {
      pageId: p.id,
      n: p.n,
      state,
      photos,
      then: photos.map((ph) => shownAssetOf(ph)?.path).filter((path): path is string => !!path),
      ...(p.render.asset?.path ? { art: p.render.asset.path } : {}),
      ...(state === 'drawn' ? { check: pageCheckWords(doc, p) } : {}),
      ...(state === 'drawn' && redrawFailed(p) ? { redrawFailed: true as const } : {})
    };
  });
  const drawn = pages.filter((p) => p.state === 'drawn').length;
  const rendering = drawable.find((p) => p.render.status === 'rendering') ?? drawable.find((p) => p.render.status === 'queued');
  const one = opts.only ? pages[0] : undefined;
  const line = one && one.state === 'drawing' ? `Drawing page ${one.n}…` : `${drawn} of ${pages.length} drawn`;
  return { pages, drawn, total: pages.length, ...(rendering ? { current: rendering.id } : {}), line };
};
