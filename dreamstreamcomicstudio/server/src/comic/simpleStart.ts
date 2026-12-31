// A Simple start (KID-4, docs/features/simple-creation.md § Make my comic): the first turn of a comic made from New
// comic's Simple start (hint.start 'simple'), or the first ask about a new comic that carries a story, in any voice. Before the
// model answers, the studio sets the book up, free, as one step on the reply's receipt with its Undo: KID-3's book shape
// and the best sample-art look, or, when the person brought drawings, the drawings as the look and the hero (refs.md
// §6.6's drawingsPicked, with its Picked card to change that; the style read that studies them is STY's, release 3).
// What New comic's chips chose (the Format, Feel and Look lines under the idea, a Library book's page lines) and what the
// words ask for themselves is set here too (startSetup.ts), so the chips are the comic, never a hint. The
// Director then hears SIMPLE START: capture the story and the characters, tell it back in a few sentences, and end on the
// ONE Book card (the 'book' plan of work; workPlan.ts offerForReply puts it up with the reply), where Look, Length and
// Characters are free pickers and its button is the one Approve. The studio adds one sentence of its own: what it picked
// (pickedLine).

import { lengthOffered, shapeOpen, type BookShape } from '../../../shared/comic/bookShape.js';
import { simpleOn, styleSamplesOn } from '../../../shared/comic/capabilities.js';
import type { Card, ComicDoc, RefAsset } from '../../../shared/comic/doc.js';
import { DOC_LIMITS } from '../../../shared/comic/limits.js';
import { applyOps, type DocOp } from '../../../shared/comic/ops.js';
import { kindAsked, readStart } from '../../../shared/comic/startLines.js';
import { getStylePreset, rankPresets } from '../../../shared/comic/stylePresets.js';
import { isPlanLive } from '../../../shared/comic/workPlan.js';
import { pendingDraftOffer } from './actions/draftOffer.js';
import { presetStyleOps } from './actions/library.js';
import { turnBookShape } from './bookShapeTurn.js';
import { delegatedIdea } from './directorDraft.js';
import { drawingsPicked, isDrawing } from './refs/carried.js';
import { startFeelOps, startFormatOps, startLookOps } from './startSetup.js';
import { measureAfter } from './style/measure.js';
import { styleLooksAsk } from './styleAsk.js';
import type { StudioContext } from './types.js';
import { turnVoiceOf, type TurnVoice } from './voice.js';

/** The receipt's label for the set-up (one step, one Undo). */
export const SIMPLE_SET_UP_LABEL = 'Set up your book';

/** Words a bare greeting or a one-word ask carries: an implicit Simple start needs a little more to make a book of. */
const STORY_WORDS_MIN = 3;
/** A question to the studio ("what can you do?"), not a story: "what if …" and "a comic about …" are stories. */
const STUDIO_QUESTION_RE = /^(?:what(?! if\b)|who|how|can|could|do|does|is|are|why|where|when|which|will|would|should)\b(?![^?]*\babout\b)[^?]{0,80}\?$/i;
const wordCount = (text: string) => (text.match(/[\p{L}\p{N}]+/gu) || []).length;

/** What the Director hears on a Simple start's turn (after the summary, with the other rules). */
export const SIMPLE_START_RULE =
  'SIMPLE START: this is the first ask of a new comic. The book is already set up (its format, length, feel and look are on the receipt, with every line under their idea applied); never ask about format, length, look, names or style, and never repeat those lines. Capture the story and its characters from their words (and drawings) with the free tools (when they left the story to you, pick one small, kind story and capture that). If they named a length, a shape or a look the summary does not show, set it. If they asked for something else first (looks to choose from, a question), do that and stop. Then call propose_work_plan with kind "book" and stop: the Book card comes with your reply and its button is the one Approve. Never start a paid step yourself. Your reply is the story, told back so they can see you got it.';

/** The rule with this voice's length: who and what goes wrong, and for the longer voices what is at stake. */
export const simpleStartRule = (voice: TurnVoice['voice']): string =>
  `${SIMPLE_START_RULE} ${
    voice === 'young' || voice === 'simple'
      ? 'Two short sentences: who it is about, and what goes wrong.'
      : 'Three sentences: who it is about, what goes wrong, and what is at stake.'
  } Never a price, never "tap", never how many pages, never the name of the look: the studio says what it picked in a line of its own.`;

/** What a new comic's own words and picks asked for, as far as the studio's sentence about its picks needs it (startAsked). */
export interface StartAsked {
  /** The length they chose, on New comic or in words, as the book can have it. */
  pages?: number;
  /** The words ask for more pages than this comic can have ("15 pages"). */
  over?: { text: string; limit: number };
  /** A page number stands in the words that nothing could read: no length is claimed as the studio's own pick. */
  unread?: true;
  /** They named the kind of book themselves. */
  kind?: true;
}

/**
 * The studio's own sentence under the first story: "I picked 12 pages and Noir ink for you." Only what the studio really
 * chose: a length or a look the person named (or their own drawings) is theirs, and is not claimed. A length this comic
 * cannot have is said first, with why. With nothing picked it says what the book is, as they asked.
 */
export const pickedLine = (doc: ComicDoc, picked: StartAsked & { look?: string } = {}): string => {
  const n = doc.pages.length || Math.max(1, Math.round(doc.format.pageCount || 1));
  const pages = `${n} page${n === 1 ? '' : 's'}`;
  const look = doc.style.name?.trim();
  const byPerson = doc.format.pageCountBy === 'person';
  const asked = byPerson ? n : picked.pages;
  const over = picked.over && picked.over.limit === n && !byPerson ? `You asked for ${picked.over.text}. Your comic can have up to ${n}, so it has ${n}. ` : '';
  const ourPages = asked === undefined && !picked.unread;
  // A picture book nobody asked for by name is the studio's reading of who it is for: it is said with the rest.
  const book = doc.format.kind === 'storybook' && !picked.kind ? (ourPages ? `a ${n}-page picture book` : 'a picture book') : '';
  const ours = [...(book ? [book] : ourPages ? [pages] : []), ...(look && picked.look && doc.style.presetId === picked.look ? [look] : [])];
  if (ours.length) return `${over}I picked ${ours.join(' and ')} for you.`;
  if (over) return over.trim();
  const it = look && doc.style.lead !== 'samples' ? `${pages} in ${look}` : pages;
  return asked === n ? `${it}, as you asked.` : `${it}.`;
};

/**
 * Whether this turn is a Simple start. The voices must be on (COMIC_SIMPLE), the comic new (no pages, nothing planned,
 * no plan of work offered or running, not a handmade book), and either the message came from New comic's Simple start
 * (hint.start, or the route's delegation: `asked`) or it is the comic's first ask, with a story to make: for a young or
 * simple voice three words or a drawing (a bare "hi" is just a hello), for the others a story in their words, a script or
 * a drawing (a question about the studio, or an ask to see looks first, is answered as asked).
 */
export const simpleStartOf = (
  ctx: Pick<StudioContext, 'caps' | 'hint'>,
  doc: ComicDoc,
  tv: Pick<TurnVoice, 'voice' | 'young'>,
  turn: { text: string; images: readonly RefAsset[]; asked?: boolean }
): boolean => {
  if (!simpleOn(ctx.caps)) return false;
  if (doc.handmade || doc.pages.length || doc.planStatus !== 'none' || isPlanLive(doc.workPlan)) return false;
  const something = wordCount(turn.text) >= STORY_WORDS_MIN || turn.images.some(isDrawing) || (!!turn.text.trim() && (turn.asked || ctx.hint?.start === 'simple'));
  if (!something) return false;
  if (turn.asked || ctx.hint?.start === 'simple') return true;
  if (doc.conversation.some((m) => m.role === 'assistant')) return false;
  if (tv.young || tv.voice === 'young' || tv.voice === 'simple') return true;
  if (styleLooksAsk(turn.text)) return false;
  if (STUDIO_QUESTION_RE.test(turn.text.trim()) && !turn.images.some(isDrawing)) return false;
  return !!doc.source.script?.trim() || turn.images.some(isDrawing) || wordCount(delegatedIdea({ ...doc, conversation: [] }, turn.text)) >= STORY_WORDS_MIN;
};

/**
 * "Make me a comic" (directorDraft.ts delegatesComic) on a new comic, in any voice: the route runs it as a Simple start
 * (the Book card is the offer) instead of the Director-draft offer. Not while an approval is open (that card answers
 * first), nor beside a Book card that is up (it comes back under the message). The draft offer stays for the voices off and
 * for a comic that already went that way: a draft begun, stopped or handed back ("hands-on" is never undone by a word), or
 * its offer still waiting in the chat.
 */
export const simpleDelegationOf = (ctx: Pick<StudioContext, 'caps' | 'hint'>, doc: ComicDoc, text: string): boolean => {
  if (!simpleOn(ctx.caps) || doc.gate?.status === 'open') return false;
  if (doc.handmade || doc.pages.length || doc.planStatus !== 'none' || isPlanLive(doc.workPlan)) return false;
  const tv = turnVoiceOf(ctx, doc, { text });
  return tv.young || tv.voice === 'young' || tv.voice === 'simple' || !(doc.directorDraft || pendingDraftOffer({ doc }));
};

/** No look chosen yet: no preset, no style references, no board, nothing drafted. */
const lookOpen = (doc: ComicDoc): boolean => doc.style.status === 'empty' && !doc.style.presetId && !doc.style.refs.length && !doc.style.board;

export interface SimpleDefaults {
  ops: DocOp[];
  /** The book shape it set (null: a grown-up book keeps the comic's format). */
  shape: BookShape | null;
  /** The sample look it set, when it set one. */
  presetId?: string;
  /** That look was the studio's own pick, not one they named (pickedLine). */
  ownLook?: true;
  /** Drawings it filed as the look and the hero. */
  drawings: number;
  /** The drawings' Picked card ("Your drawing is the look, and … is the hero."), for the reply. */
  card?: Card;
}

/** A long paste or a script file is saved as the source and the message keeps only its opening (routes/comic.ts), so the
 *  lines under it are read from the source. */
const SAVED_AS_SOURCE = /saved as the source script\. Call save_source/;
const wholeStart = (doc: ComicDoc, text: string): string => (SAVED_AS_SOURCE.test(text) && doc.source.script?.trim() ? doc.source.script : text);

/** Their drawings as the hero, beside a look they picked: the card's own "Just the hero", already chosen. */
const heroOnly = (drawn: { ops: DocOp[]; card: Card }, voice: TurnVoice['voice']): { ops: DocOp[]; card: Card } => {
  const ops = drawn.ops.filter((o) => o.op !== 'style' && o.op !== 'style_lead' && !(o.op === 'ref_add' && o.owner.kind === 'style'));
  if (drawn.card.type !== 'options') return { ops, card: drawn.card };
  const pick = drawn.card.choices.find((c) => c.label === 'Just the hero');
  const plain = voice === 'young' || voice === 'simple';
  return { ops, card: { ...drawn.card, question: plain ? 'Your drawing is the hero.' : 'I used your drawing for the hero.', ...(pick ? { picked: pick.id } : {}) } };
};

/** What the start is read with: whose book it is, and the most pages it can have. */
const startReadOpts = (ctx: Pick<StudioContext, 'caps'>, tv: Pick<TurnVoice, 'voice' | 'young'>) => ({ young: tv.young || tv.voice === 'young', maxPages: ctx.caps?.maxPages ?? DOC_LIMITS.pages });

const PAGE_NUMBER_RE = /\b\d{1,3}[ -]?(?:pages|pgs)\b/i;
/** What the person asked for on a new comic, on New comic or in their own words (pickedLine). */
export const startAsked = (ctx: Pick<StudioContext, 'caps'>, doc: ComicDoc, tv: Pick<TurnVoice, 'voice' | 'young'>, text: string): StartAsked => {
  const read = readStart(wholeStart(doc, text), startReadOpts(ctx, tv));
  const pages = read.picked.pages ?? read.wrote?.pages;
  const over = read.picked.pages === undefined ? read.wrote?.limit : undefined;
  return {
    ...(pages !== undefined ? { pages } : {}),
    ...(over !== undefined ? { over: { text: read.wrote!.text, limit: over } } : {}),
    ...(pages === undefined && PAGE_NUMBER_RE.test(read.words) ? { unread: true as const } : {}),
    ...(read.picked.kind || kindAsked(read.words) ? { kind: true as const } : {})
  };
};

/**
 * The Simple start's free set-up for the comic as it stands: the format, length and feel the start chose and the
 * reader's book shape (only while the format is untouched), then the look it picked, else the drawings as the look and the hero (the same ops and Picked card a drawing gets at the end of any
 * young or simple turn, decided here so the model and the Book card already see the hero), or else the best-ranked look
 * the app has sample art for. Pure: the caller commits the ops (on the receipt). Nothing for a part already chosen.
 */
export const simpleDefaultsFor = (
  ctx: Pick<StudioContext, 'caps'>,
  doc: ComicDoc,
  tv: Pick<TurnVoice, 'voice' | 'young'>,
  text: string,
  images: readonly RefAsset[]
): SimpleDefaults => {
  const read = readStart(wholeStart(doc, text), startReadOpts(ctx, tv));
  const ops: DocOp[] = [];
  let sim = doc;
  const add = (next: DocOp[]) => {
    if (!next.length) return;
    ops.push(...next);
    sim = applyOps(sim, next);
  };
  const open = shapeOpen(doc) && !lengthOffered(doc);
  const shape = open ? turnBookShape(ctx, doc, tv, read.words) : null;
  if (open) add(startFormatOps(doc, read, shape, ctx.caps));
  add(startFeelOps(sim, read));
  // A look they picked is the look, beside drawings too: the drawings are then the hero only.
  const picked = lookOpen(sim) ? startLookOps(sim, read) : { ops: [] };
  const hasDrawings = images.some(isDrawing);
  if (picked.ops.length && (picked.presetId || !hasDrawings)) add(picked.ops);
  // Your drawings lead (style-from-drawings.md): with the flag on, the drawings the Picked card files also lead the look.
  const drawn = hasDrawings ? drawingsPicked(sim, [...images], tv.voice, { samples: styleSamplesOn(ctx.caps) }) : null;
  if (drawn) {
    const hero = picked.presetId ? heroOnly(drawn, tv.voice) : drawn;
    add(hero.ops);
    return { ops, shape, drawings: images.filter(isDrawing).length, card: hero.card, ...(picked.presetId ? { presetId: picked.presetId } : {}) };
  }
  if (picked.ops.length) return { ops, shape, drawings: 0, ...(picked.presetId ? { presetId: picked.presetId } : {}) };
  if (!lookOpen(sim)) return { ops, shape, drawings: 0 };
  const presetId = rankPresets(sim, { withSampleArt: true, ...(shape ? { audience: shape.audience } : {}) })[0];
  const preset = getStylePreset(presetId);
  if (!preset) return { ops, shape, drawings: 0 };
  add(presetStyleOps(sim, preset));
  return { ops, shape, presetId: preset.id, ownLook: true, drawings: 0 };
};

/**
 * Set the Simple start's book up now: one commit, as the Director, wrapped by `record` so the reply's receipt carries it
 * with its Undo. The caller puts `card` (drawings) on the reply. A failed set-up leaves the comic as it was.
 */
export const applySimpleDefaults = (
  ctx: Pick<StudioContext, 'caps' | 'session' | 'projectId' | 'assets' | 'track'>,
  tv: Pick<TurnVoice, 'voice' | 'young'>,
  text: string,
  images: readonly RefAsset[],
  record: (commit: () => void) => void
): SimpleDefaults | null => {
  const defaults = simpleDefaultsFor(ctx, ctx.session.doc, tv, text, images);
  if (!defaults.ops.length) return null;
  record(() => ctx.session.commit(defaults.ops, { origin: 'director', label: SIMPLE_SET_UP_LABEL }));
  // Your drawings lead: the drawings the set-up made lead are measured for free (style/measure.ts).
  measureAfter(ctx, defaults.ops);
  return defaults;
};
