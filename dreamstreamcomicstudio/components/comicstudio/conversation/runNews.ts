// What a drawing run says around the chat: the live line above the message box ("5 of 12 pages drawn"), the words read
// out when it starts and ends, and the words on the arrow when its pictures arrive while the person reads further up
// (docs/features/comic-studio-v4.md § One calm reply). Pure, from the stored doc: a reload, a second tab and the phone's
// dock all read the same.

import { findPage, getRender, type Card, type ComicDoc, type Msg, type RenderTarget } from '../../../shared/comic/doc';
import { progressState } from '../../../shared/comic/renderOutcome';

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
}

const NOUN: Partial<Record<RenderTarget['kind'], string>> = { page: 'page', sheet: 'character', place: 'place', style_option: 'look', cover: 'cover' };

const runOf = (doc: ComicDoc, card: RendersCard): RunState | null => {
  const targets = (Array.isArray(card.targets) ? card.targets : []).filter((t) => !!t && typeof t === 'object' && !!getRender(doc, t));
  if (!targets.length) return null;
  // Pages are what a run is about: a cover drawn with them goes along uncounted, as people say it ("12 pages").
  const pages = targets.filter((t) => t.kind === 'page');
  const counted = pages.length && targets.every((t) => t.kind === 'page' || t.kind === 'cover') ? pages : targets;
  const kinds = new Set(counted.map((t) => t.kind));
  const states = new Map(targets.map((t) => [t, progressState(getRender(doc, t), card.since)] as const));
  const only = counted.length === 1 && counted[0].kind === 'page' ? findPage(doc, counted[0].id)?.n : undefined;
  return {
    id: card.id,
    busy: targets.some((t) => states.get(t) === 'queued' || states.get(t) === 'drawing'),
    total: counted.length,
    drawn: counted.filter((t) => states.get(t) === 'drawn').length,
    noun: kinds.size === 1 ? (NOUN[counted[0].kind] ?? 'picture') : 'picture',
    ...(only !== undefined ? { page: only } : {})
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

/** The live line of a run of several: "Drawing 12 pages", then "5 of 12 pages drawn". null for one picture. */
export const runLine = (run: RunState | null): string | null => {
  if (!run || run.total < 2) return null;
  return run.drawn ? `${run.drawn} of ${count(run.total, run.noun)} drawn` : `Drawing ${count(run.total, run.noun)}`;
};

const one = (run: RunState): string => (run.page !== undefined ? `page ${run.page}` : `the ${run.noun}`);

/** Said once when a run starts. */
export const runStarted = (run: RunState): string => (run.total === 1 ? `Drawing ${one(run)}.` : `Drawing ${count(run.total, run.noun)}.`);

/** Said once when it ends: what is there, and that the chat says the rest. */
export const runEnded = (run: RunState): string => {
  if (run.total === 1) return run.drawn ? `${one(run).replace(/^./, (c) => c.toUpperCase())} is drawn.` : 'Drawing has stopped. The chat says what happened.';
  if (run.drawn === run.total) return `All ${count(run.total, run.noun)} are drawn.`;
  return `Drawing has stopped. ${run.drawn} of ${count(run.total, run.noun)} ${run.drawn === 1 ? 'is' : 'are'} drawn. The chat says what happened.`;
};

/** The words on the arrow back to the newest message, when it arrived while the person was reading above. */
export const newsWords = (doc: ComicDoc | null | undefined, msg: Pick<Msg, 'cards'>): string => {
  const run = runOfMessage(doc, msg);
  if (!run || run.busy) return 'New answer';
  if (!run.drawn) return 'See what happened';
  return run.total === 1 || run.drawn === 1 ? `Your ${run.noun} is ready` : `Your ${run.noun}s are ready`;
};
