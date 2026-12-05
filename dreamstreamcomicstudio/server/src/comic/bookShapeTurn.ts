// The book a turn sets up (KID-3, docs/features/simple-creation.md § The right book). A kids audience (the brief or
// the person's words) or a young creator gets its book shape at the end of a turn, once: a picture book of the shape's
// length with the kids lettering and Read to me on, said in one clause with the Picked length card under it. Free (doc
// edits only), one director step with its own Undo, and never over a format the person chose.

import { applyShapeOps, bookShapeFor, bookWords, lengthTiles, pagesWords, shapeOpen, type BookShape } from '../../../shared/comic/bookShape.js';
import { newId, type Card, type ComicDoc } from '../../../shared/comic/doc.js';
import { DOC_LIMITS } from '../../../shared/comic/limits.js';
import type { StudioContext } from './types.js';
import type { TurnVoice } from './voice.js';
import { studioLine } from './voice/lines/index.js';

/** KID-2's Picked-card title for a length (tools.ts PICKED_TITLES.pages). */
export const LENGTH_CARD_TITLE = 'How long';

/** The book shape for this person, this comic and these words (null: a grown-up book keeps today's defaults). */
export const turnBookShape = (ctx: Pick<StudioContext, 'caps'>, doc: Pick<ComicDoc, 'brief' | 'format'>, tv: Pick<TurnVoice, 'voice' | 'young'>, text: string): BookShape | null =>
  bookShapeFor(doc, tv.voice, text, { young: tv.young, maxPages: ctx.caps?.maxPages ?? DOC_LIMITS.pages });

const isLengthCard = (c: Card): boolean => c.type === 'options' && c.about === 'pages';

/** A length was offered on this comic before (a Picked length card): the person has seen it, so the shape never repeats. */
export const lengthOffered = (doc: Pick<ComicDoc, 'conversation'>, cards: readonly Card[] = []): boolean =>
  cards.some(isLengthCard) || (doc.conversation || []).some((m) => (m.cards || []).some(isLengthCard));

/** The Picked length card: the shape's Short · Medium · Long (and the comic's own count), the current one checked. */
export const lengthCard = (shape: Pick<BookShape, 'lengths' | 'pages'>, pageCount: number): Card => {
  const choices = lengthTiles(shape, pageCount);
  return { type: 'options', id: newId('card'), question: LENGTH_CARD_TITLE, choices, picked: `len-${pageCount}`, blocking: false, about: 'pages' };
};

export interface BookSetUp {
  /** The one clause the reply ends with ("I set it up as a 4-page picture book — another length is one tap."). */
  clause: string;
  card: Card;
}

/**
 * End of a turn about the comic: set the book up when the comic is still open (the format untouched, nothing planned,
 * no pages, no length offered before), the shape is a kids one, and there is something to make — an audience the
 * brief or the person named, or a young creator's idea (a young "hi" sets nothing up). `record` wraps the commit so
 * the turn's receipt carries it with its Undo. Null when nothing was set up.
 */
export const setUpBook = (
  ctx: Pick<StudioContext, 'caps' | 'session'>,
  tv: Pick<TurnVoice, 'voice' | 'young' | 'seed'>,
  text: string,
  cards: readonly Card[],
  record: (commit: () => void) => void
): BookSetUp | null => {
  const doc = ctx.session.doc;
  if (doc.handmade || !shapeOpen(doc) || lengthOffered(doc, cards)) return null;
  const shape = turnBookShape(ctx, doc, tv, text);
  if (!shape) return null;
  if (shape.source === 'young' && !(doc.brief.premise || doc.brief.logline || '').trim()) return null;
  const ops = applyShapeOps(doc, shape);
  if (!ops.length) return null;
  record(() => ctx.session.commit(ops, { origin: 'director', label: shape.kind === 'storybook' ? 'Set up a picture book' : 'Set up a comic for kids' }));
  const after = ctx.session.doc;
  const book = bookWords(after.format.kind, after.format.pageCount);
  const clause = [
    shape.clamped ? studioLine('book_clamped', tv.voice, { asked: shape.clamped.asked, pages: pagesWords(shape.clamped.pages) }, tv.seed) : '',
    studioLine('book_set', tv.voice, { book }, tv.seed)
  ]
    .filter(Boolean)
    .join(' ');
  return { clause, card: lengthCard(shape, after.format.pageCount) };
};
