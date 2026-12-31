// "Start issue 2" (PUB-2; docs/features/series-and-collections.md): a new comic seeded from issue N, free.
//
// seedNextIssue is pure: it builds issue N+1's doc from issue N's, keeping what makes the series look and read the same
// — the brief's basics (audience, genre, tone, setting, themes; never the premise, logline or notes), the format, the
// whole look (refs and samples, board, profile, tune, lead), the cast and places with their sheets (current drawing only),
// the lettering, LAY's page design, the book and reader settings (with "Previously…" on, filled from issue N's blurb or
// logline), the consistency settings, the cover's title style and kicker with software lettering (owner decision 1/16)
// and the badge "No. N+1", the image-model lock and the person's own settings (never the budget cap). It never copies
// pages, the conversation, memory, archive, trash, the ref inbox, translations, the publication, safety, spend, a plan
// of work, a draft, the release card or a handmade book.
//
// copyIssueAssets then copies every image the seed points at into the new comic's own lanes (AssetStore.copyIntoComic:
// same lane, same bytes, every field kept, so an upload stays an upload), at most ISSUE_COPY_LIMIT images (each with its
// size copies), and rewrites every path in the seed; a sheet that was current with issue N's look is stamped current for
// issue N+1's. On any failure the copies made so far are removed and the error is thrown.
//
// A young age said in issue N (owner decision 2) carries over as a PG clamp and the simple voice (seedNextIssue).

import { bookName, emptyRender, mapAssetRefs, newId, placeSpecHash, sheetSpecHash, type AssetRef, type Character, type ComicDoc, type Msg, type Place, type RefAsset, type RenderState } from '../../../../shared/comic/doc.js';
import { createEmptyDoc } from '../../../../shared/comic/doc.js';
import { issueBadgeText, issueTitleFor, SET_LIMITS } from '../../../../shared/comic/release/set.js';
import { signsBook } from '../../../../shared/comic/book.js';
import { minRating } from '../../../../shared/comic/safety.js';
import { statedYoungIn } from '../../../../shared/comic/voiceDoc.js';
import { isLibraryPath } from '../storagePaths.js';
import { copyIntoComicPath } from '../assets.js';
import { StudioError, type AssetStore } from '../types.js';

/**
 * Most images one Start issue copies (sheets first, then the look, then photos). Each copy brings its size copies along
 * (up to two: 480 and 1080 wide), every one registered for the comic like any stored image, so at most 180 objects.
 */
export const ISSUE_COPY_LIMIT = 60;

/** The three send-on-tap chips under the greeting (KID's chip policy caps how many a screen shows). */
export const NEXT_ISSUE_CHIPS = ['Pick up where it ended', 'A brand-new adventure', 'Someone new arrives'] as const;

const sheetOnly = (r: RenderState | undefined): RenderState =>
  r?.status === 'ready' && r.asset?.path ? { status: 'ready', asset: r.asset, history: [], ...(r.specHash ? { specHash: r.specHash } : {}) } : emptyRender();

/** The names the greeting shows: the leads first, at most three, named members only. */
const shownNames = (cast: readonly Pick<Character, 'name' | 'tier'>[]): string[] =>
  [...cast]
    .sort((a, b) => (a.tier === 'lead' ? 0 : a.tier === 'support' ? 1 : 2) - (b.tier === 'lead' ? 0 : b.tier === 'support' ? 1 : 2))
    .map((c) => (c.name || '').trim())
    .filter(Boolean)
    .slice(0, 3);

/** "Tilly, Max and Grandpa" (the leads first, at most three names). */
export const castNames = (cast: readonly Pick<Character, 'name' | 'tier'>[]): string => {
  const shown = shownNames(cast);
  if (!shown.length) return '';
  return shown.length === 1 ? shown[0] : `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`;
};

/** The one free greeting the new issue opens with: the issue, who is back, and an open question. */
export const nextIssueGreeting = (seriesTitle: string, n: number, cast: readonly Pick<Character, 'name' | 'tier'>[], now: number, kids = false): Msg => {
  const who = castNames(cast);
  const book = kids ? 'Book' : 'Issue';
  // The verb follows the names shown ("Tilly is here", "Tilly and Max are here"), not the whole cast.
  const back = who ? ` ${who} ${shownNames(cast).length === 1 ? 'is' : 'are'} here, drawn exactly the same.` : ' The look and lettering are the same as before.';
  return {
    id: newId('msg'),
    role: 'assistant',
    text: `${book} ${n} of ${seriesTitle}.${back} What happens next?`,
    at: now,
    suggestions: [...NEXT_ISSUE_CHIPS]
  };
};

export interface SeedOptions {
  /** The new comic's id. */
  id: string;
  /** Its issue number in the series. */
  n: number;
  /** The series' title (the new issue starts as "<series> · Issue n"). */
  seriesTitle: string;
  now: number;
  /** A young or simple creator: "Book 2" in the greeting. */
  kids?: boolean;
}

/**
 * Issue N+1's doc from issue N's (pure; image paths still point at issue N until copyIssueAssets runs).
 *
 * A young age said in issue N's conversation (owner decision 2: "I'm 8", on any account) is recomputed from each
 * comic's own messages, so it would not reach issue N+1's fresh conversation. The protection carries over instead,
 * without storing an age: the rating is clamped to PG at most (never raised), the Director talks the simple way (a
 * young creator's simple is the young voice) unless the person chose another, and the greeting says "Book".
 */
export function seedNextIssue(prev: ComicDoc, opts: SeedOptions): ComicDoc {
  const base = createEmptyDoc(opts.id, issueTitleFor(opts.seriesTitle, opts.n), opts.now);
  const b = prev.brief;
  const young = statedYoungIn(prev);
  const rating = young ? minRating(prev.settings.rating, 'PG') : prev.settings.rating;
  const voice = prev.settings.voice ?? (young ? 'simple' : undefined);
  const doc: ComicDoc = {
    ...base,
    brief: {
      title: issueTitleFor(opts.seriesTitle, opts.n),
      notes: [],
      ...(b.genre ? { genre: b.genre } : {}),
      ...(b.tone ? { tone: b.tone } : {}),
      ...(b.audience ? { audience: b.audience } : {}),
      ...(b.setting ? { setting: b.setting } : {}),
      ...(b.themes?.length ? { themes: [...b.themes] } : {})
    },
    format: { ...prev.format },
    style: {
      ...prev.style,
      // A style test that was never picked is issue N's history, not the look: only the look itself carries over.
      options: [],
      refs: prev.style.refs.map((r) => ({ ...r })),
      // Page 1 of a new run is judged again against the same drawings.
      ...(prev.style.pilot ? { pilot: undefined } : {})
    },
    cast: prev.cast.map((c) => ({ ...c, refs: c.refs.map((r) => ({ ...r })), sheet: sheetOnly(c.sheet) })),
    places: prev.places.map((p): Place => ({ ...p, refs: p.refs.map((r) => ({ ...r })), sheet: sheetOnly(p.sheet) })),
    cover: {
      render: emptyRender(),
      title: issueTitleFor(opts.seriesTitle, opts.n),
      // Software lettering, so the series title, the issue number and translations stay the same across issues.
      lettering: 'overlay',
      ...(prev.cover.titleStyle ? { titleStyle: JSON.parse(JSON.stringify(prev.cover.titleStyle)) } : {}),
      ...(prev.cover.kicker ? { kicker: prev.cover.kicker } : {}),
      badge: { kind: 'text', text: issueBadgeText(opts.n) }
    },
    settings: {
      quality: prev.settings.quality,
      confirm: prev.settings.confirm,
      bigSpendUsd: prev.settings.bigSpendUsd,
      ...(rating ? { rating } : {}),
      ...(prev.settings.reviewFirstRender !== undefined ? { reviewFirstRender: prev.settings.reviewFirstRender } : {}),
      ...(voice ? { voice } : {})
    },
    letterStyle: prev.letterStyle ? JSON.parse(JSON.stringify(prev.letterStyle)) : base.letterStyle,
    conversation: [nextIssueGreeting(opts.seriesTitle, opts.n, prev.cast, opts.now, opts.kids || young)]
  };
  delete (doc.style as { pilot?: unknown }).pilot;
  if (prev.pageDesign) doc.pageDesign = JSON.parse(JSON.stringify(prev.pageDesign));
  const previously = (prev.book?.blurb || prev.brief.logline || '').trim().slice(0, SET_LIMITS.previouslyChars);
  const { premieredAt: _premiered, previously: _prevPlate, ...book } = prev.book ?? base.book!;
  doc.reader = prev.reader ? { ...prev.reader } : base.reader;
  // The name a young person signed with stays with the comic they said their age in: the next one asks again.
  if (young) {
    const named = bookName(book.author)?.toLowerCase();
    const signs = (line: string | undefined) => signsBook(line) || (!!named && !!line?.toLowerCase().includes(named));
    delete book.author;
    if (book.credits) book.credits = book.credits.filter((c) => !signs(c));
    if (doc.reader && signs(doc.reader.credits)) delete doc.reader.credits;
  }
  doc.book = { ...book, previously: { on: true, ...(previously ? { text: previously } : {}) } };
  if (prev.consistency) {
    const { styleKeyPageId: _key, skip: _skip, ...consistency } = prev.consistency;
    if (Object.keys(consistency).length) doc.consistency = consistency;
  }
  if (prev.imageModel) doc.imageModel = JSON.parse(JSON.stringify(prev.imageModel));
  return doc;
}

/** Every stored image the seed points at, in copy priority order: sheets, the board, the look's drawings, then photos. */
const assetsInOrder = (doc: ComicDoc): AssetRef[] => {
  const out: AssetRef[] = [];
  const push = (a: AssetRef | undefined) => {
    if (a?.path) out.push(a);
  };
  for (const c of doc.cast) push(c.sheet.asset);
  for (const p of doc.places) push(p.sheet.asset);
  push(doc.style.board);
  for (const r of doc.style.refs) push(r);
  for (const c of doc.cast) for (const r of c.refs) push(r);
  for (const p of doc.places) for (const r of p.refs) push(r);
  return out;
};

const deepReplace = <T>(value: T, map: Map<string, string>): T =>
  JSON.parse(JSON.stringify(value), (_k, v) => (typeof v === 'string' && map.has(v) ? map.get(v) : v)) as T;

/**
 * Copy every image the seed points at into `seed.id` (the new comic) and rewrite its paths. Images that may not be copied
 * (not this person's, another comic's) and those past the cap are left out: a photo is dropped from its list, a sheet
 * goes back to "not drawn". Library images are shared, not copied. Returns the doc and the new paths (for cleanup).
 */
export async function copyIssueAssets(
  assets: Pick<AssetStore, 'copyIntoComic' | 'remove'>,
  seed: ComicDoc,
  args: { userId: string; from: string }
): Promise<{ doc: ComicDoc; copied: string[] }> {
  if (!assets.copyIntoComic) throw new StudioError('NOT_AVAILABLE', 'Starting a new issue isn’t available right now. Try again in a moment.', { status: 503 });
  const scope = { userId: args.userId, from: args.from, to: seed.id };
  const copyable = (p: string) => !!copyIntoComicPath(p, scope, 'probe');
  const keep = new Set<string>();
  let count = 0;
  for (const a of assetsInOrder(seed)) {
    if (isLibraryPath(a.path)) {
      keep.add(a.path);
      continue;
    }
    if (keep.has(a.path) || !copyable(a.path) || count >= ISSUE_COPY_LIMIT) continue;
    keep.add(a.path);
    count += 1;
  }
  // Which sheets were current with issue N's look (the seed keeps everything their spec hash reads but the board's path,
  // which the copy rewrites): those are stamped again afterwards, so a sheet drawn exactly the same never reads as out of
  // date. A sheet that was already out of date stays so.
  const currentCast = new Set(seed.cast.filter((c) => c.sheet.status === 'ready' && c.sheet.specHash === sheetSpecHash(seed, c)).map((c) => c.id));
  const currentPlaces = new Set(seed.places.filter((p) => p.sheet.status === 'ready' && p.sheet.specHash === placeSpecHash(seed, p)).map((p) => p.id));
  // Prune what is not carried over before copying anything.
  const kept = (r: RefAsset) => keep.has(r.path);
  let doc: ComicDoc = {
    ...seed,
    style: { ...seed.style, refs: seed.style.refs.filter(kept), ...(seed.style.board && !keep.has(seed.style.board.path) ? { board: undefined } : {}) },
    cast: seed.cast.map((c) => ({ ...c, refs: c.refs.filter(kept), sheet: c.sheet.asset && !keep.has(c.sheet.asset.path) ? emptyRender() : c.sheet })),
    places: seed.places.map((p) => ({ ...p, refs: p.refs.filter(kept), sheet: p.sheet.asset && !keep.has(p.sheet.asset.path) ? emptyRender() : p.sheet }))
  };
  if (!doc.style.board) delete doc.style.board;

  const copied: string[] = [];
  const replaced = new Map<string, AssetRef>();
  try {
    for (const path of keep) {
      if (isLibraryPath(path)) continue;
      let asset: AssetRef | undefined;
      mapAssetRefs(doc, (a) => {
        if (!asset && a.path === path) asset = a;
        return a;
      });
      if (!asset) continue;
      // A crop's pre-crop original stays with issue N (its "Reset crop" is issue N's): the copy is the cropped image.
      const { original: _original, crop: _crop, derivedFrom: _derived, ...plain } = asset as RefAsset;
      const next = await assets.copyIntoComic(plain as AssetRef, scope);
      copied.push(next.path, ...(next.variants || []).map((v) => v.path));
      replaced.set(path, next);
    }
  } catch (err) {
    if (copied.length) await assets.remove(copied).catch(() => undefined);
    throw err instanceof StudioError ? err : new StudioError('NOT_AVAILABLE', 'The cast and look couldn’t be copied just now, so nothing was made. Try again in a moment.', { status: 503, cause: err });
  }
  doc = mapAssetRefs(doc, (a) => {
    const next = replaced.get(a.path);
    if (!next) return a;
    const { original: _original, crop: _crop, derivedFrom: _derived, ...rest } = a as RefAsset;
    return { ...rest, path: next.path, ...(next.variants?.length ? { variants: next.variants } : {}) } as AssetRef;
  });
  // Paths named elsewhere in the look (the measured set, a figure's drawing) follow their copies.
  const paths = new Map<string, string>();
  for (const [from, to] of replaced) paths.set(from, to.path);
  if (paths.size && doc.style.profile) doc = { ...doc, style: { ...doc.style, profile: deepReplace(doc.style.profile, paths) } };
  const restamped = doc;
  doc = {
    ...doc,
    cast: doc.cast.map((c) => (currentCast.has(c.id) && c.sheet.status === 'ready' ? { ...c, sheet: { ...c.sheet, specHash: sheetSpecHash(restamped, c) } } : c)),
    places: doc.places.map((p) => (currentPlaces.has(p.id) && p.sheet.status === 'ready' ? { ...p, sheet: { ...p.sheet, specHash: placeSpecHash(restamped, p) } } : p))
  };
  return { doc, copied };
}
