// The public snapshot of a comic (contract §9.3, sharing.md §3.2): an allow-listed,
// ComicDoc-shaped object built BY CONSTRUCTION from explicit fields — never by spreading the
// live doc — so a private field added to ComicDoc later can never leak by accident. The
// snapshot test asserts the exact key set at every level.
//
// Also: the publish plan (which live paths become which opaque pub/<key>/ copies), the
// ShareCard (what previews and the edge need), and the content fingerprint that drives the
// "changes since publishing" badge. Pure: no I/O.

import { normalizeCoverBadge, normalizeKicker } from '../../../../shared/comic/release/card.js';
import crypto from 'node:crypto';
import {
  bookName,
  bookOf,
  COMIC_DOC_VERSION,
  DEFAULT_SETTINGS,
  LAYER_BLENDS,
  PANEL_BORDER_STYLES,
  frameStyleOf,
  isOpaqueLayer,
  normalizeLayerFx,
  normalizeMotionClip,
  normalizePageComposition,
  normalizeUnitBox,
  mapAssetRefs,
  pageSourcePaths,
  readerOf,
  readerShowsParts,
  type AssetRef,
  type AssetVariant,
  type Balloon,
  type BookSettings,
  type ComicDoc,
  type ComicKind,
  type Character,
  type Cover,
  type I18nState,
  type Line,
  type Page,
  type PageComposition,
  type Box,
  type KeepOut,
  type Panel,
  type PanelCuts,
  type PanelFrame,
  type PageLayer,
  type PageMotion,
  type MotionClip,
  type QcReport,
  type ReaderSettings,
  type SpeakerMark,
  type TextTranslation
} from '../../../../shared/comic/doc.js';
import { normalizeAssetLibRef } from '../../../../shared/comic/assets/index.js';
import { bookHasCover, creditLinesOf, makerLineOf, signsBook } from '../../../../shared/comic/book.js';
import { publicCoverOf } from '../../../../shared/comic/handmade/publicCover.js';
import { publicPageDesign } from '../../../../shared/comic/composition/designs.js';
import { PRO_FLAG_ENV, readerMotionStage } from '../../../../shared/comic/capabilities.js';
import { PRO_PAGE_LIMITS } from '../../../../shared/comic/limits.js';
import { hashString, stableStringify } from '../../../../shared/comic/hash.js';
import { assetSizeOf, formatAspectOf, visibleSource } from '../../../../shared/comic/panelize/space.js';
import { i18nOf, lineSourceHash, localizeDoc, publicI18n } from '../../../../shared/comic/i18n.js';
import { languageName } from '../../../../shared/appLanguage.js';
import { sameLanguage } from '../../../../shared/comic/languages.js';
import { PUBLIC_KIDS_AUDIENCE, PUBLIC_QC_CHECKED_AT, type ShareCard } from '../../../../shared/comic/publication.js';
import { canServeToPublic, effectiveRating, isKidsAudience, type ContentRating } from '../../../../shared/comic/safety.js';
import { isSafeStoragePath, variantPathFor } from '../assets.js';
import { isLibraryPath, pubAudioPath, pubPath } from '../storagePaths.js';
import type { CastAudioPlan, CastCropPlan, ExtrasPlan, SnapshotPlan } from './index.js';
import { extrasOf, normalizeReaderNote, readPublicExtras, type PublicExtras } from '../../../../shared/comic/release/extras.js';
import { TABLE_READ_AUDIO_RE, tableReadStatus, type TableReadClip } from '../../../../shared/comic/tableRead.js';
import { castPageShown, castPlateMembers } from '../../../../shared/comic/finish.js';

// ── Text hygiene ─────────────────────────────────────────────────────────────

/** Strip control/bidi-override characters, collapse whitespace, clamp to `max` graphemes-ish (code points). */
export function cleanText(value: unknown, max: number): string {
  const text = String(value ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F-\u009F\u200B\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const chars = Array.from(text);
  return chars.length > max ? `${chars.slice(0, max - 1).join('').trimEnd()}…` : text;
}

const KIND_LABEL: Record<ComicKind, string> = {
  comic: 'Comic',
  manga: 'Manga',
  webtoon: 'Webtoon',
  strip: 'Comic strip',
  storybook: 'Storybook'
};
export const kindLabelOf = (kind: ComicKind | undefined): string => KIND_LABEL[kind as ComicKind] || 'Comic';

// ── Which pages are drawn ────────────────────────────────────────────────────

/** A page (or cover) whose current art can be published: it has an asset and is not mid-render. */
export const hasPublishableArt = (render: { status: string; asset?: AssetRef } | undefined): boolean =>
  !!render?.asset?.path && (render.status === 'ready' || render.status === 'stale');

/** The cover goes out with the comic: it is drawn, and the person did not take the cover out of the book. */
export const coverGoesOut = (doc: Pick<ComicDoc, 'cover' | 'book'>): boolean => bookHasCover(doc) && hasPublishableArt(doc.cover?.render);

/** Pages with art, in reading order. */
export const drawnPages = (doc: ComicDoc): Page[] => (doc.pages || []).filter((p) => hasPublishableArt(p.render));

// ── The publication boundary (S6) ────────────────────────────────────────────

const IMG_LANE_RE = /^u\/[^/]+\/p\/[^/]+\/img\/[^/]+$/;
const REF_LANE_RE = /^u\/[^/]+\/p\/[^/]+\/ref\/[^/]+$/;

/**
 * Only bytes the SERVER wrote, in a lane no client can rewrite, are ever published:
 *  - `u/<user>/p/<project>/ref/…` — the private bucket (no storage policies): uploads, crops and
 *    fits, always re-encoded server-side to static WebP (saveRef / cropRef / fitToAspect);
 *  - `u/<user>/p/<project>/img/…` the server made (generated, derived, library picks) — random
 *    UUID names, re-encoded static WebP (saveGenerated / storeEncoded);
 *  - `library/…` — the platform library.
 * Refused: the classic `<uid>/<file>` lane and `u/<uid>/tmp/…` (both client-writable), anything
 * else, and an `upload` in the public img lane (a legacy import can point a ref at any owned path
 * there). So a client-placed object, an animated GIF/APNG that only had its first frame checked,
 * or bytes swapped after their check can never reach pub/: every allowed object is a server
 * re-encode at a path the client can't write.
 */
export const isServerArt = (asset: AssetRef | undefined): boolean => {
  const path = asset?.path;
  if (!path || !isSafeStoragePath(path)) return false;
  if (isLibraryPath(path) || REF_LANE_RE.test(path)) return true;
  return IMG_LANE_RE.test(path) && asset!.source !== 'upload';
};

/**
 * A size variant is published only from its deterministic sibling path (`<base>_w480.webp`), which
 * the server derives from the original and overwrites (assets.ts writeVariants) — or the library.
 */
const isServerVariant = (asset: AssetRef, v: AssetVariant): boolean =>
  isSafeStoragePath(v.path) && (v.path === variantPathFor(asset.path, v.w) || (isLibraryPath(asset.path) && isLibraryPath(v.path)));

// ── Paths ────────────────────────────────────────────────────────────────────

/** 12 hex of sha256(live path): the copy's name is stable for the same source (republish skips it). */
export const sha12 = (livePath: string): string => crypto.createHash('sha256').update(livePath).digest('hex').slice(0, 12);

const VARIANT_WIDTHS = new Set([480, 1080]);

/** The opaque copies of one live asset: original + its 480/1080 variants. */
export function copiesFor(assetKey: string, slot: 'cover' | 'page', asset: AssetRef): Record<string, string> {
  const out: Record<string, string> = {};
  const hash = sha12(asset.path);
  out[asset.path] = pubPath(assetKey, slot, hash);
  for (const v of asset.variants || []) {
    if (!v || typeof v.path !== 'string' || !VARIANT_WIDTHS.has(v.w)) continue;
    out[v.path] = pubPath(assetKey, slot, hash, v.w as 480 | 1080);
  }
  return out;
}

/**
 * The asset with only the variants the server derived at their deterministic paths (see
 * isServerVariant). Every reader of a live asset's variants on the publish path goes through it: the
 * copies (planSnapshot) and the share image the OG card is drawn from (publication.ts previewPathOf).
 */
export const withServerVariants = (asset: AssetRef): AssetRef =>
  asset.variants?.length ? { ...asset, variants: asset.variants.filter((v) => !!v && typeof v.path === 'string' && isServerVariant(asset, v)) } : asset;

/** Every AssetRef the doc holds, by path (first one seen): what a frame or overlay path names. */
const assetsByPath = (doc: ComicDoc): Map<string, AssetRef> => {
  const out = new Map<string, AssetRef>();
  mapAssetRefs(doc, (a) => {
    if (a?.path && !out.has(a.path)) out.set(a.path, a);
    return a;
  });
  return out;
};

/**
 * Ship 2 (pro plan §8 "Publication"): the extra pictures a published page's frames and PRINTED overlays show, when they
 * may go public — server art in a lane no client can rewrite (isServerArt, S6) that passed the content check at the
 * publication's rating (canServeToPublic: an unchecked or over-rated picture is never copied). One original each, no
 * variants. A picture that can't go out is left out: its frame shows its cut of the page's drawing, its overlay is not
 * printed. Guide-only overlays (print: false) are never published.
 */
const extraSourceCopies = (doc: ComicDoc, page: Page, assetKey: string, rating: ContentRating, index: () => Map<string, AssetRef>): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const path of pageSourcePaths(page, { printOnly: true })) {
    if (path === page.render.asset?.path) continue; // the page's own drawing is copied with the page
    const asset = index().get(path);
    if (!asset || !isServerArt(asset) || !canServeToPublic(asset, rating)) continue;
    out[path] = pubPath(assetKey, 'page', sha12(path));
  }
  return out;
};

/** The publish plan: which pages/cover go out and where every live path is copied. */
export function planSnapshot(
  doc: ComicDoc,
  opts: {
    assetKey: string;
    pageIds: string[];
    includeCover: boolean;
    languages: string[];
    defaultLang?: string;
    /** The rating the publish gate verified (frame and overlay pictures must pass it); default the doc's effective rating. */
    rating?: ContentRating;
    /**
     * PUB-4: the Extras pictures the gate cleared in this publish (their verdicts are committed to the live doc after the
     * plan's doc was read). Without it, a picture goes out only with a stored verdict at the rating.
     */
    extrasCleared?: ReadonlySet<string>;
    /** "Readers hear the cast" is on for this publish (the owner's `reader.castAudio`, with the cast Table read on). */
    castAudio?: boolean;
  }
): SnapshotPlan {
  const paths: Record<string, string> = {};
  const wanted = new Set(opts.pageIds);
  const pageIds: string[] = [];
  const rating = opts.rating ?? effectiveRating(doc).rating;
  let index: Map<string, AssetRef> | null = null;
  const lazyIndex = () => (index ??= assetsByPath(doc));
  for (const page of doc.pages || []) {
    if (!wanted.has(page.id) || !hasPublishableArt(page.render)) continue;
    pageIds.push(page.id);
    Object.assign(paths, copiesFor(opts.assetKey, 'page', withServerVariants(page.render.asset!)));
    if (pageSourcePaths(page, { printOnly: true }).length) Object.assign(paths, extraSourceCopies(doc, page, opts.assetKey, rating, lazyIndex));
  }
  // The cover readers get (a handmade book's with the artist's name hidden; none while that copy is not made).
  const cover = coverGoesOut(doc) ? publicCoverOf(doc) : undefined;
  const includeCover = opts.includeCover && !!cover;
  if (includeCover) Object.assign(paths, copiesFor(opts.assetKey, 'cover', withServerVariants(cover!)));
  const castCrops = planCastCrops(doc, opts.assetKey, rating);
  const extras = planExtras(doc, opts.assetKey, rating, opts.extrasCleared);
  const audio = opts.castAudio ? planCastAudio(doc, opts.assetKey, pageIds, opts.languages) : undefined;
  return {
    assetKey: opts.assetKey,
    pageIds,
    includeCover,
    languages: [...opts.languages],
    ...(opts.defaultLang ? { defaultLang: opts.defaultLang } : {}),
    paths,
    ...(castCrops ? { castCrops } : {}),
    ...(extras ? { extras } : {}),
    ...(audio ? { audio } : {})
  };
}

/** Art the studio itself made, in a lane no client can rewrite: what an Extras picture must be to go public. */
const extrasArt = (a: AssetRef): boolean => isServerArt(a) && (a.source === 'generated' || a.source === 'derived' || a.source === 'library');

/**
 * PUB-4: the Extras this publish copies. Only while the owner's Extras are on (never for a handmade book: extrasOf), only
 * studio art (isServerArt, never an upload) that passed the check at the publication's rating (the gate's own answer for
 * this publish when given). A picture that can't go out is left out (readiness lists them); the notes go out with the
 * pages while they are on.
 */
export function planExtras(doc: ComicDoc, assetKey: string, rating: ContentRating, cleared?: ReadonlySet<string>): ExtrasPlan | undefined {
  if (!doc.release?.extras?.on) return undefined;
  const ex = extrasOf(doc);
  if (!ex) return undefined;
  const ok = (a: AssetRef) => extrasArt(a) && (cleared ? cleared.has(a.path) : canServeToPublic(a, rating));
  const size = (a: AssetRef) => ({ ...(num(a.w) ? { w: a.w } : {}), ...(num(a.h) ? { h: a.h } : {}) });
  const covers = ex.covers.filter((c) => ok(c.asset)).map((c) => ({ src: c.asset.path, dst: pubPath(assetKey, 'cover', sha12(c.asset.path)), ...size(c.asset) }));
  const sketches = ex.sketches.filter((c) => ok(c.asset)).map((c) => ({ src: c.asset.path, dst: pubPath(assetKey, 'x', sha12(c.asset.path)), label: c.label, ...size(c.asset) }));
  const notes = ex.notes.length > 0;
  return covers.length || sketches.length || notes ? { covers, sketches, ...(notes ? { notes: true as const } : {}) } : undefined;
}

/** PUB-4: the Extras' pictures for readiness: every picked picture that can't go out at this rating (blocked, over it, not studio art). */
export function leftOutExtrasOf(doc: ComicDoc, rating: ContentRating): number {
  if (!doc.release?.extras?.on) return 0;
  const ex = extrasOf(doc);
  if (!ex) return 0;
  // An unchecked picture is checked at publish (it may well go out): only a verdict that keeps it out counts.
  const out = (a: AssetRef) => !extrasArt(a) || (!!a.safety?.assessed || !!a.safety?.quarantined ? !canServeToPublic(a, rating) : false);
  return [...ex.covers, ...ex.sketches].filter((c) => out(c.asset)).length;
}

/**
 * The cast's current recordings readers would hear, per published edition: lines on the published pages (a withheld
 * page's never go out), the title, the tagline and the Meet the cast line; only recordings still current for the words
 * being published (tableReadStatus: their hash matches), and only from this comic's private audio lane. Live paths.
 */
export function readersCastClips(doc: ComicDoc, pageIds: readonly string[], languages: readonly string[]): Record<string, Record<string, TableReadClip>> {
  const out: Record<string, Record<string, TableReadClip>> = {};
  if (!doc.tableRead) return out;
  const published = new Set(pageIds);
  for (const lang of languages) {
    const status = tableReadStatus(doc, lang);
    const clips = doc.tableRead.editions[status.lang]?.clips;
    if (!clips || out[status.lang]) continue;
    const pageOf = new Map(status.script.map((l) => [l.key, l.pageId] as const));
    const edition: Record<string, TableReadClip> = {};
    for (const key of status.current) {
      const pageId = pageOf.get(key);
      if (pageId !== undefined && !published.has(pageId)) continue;
      const clip = clips[key];
      if (clip && TABLE_READ_AUDIO_RE.test(clip.path)) edition[key] = clip;
    }
    if (Object.keys(edition).length) out[status.lang] = edition;
  }
  return out;
}

/** "Readers hear the cast" (TR-1): where each recording readers hear is copied (pub/<assetKey>/audio-<sha12>.wav). */
export function planCastAudio(doc: ComicDoc, assetKey: string, pageIds: readonly string[], languages: readonly string[]): Record<string, Record<string, CastAudioPlan>> | undefined {
  const out: Record<string, Record<string, CastAudioPlan>> = {};
  for (const [lang, clips] of Object.entries(readersCastClips(doc, pageIds, languages))) {
    out[lang] = Object.fromEntries(Object.entries(clips).map(([key, c]) => [key, { src: c.path, dst: pubAudioPath(assetKey, sha12(c.path)), ms: c.ms }]));
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * fn-premiere: the Meet the cast crops this publish makes. Only when the creator switched the page on, and only for a
 * sheet the studio DREW (a generated image in the comic's own lane: never an uploaded or adopted photo, never a
 * handmade book's own drawing) that passes the rating the gate verified. Everyone else stays off the public page:
 * a sheet that is not published this way never becomes public.
 */
export function planCastCrops(doc: ComicDoc, assetKey: string, rating: ContentRating): Record<string, CastCropPlan> | undefined {
  if (!doc.book?.castPage) return undefined;
  const byId = new Map((doc.cast || []).map((c) => [c.id, c]));
  const out: Record<string, CastCropPlan> = {};
  for (const m of castPlateMembers(doc)) {
    const c = byId.get(m.id);
    if (!c || c.artSource === 'artwork' || m.asset.source !== 'generated') continue;
    if (!isServerArt(m.asset) || !canServeToPublic(m.asset, rating)) continue;
    out[m.id] = { src: m.asset.path, dst: pubPath(assetKey, 'cast', sha12(m.asset.path)), box: { ...m.crop } };
  }
  return Object.keys(out).length ? out : undefined;
}

// ── Snapshot builder ─────────────────────────────────────────────────────────

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** Plain JSON copy (drops functions/undefined; the snapshot is stored as jsonb anyway). */
const plain = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));

/** PublicAsset: path/size/variants of the opaque copy, nothing else (no model, safety, libraryId, derivedFrom). */
function publicAsset(asset: AssetRef, plan: SnapshotPlan): AssetRef | null {
  const path = plan.paths[asset.path];
  if (!path) return null;
  const out: AssetRef = { path, source: 'generated', at: 0 };
  if (num(asset.w)) out.w = asset.w;
  if (num(asset.h)) out.h = asset.h;
  const variants: AssetVariant[] = [];
  for (const v of asset.variants || []) {
    const vp = v && plan.paths[v.path];
    if (vp && num(v.w) && num(v.h)) variants.push({ path: vp, w: v.w, h: v.h });
  }
  if (variants.length) out.variants = variants.sort((a, b) => a.w - b.w);
  return out;
}

const publicLine = (line: Line): Line => {
  const out: Line = { id: String(line.id), kind: line.kind, text: String(line.text ?? '') };
  if (typeof line.speakerId === 'string' && line.speakerId) out.speakerId = line.speakerId;
  if (line.style && typeof line.style === 'object') out.style = plain(line.style);
  // A rendering hint, not private: a never-translated line (spell, made-up word, song) stays in the
  // source language in every edition, so the reader neither counts it as "untranslated" nor marks a
  // published edition incomplete (editionProgress / fallbackLineIds read it; P2-PUBLIC-PAYLOAD).
  if (line.noTranslate === true) out.noTranslate = true;
  // A named style the line uses (letterStyle.named is published whole): readers resolve its look as the studio does.
  if (styleIdOf(line)) out.styleId = line.styleId;
  return out;
};

/** A line's named-style reference as published (a short id; normalizeLine's rule), or undefined. */
const styleIdOf = (line: Pick<Line, 'styleId'>): string | undefined =>
  typeof line.styleId === 'string' && line.styleId && line.styleId.length <= 64 ? line.styleId : undefined;

/**
 * A panel: its number, size and lines, and who is in it (`castIds`, only ids of the published cast list — the
 * lettering stages a speaker's balloon by them, so the reader letters the panel as the studio does). The shot and
 * the action text stay private.
 */
const publicPanel = (doc: ComicDoc, panel: Panel, castIds: ReadonlySet<string>, plan: SnapshotPlan): Panel => {
  const out: Panel = {
    id: String(panel.id),
    n: num(panel.n) ? panel.n : 1,
    size: panel.size,
    shot: 'medium',
    action: '',
    castIds: (Array.isArray(panel.castIds) ? panel.castIds : []).filter((id): id is string => typeof id === 'string' && castIds.has(id)),
    lines: (panel.lines || []).map(publicLine)
  };
  // Ship 2: the frame's geometry only (box, crop, border, stacking). Its own picture goes out as its opaque copy; one
  // that can't go public is left out (the frame shows its cut of the page). Never `locked` (editor state) or the
  // direction (prompt text).
  const frame = panel.frame ? publicFrame(doc, panel.frame, plan) : undefined;
  if (frame) out.frame = frame;
  return out;
};

const validFrameBox = (b: Box | undefined): b is Box => validBox(b) && b.w > 0 && b.h > 0;
const WHOLE: Box = { x: 0, y: 0, w: 1, h: 1 };

/** A frame as readers draw it (pro plan §8): box, fit, border, z, and src through the plan's copies. */
const publicFrame = (doc: ComicDoc, frame: PanelFrame, plan: SnapshotPlan): PanelFrame | undefined => {
  if (!validFrameBox(frame.box)) return undefined;
  const out: PanelFrame = { box: boxOf(frame.box) };
  if (frame.fit && num(frame.fit.s) && num(frame.fit.x) && num(frame.fit.y)) out.fit = { s: frame.fit.s, x: frame.fit.x, y: frame.fit.y };
  // Another take, an uploaded image, or a re-crop of the page's own drawing: always its opaque copy.
  const srcPath = frame.src?.path;
  if (srcPath && plan.paths[srcPath]) {
    let box = validFrameBox(frame.src!.box) ? boxOf(frame.src!.box) : undefined;
    // Readers crop a picture to its frame by the picture's size, which nothing in the snapshot tells them: they would
    // press the whole of it into the frame. So the part that shows goes out, cropped, zoomed and panned already.
    const size = assetSizeOf(doc, srcPath);
    if (size) {
      box = normalizeUnitBox(visibleSource(box ?? WHOLE, size.w / size.h, out.box, formatAspectOf(doc), out.fit), PRO_PAGE_LIMITS.boxMin) ?? box;
      delete out.fit;
    }
    out.src = { path: plan.paths[srcPath], ...(box ? { box } : {}) };
  }
  if (frame.border) {
    const border: NonNullable<PanelFrame['border']> = {};
    if (frame.border.none === true) border.none = true;
    if (num(frame.border.w)) border.w = frame.border.w;
    if (typeof frame.border.color === 'string' && HEX_COLOR_RE.test(frame.border.color)) border.color = frame.border.color;
    // Pro Edit: the border's procedural look and its seed (a few bytes; absent = today's clean line).
    if (frame.border.style && (PANEL_BORDER_STYLES as readonly string[]).includes(frame.border.style)) border.style = frame.border.style;
    if (isInt32(frame.border.seed)) border.seed = frame.border.seed;
    if (Object.keys(border).length) out.border = border;
  }
  if (num(frame.z)) out.z = frame.z;
  return out;
};

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const isInt32 = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= -2147483648 && v <= 2147483647;

/**
 * The current drawing's cut boxes (pro plan §8), only for a page shown in frames: which part of the drawing each frame
 * shows. No detector diagnostics: status, provenance and time are constants, every confidence is 1, and `shows`,
 * `crosses` and the note are left out. Shadow-mode cuts on a page shown as drawn are never published.
 */
const publicCuts = (cuts: PanelCuts | undefined): PanelCuts | undefined => {
  if (!cuts || !Array.isArray(cuts.cuts)) return undefined;
  const list = cuts.cuts
    .filter((c) => !!c && num(c.drawn) && validFrameBox(c.box))
    .map((c) => ({ ...(typeof c.panelId === 'string' && c.panelId ? { panelId: c.panelId } : {}), drawn: c.drawn, box: boxOf(c.box), conf: 1 }));
  return list.length ? { status: 'ok', by: 'user', at: 0, cuts: list } : undefined;
};

/**
 * The printed overlays of a page (pro plan §8): guide-only ones (print: false) never go out, nor an image overlay whose
 * picture can't go public, nor a layer of a kind this build does not know (opaque: a newer build's, never drawn).
 * Geometry and look only: no name, no lock. Pro Edit (PE-SERVER): an effect goes out as its numbers (`fx`, structurally
 * valid), a library sticker as its reference (`src.lib`: a same-origin `/library/…` file, so nothing is copied to pub/),
 * and any overlay's `blend`.
 */
export const publicLayers = (layers: PageLayer[] | undefined, plan: SnapshotPlan): PageLayer[] => {
  const out: PageLayer[] = [];
  for (const l of layers || []) {
    if (!l || isOpaqueLayer(l)) continue;
    if (l.print === false || !validFrameBox(l.box) || typeof l.id !== 'string') continue;
    const layer: PageLayer = { id: l.id, kind: l.kind, box: boxOf(l.box) };
    if (l.kind === 'image') {
      const crop = validFrameBox(l.src?.crop) ? { crop: boxOf(l.src!.crop!) } : {};
      const lib = l.src?.path ? undefined : normalizeAssetLibRef(l.src?.lib);
      const path = l.src?.path ? plan.paths[l.src.path] : undefined;
      if (path) layer.src = { path, ...crop };
      else if (lib) layer.src = { lib, ...crop };
      else continue;
    } else if (l.kind === 'effect') {
      const fx = normalizeLayerFx(l.fx);
      if (!fx) continue;
      layer.fx = plain(fx);
    } else {
      if (!l.shape) continue;
      layer.shape = plain(l.shape);
    }
    if (num(l.rot)) layer.rot = l.rot;
    if (num(l.z)) layer.z = l.z;
    if (typeof l.clip === 'string' && l.clip) layer.clip = l.clip;
    if (num(l.opacity)) layer.opacity = l.opacity;
    if (l.flip === 'h' || l.flip === 'v') layer.flip = l.flip;
    if (l.blend && (LAYER_BLENDS as readonly string[]).includes(l.blend)) layer.blend = l.blend;
    out.push(layer);
  }
  return out;
};

/** Whether a clip's target is something the published page draws: a line or a panel of it, or a published overlay. */
const publishedTarget = (page: Page, layerIds: ReadonlySet<string>, target: MotionClip['target']): boolean => {
  if (target.k === 'layer') return layerIds.has(target.id);
  if (target.k === 'panel') return (page.panels || []).some((p) => p.id === target.id);
  return (page.panels || []).some((p) => (p.lines || []).some((l) => l.id === target.id));
};

/**
 * Whether published pages carry their motion: COMIC_READER_MOTION is `all` (master plan §2.10: the flag is read by the
 * snapshot and the reader). Off (the default), the snapshot and the fingerprint leave page motion out, so nothing new
 * goes public before readers can play it, and an animation edit is not a "change since publishing" a republish would
 * not ship. Turning it on makes a comic with motion read as changed until it is republished, which is then true. Read
 * at call time, like the per-request caps (access.ts proCapsFromEnv).
 */
export const readerMotionPublished = (env: Record<string, string | undefined> = process.env): boolean =>
  readerMotionStage(env[PRO_FLAG_ENV.readerMotion]) === 'all';

/**
 * A page's animation as readers get it (Pro Edit, master plan §2.3 "Hashing and publication"): clips aimed at an
 * overlay that is not published (guide-only, an unpublishable picture, opaque) or at nothing on the page are dropped,
 * and so are camera moves of a panel the page does not have. Each clip goes out as normalizeMotionClip reads it (ids,
 * numbers, words; no free text). The snapshot carries it only while readerMotionPublished(); whether a reader then
 * plays it is still the reader's call (the creator's reader.motion, the viewer's own toggle, Calm motion, reduced
 * motion). Undefined when nothing is left.
 */
export const publicMotion = (page: Page, publishedLayers: readonly Pick<PageLayer, 'id'>[]): PageMotion | undefined => {
  const motion = page.motion;
  if (!motion || typeof motion !== 'object') return undefined;
  const layerIds = new Set(publishedLayers.map((l) => l.id));
  const clips: MotionClip[] = [];
  for (const raw of Array.isArray(motion.clips) ? motion.clips : []) {
    const clip = normalizeMotionClip(raw);
    if (clip && publishedTarget(page, layerIds, clip.target)) clips.push(plain(clip));
  }
  const panelIds = new Set((page.panels || []).map((p) => p.id));
  const camera = (Array.isArray(motion.camera) ? motion.camera : [])
    .filter((c) => !!c && typeof c.panelId === 'string' && panelIds.has(c.panelId) && typeof c.move === 'string')
    .map((c) => ({ panelId: c.panelId, move: c.move }));
  const hold = typeof motion.hold === 'number' && Number.isInteger(motion.hold) && motion.hold >= 0 ? motion.hold : undefined;
  if (!clips.length && !camera.length && hold === undefined) return undefined;
  const out: PageMotion = { clips };
  if (camera.length) out.camera = camera;
  if (hold !== undefined) out.hold = hold;
  return out;
};

// Ship 2: rot and minH are lettering geometry, shared by every language (pro plan §8).
const BALLOON_KEYS: (keyof Balloon)[] = ['lineId', 'x', 'y', 'w', 'tailX', 'tailY', 'pinned', 'z', 'locked', 'linkTo', 'rot', 'minH'];
const publicBalloon = (b: Balloon): Balloon => {
  const out: Record<string, unknown> = {};
  for (const key of BALLOON_KEYS) if (b[key] !== undefined) out[key] = b[key];
  return out as unknown as Balloon;
};

const validBox = (b: Box | undefined): b is Box => !!b && num(b.x) && num(b.y) && num(b.w) && num(b.h);
const boxOf = (b: Box): Box => ({ x: b.x, y: b.y, w: b.w, h: b.h });
const pointOf = (p: { x: number; y: number } | undefined): { x: number; y: number } | undefined => (p && num(p.x) && num(p.y) ? { x: p.x, y: p.y } : undefined);
const KEEP_OUT_KINDS: ReadonlySet<KeepOut['kind']> = new Set<KeepOut['kind']>(['face', 'hands', 'action', 'text', 'other']);

/**
 * What the reader's lettering needs from the page check, as geometry only (no issue text, score, model or time):
 * the panel boxes, and where the faces and heads are (`keepOut`, `heads`) so a balloon the coverage cap places
 * again in the reader goes around the faces exactly as it does in the studio. Both face lists are always present
 * (empty when the check stored none: the studio then letters the page as if no face is known, and so does the
 * reader). `checkedAt` is PUBLIC_QC_CHECKED_AT: a snapshot written before the faces were published has no face
 * lists, and the lettering never moves its stored balloons blind (layout.ts storedFrozen).
 */
const publicQc = (qc: QcReport | undefined, castIds: ReadonlySet<string>): QcReport | undefined => {
  if (!qc) return undefined;
  const panelBoxes = (Array.isArray(qc.panelBoxes) ? qc.panelBoxes : []).filter(validBox).map(boxOf);
  const keepOut: KeepOut[] = (Array.isArray(qc.keepOut) ? qc.keepOut : [])
    .filter((k) => !!k && num(k.panel) && validBox(k.box) && KEEP_OUT_KINDS.has(k.kind))
    .map((k) => ({ panel: k.panel, box: boxOf(k.box), kind: k.kind }));
  const heads: SpeakerMark[] = [];
  for (const h of Array.isArray(qc.heads) ? qc.heads : []) {
    const head = pointOf(h?.head);
    if (!head || !num(h.panel)) continue;
    const mark: SpeakerMark = { panel: h.panel, head };
    if (typeof h.characterId === 'string' && castIds.has(h.characterId)) mark.characterId = h.characterId;
    const mouth = pointOf(h.mouth);
    if (mouth) mark.mouth = mouth;
    heads.push(mark);
  }
  if (!panelBoxes.length && !keepOut.length && !heads.length) return undefined;
  return { score: 0, issues: [], checkedAt: PUBLIC_QC_CHECKED_AT, ...(panelBoxes.length ? { panelBoxes } : {}), keepOut, heads };
};

/**
 * Drawn to the layout (LAY-2): the composition a page shown in frames is drawn with, allow-listed to what readers draw —
 * its catalog id, shapes, edges and shadow (normalized: convex polygons, known edge words, a clamped #rrggbb shadow, keyed
 * by this page's panel ids). Who chose it, the beat and the params stay private. A composition without shapes, edges or a
 * shadow is not published (older snapshots stay deep-equal).
 */
const publicComposition = (page: Page): PageComposition | undefined => {
  const panels = page.panels || [];
  const c = normalizePageComposition(page.composition, panels.length, panels.map((p) => String(p.id)));
  if (!c || (!c.shapes && !c.edges && !c.shadow)) return undefined;
  return { id: c.id, v: 1, by: 'person', ...(c.shapes ? { shapes: c.shapes } : {}), ...(c.edges ? { edges: c.edges } : {}), ...(c.shadow ? { shadow: c.shadow } : {}) };
};

function publicPage(doc: ComicDoc, page: Page, n: number, plan: SnapshotPlan, castIds: ReadonlySet<string>): Page | null {
  const asset = page.render.asset ? publicAsset(page.render.asset, plan) : null;
  if (!asset) return null;
  const qc = publicQc(page.render.qc, castIds);
  const out: Page = {
    id: String(page.id),
    n,
    summary: '',
    layout: typeof page.layout === 'string' ? page.layout : '',
    panels: (page.panels || []).map((panel) => publicPanel(doc, panel, castIds, plan)),
    balloons: (page.balloons || []).map(publicBalloon),
    render: { status: 'ready', asset, history: [], ...(qc ? { qc } : {}) }
  };
  if (typeof page.chapterTitle === 'string' && page.chapterTitle.trim()) out.chapterTitle = page.chapterTitle;
  // PUB-4: the creator's note under this page, only while the Extras notes are on (never otherwise, not even empty).
  if (plan.extras?.notes) {
    const note = normalizeReaderNote(page.readerNote);
    if (note) out.readerNote = note;
  }
  const readerAlt = cleanText(page.readerAlt, 1600);
  if (readerAlt) out.readerAlt = readerAlt;
  // Ship 2 (pro plan §8): how the page is shown, as geometry. Absent on a page without these fields (old snapshots stay
  // deep-equal); readers fall back to the drawing as drawn (artModeOf) whenever anything here is missing.
  if (page.artMode === 'panels') {
    out.artMode = 'panels';
    const cuts = publicCuts(page.render.cuts);
    if (cuts) out.render.cuts = cuts;
    // LAY-2: a page drawn into shaped cells shows its frames in their shapes, open edges and shadow (geometry only).
    const composition = publicComposition(page);
    if (composition) out.composition = composition;
  }
  if (page.frameStyle) out.frameStyle = { ...frameStyleOf(page) };
  const layers = publicLayers(page.layers, plan);
  if (layers.length) out.layers = layers;
  const motion = readerMotionPublished() ? publicMotion(page, layers) : undefined;
  if (motion) out.motion = motion;
  return out;
}

function publicCover(cover: Cover | undefined, plan: SnapshotPlan, art: AssetRef | undefined): Cover {
  const out: Cover = { render: { status: 'none', history: [] } };
  const readerAlt = cleanText(cover?.readerAlt, 1600);
  if (readerAlt) out.readerAlt = readerAlt;
  if (typeof cover?.title === 'string' && cover.title) out.title = cover.title;
  if (typeof cover?.tagline === 'string' && cover.tagline) out.tagline = cover.tagline;
  if (cover?.lettering === 'overlay' || cover?.lettering === 'in_art') out.lettering = cover.lettering;
  if (cover?.titleStyle && typeof cover.titleStyle === 'object') out.titleStyle = plain(cover.titleStyle);
  // PUB-1: the kicker line and the badge are drawn over the published cover (CoverTitleLayer). Where a cover cut from
  // the book came from (`source`) is the owner's provenance and never published.
  const kicker = normalizeKicker(cover?.kicker);
  if (kicker) out.kicker = kicker;
  const badge = normalizeCoverBadge(cover?.badge);
  if (badge) out.badge = badge;
  // Who made it and when, as the person had it printed. Left out where the maker's name stays at home (hideAuthor).
  const byline = plan.hideAuthor ? undefined : bookName(cover?.byline);
  if (byline) out.byline = byline;
  const asset = plan.includeCover && art ? publicAsset(art, plan) : null;
  if (asset) out.render = { status: 'ready', asset, history: [] };
  return out;
}

/**
 * §9.3 allow-list snapshot. Every path is the opaque pub/<assetKey>/ copy; no u/<user>/p/<project>
 * path, no project id, no private field anywhere. Pages are the planned (cleared + drawn) ones,
 * renumbered contiguously.
 */
export function buildSnapshot(doc: ComicDoc, plan: SnapshotPlan): ComicDoc {
  const at = num(plan.publishedAt) ? plan.publishedAt : 0;
  const wanted = new Set(plan.pageIds);
  const castIds = new Set((doc.cast || []).map((c) => String(c.id)));
  const pages: Page[] = [];
  for (const page of doc.pages || []) {
    if (!wanted.has(page.id)) continue;
    const pub = publicPage(doc, page, pages.length + 1, plan, castIds);
    if (pub) pages.push(pub);
  }
  const source = doc.format?.language || 'en';
  const editions = (plan.languages || []).filter((l) => !sameLanguage(l, source));
  const brief: ComicDoc['brief'] = { title: String(doc.brief?.title ?? ''), notes: [] };
  if (typeof doc.brief?.logline === 'string' && doc.brief.logline) brief.logline = doc.brief.logline;
  // A children's book that is not a storybook (a kids' comic or manga) is lettered under the children's coverage
  // cap (layout.ts coverCapFor reads the brief). The owner's audience, notes and premise stay private: the snapshot
  // carries only the fixed category word, so the reader letters every page under the same cap as the studio.
  if (doc.format?.kind !== 'storybook' && doc.brief && isKidsAudience(doc)) brief.audience = PUBLIC_KIDS_AUDIENCE;
  const style: ComicDoc['style'] = { status: 'locked', refs: [], options: [] };
  if (typeof doc.style?.name === 'string' && doc.style.name) style.name = doc.style.name;

  const snapshot: ComicDoc = {
    v: COMIC_DOC_VERSION,
    id: String(plan.publicationId || 'publication'),
    createdAt: at,
    updatedAt: at,
    rev: num(plan.rev) ? plan.rev : 0,
    brief,
    format: {
      kind: doc.format.kind,
      pageCount: pages.length,
      pageAspect: doc.format.pageAspect,
      panelsPerPage: doc.format.panelsPerPage,
      readingDirection: doc.format.readingDirection,
      lettering: doc.format.lettering,
      colorMode: doc.format.colorMode,
      language: source
    },
    source: {},
    style,
    cast: (doc.cast || []).map((c) => {
      // Meet the cast (fn-premiere): a member whose crop was published carries it as their sheet (the whole crop is the
      // figure) and their kind (an enum: the plate's role word). Everyone else keeps no sheet at all.
      const crop = doc.book?.castPage ? plan.castCrops?.[c.id] : undefined;
      const sheet: Character['sheet'] =
        crop && num(crop.w) && num(crop.h) && crop.w > 0 && crop.h > 0
          ? { status: 'ready', history: [], asset: { path: crop.dst, source: 'generated', at: 0, w: crop.w, h: crop.h } }
          : { status: 'none', history: [] };
      return {
        id: String(c.id),
        name: String(c.name ?? ''),
        tier: c.tier,
        ...(sheet.status === 'ready' && c.kind ? { kind: c.kind } : {}),
        look: { summary: '' },
        refs: [],
        sheet
      };
    }),
    places: [],
    pages,
    cover: publicCover(doc.cover, plan, publicCoverOf(doc)),
    planStatus: 'approved',
    settings: { ...DEFAULT_SETTINGS },
    spend: { totalUsd: 0, byKind: {}, entries: [] },
    gate: null,
    conversation: []
  };
  if (doc.letterStyle) snapshot.letterStyle = plain(doc.letterStyle);
  // LAY-4: the page design readers draw around each page, allow-listed to catalog ids and known words (its frame look
  // resolved here: a public copy carries no style read).
  const design = publicPageDesign(doc);
  if (design) snapshot.pageDesign = design;
  if (doc.book) snapshot.book = plain(publishedBookOf(doc, { hideAuthor: plan.hideAuthor }));
  if (doc.reader) snapshot.reader = plain(plan.hideAuthor ? withoutMaker(doc, doc.reader) : doc.reader);
  // Apps on people's phones read only the reader's own credits line: they get who made it from there.
  if (readerShowsParts(doc) && bookOf(doc).endPage && !plan.hideAuthor && !doc.reader?.credits?.trim()) {
    const maker = makerLineOf(creditLinesOf(doc));
    if (maker) snapshot.reader = { ...(snapshot.reader ?? plain(readerOf(doc))), credits: maker.text };
  }
  // PUB-4: the Extras section: the copies made (pub/ paths only, no live path, no verdict), and the notes' mark.
  const extras = publicExtras(plan, pages);
  if (extras) snapshot.extras = extras;
  snapshot.i18n = onlyPublishedLines(publicI18n(i18nOf(doc), editions), pages, i18nOf(doc));
  // Readers hear the cast (TR-1): the copies the publish made, path and length only (no hash, voice, cast or run).
  const castAudio = publicCastAudio(plan);
  if (castAudio) snapshot.castAudio = castAudio;
  return snapshot;
}

/** The published recordings of a plan (only the ones copied: publish() drops a copy that failed). */
const publicCastAudio = (plan: SnapshotPlan): ComicDoc['castAudio'] => {
  const editions: Record<string, Record<string, { path: string; ms: number }>> = {};
  for (const [lang, clips] of Object.entries(plan.audio ?? {})) {
    const out = Object.fromEntries(Object.entries(clips).map(([key, c]) => [key, { path: c.dst, ms: c.ms }]));
    if (Object.keys(out).length) editions[lang] = out;
  }
  return Object.keys(editions).length ? { editions } : undefined;
};

/**
 * Translations (and per-language balloon geometry) of the published lines only: a withheld page's
 * lines, or a line deleted since it was translated, never ride along in the public payload. Cover
 * and brief translations stay (the snapshot publishes both).
 *
 * Each kept line translation carries the source hash of the PUBLISHED line when it was current in
 * the live doc (publicI18n blanks it), so the snapshot is self-consistent: editionProgress /
 * editionReadiness over the public doc see a published edition as complete (the legacy
 * /public/:id `languages[].complete` and the reader's language list rely on it). The hash is of
 * public text only; a stale translation keeps '' (publishing refuses stale editions anyway).
 */
function onlyPublishedLines(i18n: NonNullable<ComicDoc['i18n']>, pages: Page[], live: I18nState): NonNullable<ComicDoc['i18n']> {
  const lines = new Map<string, Line>();
  for (const p of pages) for (const panel of p.panels) for (const l of panel.lines) lines.set(l.id, l);
  const keep = <T>(rec: Record<string, T> | undefined): Record<string, T> => Object.fromEntries(Object.entries(rec || {}).filter(([id]) => lines.has(id)));
  const editions: typeof i18n.editions = {};
  for (const [lang, e] of Object.entries(i18n.editions)) {
    const liveLines = live.editions[lang]?.lines || {};
    const out: Record<string, TextTranslation> = {};
    for (const [id, t] of Object.entries(keep(e.lines))) {
      const hash = lineSourceHash(lines.get(id)!);
      const current = Object.prototype.hasOwnProperty.call(liveLines, id) && liveLines[id]?.sourceHash === hash;
      out[id] = { ...t, sourceHash: current ? hash : '' };
    }
    editions[lang] = { ...e, lines: out, balloons: keep(e.balloons) };
  }
  return { ...i18n, editions };
}

/** PUB-4: the published Extras (only copies the plan made), or undefined when there is nothing to show. */
function publicExtras(plan: SnapshotPlan, pages: readonly Page[]): PublicExtras | undefined {
  const ex = plan.extras;
  if (!ex) return undefined;
  const asset = (c: { dst: string; w?: number; h?: number }): AssetRef => ({ path: c.dst, source: 'generated', at: 0, ...(num(c.w) ? { w: c.w } : {}), ...(num(c.h) ? { h: c.h } : {}) });
  const out: PublicExtras = { v: 1 };
  if (ex.covers.length) out.covers = ex.covers.map(asset);
  if (ex.sketches.length) out.sketches = ex.sketches.map((s) => ({ asset: asset(s), label: cleanText(s.label, 60) || 'Sketch' }));
  if (ex.notes && pages.some((p) => p.readerNote)) out.notes = true;
  return out.covers || out.sketches || out.notes ? out : undefined;
}

/**
 * A line that says the maker's name, in any case and wherever it stands in the line; in a comic made with all its parts
 * also one that signs the book ("Story by …") without a name on record: its credits show on the reader's last page.
 */
const namesMaker = (doc: Pick<ComicDoc, 'book'>, line: string | undefined): boolean => {
  if (readerShowsParts(doc) && signsBook(line)) return true;
  const author = bookName(doc.book?.author)?.toLowerCase();
  return !!author && !!line?.toLowerCase().includes(author);
};
/** The End card's settings without a credits line that says the maker's name (hideAuthor). */
const withoutMaker = (doc: ComicDoc, reader: ReaderSettings): ReaderSettings => {
  if (!namesMaker(doc, reader.credits)) return reader;
  const { credits: _named, ...rest } = reader;
  return rest;
};

/**
 * The book settings readers get: everything but the owner's premiere mark (fn-premiere).
 *
 * A comic made since books start with all their parts is written down finished: its parts as they are in the whole book
 * (the copy holds only the drawn pages, so it could not work them out again), its credit lines as words, and an empty
 * `auto`, the mark of such a comic. An older comic's settings go out exactly as stored.
 *
 * What such a comic does not print stays home too: no credit lines with its last page off, and no name with neither that
 * page nor a title page.
 *
 * `hideAuthor`: the maker's name stays out, and every credit line that says it. The person's own copy, their PDF and
 * their print keep it.
 */
export function publishedBookOf(doc: ComicDoc, opts: { hideAuthor?: boolean } = {}): ComicDoc['book'] {
  const stored = doc.book;
  if (!stored) return stored;
  const marked = readerShowsParts(doc);
  if (!marked && stored.premieredAt === undefined && !opts.hideAuthor) return stored;
  const { premieredAt: _premiered, ...rest } = marked ? bookOf(doc) : stored;
  const out: BookSettings = marked ? { ...rest, auto: [], credits: rest.endPage ? creditLinesOf(doc).map((l) => l.text) : [] } : { ...rest };
  if (marked && !rest.endPage && !rest.titlePage) delete out.author;
  if (!opts.hideAuthor) return out;
  const { author: _author, ...unsigned } = out;
  return { ...unsigned, ...(out.credits ? { credits: out.credits.filter((c) => !namesMaker(doc, c)) } : {}) };
}

/** Every storage path inside a snapshot (assets + variants), for the reader's url map. */
export function snapshotPaths(snapshot: ComicDoc): string[] {
  const out = new Set<string>();
  const add = (a?: AssetRef) => {
    if (!a?.path) return;
    out.add(a.path);
    for (const v of a.variants || []) if (v?.path) out.add(v.path);
  };
  add(snapshot.cover?.render?.asset);
  // PUB-2: a series page's issue covers (its own pub/<key>/m/ copies).
  for (const m of snapshot.series?.members || []) if (m?.cover?.path) out.add(m.cover.path);
  // Meet the cast: the published crops (only ever pub/ copies: buildSnapshot sets nothing else on a public sheet).
  for (const c of snapshot.cast || []) if (c.sheet?.status === 'ready') add(c.sheet.asset);
  // PUB-4: the Extras' copies.
  const extras = readPublicExtras(snapshot.extras);
  for (const a of extras?.covers ?? []) add(a);
  for (const s of extras?.sketches ?? []) add(s.asset);
  for (const p of snapshot.pages || []) {
    add(p.render?.asset);
    // Ship 2: the pictures published frames and printed overlays show (their opaque copies).
    for (const path of pageSourcePaths(p, { printOnly: true })) out.add(path);
  }
  // Readers hear the cast: the published recordings (pub/ copies only, like everything else here).
  for (const clips of Object.values(snapshot.castAudio?.editions ?? {})) for (const c of Object.values(clips)) if (c?.path) out.add(c.path);
  return [...out];
}

// ── Content fingerprint ("changes since publishing") ─────────────────────────

/** PUB-4: what the Extras show, as a value (picked pictures, their names, each page's note while notes are on). */
const extrasFingerprint = (doc: ComicDoc): unknown => {
  const ex = extrasOf(doc);
  return ex ? [ex.covers.map((c) => c.asset.path), ex.sketches.map((s) => [s.asset.path, s.label]), ex.notes.map((n) => [n.pageId, n.text])] : null;
};

/** Everything a reader would see from the live doc, as one value (hashed by the two fingerprints below). */
const fingerprintView = (doc: ComicDoc, languages: string[]) => {
  const source = doc.format?.language || 'en';
  const editions = languages.filter((l) => !sameLanguage(l, source));
  return {
    brief: [doc.brief?.title, doc.brief?.logline],
    ...(doc.cover?.readerAlt ? { coverAlt: doc.cover.readerAlt } : {}),
    format: [doc.format?.kind, doc.format?.pageAspect, doc.format?.readingDirection, doc.format?.lettering],
    // The cover readers get: hiding or showing a handmade book's by-line (or moving its box) is a change since publishing.
    cover: [
      doc.cover?.title,
      doc.cover?.tagline,
      doc.cover?.lettering,
      doc.cover?.titleStyle,
      coverGoesOut(doc) ? publicCoverOf(doc)?.path ?? '' : '',
      // PUB-1: the kicker and badge readers see on the cover, only when set (older covers keep their fingerprint).
      ...(doc.cover?.kicker || doc.cover?.badge ? [doc.cover.kicker ?? null, doc.cover.badge ?? null] : []),
      ...(doc.cover?.byline ? [{ byline: doc.cover.byline }] : [])
    ],
    // PUB-1: the link card's design (what the link preview shows), only when the person designed one.
    ...(doc.release?.card ? { releaseCard: doc.release.card } : {}),
    // PUB-4: the Extras readers get (the pictures picked and the notes), only while they are on, so every comic without
    // them keeps the fingerprint it was published with.
    ...(doc.release?.extras?.on ? { extras: extrasFingerprint(doc) } : {}),
    pages: drawnPages(doc).map((p) => {
      const tuple: unknown[] = [
        p.id,
        p.render.asset!.path,
        p.chapterTitle,
        // A named style (Line.styleId) is appended only when set, so an old comic keeps the fingerprint it was published with.
        (p.panels || []).map((pn) => (pn.lines || []).map((l) => (styleIdOf(l) ? [l.id, l.kind, l.speakerId, l.text, l.style, l.styleId] : [l.id, l.kind, l.speakerId, l.text, l.style]))),
        p.balloons
      ];
      // Ship 2: the published layout geometry, appended only when the page has some, so a page without frames,
      // overlays or a frame style keeps the fingerprint it had (no false "changes since publishing").
      const geometry = layoutGeometryOf(p);
      if (geometry) tuple.push(geometry);
      if (p.readerAlt) tuple.push({ readerAlt: p.readerAlt });
      return tuple;
    }),
    cast: (doc.cast || []).map((c) => [c.id, c.name]),
    // Meet the cast (fn-premiere): who is on the page, which sheet their crop comes from and their role word. Only
    // while the page is in the book, so every comic without it keeps the fingerprint it was published with; a redrawn
    // or newly drawn sheet then reads as a change since publishing (the public page shows the published crops).
    ...(castPageShown(doc) ? { castPlate: castPlateMembers(doc).map((m) => [m.id, m.asset.path, m.role]) } : {}),
    letterStyle: doc.letterStyle,
    // LAY-4: a page design, appended only when the comic has one, so every comic without it keeps its fingerprint.
    ...(publicPageDesign(doc) ? { pageDesign: publicPageDesign(doc) } : {}),
    // When the owner's premiere played is the owner's own business: never a change since publishing. The maker's name
    // counts here even where the copy leaves it out: the fingerprint does not know the account.
    book: publishedBookOf(doc),
    reader: doc.reader,
    i18n: publicI18n(i18nOf(doc), editions),
    // Readers hear the cast: the recordings readers would hear, only while it is on (every other comic keeps its
    // fingerprint), so a line recorded again since publishing reads as a change since publishing.
    ...(doc.reader?.castAudio ? { castAudio: readersCastClips(doc, drawnPages(doc).map((p) => p.id), languages) } : {})
  };
};

/**
 * What a reader sees of a page's Ship 2 layout (pro plan §8): display mode, frame style, frames (box, crop, border with
 * its look, stacking, picture), the current cut boxes in panels mode and the printed overlays (a library sticker's
 * reference rides `src`). Pro Edit (PE-SERVER): an effect's `fx` and an overlay's `blend` are appended to its entry, and
 * the page's motion as publicMotion publishes it to the geometry (only while readerMotionPublished()), each only when
 * present, so a page without them keeps the fingerprint it had and republishing sees an effect, blend or animation edit.
 * Opaque overlays (a newer build's, never published) are left out. Undefined when the page has none of it.
 */
export const layoutGeometryOf = (p: Page): unknown => {
  const frames = (p.panels || []).filter((pn) => !!pn.frame).map((pn) => [pn.id, pn.frame!.box, pn.frame!.fit, pn.frame!.src?.path, pn.frame!.src?.box, pn.frame!.border, pn.frame!.z]);
  const printedLayers = (p.layers || []).filter((l) => l.print !== false && !isOpaqueLayer(l));
  const printed = printedLayers.map((l) => {
    const entry: unknown[] = [l.id, l.kind, l.box, l.rot, l.z, l.clip, l.opacity, l.flip, l.src, l.shape];
    if (l.fx !== undefined || l.blend !== undefined) entry.push(l.fx ?? null, l.blend ?? null);
    return entry;
  });
  const cuts = p.artMode === 'panels' ? (p.render.cuts?.cuts || []).map((c) => [c.panelId, c.drawn, c.box]) : [];
  const motion = readerMotionPublished() ? motionGeometryOf(p, printedLayers) : undefined;
  if (p.artMode !== 'panels' && !p.frameStyle && !frames.length && !printed.length && !motion) return undefined;
  const out: Record<string, unknown> = { mode: p.artMode ?? null, style: p.frameStyle ?? null, frames, cuts, layers: printed };
  if (motion) out.motion = motion;
  // LAY-2: the shapes, edges and shadow a page shown in frames is drawn with, only when it has some (publicComposition).
  const composition = p.artMode === 'panels' ? publicComposition(p) : undefined;
  if (composition) out.composition = composition;
  return out;
};

/** The page's motion as readers would get it, by publicMotion's own rule without the publish plan: a clip counts only
 *  when it is aimed at a printed overlay of the page or a line or panel the page has, a camera move only for a panel
 *  of the page. So an edit of a dangling clip (its balloon deleted) moves nothing, as a republish would ship nothing new;
 *  bringing the target back changes the page's entry anyway. */
const motionGeometryOf = (p: Page, printedLayers: readonly Pick<PageLayer, 'id'>[]): unknown => {
  const m = publicMotion(p, printedLayers);
  return m ? [m.clips, m.camera ?? null, m.hold ?? null] : undefined;
};

/**
 * Hash of everything a reader would see from the live doc (art paths, text, layout, lettering,
 * published translations). Equal fingerprints ⇒ republishing would change nothing.
 *
 * Canonical (back-compat F1, like the spec hashes): object keys are sorted at every depth, so a jsonb save and
 * reload — which reorders the keys of balloons, line styles, letterStyle, book, reader and i18n — never makes
 * the published version look behind when nothing changed. Array order (pages, panels, lines) still counts.
 */
export function contentFingerprint(doc: ComicDoc, languages: string[]): string {
  return hashString(stableStringify(fingerprintView(doc, languages)));
}

/**
 * The pre-F1 fingerprint (JSON.stringify in the doc's in-memory key order), which rows published before canonical
 * fingerprints carry. Accepted by fingerprintMatches until the next publish stores the canonical one.
 */
export function legacyContentFingerprint(doc: ComicDoc, languages: string[]): string {
  return hashString(JSON.stringify(fingerprintView(doc, languages)));
}

/**
 * Whether a publication row's stored fingerprint still describes the live doc: the canonical fingerprint, or —
 * for a row published before canonical fingerprints — the legacy one. A legacy hash stamped in a session whose
 * keys were later reordered can still differ once; the next publish stores the canonical form and that clears.
 */
export function fingerprintMatches(doc: ComicDoc, languages: string[], stored: string): boolean {
  if (!stored) return false;
  return stored === contentFingerprint(doc, languages) || stored === legacyContentFingerprint(doc, languages);
}

// ── Share card ───────────────────────────────────────────────────────────────

export interface CardInputs {
  doc: ComicDoc;
  snapshot: ComicDoc;
  languages: string[];
  /** Public URL builder for a pub/ path. */
  publicUrl: (path: string) => string;
  og: ShareCard['og'];
  themeColor?: string;
  creator?: string;
}

/** Localized title/description for one published language (source when lang is the source). */
export function localizedText(doc: ComicDoc, lang: string, pageCount: number): { title: string; description: string } {
  const view = sameLanguage(lang, doc.format?.language) ? doc : localizeDoc(doc, lang);
  const title = cleanText(view.brief?.title || view.cover?.title || 'Untitled comic', 90) || 'Untitled comic';
  const label = kindLabelOf(doc.format?.kind).toLowerCase();
  const fallback = `A ${pageCount}-page ${label} made with DreamStream Studio`;
  const description = cleanText(view.brief?.logline || view.cover?.tagline || fallback, 200) || fallback;
  return { title, description };
}

/** The 1080w public URL of the cover (else the first page), for instant first paint. */
export function coverUrlOf(snapshot: ComicDoc, publicUrl: (path: string) => string): string | undefined {
  const asset = snapshot.cover?.render?.asset || snapshot.pages?.[0]?.render?.asset;
  if (!asset) return undefined;
  const v1080 = (asset.variants || []).find((v) => v.w === 1080) || (asset.variants || []).slice(-1)[0];
  return publicUrl((v1080 || asset).path);
}

export function buildShareCard(input: CardInputs): ShareCard {
  const { doc, snapshot, languages } = input;
  const pageCount = snapshot.pages.length;
  const kindLabel = kindLabelOf(doc.format?.kind);
  const source = localizedText(doc, doc.format?.language || 'en', pageCount);
  const i18n: ShareCard['i18n'] = {};
  for (const lang of languages) i18n[lang] = localizedText(doc, lang, pageCount);
  const primary = i18n[languages[0]] || source;
  const card: ShareCard = {
    v: 1,
    title: primary.title,
    description: primary.description,
    kindLabel,
    pageCount,
    aspect: doc.format.pageAspect,
    og: input.og,
    i18n
  };
  const coverUrl = coverUrlOf(snapshot, input.publicUrl);
  if (coverUrl) card.coverUrl = coverUrl;
  if (input.creator) card.creator = cleanText(input.creator, 40);
  if (input.themeColor && /^#[0-9a-fA-F]{6}$/.test(input.themeColor)) card.themeColor = input.themeColor;
  return card;
}

/** "English / Hindi" for the OG meta row: the card's own words, in the app's language (owner decision 24). */
export const languagesLabel = (languages: string[]): string =>
  languages.map((l) => languageName(l)).slice(0, 4).join(' / ');

/** File-name-safe language slot: 'zh-Hans' → 'zhhans'. */
export const langSlot = (lang: string): string => (String(lang || '').toLowerCase().replace(/[^a-z0-9]/g, '') || 'src').slice(0, 12);

export const OG_PATH_RE = /^pub\/[A-Za-z0-9]{22}\/og-[a-z0-9]{2,12}-[0-9a-f]{12}\.jpg$/;
export const ogPath = (assetKey: string, lang: string, hash12: string): string => `pub/${assetKey}/og-${langSlot(lang)}-${hash12}.jpg`;
