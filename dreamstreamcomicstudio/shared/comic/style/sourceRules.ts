// Use what's already yours (STY-4; docs/features/style-from-drawings.md § Reuse and refusals). One place decides
// whether a picture may become this comic's look, a character or a place, and which allowed looks are closest when it
// may not. The server's adoption (server/src/comic/style/adopt.ts), the Director's tools (tools/style.ts) and the
// "Use a look from…" sheet all read these rules; none of them re-implements a refusal.
//
// decideSource is pure: the server gathers the facts about the source (whose it is, its verdict, its rating, the
// upload check's photo/quality words) and passes them in. closestLooks is a distance ranker over the looks the app
// ships sample art for: which looks are eligible is rankPresets' rule (withSampleArt), it only orders them.

import { paperlessPaths, type ComicDoc, type RefAsset, type RefOwner, type RefQuality, type RefSubject, type SourceCode, type SourceOffer, type StyleFingerprint } from '../doc.js';
import { canServeToOwner, effectiveRating, ratingRank, safetyStatusOf, type AssessedRating, type ContentRating, type SafetyVerdict } from '../safety.js';
import { getStylePreset, isGrimForKids, rankPresets } from '../stylePresets.js';
import { isSampleLook } from '../sampleLooks.js';
import { deltaE2000, fromHex, rgbToLab } from '../handmade/image.js';
import { STYLE_MEASURES } from './fingerprint.js';
import { LOOK_PRINTS } from './looks.js';
import { HELD_TITLES, KIT_KEYS, ORIGINAL_STYLE_KITS, type HeldOriginalKey, type PublishableOriginalKey } from '../originalStyles.js';
import { SOURCE_OFFER_OF, SOURCE_SHOWS_LOOKS, sourceWords } from './sourceWords.js';

export { sourceWords, SOURCE_OFFER_WORDS, CONTENT_CHECK_WORDS } from './sourceWords.js';
export type { SourceCode, SourceOffer } from '../doc.js';

// ── Item ids ──────────────────────────────────────────────────────────────────────────────────────────────────

/** A picture the person already has, by where it lives. `image` names only the file: the server rebuilds the path
 *  from the caller's own id (u/<caller>/standalone/<file>), so an id can never point into someone else's folder. */
export type SourceItemId =
  | { kind: 'comic'; projectId: string; path: string }
  | { kind: 'image'; file: string }
  /** STY-5: a Studio Original's look (all its crops; a held book's key is named so it can be refused, never adopted). */
  | { kind: 'original'; key: string }
  /** STY-5: a preset look's sample art. */
  | { kind: 'preset'; presetId: string };

const PROJECT_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const COMIC_PATH_RE = /^u\/[A-Za-z0-9_-]{1,80}\/p\/[A-Za-z0-9_-]{1,80}\/[A-Za-z0-9_./-]{1,300}$/;
const IMAGE_FILE_RE = /^[a-f0-9-]{36}\.webp$/;

const ORIGINAL_KEY_RE = /^[a-z][a-z-]{1,30}$/;
const PRESET_ID_RE = /^[a-z0-9][a-z0-9-]{0,60}$/;

export const itemIdOf = (item: SourceItemId): string => {
  switch (item.kind) {
    case 'comic':
      return `comic:${item.projectId}:${item.path}`;
    case 'image':
      return `image:${item.file}`;
    case 'original':
      return `original:${item.key}`;
    case 'preset':
      return `preset:${item.presetId}`;
  }
};

/** The item an id names, or undefined when it is not one of the two forms (a web link, a stray string, a path with `..`). */
export const parseItemId = (raw: unknown): SourceItemId | undefined => {
  if (typeof raw !== 'string' || raw.length > 600) return undefined;
  if (raw.startsWith('comic:')) {
    const rest = raw.slice(6);
    const cut = rest.indexOf(':');
    if (cut <= 0) return undefined;
    const projectId = rest.slice(0, cut);
    const path = rest.slice(cut + 1);
    if (!PROJECT_ID_RE.test(projectId) || !COMIC_PATH_RE.test(path) || path.split('/').some((s) => s === '..' || s === '.' || !s)) return undefined;
    return { kind: 'comic', projectId, path };
  }
  if (raw.startsWith('image:')) {
    const file = raw.slice(6).split('/').pop() ?? '';
    return IMAGE_FILE_RE.test(file) ? { kind: 'image', file } : undefined;
  }
  // The key and id only name a look; whether it may be used (a publishable kit, a preset with sample art) is the
  // server's to decide (style/adopt.ts).
  if (raw.startsWith('original:')) {
    const key = raw.slice(9);
    return ORIGINAL_KEY_RE.test(key) ? { kind: 'original', key } : undefined;
  }
  if (raw.startsWith('preset:')) {
    const presetId = raw.slice(7);
    return PRESET_ID_RE.test(presetId) ? { kind: 'preset', presetId } : undefined;
  }
  return undefined;
};

/** A web address (never fetched: it answers web_link). */
export const isWebLink = (raw: unknown): boolean => typeof raw === 'string' && /^\s*(https?:\/\/|www\.)\S+/i.test(raw);

// ── A comic's pictures ────────────────────────────────────────────────────────────────────────────────────────

export type SourceItemKind = 'cover' | 'page' | 'character' | 'place' | 'board' | 'upload';

/** One picture of a comic the person may adopt, with the words that describe it (never a person's name of its own). */
export interface SourceItem {
  path: string;
  kind: SourceItemKind;
  /** Short words for the tile ("Page 2", "Pip's sheet", "Forest gate"), ≤ 60. */
  label: string;
  /** The upload check's description, when there is one (alt text; searched by find_images). */
  caption?: string;
  w?: number;
  h?: number;
  /** The verdict and the upload check's words, carried over on adoption. */
  safety?: SafetyVerdict;
  subject?: RefSubject;
  photo?: boolean;
  quality?: RefQuality;
  /** Where it sits in its comic (a character's or a place's name), for search. */
  owner?: string;
}

const clip = (s: unknown, n: number): string => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, n) : '');

/**
 * The pictures of a comic that can be adopted elsewhere, newest kinds first: the cover, the drawn pages, character and
 * place sheets, the style board and drawn looks, then the uploads in Style, on characters and on places. Left out:
 * anything blocked or quarantined, history, the archive and trash, every handmade-book photo (those stay private
 * to their book, exactly as today) and a handmade page's paper-free working copy, and anything outside the person's own
 * lane (u/…: a platform library preview is not theirs to adopt).
 *
 * `withBlocked` (the server's adoption lookup only) keeps the blocked and quarantined pictures in, so naming one answers
 * the content-check reason instead of "can't find it"; nothing that lists pictures passes it.
 */
export const sourceItemsOf = (doc: ComicDoc, opts: { withBlocked?: boolean } = {}): SourceItem[] => {
  const out: SourceItem[] = [];
  const seen = new Set<string>(paperlessPaths(doc));
  const push = (a: (RefAsset | { path?: string; w?: number; h?: number; safety?: SafetyVerdict }) | undefined, kind: SourceItemKind, label: string, owner?: string) => {
    if (!a?.path || !a.path.startsWith('u/') || seen.has(a.path)) return;
    if (!opts.withBlocked && (!canServeToOwner(a) || a.safety?.quarantined)) return;
    seen.add(a.path);
    const r = a as RefAsset;
    const caption = clip(r.caption, 160);
    out.push({
      path: a.path,
      kind,
      label: clip(label, 60) || 'Picture',
      ...(caption ? { caption } : {}),
      ...(a.w ? { w: a.w } : {}),
      ...(a.h ? { h: a.h } : {}),
      ...(a.safety ? { safety: a.safety } : {}),
      ...(r.subject ? { subject: r.subject } : {}),
      ...(typeof r.photo === 'boolean' ? { photo: r.photo } : {}),
      ...(r.quality ? { quality: r.quality } : {}),
      ...(owner ? { owner: clip(owner, 60) } : {})
    });
  };
  push(doc.cover?.render?.asset, 'cover', 'Cover');
  (doc.pages || []).forEach((p, i) => push(p.render?.asset, 'page', `Page ${i + 1}`));
  (doc.cast || []).forEach((c) => push(c.sheet?.asset, 'character', `${clip(c.name, 40) || 'A character'}’s sheet`, c.name));
  (doc.places || []).forEach((p) => push(p.sheet?.asset, 'place', clip(p.name, 60) || 'A place', p.name));
  push(doc.style?.board, 'board', 'Style board');
  (doc.style?.options || []).forEach((o) => push(o.render?.asset, 'board', 'Look option'));
  const refLabel = (r: RefAsset, fallback: string) => clip(r.note, 60) || clip(r.caption, 60) || clip(r.name, 60) || fallback;
  (doc.style?.refs || []).forEach((r) => push(r, 'upload', refLabel(r, 'Style picture')));
  (doc.cast || []).forEach((c) => (c.refs || []).forEach((r) => push(r, 'upload', refLabel(r, `${clip(c.name, 40) || 'A character'}’s picture`), c.name)));
  (doc.places || []).forEach((p) => (p.refs || []).forEach((r) => push(r, 'upload', refLabel(r, `${clip(p.name, 40) || 'A place'}’s picture`), p.name)));
  return out;
};

/**
 * A picture's label in the middle of a sentence ("Added page 2", "Added a red lantern"): a generic first word reads small,
 * a name keeps its capital ("Added Mira’s sheet"), and so does a numbered Images tile ("Added Image 2 from Images"). The Undo
 * toast and the server's own sentence both read it.
 */
export const labelMidSentence = (label: string): string =>
  label.trim().replace(/^(A|An|The|Your|Cover|Page|Style|Look)\b/, (w) => w.toLowerCase());

// ── Deciding ──────────────────────────────────────────────────────────────────────────────────────────────────

/** What is known about a source. `member`: another member's comic (public or private); `link`: a web address. */
export type SourceFacts =
  | { kind: 'link' }
  | { kind: 'member' }
  /** A Studio Original's look: held (not out yet), or published and made under `rating` (the books are PG). */
  | { kind: 'original'; held?: boolean; rating?: ContentRating }
  | {
      kind: 'comic' | 'image' | 'upload';
      safety?: SafetyVerdict;
      /** The rating the source was made under (its comic's effective rating); the verdict wins when it has one. */
      rating?: ContentRating;
      photo?: boolean;
      quality?: RefQuality;
      subject?: RefSubject;
      caption?: string;
      w?: number;
      h?: number;
    };

/** Who adopts it, and into what. `ceiling`: the account's rating ceiling (effectiveRating's third limit). */
export interface SourceViewer {
  to: RefOwner;
  ceiling?: ContentRating;
}

export type SourceDecision = { ok: true } | { ok: false; code: SourceCode; words: string; offer?: SourceOffer; limit?: ContentRating };

/** The short edge below which a picture is too small to learn a hand from (the measure works at 512 on the long edge). */
export const MIN_SOURCE_EDGE = 256;

const WRITING_RE = /\b(mostly (?:text|writing|words)|hand-?written (?:page|note|notes|text|letter|words)|page of (?:text|writing|words|handwriting)|(?:typed|printed|written) (?:page|text|note|letter)|a (?:note|letter|list|poem) written)\b/i;

/** The upload check's caption says the picture is mostly writing (a page of words, a note, a letter). */
export const looksLikeWriting = (caption?: string): boolean => !!caption && WRITING_RE.test(caption);

const refusal = (code: SourceCode, limit?: ContentRating): SourceDecision => {
  const offer = SOURCE_OFFER_OF[code];
  return { ok: false, code, words: sourceWords(code, limit), ...(offer ? { offer } : {}), ...(limit ? { limit } : {}) };
};

/**
 * May this source become `viewer.to` in `doc`? In order: a web link; another member's comic; a held Original; a
 * picture that failed the content check (or sits in quarantine); one rated above this comic's limit; then, for the
 * look only, a photo (it shows who someone is: offered for a character instead), a picture too small or blurry to
 * learn from, and a page that is mostly writing. A photo is fine for a character or a place.
 */
export const decideSource = (source: SourceFacts, viewer: SourceViewer, doc: Pick<ComicDoc, 'brief' | 'format' | 'settings'>): SourceDecision => {
  if (source.kind === 'link') return refusal('web_link');
  if (source.kind === 'member') return refusal('other_member');
  if (source.kind === 'original' && source.held) return refusal('held_original');
  const limit = effectiveRating(doc, viewer.ceiling).rating;
  if (source.kind === 'original') return source.rating && ratingRank(source.rating) > ratingRank(limit) ? refusal('over_rating', limit) : { ok: true };
  if (safetyStatusOf(source.safety, limit) === 'blocked') return refusal('blocked');
  const rated: AssessedRating | undefined = source.safety?.assessed ?? source.rating;
  if (rated && ratingRank(rated) > ratingRank(limit)) return refusal('over_rating', limit);
  if (viewer.to.kind !== 'style') return { ok: true };
  if (source.photo === true) return refusal('photo_as_style');
  const short = source.w && source.h ? Math.min(source.w, source.h) : undefined;
  if ((short !== undefined && short < MIN_SOURCE_EDGE) || source.quality?.lowRes || source.quality?.blurry) return refusal('too_small');
  if (looksLikeWriting(source.caption)) return refusal('writing');
  return { ok: true };
};

// ── The closest allowed looks ──────────────────────────────────────────────────────────────────────────────────

/** A picture's print as closestLooks reads it: its measured hand and its palette (either may be unknown). */
export interface LookTarget {
  fp?: StyleFingerprint;
  palette?: readonly string[];
}

/** Black and white (no colour to speak of) or colour: the coarse medium a look is first sorted by. */
const isBw = (fp: Pick<StyleFingerprint, 'chroma' | 'satMean'>): boolean => fp.chroma < 0.08 && fp.satMean < 0.12;
const lookIsBw = (id: string): boolean => {
  const colour = getStylePreset(id)?.tags?.colour;
  return colour ? colour === 'bw' : isBw(LOOK_PRINTS[id as keyof typeof LOOK_PRINTS]);
};

const labsOf = (palette: readonly string[]): Array<[number, number, number]> =>
  palette.map(fromHex).filter((c): c is [number, number, number] => !!c).map(([r, g, b]) => rgbToLab(r, g, b));

/** Mean of each colour's nearest ΔE2000 in the other palette (0 when either is empty: no colour to compare). */
export const paletteDistance = (a: readonly string[], b: readonly string[]): number => {
  const la = labsOf(a);
  const lb = labsOf(b);
  if (!la.length || !lb.length) return la.length || lb.length ? 50 : 0;
  const near = (from: Array<[number, number, number]>, to: Array<[number, number, number]>) => from.reduce((sum, c) => sum + Math.min(...to.map((d) => deltaE2000(c, d))), 0) / from.length;
  return (near(la, lb) + near(lb, la)) / 2;
};

/** L1 distance over the numeric measures (0..11). */
export const printDistance = (a: StyleFingerprint, b: StyleFingerprint): number => STYLE_MEASURES.reduce((sum, m) => sum + Math.abs((a[m] ?? 0) - (b[m] ?? 0)), 0);

/** A Studio Original's look as closestLooks offers it (`original:<key>`), or its key. */
export const kitLookId = (key: PublishableOriginalKey): string => `original:${key}`;
export const kitKeyOfLook = (id: string): PublishableOriginalKey | undefined => {
  const key = id.startsWith('original:') ? id.slice(9) : '';
  return (KIT_KEYS as readonly string[]).includes(key) ? (key as PublishableOriginalKey) : undefined;
};

/** A look closestLooks offers, by name: a preset's, or a Studio Original's title (`original:<key>`). */
export const lookNameOf = (id: string): string | undefined => {
  const key = kitKeyOfLook(id);
  return getStylePreset(id)?.name ?? (key ? ORIGINAL_STYLE_KITS[key].title : undefined);
};

/** The Studio Originals are rated PG: offered only where PG is allowed. */
export const KIT_RATING: ContentRating = 'PG';

/**
 * The 2-3 allowed looks closest to `target`: the looks the app ships sample art for, as rankPresets offers them for
 * this comic (withSampleArt), minus the looks too grim for a G comic, and (STY-5) the published Studio Originals' looks
 * where PG is allowed (`original:<key>`; `kits: 'only'` offers nothing else, 'none' leaves them out); ordered by medium
 * (black and white or colour) first, then palette ΔE2000, then measured hand. With nothing known about the target,
 * rankPresets' order stands, then the kits in their order.
 */
export const closestLooks = (target: LookTarget, ceiling: ContentRating, doc: Pick<ComicDoc, 'brief' | 'format'>, n = 3, opts: { kits?: 'with' | 'only' | 'none' } = {}): string[] => {
  const kits = opts.kits ?? 'with';
  const presets = kits === 'only' ? [] : rankPresets(doc, { withSampleArt: true }).filter((id) => isSampleLook(id) && !(ceiling === 'G' && isGrimForKids(id)));
  const kitIds = kits === 'none' || ratingRank(ceiling) < ratingRank(KIT_RATING) ? [] : KIT_KEYS.map(kitLookId);
  const eligible = [...presets, ...kitIds];
  const fp = target.fp;
  const palette = target.palette ?? fp?.palette ?? [];
  if (!fp && !palette.length) return eligible.slice(0, n);
  const bw = fp ? isBw(fp) : false;
  const scored = eligible.map((id, i) => {
    const kit = kitKeyOfLook(id);
    const print = kit ? ORIGINAL_STYLE_KITS[kit].fp : LOOK_PRINTS[id as keyof typeof LOOK_PRINTS];
    return {
      id,
      i,
      medium: fp ? Number((kit ? ORIGINAL_STYLE_KITS[kit].profile.colour === 'bw' : lookIsBw(id)) !== bw) : 0,
      palette: Math.round(paletteDistance(palette, print.palette) / 5),
      hand: fp ? printDistance(fp, print) : 0
    };
  });
  scored.sort((a, b) => a.medium - b.medium || a.palette - b.palette || a.hand - b.hand || a.i - b.i);
  return scored.slice(0, n).map((s) => s.id);
};

/** The closest published Original to a held one (its look offered in place of the book that isn't out yet). */
export const heldClosest = (key: HeldOriginalKey, ceiling: ContentRating): string[] =>
  ratingRank(ceiling) < ratingRank(KIT_RATING) ? [] : [kitLookId(HELD_TITLES[key].closest)];

/** The looks a refusal shows (none for the codes that offer one step or nothing). A held Original offers the closest
 *  published Original's look only. */
export const looksFor = (code: SourceCode, target: LookTarget, ceiling: ContentRating, doc: Pick<ComicDoc, 'brief' | 'format'>): string[] => {
  if (!SOURCE_SHOWS_LOOKS.has(code)) return [];
  if (code === 'held_original') return closestLooks(target, ceiling, doc, 1, { kits: 'only' });
  return closestLooks(target, ceiling, doc, 3);
};
