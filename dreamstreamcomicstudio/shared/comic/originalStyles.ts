// The Studio Originals as looks (docs/features/style-from-drawings.md § Studio Originals as looks): for each of the nine
// publishable books, 2-3 content-light crops of its own pages (a setting, a prop, a texture; never a face, a figure or
// lettering), chosen by a person from every page, and the book's look in plain words (medium, finish, colour, traits,
// what it never does, one line). The numbers (each page's sha256, each crop's measured fingerprint, the kit's centre and
// palette) are generated into originalStyles.data.ts by scripts/ops/originalStyleKits.ts ($0, local sharp), so a crop
// that no longer matches its page fails closed. Held books (Tide, Bubble) are never kits: their titles answer "That
// Studio Original isn't out yet." with the closest published one.
//
// Words describe the medium, never a maker (traits.ts bannedWords). The titles are our own: they are exempt from the
// artist/brand refusal (kitTitleIn), the one exemption LAY-5 reuses.

import type { Box1000 } from './handmade/types.js';
import type { StyleFingerprint, StyleMeasure, StyleOriginalLook, StyleReadFinish, StyleReadMedium, StyleTrait, TraitAxis } from './doc.js';
import { ORIGINAL_SLUGS, PUBLISHABLE_ORIGINAL_KEYS, type OriginalKey } from './originals.js';
import { ORIGINAL_STYLE_DATA } from './originalStyles.data.js';

export type PublishableOriginalKey = (typeof PUBLISHABLE_ORIGINAL_KEYS)[number];
export type HeldOriginalKey = Exclude<OriginalKey, PublishableOriginalKey>;

/** What a crop shows (its alt text names it: "Texture: cut paper"). */
export type KitCropWhat = 'setting' | 'prop' | 'texture';

export interface OriginalKitCrop {
  /** The story page (pNN.webp in the bundle). */
  page: number;
  /** The page file's sha256 (generated): a crop of a changed page is refused. */
  sha256: string;
  /** [x, y, w, h] in thousandths of the page. */
  box: Box1000;
  what: KitCropWhat;
  /** Alt text: the trait it shows ("Texture: bark with wrapped graft tags"), never a character. */
  alt: string;
  /** The crop's measured fingerprint (generated). */
  fp: StyleFingerprint;
  /** The crop's size in source pixels (generated). */
  w: number;
  h: number;
}

export interface OriginalKitTrait {
  axis: TraitAxis;
  value: string;
  alts: string[];
}

export interface OriginalKitProfile {
  medium: StyleReadMedium;
  finish: StyleReadFinish;
  colour: 'full' | 'limited' | 'bw';
  traits: OriginalKitTrait[];
  never: string[];
  summary: string;
  /** ≤ 8 measured colours of the crops (generated). */
  palette: string[];
}

export interface OriginalStyleKit {
  key: PublishableOriginalKey;
  title: string;
  crops: OriginalKitCrop[];
  profile: OriginalKitProfile;
  /** The crops' mean measures and palette (generated): the kit as one fingerprint, for closestLooks. */
  fp: StyleFingerprint;
  /** A small picture of the look for tiles and notes (public/assets/original-looks, generated from the crop closest to 4:3). */
  thumb: string;
}

/** The smallest crop a kit may hold: its long side in source pixels. */
export const KIT_CROP_MIN_PX = 480;

type KitWords = {
  title: string;
  crops: { page: number; box: [x0: number, y0: number, x1: number, y1: number]; what: KitCropWhat; alt: string }[];
  profile: Omit<OriginalKitProfile, 'palette'>;
};

const t = (axis: TraitAxis, value: string, ...alts: string[]): OriginalKitTrait => ({ axis, value, alts });

/** The person-chosen crops (corners in thousandths) and the words, per book. */
const KIT_WORDS: Record<PublishableOriginalKey, KitWords> = {
  orchard: {
    title: 'The Last Orchard on Six',
    crops: [
      { page: 12, box: [70, 700, 950, 925], what: 'setting', alt: 'Setting: a glass-roofed hall of open doors' },
      { page: 5, box: [345, 372, 930, 508], what: 'texture', alt: 'Texture: bark with wrapped graft tags' }
    ],
    profile: {
      medium: 'ink_pen',
      finish: 'clean',
      colour: 'full',
      traits: [
        t('lines', 'fine, even ink contours, never broken', 'slightly bolder outlines', 'thinner hairlines'),
        t('colour', 'flat turquoise, ochre and bone', 'warmer ochres', 'cooler turquoise'),
        t('fill', 'flat colour with almost no shading', 'a little soft shading'),
        t('backgrounds', 'detailed, airy architecture', 'simpler rooms'),
        t('space', 'wide, cinematic tiers', 'tighter close-ups')
      ],
      never: ['heavy cross-hatching', 'painterly gradients'],
      summary: 'Clear, even ink lines with flat turquoise and ochre colour'
    }
  },
  fox: {
    title: 'The Fox Who Borrowed Tomorrow',
    crops: [
      { page: 6, box: [130, 700, 870, 830], what: 'prop', alt: 'Prop: porcelain cups on an old wooden table' },
      { page: 4, box: [120, 25, 550, 350], what: 'texture', alt: 'Texture: brass gears and filigree' }
    ],
    profile: {
      medium: 'watercolour',
      finish: 'painterly',
      colour: 'full',
      traits: [
        t('lines', 'loose brush ink, thick to thin', 'finer ink lines', 'bolder brush strokes'),
        t('colour', 'moss green, vermilion and brass', 'softer greens', 'more vermilion'),
        t('fill', 'soft washes that pool at the edges', 'flatter washes'),
        t('texture', 'warm paper grain showing through', 'smoother paper'),
        t('space', 'generous, quiet pauses', 'busier scenes')
      ],
      never: ['hard digital edges', 'neon colour'],
      summary: 'Brush ink and soft watercolour washes on warm paper'
    }
  },
  'table-nine': {
    title: 'Table Nine Is Missing',
    crops: [
      { page: 1, box: [385, 355, 975, 600], what: 'setting', alt: 'Setting: diner chairs on a checkered floor' },
      { page: 4, box: [440, 372, 970, 455], what: 'prop', alt: 'Prop: a star-topped table with chrome trim' }
    ],
    profile: {
      medium: 'paint',
      finish: 'clean',
      colour: 'full',
      traits: [
        t('lines', 'confident dark outlines with rounded ends', 'thinner outlines'),
        t('colour', 'coral, cobalt, marigold and teal', 'softer pastels', 'more cobalt'),
        t('fill', 'flat gouache with halftone shadows', 'flat gouache only'),
        t('texture', 'printed halftone dots', 'smooth paint'),
        t('shapes', 'chunky mid-century shapes', 'rounder shapes')
      ],
      never: ['photographic lighting', 'muted greys'],
      summary: 'Mid-century gouache cartoons with halftone shadows'
    }
  },
  harbor: {
    title: 'The Harbor That Listened',
    crops: [
      { page: 4, box: [230, 690, 920, 830], what: 'prop', alt: 'Prop: a bowl of buttons on blue felt' },
      { page: 14, box: [440, 30, 955, 128], what: 'setting', alt: 'Setting: stepped rooftops and bunting' }
    ],
    profile: {
      medium: 'mixed',
      finish: 'clean',
      colour: 'full',
      traits: [
        t('lines', 'brush-drawn outlines, a little rough', 'cleaner outlines'),
        t('colour', 'ultramarine, marigold and vermilion on warm paper', 'more marigold', 'deeper blues'),
        t('fill', 'flat ink layers, slightly off-register', 'neatly registered layers'),
        t('texture', 'grainy printed ink', 'smoother ink'),
        t('space', 'wide panoramic panels', 'closer framing')
      ],
      never: ['smooth gradients', 'glossy highlights'],
      summary: 'Grainy layered print colour in ultramarine and marigold'
    }
  },
  margin: {
    title: 'The Girl in the Margin',
    crops: [
      { page: 18, box: [230, 620, 900, 880], what: 'texture', alt: 'Texture: a tea ring on paper and wood grain' },
      { page: 20, box: [130, 560, 480, 930], what: 'prop', alt: 'Prop: an easel above pencil studies' }
    ],
    profile: {
      medium: 'screentone',
      finish: 'clean',
      colour: 'bw',
      traits: [
        t('lines', 'crisp brush ink, fine to bold', 'finer pen lines'),
        t('colour', 'black and white only', 'soft grey tones'),
        t('fill', 'engraved screentones and hatching', 'lighter screentones'),
        t('texture', 'fine dot screens and paper grain', 'smoother greys'),
        t('space', 'open white paper', 'denser pages')
      ],
      never: ['any colour', 'soft airbrush shading'],
      summary: 'Black brush ink with engraved screentones on open paper'
    }
  },
  parrots: {
    title: 'The Weaver and the Seventh Parrot',
    crops: [
      { page: 13, box: [85, 500, 915, 855], what: 'prop', alt: 'Prop: folded cloths ringed with thread' },
      { page: 6, box: [230, 500, 770, 820], what: 'prop', alt: 'Prop: a basket of thread spools' },
      { page: 7, box: [50, 500, 250, 860], what: 'texture', alt: 'Texture: a woven mat and patterned border' }
    ],
    profile: {
      medium: 'watercolour',
      finish: 'painterly',
      colour: 'full',
      traits: [
        t('lines', 'fine ink lines with careful detail', 'bolder ink lines'),
        t('colour', 'cobalt, marigold, brick red and teal', 'softer teal', 'more marigold'),
        t('fill', 'mineral watercolour, gently shaded', 'flatter colour'),
        t('borders', 'woven pattern borders', 'plain borders'),
        t('texture', 'woven cloth and paper grain', 'smoother paper')
      ],
      never: ['harsh black shadows', 'neon colour'],
      summary: 'Fine ink and mineral watercolour with woven pattern borders'
    }
  },
  'glass-hills': {
    title: 'West of the Glass Hills',
    crops: [
      { page: 4, box: [150, 75, 480, 250], what: 'setting', alt: 'Setting: stone spires over a valley' },
      { page: 17, box: [545, 455, 925, 740], what: 'prop', alt: 'Prop: a print roller and a fresh map' }
    ],
    profile: {
      medium: 'paint',
      finish: 'clean',
      colour: 'full',
      traits: [
        t('lines', 'cut-block silhouettes with few outlines', 'more outlines'),
        t('colour', 'indigo shadows, ochre grass and vermilion accents', 'warmer ochres', 'deeper indigo'),
        t('fill', 'flat poster colour in layered bands', 'softer blends'),
        t('texture', 'fine lithograph grain', 'smooth poster colour'),
        t('backgrounds', 'broad panoramic landscapes', 'closer settings')
      ],
      never: ['photographic detail', 'pastel washes'],
      summary: 'Travel-poster lithograph colour with cut-block silhouettes'
    }
  },
  'night-atlas': {
    title: 'The Night Garden Atlas',
    crops: [
      { page: 8, box: [200, 330, 460, 850], what: 'texture', alt: 'Texture: ivy leaves and a trumpet flower' },
      { page: 14, box: [600, 240, 935, 520], what: 'prop', alt: 'Prop: a drawn ladder and window box' },
      { page: 12, box: [270, 330, 465, 850], what: 'setting', alt: 'Setting: a fire escape and washing line' }
    ],
    profile: {
      medium: 'mixed',
      finish: 'clean',
      colour: 'limited',
      traits: [
        t('lines', 'crisp cut-paper edges', 'softer edges'),
        t('colour', 'indigo, black and warm ivory', 'a touch of blush pink'),
        t('fill', 'layered flat paper shapes', 'gentle tonal layers'),
        t('texture', 'cyanotype print grain and paper fibres', 'smoother paper'),
        t('detail', 'fine botanical detail', 'simpler leaves')
      ],
      never: ['bright warm colours', 'glossy digital shading'],
      summary: 'Layered cut paper and cyanotype prints in indigo and ivory'
    }
  },
  'hat-shop': {
    title: 'Four Letters and a Hat Shop',
    crops: [
      { page: 1, box: [40, 135, 550, 410], what: 'setting', alt: 'Setting: a shop window under a striped awning' },
      { page: 13, box: [470, 615, 960, 690], what: 'prop', alt: 'Prop: paint pots and a brush on a table' }
    ],
    profile: {
      medium: 'mixed',
      finish: 'clean',
      colour: 'full',
      traits: [
        t('lines', 'bold cut-paper edges, no fine lines', 'thin ink outlines'),
        t('colour', 'tomato, flamingo pink, chartreuse and cobalt', 'softer pinks', 'more cobalt'),
        t('fill', 'flat screenprint colour, slightly off-register', 'neatly registered colour'),
        t('texture', 'tactile ink and paper grain', 'smooth flat colour'),
        t('shapes', 'chunky rounded shapes', 'slimmer shapes')
      ],
      never: ['soft gradients', 'realistic shading'],
      summary: 'Cut-paper pop screenprint in tomato, pink and cobalt'
    }
  }
};

const boxOf = (c: KitWords['crops'][number]['box']): Box1000 => [c[0], c[1], c[2] - c[0], c[3] - c[1]];

const kitOfWords = (key: PublishableOriginalKey): OriginalStyleKit => {
  const words = KIT_WORDS[key];
  const data = ORIGINAL_STYLE_DATA[key];
  return {
    key,
    title: words.title,
    crops: words.crops.map((c, i) => ({
      page: c.page,
      sha256: data?.pages[c.page] ?? '',
      box: boxOf(c.box),
      what: c.what,
      alt: c.alt,
      fp: data?.crops[i]?.fp ?? emptyFp(),
      w: data?.crops[i]?.w ?? 0,
      h: data?.crops[i]?.h ?? 0
    })),
    profile: { ...words.profile, palette: data?.palette ?? [] },
    fp: { ...(data?.centre ?? emptyFp()), palette: data?.palette ?? [] },
    thumb: `/assets/original-looks/${key}.webp`
  };
};

function emptyFp(): StyleFingerprint {
  return { strokeW: 0, strokeVar: 0, lineDark: 0, textureHf: 0, shadingLf: 0, edgeDensity: 0, detail: 0, chroma: 0, satMean: 0, whiteSpace: 0, screentone: 0, palette: [] };
}

/** The nine kits. */
export const ORIGINAL_STYLE_KITS: Readonly<Record<PublishableOriginalKey, OriginalStyleKit>> = Object.fromEntries(
  PUBLISHABLE_ORIGINAL_KEYS.map((key) => [key, kitOfWords(key)])
) as Record<PublishableOriginalKey, OriginalStyleKit>;

export const KIT_KEYS: readonly PublishableOriginalKey[] = PUBLISHABLE_ORIGINAL_KEYS;

export const isKitKey = (key: unknown): key is PublishableOriginalKey => typeof key === 'string' && Object.prototype.hasOwnProperty.call(KIT_WORDS, key);

export const kitOf = (key: unknown): OriginalStyleKit | undefined => (isKitKey(key) ? ORIGINAL_STYLE_KITS[key] : undefined);

/** "the look of West of the Glass Hills": how the Undo toast, the receipt and the server's answers name a kit's look. */
export const kitLookWords = (title: string): string => `the look of ${title}`;

/** The kit for a public edition identifier (a Library card, the reader's End card). */
export const kitForSlug = (slug: string | undefined): OriginalStyleKit | undefined => {
  if (!slug) return undefined;
  const key = (Object.keys(ORIGINAL_SLUGS) as OriginalKey[]).find((k) => ORIGINAL_SLUGS[k] === slug);
  return kitOf(key);
};

/** The measures a kit's look stands for, as the centre of its crops (for the merged profile's measured words). */
export const kitCentre = (kit: OriginalStyleKit): Record<StyleMeasure, number> => {
  const { palette: _palette, ...centre } = kit.fp;
  return centre;
};

/** A kit trait's id (stable, so the person's corrections survive a re-measure). */
export const kitTraitId = (key: string, axis: TraitAxis): string => `o-${key}-${axis}`;

/**
 * The kit as the look a comic carries (StyleProfile.original), with what the person did to it before kept: a picked
 * alternative, their own words or "Not this" on a trait, and their per-axis mix.
 */
export const originalLookOf = (kit: OriginalStyleKit, prev?: StyleOriginalLook): StyleOriginalLook => {
  const same = prev?.key === kit.key ? prev : undefined;
  const traits: StyleTrait[] = kit.profile.traits.map((t) => {
    const id = kitTraitId(kit.key, t.axis);
    const was = same?.traits.find((x) => x.id === id);
    const out: StyleTrait = { id, axis: t.axis, value: t.value, alts: t.alts.slice(0, 3), conf: 1, from: 'original' };
    if (was && typeof was.choice === 'number' && was.choice >= 0 && was.choice < out.alts.length) out.choice = was.choice;
    if (was?.custom) out.custom = was.custom;
    if (was?.off) out.off = true;
    return out;
  });
  return {
    key: kit.key,
    title: kit.title,
    medium: kit.profile.medium,
    finish: kit.profile.finish,
    colour: kit.profile.colour,
    summary: kit.profile.summary,
    never: kit.profile.never.slice(),
    palette: kit.profile.palette.slice(0, 8),
    centre: kitCentre(kit),
    fps: kit.crops.map((c) => c.fp),
    traits,
    ...(same?.mix && Object.keys(same.mix).length ? { mix: { ...same.mix } } : {}),
    ...(typeof same?.mixedAt === 'number' ? { mixedAt: same.mixedAt } : {})
  };
};

// ── The title exemption (one rule; LAY-5 reuses it) ────────────────────────────

/** Held books: never kits; their titles answer "isn't out yet" with the closest published one. */
export const HELD_TITLES: Readonly<Record<HeldOriginalKey, { title: string; closest: PublishableOriginalKey }>> = {
  tide: { title: 'When the Tide Clock Stopped', closest: 'harbor' },
  bubble: { title: 'Pip and the Unsent Bubble', closest: 'hat-shop' }
};

type Alias = { re: RegExp; key: OriginalKey };
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A full title (or all of it but its first words): distinctive, so any case, anywhere in the text. */
const title = (key: OriginalKey, text: string): Alias => ({ key, re: new RegExp(`(?:\\b${escape(text)}\\b)`, 'iu') });
/** Words that ask for a look by name: "like Harbor", "the style of Glass Hills", "inspired by Table Nine", "à la …". */
const LEAD_CUE = '(?:\\b(?:[Ll]ike|[Ss]tyle of|[Ll]ook of|[Ll]ook from|[Ii]nspired by|[Aa] la)|[Àà] la)\\s+(?:[Tt]he\\s+)?';
/** …or after it: "the Hat Shop look", "Glass Hills style". */
const TAIL_CUE = "(?:['’]s)?\\s+(?:[Ll]ook|[Ss]tyle)\\b";
/**
 * A short form ("Harbor", "Glass Hills", "Table Nine") is also an ordinary phrase, or a name the person gives their own
 * style ("Harbor Dusk"): it names the book only next to words that ask for a look. One that is also an ordinary word
 * ("Harbor", "Hat Shop") only as written with capitals.
 */
const short = (key: OriginalKey, text: string, cased = false): Alias => ({
  key,
  re: new RegExp(`(?:${LEAD_CUE}${escape(text)}\\b|\\b${escape(text)}${TAIL_CUE})`, cased ? 'u' : 'iu')
});
const ALIASES: readonly Alias[] = [
  ...(Object.keys(KIT_WORDS) as PublishableOriginalKey[]).map((k) => title(k, KIT_WORDS[k].title.replace(/^The /, ''))),
  title('fox', 'Fox Who Borrowed Tomorrow'),
  title('harbor', 'Harbor That Listened'),
  title('margin', 'Girl in the Margin'),
  title('night-atlas', 'Night Garden Atlas'),
  title('tide', HELD_TITLES.tide.title),
  title('bubble', HELD_TITLES.bubble.title),
  short('orchard', 'Last Orchard'),
  short('table-nine', 'Table Nine'),
  short('harbor', 'Harbor', true),
  short('parrots', 'Seventh Parrot'),
  short('glass-hills', 'Glass Hills'),
  short('hat-shop', 'Hat Shop', true),
  short('tide', 'Tide Clock'),
  short('bubble', HELD_TITLES.bubble.title.replace(/^Pip and the /, ''))
];

/** The Studio Original a text names, if any: `held` for Tide and Bubble (never a kit). */
export const kitTitleIn = (text: string): { key: PublishableOriginalKey; held?: false } | { key: HeldOriginalKey; held: true } | undefined => {
  const s = text || '';
  for (const a of ALIASES) {
    if (!a.re.test(s)) continue;
    return isKitKey(a.key) ? { key: a.key } : { key: a.key as HeldOriginalKey, held: true };
  }
  return undefined;
};

/**
 * The text with every Studio Original title taken out, with a "the" before it (so "in the style of The Night Garden
 * Atlas" leaves no capitalised word behind for the artist/brand check, which then reads the rest).
 */
export const withoutKitTitles = (text: string): string => {
  let s = text || '';
  for (const a of ALIASES) s = s.replace(new RegExp(`(?:\\b[Tt]he\\s+)?${a.re.source}`, `${a.re.flags}g`), ' ');
  return s;
};
