// The Cast & look and Storyboard steps' view model (pure, tested): the cover's figures and who they are, the name chips,
// the cast cards (the artist's own drawing, a pick, or "drawn the way the cover draws people"), the look card, the
// Storyboard button and its line, the plan cards with the child's exact words, and the badge. Every price is worded
// through the studio's CostFormat (a governed person never sees a dollar); the quote is the server's own function.

import type { CharacterLook, ComicDoc, LineKind } from '../../../shared/comic/doc';
import { currentFlat, photoById } from '../../../shared/comic/handmade/book';
import { castIdOfName, castPlanOf, propIdOf, speakerCastId, type CastEntry } from '../../../shared/comic/handmade/cast';
import { quoteHandmadePlan, type HandmadePlanQuote } from '../../../shared/comic/handmade/planQuote';
import { storyPhotos } from '../../../shared/comic/handmade/reading';
import { buildSource, type SourceBook } from '../../../shared/comic/handmade/source';
import { familyPickedLook, HANDMADE_LOOK_NAME, HANDMADE_LOOK_WORDS } from '../../../shared/comic/handmade/style';
import type { Box1000, HandmadeBook } from '../../../shared/comic/handmade/types';
import { badgeOf, coverageOf, PLAN_LENGTH_LABELS, PLAN_LENGTHS, segmentAt, type PlanLength } from '../../../shared/comic/handmade/verbatim';
import { HANDMADE_PRESET_ID } from '../../../shared/comic/stylePresets';
import { amountInSentence } from '../../../services/costDisplay';
import type { CostFormat } from '../conversation/cost';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ── The cover's figures ──────────────────────────────────────────────────────

export interface FigureView {
  id: string;
  box: Box1000;
  /** 0-based hue slot (hueChip): tells the figures apart, never says anything on its own. */
  hue: number;
  /** "Pip", or "Person 1" / "Thing 2" until someone is named. */
  label: string;
  named: boolean;
  characterId?: string;
  thing: boolean;
  /** A box the family drew on the cover ("Add a box"): a pick, named and moved through it. */
  pickId?: string;
}

/** The cover's people and things, numbered in reading order, each with its tint slot. */
export const figuresOf = (doc: Pick<ComicDoc, 'cast'>, book: HandmadeBook | undefined): FigureView[] => {
  const cover = book?.cover;
  if (!cover) return [];
  const nameOf = (id?: string) => (id ? doc.cast.find((c) => c.id === id)?.name : undefined);
  const people = cover.figures.map((f, i): FigureView => {
    const name = nameOf(f.characterId);
    return { id: f.id, box: f.box, hue: i % 7, label: name ?? `Person ${i + 1}`, named: !!name, ...(f.characterId ? { characterId: f.characterId } : {}), thing: f.kind === 'object' };
  });
  const things = cover.objects.map((o, i): FigureView => {
    const id = propIdOf(o.id);
    const name = nameOf(id);
    return { id: o.id, box: o.box, hue: (people.length + i) % 7, label: name ?? o.name, named: !!name, ...(name ? { characterId: id } : {}), thing: true };
  });
  // Boxes the family drew on the cover around someone the read missed.
  const drawnHere = (book?.picks ?? []).filter((p) => p.photoId === book?.coverPhotoId && p.kind === 'figure' && p.characterId);
  const added = drawnHere.map((p, i): FigureView => {
    const name = nameOf(p.characterId) ?? 'Someone';
    return { id: p.id, box: p.box, hue: (people.length + things.length + i) % 7, label: name, named: true, characterId: p.characterId!, thing: false, pickId: p.id };
  });
  return [...people, ...things, ...added];
};

export interface NameChip {
  /** The cast id the chip names. */
  castId: string;
  name: string;
  /** A cast member already (else the tap creates them with this name). */
  exists: boolean;
}

/** "Who's this?": the people found in the words, then the rest of the cast (never a thing). */
export const nameChipsOf = (doc: Pick<ComicDoc, 'cast'>, book: HandmadeBook | undefined): NameChip[] => {
  const out = new Map<string, NameChip>();
  for (const n of book?.names ?? []) {
    const castId = castIdOfName(n.id);
    out.set(castId, { castId, name: doc.cast.find((c) => c.id === castId)?.name ?? n.name, exists: doc.cast.some((c) => c.id === castId) });
  }
  for (const c of doc.cast) if (!out.has(c.id) && (c.kind ?? 'person') !== 'object') out.set(c.id, { castId: c.id, name: c.name, exists: true });
  return [...out.values()];
};

/** The cast id for a name typed into "Someone else" (stable for the same name). */
export const castIdForTypedName = (name: string): string => castIdOfName(`n_${name.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'someone'}`);

/** A figure's box as CSS that shows just that region of the cover (an instant thumbnail before the crop lands). */
export const boxCrop = (box: Box1000): { backgroundSize: string; backgroundPosition: string } => {
  const [x, y, w, h] = box;
  const pos = (v: number, size: number) => (size >= 1000 ? 0 : (v / (1000 - size)) * 100);
  return { backgroundSize: `${(1000 / Math.max(1, w)) * 100}% ${(1000 / Math.max(1, h)) * 100}%`, backgroundPosition: `${pos(x, w)}% ${pos(y, h)}%` };
};

/** A box moved (dx, dy) and resized (dw, dh), in per-mille, kept on the page and at least 4 % a side. */
export const nudgeBox = (box: Box1000, d: { dx?: number; dy?: number; dw?: number; dh?: number }): Box1000 => {
  const w = Math.max(40, Math.min(1000, box[2] + (d.dw ?? 0)));
  const h = Math.max(40, Math.min(1000, box[3] + (d.dh ?? 0)));
  const x = Math.max(0, Math.min(1000 - w, box[0] + (d.dx ?? 0)));
  const y = Math.max(0, Math.min(1000 - h, box[1] + (d.dy ?? 0)));
  return [Math.round(x), Math.round(y), Math.round(w), Math.round(h)];
};

/** The box with one corner dragged to (px, py) per-mille: 0 top-left, 1 top-right, 2 bottom-right, 3 bottom-left. */
export const dragCorner = (box: Box1000, corner: 0 | 1 | 2 | 3, px: number, py: number): Box1000 => {
  let x0 = box[0];
  let y0 = box[1];
  let x1 = box[0] + box[2];
  let y1 = box[1] + box[3];
  const cx = Math.max(0, Math.min(1000, px));
  const cy = Math.max(0, Math.min(1000, py));
  if (corner === 0 || corner === 3) x0 = Math.min(cx, x1 - 40);
  else x1 = Math.max(cx, x0 + 40);
  if (corner === 0 || corner === 1) y0 = Math.min(cy, y1 - 40);
  else y1 = Math.max(cy, y0 + 40);
  return [Math.round(x0), Math.round(y0), Math.round(x1 - x0), Math.round(y1 - y0)];
};

// ── The cast cards ───────────────────────────────────────────────────────────

/** The look fields a family can fix on a card (the cover read fills them). */
export const LOOK_FIELDS: readonly { key: keyof CharacterLook; label: string }[] = [
  { key: 'hair', label: 'Hair' },
  { key: 'outfit', label: 'Clothes' },
  { key: 'palette', label: 'Colours' },
  { key: 'marks', label: 'Always has' }
];

export interface CastCardView {
  characterId: string;
  name: string;
  thing: boolean;
  /** cover / pick: the artist's own drawing; words: drawn the way the cover draws people. */
  from: CastEntry['drawing']['from'];
  /** The crop the build adopted (their sheet), once it is there. */
  cropPath?: string;
  /** Before the crop lands: the photo and box to show. */
  pending?: { path: string; box: Box1000 };
  /** The figure on the cover it came from (FLIP origin). */
  figureId?: string;
  /** The pick it came from ("Pick another" replaces it; "Use the cover's way" removes it). */
  pickId?: string;
  look: CharacterLook;
  /** The story's own words about them (a name only in the words). */
  storyWords?: string;
  /** The line the card says. */
  note: string;
}

/** The activity line of the cast build (server handmade/build.ts BUILD_ACTIVITY): "Getting the cast ready…". */
export const BUILD_ACTIVITY_LABEL = 'Getting the cast ready';

export const ARTWORK_LINE = 'Drawn by the artist: used exactly as drawn';
export const WORDS_LINE = "We'll draw them the way the cover draws people";
/** A drawing snapped or picked whose photo is still being straightened (the build cuts it as soon as it is). */
export const STRAIGHTENING_LINE = 'Straightening the drawing…';

/** Every cast card of the book, in the cast plan's order (the cover's figures first). */
export const castCardsOf = (doc: Pick<ComicDoc, 'cast'>, book: HandmadeBook | undefined, src?: SourceBook): CastCardView[] => {
  if (!book?.text?.confirmedAt) return [];
  const source = src ?? buildSource(book);
  const cover = photoById(book, book.coverPhotoId);
  const coverFlat = currentFlat(cover);
  return castPlanOf(doc, book, source).map((e): CastCardView => {
    const c = doc.cast.find((x) => x.id === e.characterId);
    const crop = c?.artSource === 'artwork' ? c.sheet.asset?.path : undefined;
    const look = { ...e.look, ...(c?.look ?? {}) };
    const base = { characterId: e.characterId, name: c?.name ?? e.name, thing: e.kind === 'object', from: e.drawing.from, look };
    if (e.drawing.from === 'words') {
      const said = /^In the story: /.test(e.look.summary) ? e.look.summary.replace(/^In the story: /, '') : undefined;
      return { ...base, note: WORDS_LINE, ...(said ? { storyWords: said } : {}) };
    }
    const flat = e.drawing.from === 'cover' ? coverFlat : currentFlat(photoById(book, e.drawing.pick.photoId));
    const box = e.drawing.from === 'cover' ? e.drawing.figure.box : e.drawing.pick.box;
    return {
      ...base,
      // Said only once it is true or about to be: a drawing still being straightened says so.
      note: crop || flat ? ARTWORK_LINE : STRAIGHTENING_LINE,
      ...(crop ? { cropPath: crop } : flat ? { pending: { path: flat.path, box } } : {}),
      // A box drawn on the cover glides out of the cover too (its pick id is its box's id there).
      ...(e.drawing.from === 'cover' ? { figureId: e.drawing.figure.id } : { pickId: e.drawing.pick.id, ...(e.drawing.pick.photoId === book.coverPhotoId ? { figureId: e.drawing.pick.id } : {}) })
    };
  });
};

/** Photos a figure can be boxed on: the cover (a figure the read missed), the story pages and drawings snapped. */
export const pickablePhotosOf = (book: HandmadeBook | undefined): { photoId: string; path: string; label: string }[] => {
  if (!book) return [];
  const story = storyPhotos(book);
  const out: { photoId: string; path: string; label: string }[] = [];
  const cover = currentFlat(photoById(book, book.coverPhotoId));
  if (cover && book.coverPhotoId) out.push({ photoId: book.coverPhotoId, path: cover.path, label: 'The cover' });
  story.forEach((p, i) => {
    const flat = currentFlat(p);
    if (flat) out.push({ photoId: p.id, path: flat.path, label: `Page ${i + 1}` });
  });
  for (const p of book.photos) {
    if (p.role !== 'other' && p.role !== 'drawing') continue;
    if (story.includes(p)) continue;
    const flat = currentFlat(p);
    if (flat) out.push({ photoId: p.id, path: flat.path, label: 'A drawing' });
  }
  return out;
};

// ── The look card ────────────────────────────────────────────────────────────

export interface LookView {
  /** drawn: the cover's own look; other: the family picked another look; none: a book with no drawings. */
  kind: 'drawn' | 'other' | 'none' | 'waiting';
  name: string;
  words: string;
  boardPath?: string;
  palette: string[];
}

export const lookOf = (doc: Pick<ComicDoc, 'style'>, book: HandmadeBook | undefined): LookView => {
  const style = doc.style;
  // The family's own pick (the build leaves it too: one rule, shared/comic/handmade/style.ts).
  if (familyPickedLook(doc, book)) return { kind: 'other', name: style.name ?? 'Another look', words: 'Your pick', palette: style.palette ?? [], ...(style.board ? { boardPath: style.board.path } : {}) };
  if (style.presetId === HANDMADE_PRESET_ID && style.board) return { kind: 'drawn', name: HANDMADE_LOOK_NAME, words: HANDMADE_LOOK_WORDS, boardPath: style.board.path, palette: (book?.hand?.palette ?? style.palette ?? []).slice(0, 8) };
  // Nothing to take the look from (no cover drawings, no cover at all, or a cover nobody could read) once the build
  // ran: pick a look, or snap a drawing for it. A drawing snapped for the look is on its way: getting it ready.
  const coverDrawn = (book?.cover?.figures.length ?? 0) + (book?.cover?.objects.length ?? 0) > 0 && !!currentFlat(photoById(book, book?.coverPhotoId));
  const snapped = (book?.picks ?? []).some((p) => p.kind === 'look');
  if (book?.build && !coverDrawn && !snapped) return { kind: 'none', name: 'Pick a look', words: 'The book has no drawings to take the look from.', palette: [] };
  return { kind: 'waiting', name: HANDMADE_LOOK_NAME, words: HANDMADE_LOOK_WORDS, palette: (book?.hand?.palette ?? []).slice(0, 8) };
};

// ── The Storyboard button ────────────────────────────────────────────────────

export interface PlanBar {
  label: string | null;
  spoken: string | null;
  disabled: boolean;
  quote: HandmadePlanQuote | null;
  /** Why it cannot be made yet, in words. */
  blocked: string | null;
  /** The pages it will plan. */
  pages: number;
  replan: boolean;
}

const priceWords = (cost: CostFormat, usd: number) => (cost.governed ? amountInSentence(cost.approx(usd)) : usd > 0 && usd < 0.01 ? 'under $0.01' : `about ${cost.exact(usd)}`);

/** "Make the storyboard · ≈1% of your usage", or "Re-plan with 12 pages · ≈1%" once a length was picked over a plan. */
export const planBarOf = (doc: Pick<ComicDoc, 'handmade' | 'pages'>, opts: { byok: boolean; cost: CostFormat; length?: PlanLength | null }): PlanBar => {
  const none: PlanBar = { label: null, spoken: null, disabled: true, quote: null, blocked: null, pages: 0, replan: false };
  const book = doc.handmade;
  if (!book) return none;
  const base = quoteHandmadePlan(doc, { byok: opts.byok });
  // Pages are drawn: the storyboard is never made again (the server refuses), so no re-plan is offered.
  if (doc.pages.some((p) => !!p.render.asset?.path || p.render.history.length > 0)) return { ...none, quote: base, pages: base.pages };
  const pages = opts.length ? base.options[opts.length] : base.pages;
  const quote = opts.length ? quoteHandmadePlan(doc, { byok: opts.byok, pages }) : base;
  if (quote.blocked) return { ...none, quote, blocked: quote.blocked };
  const hasPlan = doc.pages.length > 0;
  const replan = hasPlan && !!opts.length;
  if (hasPlan && !replan) return { ...none, quote, pages };
  const price = priceWords(opts.cost, quote.estimate.usd);
  const label = replan ? `Re-plan with ${plural(pages, 'page')} · ${opts.cost.governed ? price : opts.cost.approx(quote.estimate.usd)}` : `Make the storyboard · ${price}`;
  return { label, spoken: `${replan ? `Re-plan with ${plural(pages, 'page')}` : 'Make the storyboard'}, ${opts.cost.spoken(quote.estimate.usd)}`, disabled: false, quote, blocked: null, pages, replan };
};

export const lengthOptionsOf = (doc: Pick<ComicDoc, 'handmade' | 'pages'>): { value: PlanLength; label: string; pages: number }[] => {
  // No length to pick once a page is drawn (nothing re-plans then).
  if (!doc.handmade || doc.pages.some((p) => !!p.render.asset?.path || p.render.history.length > 0)) return [];
  const q = quoteHandmadePlan(doc, { byok: false });
  return PLAN_LENGTHS.map((l) => ({ value: l, label: `${PLAN_LENGTH_LABELS[l]} · ${q.options[l]}`, pages: q.options[l] }));
};

// ── The plan cards ───────────────────────────────────────────────────────────

export interface PlanLineView {
  id: string;
  kind: LineKind;
  text: string;
  speakerId?: string;
  speakerName?: string;
  /** The line letters the book's own words (its src). */
  bound: boolean;
  /** Who the book says these words (its source segment's speaker, as a cast id): "Make it a balloon" gives it them. */
  sourceSpeakerId?: string;
  /** The first and last line of its panel (a move to the panel before or after keeps the words in order only then). */
  first: boolean;
  last: boolean;
  /** Words in it (a balloon of two words or more can be split). */
  words: number;
}
export interface PlanPanelView {
  id: string;
  n: number;
  description: string;
  castNames: string[];
  lines: PlanLineView[];
}
export interface PlanPageView {
  id: string;
  n: number;
  panels: PlanPanelView[];
}

export interface StoryboardView {
  pages: PlanPageView[];
  badge: { text: string; note?: string; ok: boolean } | null;
  /** The last plan card says it was arranged simply. */
  simply: boolean;
}

export const LINE_KIND_WORDS: Readonly<Record<LineKind, string>> = { speech: 'Balloon', thought: 'Thought', whisper: 'Whisper', shout: 'Shout', caption: 'Caption', sfx: 'Sound' };

export const storyboardOf = (doc: Pick<ComicDoc, 'pages' | 'cast' | 'handmade' | 'conversation'>): StoryboardView => {
  const name = (id?: string) => (id ? doc.cast.find((c) => c.id === id)?.name : undefined);
  const book = doc.handmade;
  const src = book ? buildSource(book) : undefined;
  const sourceSpeaker = (from: number | undefined): string | undefined => {
    if (!src || !book || from === undefined) return undefined;
    const seg = segmentAt(src, from);
    return seg?.kind === 'speech' ? speakerCastId(doc, book, seg.speakerId) : undefined;
  };
  const pages = [...doc.pages]
    .sort((a, b) => a.n - b.n)
    .map((p): PlanPageView => ({
      id: p.id,
      n: p.n,
      panels: p.panels.map((pan) => ({
        id: pan.id,
        n: pan.n,
        description: pan.action,
        castNames: pan.castIds.map((id) => name(id)).filter((n): n is string => !!n),
        lines: pan.lines.map((l, i) => {
          const said = sourceSpeaker(l.src?.from);
          return {
            id: l.id,
            kind: l.kind,
            text: l.text,
            ...(l.speakerId ? { speakerId: l.speakerId, ...(name(l.speakerId) ? { speakerName: name(l.speakerId) } : {}) } : {}),
            bound: !!l.src,
            ...(said ? { sourceSpeakerId: said } : {}),
            first: i === 0,
            last: i === pan.lines.length - 1,
            words: l.text.split(/\s+/).filter(Boolean).length
          };
        })
      }))
    }));
  const card = [...doc.conversation].reverse().flatMap((m) => [...(m.cards ?? [])].reverse()).find((c) => c.type === 'handmade_plan') as { arranged?: 'simply'; tags?: 'drop'; spelling?: 'tidy' } | undefined;
  const coverage = src ? coverageOf(doc, src) : null;
  return { pages, badge: coverage ? badgeFor(coverage, book, card) : null, simply: card?.arranged === 'simply' };
};

/**
 * The badge, honest about why words differ: the word choices changed since the plan (spelling, speech tags) ask for a
 * re-plan rather than count every shifted word; a word fixed in Check waits for the words to be confirmed again.
 */
const badgeFor = (coverage: NonNullable<ReturnType<typeof coverageOf>>, book: HandmadeBook | undefined, card: { arranged?: 'simply'; tags?: 'drop'; spelling?: 'tidy' } | undefined): StoryboardView['badge'] => {
  const text = book?.text;
  if (card && text && ((card.tags ?? 'keep') !== text.tags || (card.spelling ?? 'as_written') !== text.spelling)) {
    return { text: 'Re-plan to use your new choices', note: 'The spelling or the speech tags changed since this storyboard was made.', ok: false };
  }
  const badge = badgeOf(coverage, card?.arranged);
  if (book?.refill && Object.keys(book.refill).length) return { ...badge, note: 'Confirm the words again in Check to use your fixes.' };
  return badge;
};

/** A line split at word `at` (1..words-1): the two halves' text and source ranges, the source's own words only. */
export const splitLineAt = (src: SourceBook, line: { text: string; src?: { segmentId: string; from: number; to: number } }, at: number): { first: { text: string; src?: { segmentId: string; from: number; to: number } }; second: { text: string; src?: { segmentId: string; from: number; to: number } } } | null => {
  if (line.src) {
    const { from, to, segmentId } = line.src;
    const cut = from + at;
    if (cut <= from || cut >= to) return null;
    return {
      first: { text: src.tokens.slice(from, cut).join(' '), src: { segmentId, from, to: cut } },
      second: { text: src.tokens.slice(cut, to).join(' '), src: { segmentId, from: cut, to } }
    };
  }
  const words = line.text.split(/\s+/).filter(Boolean);
  if (at <= 0 || at >= words.length) return null;
  return { first: { text: words.slice(0, at).join(' ') }, second: { text: words.slice(at).join(' ') } };
};
