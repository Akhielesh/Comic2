// What a drawing run says around the chat: the live line above the message box ("5 of 12 pages drawn"), the words read
// out when it starts and ends, and the words on the arrow when its pictures arrive while the person reads further up
// (docs/features/comic-studio-v4.md § One calm reply). Pure, from the stored doc: a reload, a second tab and the phone's
// dock all read the same.
//
// Which pages it counts: a run that gives the last pages of a book their first pictures counts the whole book ("3 of 12
// pages drawn" while it draws pages 2 to 12, or draws page 1 again with them), so the number is the one the person has in
// mind and it never starts over after a Stop or a page that failed. A redraw counts its own pages. The start always says
// what was started.

import { findPage, getRender, type Card, type ComicDoc, type Msg, type Page, type RenderTarget } from '../../../shared/comic/doc';
import { progressState } from '../../../shared/comic/renderOutcome';
import { canServeToOwner } from '../../../shared/comic/safety';

type RendersCard = Extract<Card, { type: 'renders' }>;

/** One run of drawings, as its card's targets stand in the comic now. */
export interface RunState {
  /** The card's id: one run is one id from its start to its end. */
  id: string;
  /** Something of it is still queued or drawing. */
  busy: boolean;
  /** Pages, characters… it draws, and how many are done. */
  total: number;
  drawn: number;
  /** "page", "character", "place", "look"; "picture" when it draws several kinds. */
  noun: string;
  /** The page number, when it draws one page. */
  page?: number;
  /** The whole book, when this run gives its last pages their first pictures: its pages, and how many have one. */
  book?: { total: number; drawn: number };
}

const NOUN: Partial<Record<RenderTarget['kind'], string>> = { page: 'page', sheet: 'character', place: 'place', style_option: 'look', cover: 'cover' };

/** The page has a picture its owner can see. */
const hasPicture = (page: Page): boolean => !!page.render?.asset?.path && canServeToOwner(page.render.asset);

/** The page had a picture before `since`: this run draws it again. One saved without a time is older than any run. */
const drawnBefore = (page: Page, since: number): boolean =>
  [page.render?.asset, ...(Array.isArray(page.render?.history) ? page.render.history : [])].some((v) => !!v && !(v.at >= since) && canServeToOwner(v));

/**
 * The whole book's count for a run over `ids`: some of them had no picture before it (`since`), and every other page of
 * the book has one already. A page with a picture is drawn, also while a new one is made (shared/comic/stage.ts counts
 * the same way, so the strip and this line agree). Null for a redraw, and for a book with other pages still to draw.
 */
const bookCount = (doc: ComicDoc, ids: ReadonlySet<string>, since: number | undefined): RunState['book'] | null => {
  if (typeof since !== 'number' || !doc.pages.every((p) => ids.has(p.id) || hasPicture(p))) return null;
  if (doc.pages.every((p) => !ids.has(p.id) || drawnBefore(p, since))) return null;
  return { total: doc.pages.length, drawn: doc.pages.filter(hasPicture).length };
};

const runOf = (doc: ComicDoc, card: RendersCard): RunState | null => {
  const targets = (Array.isArray(card.targets) ? card.targets : []).filter((t) => !!t && typeof t === 'object' && !!getRender(doc, t));
  if (!targets.length) return null;
  // Pages are what a run is about: a cover drawn with them goes along uncounted, as people say it ("12 pages").
  const pages = targets.filter((t) => t.kind === 'page');
  const counted = pages.length && targets.every((t) => t.kind === 'page' || t.kind === 'cover') ? pages : targets;
  const kinds = new Set(counted.map((t) => t.kind));
  const states = new Map(targets.map((t) => [t, progressState(getRender(doc, t), card.since)] as const));
  const only = counted.length === 1 && counted[0].kind === 'page' ? findPage(doc, counted[0].id)?.n : undefined;
  const book = counted === pages && pages.length > 1 ? bookCount(doc, new Set(pages.map((t) => (t as { id: string }).id)), card.since) : null;
  return {
    id: card.id,
    busy: targets.some((t) => states.get(t) === 'queued' || states.get(t) === 'drawing'),
    total: counted.length,
    drawn: counted.filter((t) => states.get(t) === 'drawn').length,
    noun: kinds.size === 1 ? (NOUN[counted[0].kind] ?? 'picture') : 'picture',
    ...(only !== undefined ? { page: only } : {}),
    ...(book ? { book } : {})
  };
};

/** The run a message carries: its newest card of pictures. */
export const runOfMessage = (doc: ComicDoc | null | undefined, msg: Pick<Msg, 'cards'> | null | undefined): RunState | null => {
  if (!doc || !Array.isArray(msg?.cards)) return null;
  for (let i = msg.cards.length - 1; i >= 0; i -= 1) {
    const card = msg.cards[i];
    if (card?.type === 'renders') return runOf(doc, card);
  }
  return null;
};

/** The newest run in the chat, drawing or done. */
export const latestRunOf = (doc: ComicDoc): RunState | null => {
  for (let i = doc.conversation.length - 1; i >= 0; i -= 1) {
    const run = runOfMessage(doc, doc.conversation[i]);
    if (run) return run;
  }
  return null;
};

/** How far back a run that is still drawing can sit in the chat (people keep talking while it draws). */
const LOOK_BACK = 40;

/** The run drawing right now: the newest one with something still queued or drawing. */
export const drawingRunOf = (doc: ComicDoc | null | undefined): RunState | null => {
  const list = doc?.conversation;
  if (!doc || !Array.isArray(list)) return null;
  for (let i = list.length - 1; i >= 0 && i >= list.length - LOOK_BACK; i -= 1) {
    const run = runOfMessage(doc, list[i]);
    if (run?.busy) return run;
  }
  return null;
};

const count = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? '' : 's'}`;

/** What the line counts: the whole book, else the run's own pictures. */
const countOf = (run: RunState): { total: number; drawn: number } => run.book ?? run;

/** The live line of a run of several: "Drawing 12 pages", then "5 of 12 pages drawn". null for one picture. */
export const runLine = (run: RunState | null): string | null => {
  if (!run || run.total < 2) return null;
  const { total, drawn } = countOf(run);
  return drawn ? `${drawn} of ${count(total, run.noun)} drawn` : `Drawing ${count(total, run.noun)}`;
};

/** The line counts the run of this card, so the card's own headline needs no number. */
export const lineCounts = (doc: ComicDoc | null | undefined, cardId: string): boolean => {
  const run = drawingRunOf(doc);
  return run?.id === cardId && runLine(run) !== null;
};

const one = (run: RunState): string => (run.page !== undefined ? `page ${run.page}` : `the ${run.noun}`);

/** Said once when a run starts. */
export const runStarted = (run: RunState): string => (run.total === 1 ? `Drawing ${one(run)}.` : `Drawing ${count(run.total, run.noun)}.`);

/** Said once when it ends: what is there, and that the chat says the rest. */
export const runEnded = (run: RunState): string => {
  if (run.total === 1) return run.drawn ? `${one(run).replace(/^./, (c) => c.toUpperCase())} is drawn.` : 'Drawing has stopped. The chat says what happened.';
  if (run.drawn === run.total) return `All ${count(countOf(run).total, run.noun)} are drawn.`;
  // Every page has a picture and only a new take is missing: the run's own count says so, never "4 of 4 pages".
  const { total, drawn } = run.book && run.book.drawn < run.book.total ? run.book : run;
  return `Drawing has stopped. ${drawn} of ${count(total, run.noun)} ${drawn === 1 ? 'is' : 'are'} drawn. The chat says what happened.`;
};

/** The words on the arrow back to the newest message, when it arrived while the person was reading above. */
export const newsWords = (doc: ComicDoc | null | undefined, msg: Pick<Msg, 'cards'>): string => {
  const run = runOfMessage(doc, msg);
  if (!run || run.busy) return 'New answer';
  if (!run.drawn) return 'See what happened';
  return run.total === 1 || run.drawn === 1 ? `Your ${run.noun} is ready` : `Your ${run.noun}s are ready`;
};
