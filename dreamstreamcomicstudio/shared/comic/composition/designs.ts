// LAY-4 page designs (page-compositions.md § Page designs): the one catalog of designs a comic's pages can wear, and
// how a comic's stored design (doc.pageDesign: ids and known words only) resolves to what is drawn. A design is a plate
// around the page (plate.ts): paper, margins, a running head, a page number and, for the word designs, a band of text
// under the art. It never rewrites a page's frames, balloons or drawing, so switching designs costs nothing, is
// undone exactly and is never stale.
//
// Leaf module: type-only imports from doc.ts (doc.ts reads designFrameStyle for frameStyleOf).

import type {
  CellShadow,
  ComicDoc,
  DesignFolio,
  DesignFrames,
  DesignHead,
  DesignType,
  DesignWords,
  FrameStyle,
  LineKind,
  PageDesign,
  PageDesignId,
  PanelBorderStyle,
  PaperId,
  StyleTrait
} from '../doc.js';
import { ORIGINAL_DESIGNS } from './originalDesigns.js';

/** Paper swatches (the comic's own colour, ART_SCOPE): five light papers every ink and speaker tone reads on (≥ 4.5:1). */
export const PAPER_TONES: Readonly<Record<PaperId, string>> = {
  white: '#ffffff',
  cream: '#f8f2e4',
  newsprint: '#efebe1',
  mist: '#edf1f5',
  kraft: '#eadfca'
};
export const PAPER_LABEL: Readonly<Record<PaperId, string>> = { white: 'White', cream: 'Cream', newsprint: 'Newsprint', mist: 'Mist', kraft: 'Kraft' };
/** Body text on the plate (running head, page number, story text). */
export const PLATE_INK = '#1f1d1a';
/** Quieter furniture (page number, running head). Still ≥ 4.5:1 on every paper. */
export const PLATE_INK_SOFT = '#5b544c';

/** Which faces a Type pairing letters the plate with (base faces; Cinzel heads for Book: owner decision 13 fallback). */
export interface DesignFaces {
  body: string;
  bodyWeight: number;
  head: string;
  headWeight: number;
  /** Captions under the art are set in italic where the body face has one. */
  captionItalic: boolean;
}
export const TYPE_FACES: Readonly<Record<DesignType, DesignFaces>> = {
  comic: { body: 'comic-neue', bodyWeight: 400, head: 'comic-neue', headWeight: 700, captionItalic: true },
  book: { body: 'atkinson', bodyWeight: 400, head: 'cinzel', headWeight: 600, captionItalic: true },
  editorial: { body: 'atkinson', bodyWeight: 400, head: 'special-elite', headWeight: 400, captionItalic: false },
  handwritten: { body: 'kalam', bodyWeight: 400, head: 'patrick-hand', headWeight: 400, captionItalic: false }
};
export const TYPE_LABEL: Readonly<Record<DesignType, string>> = { comic: 'Comic', book: 'Book', editorial: 'Editorial', handwritten: 'Handwritten' };
/** The balloon lettering preset each Type pairs with (one LETTERING_PRESETS list; set in the same batch as the design). */
export const TYPE_PRESET: Readonly<Record<DesignType, 'classic' | 'storybook' | 'minimal' | 'handwritten'>> = {
  comic: 'classic',
  book: 'storybook',
  editorial: 'minimal',
  handwritten: 'handwritten'
};

export const WORDS_LABEL: Readonly<Record<DesignWords, string>> = {
  balloons: 'Balloons',
  tagged_strips: 'Name-tagged lines',
  prose_under: 'Story text under',
  captions_under: 'Captions under'
};
export const FRAMES_LABEL: Readonly<Record<DesignFrames, string>> = { clean: 'Clean', brush: 'Brush', rough: 'Rough', none: 'None', soft: 'Soft edge', shadow: 'Shadow' };
export const FOLIO_LABEL: Readonly<Record<DesignFolio, string>> = { outer: 'Outer corner', center: 'Centred', none: 'None' };
export const HEAD_LABEL: Readonly<Record<DesignHead, string>> = { title: 'Book title', title_chapter: 'Title and chapter', none: 'None' };

/** One design of the catalog. Margins and band heights are fractions of the plate's WIDTH. */
export interface DesignEntry {
  id: PageDesignId;
  label: string;
  /** What a screen reader says for the card. */
  summary: string;
  paper: PaperId;
  /**
   * LAY-5: an Original's own paper colour, measured from its pages (the margins' median). Used while the person keeps
   * the design's paper; picking a paper swatch in Fine-tune replaces it. Light, like the swatches (≥ 4.5:1 for every ink).
   */
  tone?: string;
  grain: boolean;
  words: DesignWords;
  type: DesignType;
  frames: DesignFrames;
  folio: DesignFolio;
  /** Page number at the top or the bottom of the plate. */
  folioAt: 'top' | 'bottom';
  head: DesignHead;
  margin: { side: number; top: number; bottom: number };
  /** The words band under the art: kept at `min` on every page (pages stay one size), grown to `max` to fit. */
  band: { min: number; max: number };
  /** A hairline rule under the running head. */
  rule: boolean;
}

/** The catalog, in the order the sheet shows it. Classic is the page as drawn (no plate). */
export const DESIGNS: readonly DesignEntry[] = [
  {
    id: 'studio',
    label: 'Studio',
    summary: 'White paper, clean frames, balloons, a page number in the corner.',
    paper: 'white',
    grain: false,
    words: 'balloons',
    type: 'comic',
    frames: 'clean',
    folio: 'outer',
    folioAt: 'bottom',
    head: 'none',
    margin: { side: 0.05, top: 0.05, bottom: 0.07 },
    band: { min: 0, max: 0 },
    rule: false
  },
  {
    id: 'classic',
    label: 'Classic',
    summary: 'The page as drawn, edge to edge, words in balloons.',
    paper: 'white',
    grain: false,
    words: 'balloons',
    type: 'comic',
    frames: 'clean',
    folio: 'none',
    folioAt: 'bottom',
    head: 'none',
    margin: { side: 0, top: 0, bottom: 0 },
    band: { min: 0, max: 0 },
    rule: false
  },
  {
    id: 'picturebook',
    label: 'Picture book',
    summary: 'Cream paper with a little grain, soft frames, the story told under each picture.',
    paper: 'cream',
    grain: true,
    words: 'prose_under',
    type: 'book',
    frames: 'soft',
    folio: 'center',
    folioAt: 'bottom',
    head: 'none',
    margin: { side: 0.07, top: 0.07, bottom: 0.08 },
    band: { min: 0.2, max: 0.46 },
    rule: false
  },
  {
    id: 'editorial',
    label: 'Editorial strips',
    summary: 'Clean white page, the book title on top, each line set under the art with the speaker named.',
    paper: 'white',
    grain: false,
    words: 'tagged_strips',
    type: 'editorial',
    frames: 'clean',
    folio: 'outer',
    folioAt: 'bottom',
    head: 'title',
    margin: { side: 0.07, top: 0.09, bottom: 0.08 },
    band: { min: 0.12, max: 0.46 },
    rule: true
  },
  {
    id: 'story_under',
    label: 'Story text under',
    summary: 'Cream paper, title and chapter on top, the narration set as story text under the art.',
    paper: 'cream',
    grain: false,
    words: 'prose_under',
    type: 'book',
    frames: 'clean',
    folio: 'outer',
    folioAt: 'bottom',
    head: 'title_chapter',
    margin: { side: 0.075, top: 0.09, bottom: 0.085 },
    band: { min: 0.16, max: 0.46 },
    rule: true
  },
  {
    id: 'manga_margin',
    label: 'Manga margin',
    summary: 'White paper, wide margins, balloons, the page number at the top corner.',
    paper: 'white',
    grain: false,
    words: 'balloons',
    type: 'comic',
    frames: 'clean',
    folio: 'outer',
    folioAt: 'top',
    head: 'none',
    margin: { side: 0.085, top: 0.08, bottom: 0.06 },
    band: { min: 0, max: 0 },
    rule: false
  },
  {
    id: 'poster',
    label: 'Poster panorama',
    summary: 'Newsprint with grain, thin margins, captions set under the picture.',
    paper: 'newsprint',
    grain: true,
    words: 'captions_under',
    type: 'editorial',
    frames: 'clean',
    folio: 'none',
    folioAt: 'bottom',
    head: 'none',
    margin: { side: 0.035, top: 0.035, bottom: 0.045 },
    band: { min: 0.08, max: 0.34 },
    rule: false
  }
];

/** The Studio designs, then the Originals' captured designs (LAY-5, "From the Library"): one catalog. */
const BY_ID = new Map<PageDesignId, DesignEntry>([...DESIGNS, ...Object.values(ORIGINAL_DESIGNS).map((o) => o.entry)].map((d) => [d.id, d]));
export const designEntry = (id: PageDesignId): DesignEntry => BY_ID.get(id) ?? BY_ID.get('classic')!;

/** Young voices see these four, Picture book first (big cards). */
export const KIDS_DESIGN_IDS: readonly PageDesignId[] = ['picturebook', 'studio', 'classic', 'poster'];

/** A design as drawn: the entry with the person's tweaks applied. */
export interface ResolvedDesign extends DesignEntry {
  /** The stored design this resolves (what the sheet's rows show as picked). */
  stored: PageDesign;
}

/** Whether a design's words setting moves a line of this kind out of the art into the band (SFX never move). */
export const routesToBand = (words: DesignWords, kind: LineKind): boolean =>
  words !== 'balloons' && (kind === 'caption' || (words === 'tagged_strips' && (kind === 'speech' || kind === 'thought' || kind === 'whisper' || kind === 'shout')));

/**
 * About how many words the band holds on a page at the design's own (minimum) height: the writer keeps each page's
 * band lines within it so pages stay one size (Latin estimate: ~6 characters a word, half an em a character).
 */
export const bandWordBudget = (d: Pick<DesignEntry, 'words' | 'band' | 'margin'>): number => {
  if (d.words === 'balloons' || !(d.band.min > 0)) return 0;
  const px = d.words === 'prose_under' ? 25 : d.words === 'tagged_strips' ? 21 : 20;
  const lines = Math.max(1, Math.floor((d.band.min * 1000) / (px * 1.36)));
  const width = (1 - 2 * d.margin.side) * 1000 * (d.words === 'tagged_strips' ? 0.78 : 1);
  return Math.round((lines * width) / (px * 0.5 * 6));
};

// ── Panel borders trait (STY-2): when the comic's drawings lead, the frame look follows how they draw borders ──────

const traitText = (t: Pick<StyleTrait, 'value' | 'alts' | 'choice' | 'custom'>): string =>
  (t.custom && t.custom.trim()) || (typeof t.choice === 'number' && t.alts?.[t.choice]) || t.value || '';

/** The frame look a "Panel borders" trait describes (plain words in; a catalog word or undefined out). */
export const bordersLook = (text: string): DesignFrames | undefined => {
  const s = (text || '').toLowerCase();
  if (!s) return undefined;
  if (/\b(no|without)\s+(panel\s+)?(borders?|frames?|lines?)\b|borderless|frameless|unframed|open panels?/.test(s)) return 'none';
  if (/brush|painterly|ink wash/.test(s)) return 'brush';
  if (/rough|sketch|wobbl|hand[- ]?drawn|loose|uneven|scratchy/.test(s)) return 'rough';
  if (/rounded|soft/.test(s)) return 'soft';
  if (/shadow/.test(s)) return 'shadow';
  if (/clean|thin|straight|ruled|crisp|thick|bold|neat|sharp/.test(s)) return 'clean';
  return undefined;
};

/**
 * The page-design frame look a read's "Panel borders" trait describes: the first borders trait still on whose words
 * name one (clean, brush, rough, none, soft, shadow). The one entry point for the rule: designOf follows it while the
 * comic's drawings lead, and style/traits.ts re-exports it beside the other trait readers.
 */
export const bordersTrait = (profile: { traits?: readonly StyleTrait[] } | undefined): DesignFrames | undefined => {
  for (const t of profile?.traits ?? []) {
    if (t.off || t.axis !== 'borders') continue;
    const look = bordersLook(traitText(t));
    if (look) return look;
  }
  return undefined;
};

/** Whether a comic can wear a page design at all: handmade books keep their own pages; webtoon scrolls, no pages. */
export const designable = (doc: Pick<ComicDoc, 'handmade' | 'format'>): boolean => !doc.handmade && doc.format?.kind !== 'webtoon';

/** Whether a comic's words can leave the art for a band: only overlay lettering (words drawn into the picture stay). */
export const wordsCanMove = (doc: Pick<ComicDoc, 'format'>): boolean => doc.format?.lettering !== 'in_art';

/**
 * The design a comic's pages are drawn with, or null for the page as drawn (no design, Classic, a handmade book, a
 * webtoon). Tweaks override the entry; when the drawings lead and the person picked no frame look, the Panel
 * borders trait chooses it. A book whose words are drawn into the picture keeps them there (words = balloons).
 */
export function designOf(doc: Pick<ComicDoc, 'pageDesign' | 'handmade' | 'format' | 'style'>): ResolvedDesign | null {
  const stored = doc.pageDesign;
  if (!stored || stored.id === 'classic' || !designable(doc)) return null;
  const base = BY_ID.get(stored.id);
  if (!base) return null;
  const led = doc.style?.lead === 'samples' ? bordersTrait(doc.style.profile) : undefined;
  return {
    ...base,
    paper: stored.paper ?? base.paper,
    // A paper picked in Fine-tune is that swatch; the Original's measured tone stays only with its own paper.
    tone: stored.paper ? undefined : base.tone,
    grain: stored.grain ?? base.grain,
    words: wordsCanMove(doc) ? (stored.words ?? base.words) : 'balloons',
    type: stored.type ?? base.type,
    frames: stored.frames ?? led ?? base.frames,
    folio: stored.folio ?? base.folio,
    head: stored.head ?? base.head,
    stored
  };
}

/** The design as stored for readers: the resolved frame look written down (a public copy has no style read), and no
 *  page number when the person switched numbers off for the whole book. */
export const publicPageDesign = (doc: Pick<ComicDoc, 'pageDesign' | 'handmade' | 'format' | 'style' | 'book'>): PageDesign | undefined => {
  const d = designOf(doc);
  if (!d) return undefined;
  const { letteringBefore: _studioOnly, ...stored } = d.stored; // the lettering Classic puts back is the studio's own
  return { ...stored, frames: d.frames, ...(doc.book?.pageNumbers === false ? { folio: 'none' as const } : {}) };
};

// ── Page numbers ─────────────────────────────────────────────────────────────────────────────────────────────────

type NumberedDoc = Pick<ComicDoc, 'pageDesign' | 'handmade' | 'format' | 'style' | 'book'>;

/** Whether this kind of comic has pages to number: not a webtoon (one scroll), a strip, or a handmade book. */
export const numberable = (doc: Pick<ComicDoc, 'handmade' | 'format'>): boolean => designable(doc) && doc.format?.kind !== 'strip';

/** Page numbers switched on by the person (or by a new comic's start): they show with or without a page design. */
const numbersOn = (doc: NumberedDoc): boolean => doc.book?.pageNumbers === true && numberable(doc);

/** Whether the pages show their number now: the book's switch, else what the page design does. */
export const pageNumbersShown = (doc: NumberedDoc): boolean =>
  numbersOn(doc) || (doc.book?.pageNumbers !== false && (designOf(doc)?.folio ?? 'none') !== 'none');

/**
 * Whether the pages are drawn on a plate (plate.ts platePage gives one): a page design, or page numbers on. Every
 * export asks this, never "is there a page design?", or the number would be missing from the file.
 */
export const wearsPlate = (doc: NumberedDoc): boolean => !!designOf(doc) || numbersOn(doc);

/** The colour a resolved design's paper is drawn in: the Original's measured tone, else the swatch. */
export const paperTone = (d: Pick<DesignEntry, 'paper' | 'tone'>): string => d.tone ?? PAPER_TONES[d.paper] ?? '#ffffff';

/** What a design's frame look draws: border width, colour, corner radius, procedural look and an optional shadow. */
export interface DesignFrameLook {
  style: FrameStyle;
  border: PanelBorderStyle;
  shadow?: CellShadow;
}
const INK = '#111111';
const FRAME_LOOKS: Readonly<Record<DesignFrames, { border: number; radius: number; look: PanelBorderStyle; shadow?: CellShadow }>> = {
  clean: { border: 0.004, radius: 0, look: 'clean' },
  brush: { border: 0.007, radius: 0, look: 'brush' },
  rough: { border: 0.005, radius: 0, look: 'rough' },
  none: { border: 0, radius: 0, look: 'clean' },
  soft: { border: 0.003, radius: 0.018, look: 'clean' },
  shadow: { border: 0.003, radius: 0, look: 'clean', shadow: { dx: 0.006, dy: 0.008, color: '#c9c1b3' } }
};

/** The frame look of a resolved design (gutter and margin stay the page defaults: stored frames are never moved). */
export const designFrameLook = (d: Pick<ResolvedDesign, 'frames' | 'paper' | 'tone'>): DesignFrameLook => {
  const f = FRAME_LOOKS[d.frames] ?? FRAME_LOOKS.clean;
  return {
    style: { gutter: 0.02, margin: 0.02, border: f.border, color: INK, bg: paperTone(d), radius: f.radius },
    border: f.look,
    ...(f.shadow ? { shadow: { ...f.shadow } } : {})
  };
};

/** frameStyleOf's design step: the design's frame style, or undefined without a design. */
export const designFrameStyle = (doc: Pick<ComicDoc, 'pageDesign' | 'handmade' | 'format' | 'style'> | undefined): FrameStyle | undefined => {
  if (!doc) return undefined;
  const d = designOf(doc);
  return d ? designFrameLook(d).style : undefined;
};

/** The stored design a card or row writes: the entry's id plus only the tweaks that differ from that entry. */
export const designWith = (id: PageDesignId, tweaks: Omit<PageDesign, 'id'> = {}): PageDesign => {
  const base = designEntry(id);
  const out: PageDesign = { id };
  // An Original's measured tone is its own paper: a swatch picked on it is kept, its nearest swatch too.
  if (tweaks.paper && (tweaks.paper !== base.paper || base.tone)) out.paper = tweaks.paper;
  if (typeof tweaks.grain === 'boolean' && tweaks.grain !== base.grain) out.grain = tweaks.grain;
  if (tweaks.words && tweaks.words !== base.words) out.words = tweaks.words;
  if (tweaks.type && tweaks.type !== base.type) out.type = tweaks.type;
  if (tweaks.frames && tweaks.frames !== base.frames) out.frames = tweaks.frames;
  if (tweaks.folio && tweaks.folio !== base.folio) out.folio = tweaks.folio;
  if (tweaks.head && tweaks.head !== base.head) out.head = tweaks.head;
  if (tweaks.letteringBefore) out.letteringBefore = tweaks.letteringBefore;
  return out;
};

/** The design a new comic starts with when composed pages are on: Picture book for storybooks and kids, else Studio. */
export const defaultDesignFor = (doc: Pick<ComicDoc, 'handmade' | 'format'>, opts: { composed: boolean; kids: boolean }): PageDesign | undefined => {
  if (!opts.composed || !designable(doc)) return undefined;
  if (doc.format?.kind === 'strip') return undefined;
  return { id: opts.kids || doc.format?.kind === 'storybook' ? 'picturebook' : 'studio' };
};
