// The Book bench's view model (pure, tested): what each tile says, which problem it shows in words and what the family
// can do about it, which photo becomes the cover, and the bottom bar's line. Built from the book in the doc (every
// device sees it) and the photos this device is still preparing or sending (only this device sees those).

import type { HandmadeBook, HandmadePhoto, Pt, Quad } from '../../../shared/comic/handmade/types';
import { currentFlat, orderedPhotos } from '../../../shared/comic/handmade/book';
import { COVER_LIKE } from '../../../shared/comic/handmade/detect';
import type { CleanupRecipe, CleanupFlag } from '../../../shared/comic/handmade/types';
import { REF_LIMITS } from '../../../shared/comic/refs';

/** A photo on this device: picked, being prepared, sent, or not sent. */
export interface LocalPhoto {
  key: string;
  name: string;
  /** The picked file (kept for Try again, the second half of a spread and the corner preview). */
  file?: Blob;
  /** Object URL of the picked photo. */
  originalUrl?: string;
  /** Object URL of this device's cleaned preview. */
  previewUrl?: string;
  stage: 'preparing' | 'uploading' | 'sent' | 'failed';
  /** 0..1 while uploading. */
  progress: number;
  error?: LocalError;
  /** The server's id once it is in the book. */
  photoId?: string;
  /** Already in the book (same file): the path it matches. */
  duplicateOf?: string;
  /** Looks like a photo already in the book. */
  nearOf?: string;
  analysis?: LocalAnalysis;
  /** The photo it retakes (the new one takes its place). */
  replaces?: string;
  /** Which page of a spread this upload is. */
  half?: 'left' | 'right';
  /** The order the photos were added in (the tray shows unsent photos after the book's). */
  addedAt: number;
}

export type LocalError =
  | { kind: 'heic'; message: string }
  | { kind: 'type'; message: string }
  | { kind: 'not_sent'; message: string }
  | { kind: 'limit'; message: string }
  | { kind: 'refused'; message: string };

/** What this device's worker found. */
export interface LocalAnalysis {
  recipe: CleanupRecipe;
  confidence: number;
  flags: CleanupFlag[];
  cutSides: ('top' | 'right' | 'bottom' | 'left')[];
  coverScore: number;
  /** The page's corners in the picked photo (normalized), for the lift. */
  quad: Quad;
}

export type TileStatus = 'preparing' | 'uploading' | 'straightening' | 'ready' | 'failed';

export type ProblemKind =
  | 'corners'
  | 'finger'
  | 'dark'
  | 'blurry'
  | 'two_pages'
  | 'cut_edge'
  | 'duplicate'
  | 'near_duplicate'
  | 'heic'
  | 'type'
  | 'not_sent'
  | 'limit'
  | 'refused'
  | 'flatten_failed';

export type ProblemAction = 'retake' | 'keep' | 'fix_corners' | 'keep_both' | 'just_this_one' | 'remove' | 'try_again' | 'as_is';

export interface Problem {
  kind: ProblemKind;
  message: string;
  actions: { action: ProblemAction; label: string }[];
}

export interface TileView {
  key: string;
  photoId?: string;
  local?: LocalPhoto;
  photo?: HandmadePhoto;
  status: TileStatus;
  /** The ring's word ("Uploading 45%"). */
  statusLabel: string;
  progress?: number;
  isCover: boolean;
  /** 1-based place in the book (the cover is "Cover"). */
  pageLabel: string;
  problem: Problem | null;
}

export const MESSAGES = {
  finger: 'A finger covers part of the drawing. Hold the page by its edge.',
  dark: 'Too dark to read well.',
  blurry: 'Too blurry to read well.',
  twoPages: 'Two pages in this photo. Keep both?',
  duplicate: 'You already added this page.',
  notSent: 'Not sent.',
  flattenFailed: 'Couldn’t straighten this one.',
  corners: 'Check the corners',
  cutSomewhere: 'Some words may be cut off at the edge.',
  limit: `That's ${REF_LIMITS.handmade} photos, the most one book can hold.`,
  coach: 'Cover first, then each page. Any order works.',
  noCover: 'No cover? Use a drawing from a page, or leave it for later.'
} as const;

const SIDE_WORD: Record<string, string> = { top: 'top', right: 'right side', bottom: 'bottom', left: 'left side' };
/** Names the side only when it is known. */
export const cutMessage = (sides: string[]): string => (SIDE_WORD[sides[0]] ? `Words run off the ${SIDE_WORD[sides[0]]}.` : MESSAGES.cutSomewhere);

/** The sides of a page that lie on the photo's edge, from its corners. */
export const cutSidesOf = (quad: Quad): ('top' | 'right' | 'bottom' | 'left')[] => {
  const near = 0.01;
  const out: ('top' | 'right' | 'bottom' | 'left')[] = [];
  const xs = quad.map((p) => p[0]);
  const ys = quad.map((p) => p[1]);
  if (Math.max(xs[1], xs[2]) >= 1 - near) out.push('right');
  if (Math.min(xs[0], xs[3]) <= near) out.push('left');
  if (Math.min(ys[0], ys[1]) <= near) out.push('top');
  if (Math.max(ys[2], ys[3]) >= 1 - near) out.push('bottom');
  return out;
};

const RETAKE = { action: 'retake' as const, label: 'Retake' };
const KEEP = { action: 'keep' as const, label: 'Keep it' };

/** The one problem a tile shows (the most useful first), in words with its choices; null when there is none. */
export const problemOf = (photo: HandmadePhoto | undefined, local: LocalPhoto | undefined, opts: { dismissed: ReadonlySet<string>; flattenFailed: boolean }): Problem | null => {
  // A local problem's words were chosen by the bench (calm copy), never a browser's or a server's raw text.
  const fault = local?.error;
  if (fault) {
    const words = fault.message;
    if (fault.kind === 'not_sent') return { kind: 'not_sent', message: words || MESSAGES.notSent, actions: [{ action: 'try_again', label: 'Try again' }] };
    if (fault.kind === 'heic') return { kind: 'heic', message: words, actions: [{ action: 'remove', label: 'Remove' }] };
    if (fault.kind === 'limit') return { kind: 'limit', message: MESSAGES.limit, actions: [{ action: 'remove', label: 'Remove' }] };
    return { kind: fault.kind === 'type' ? 'type' : 'refused', message: words, actions: [{ action: 'remove', label: 'Remove' }] };
  }
  if (local?.duplicateOf && !photo) return { kind: 'duplicate', message: MESSAGES.duplicate, actions: [{ action: 'keep_both', label: 'Keep both' }, { action: 'remove', label: 'Remove' }] };
  const key = photo?.id ?? local?.key ?? '';
  const seen = (k: ProblemKind) => opts.dismissed.has(`${key}:${k}`);
  if (opts.flattenFailed) return { kind: 'flatten_failed', message: MESSAGES.flattenFailed, actions: [{ action: 'as_is', label: 'Use as it is' }, RETAKE] };
  if (local?.nearOf && !seen('near_duplicate')) return { kind: 'near_duplicate', message: MESSAGES.duplicate, actions: [{ action: 'keep_both', label: 'Keep both' }, { action: 'remove', label: 'Remove' }] };
  const flags = new Set<CleanupFlag>([...(photo?.cleanup.flags ?? []), ...(local?.analysis?.flags ?? [])]);
  const quality = photo?.ref?.quality;
  const recipe = photo?.recipe ?? local?.analysis?.recipe;
  if (recipe?.asIs) return null;
  if (flags.has('finger_on_art') && !seen('finger')) return { kind: 'finger', message: MESSAGES.finger, actions: [RETAKE, KEEP] };
  if (local?.half === 'left' && !seen('two_pages')) return { kind: 'two_pages', message: MESSAGES.twoPages, actions: [{ action: 'keep', label: 'Yes' }, { action: 'just_this_one', label: 'Just this one' }] };
  if ((flags.has('dark') || quality?.dark) && !seen('dark')) return { kind: 'dark', message: MESSAGES.dark, actions: [RETAKE, KEEP] };
  if ((flags.has('blurry') || quality?.blurry) && !seen('blurry')) return { kind: 'blurry', message: MESSAGES.blurry, actions: [RETAKE, KEEP] };
  if (flags.has('cut_edge') && !seen('cut_edge')) {
    const quad = recipe?.quad;
    // Only the flag is stored. After a reload the corners tell the side when just one lies on the photo's edge; on a
    // page that fills its picture all four do.
    const onEdge = quad ? cutSidesOf(quad) : [];
    const sides = local?.analysis?.cutSides?.length ? local.analysis.cutSides : onEdge.length === 1 ? onEdge : [];
    return { kind: 'cut_edge', message: cutMessage(sides), actions: [RETAKE, { action: 'keep', label: 'Keep it; the reader will guess them' }] };
  }
  const confidence = photo ? photo.cleanup.confidence : local?.analysis?.confidence;
  const manual = recipe?.quadSource === 'manual' || recipe?.geometryOnly;
  if (!manual && (flags.has('corners') || (confidence !== undefined && confidence > 0 && confidence < 0.6)) && !seen('corners')) {
    return { kind: 'corners', message: MESSAGES.corners, actions: [{ action: 'fix_corners', label: 'Fix corners' }, KEEP] };
  }
  return null;
};

export interface TilesInput {
  book: HandmadeBook | undefined;
  locals: LocalPhoto[];
  /** Photos whose flatten is running now. */
  flattening: ReadonlySet<string>;
  /** Photos whose flatten failed (this session). */
  failed: ReadonlySet<string>;
  /** `${photoId|key}:${kind}` the family answered "Keep it" to. */
  dismissed: ReadonlySet<string>;
}

/** A photo is ready once its flat for its recipe as it is now is stored (one "as it is" too: turned and sized). */
const ready = (p: HandmadePhoto) => !!currentFlat(p);

/** The tray: the cover first, then the book's photos in story order, then this device's unsent photos. */
export const tilesOf = ({ book, locals, flattening, failed, dismissed }: TilesInput): TileView[] => {
  const out: TileView[] = [];
  const byPhoto = new Map(locals.filter((l) => l.photoId).map((l) => [l.photoId!, l]));
  const photos = book ? orderedPhotos(book) : [];
  const cover = photos.find((p) => p.id === book?.coverPhotoId);
  const ordered = cover ? [cover, ...photos.filter((p) => p !== cover)] : photos;
  let page = 0;
  for (const photo of ordered) {
    const local = byPhoto.get(photo.id);
    const isCover = photo.id === book?.coverPhotoId;
    if (!isCover) page += 1;
    // The photos of the book were removed: a page with no photo left has no tile (its words stay in Check).
    if (!photo.ref && !ready(photo)) continue;
    const flattenFailed = failed.has(photo.id) && !ready(photo);
    const status: TileStatus = ready(photo) ? 'ready' : flattenFailed ? 'failed' : 'straightening';
    out.push({
      key: local?.key ?? photo.id,
      photoId: photo.id,
      photo,
      ...(local ? { local } : {}),
      status,
      statusLabel: status === 'ready' ? 'Ready' : status === 'failed' ? 'Not straightened' : flattening.has(photo.id) ? 'Straightening' : 'Waiting to straighten',
      isCover,
      pageLabel: isCover ? 'Cover' : `Page ${page}`,
      problem: problemOf(photo, local, { dismissed, flattenFailed })
    });
  }
  const inBook = new Set(photos.map((p) => p.id));
  for (const local of [...locals].sort((a, b) => a.addedAt - b.addedAt)) {
    if (local.photoId && inBook.has(local.photoId)) continue;
    // Sent, but the book has not caught up (or it was removed on another device): nothing to show.
    if (local.stage === 'sent' && !local.duplicateOf) continue;
    const status: TileStatus = local.stage === 'failed' || local.duplicateOf ? 'failed' : local.stage === 'uploading' ? 'uploading' : 'preparing';
    const pct = Math.round(local.progress * 100);
    out.push({
      key: local.key,
      local,
      status,
      statusLabel: status === 'uploading' ? `Uploading ${pct}%` : status === 'preparing' ? 'Preparing' : local.duplicateOf ? 'Already added' : 'Not sent',
      ...(status === 'uploading' ? { progress: local.progress } : {}),
      isCover: false,
      pageLabel: 'New photo',
      problem: problemOf(undefined, local, { dismissed, flattenFailed: false })
    });
  }
  return out;
};

/**
 * Photos waiting for their stored flat that nobody is straightening yet (the bench asks for them one at a time), the
 * cover first: the comic's cover is adopted the moment its flat lands, whatever order the photos were sent in.
 */
export const needsFlatten = (book: HandmadeBook | undefined, flattening: ReadonlySet<string>, failed: ReadonlySet<string>): string[] => {
  const waiting = (book?.photos ?? []).filter((p) => !!p.ref && !ready(p) && !flattening.has(p.id) && !failed.has(p.id)).map((p) => p.id);
  const cover = book?.coverPhotoId;
  return cover && waiting.includes(cover) ? [cover, ...waiting.filter((id) => id !== cover)] : waiting;
};

/** The key of one flatten try: a photo with its recipe as it is now (a new recipe is a new try). */
export const flattenTryKey = (p: Pick<HandmadePhoto, 'id' | 'recipeHash'>): string => `${p.id}:${p.recipeHash}`;

/**
 * Photos whose flatten was tried in this visit for their recipe as it is now, finished, and left no flat: the server
 * could not straighten them (its answer may not say so), so the tile says "Couldn't straighten this one." and the
 * bench does not ask again until the recipe changes ("Use as it is", Fix corners, Rotate) or the bench is opened anew.
 */
export const failedFlats = (book: HandmadeBook | undefined, tried: ReadonlySet<string>, flattening: ReadonlySet<string>): Set<string> =>
  new Set((book?.photos ?? []).filter((p) => tried.has(flattenTryKey(p)) && !ready(p) && !flattening.has(p.id)).map((p) => p.id));

/** The tray's "No cover?" line: a book with photos, none of them the cover, and none still on its way. */
export const coverHint = (book: HandmadeBook | undefined, tiles: TileView[]): string | null =>
  book && book.photos.length > 0 && !book.coverPhotoId && !tiles.some((t) => t.status === 'preparing' || t.status === 'uploading') ? MESSAGES.noCover : null;

/**
 * The photo to make the cover now, or null. Never over the family's choice (a cover is set), never while photos picked
 * together are still being prepared (a cover photographed last must still win), and only a photo that looks like a
 * cover (coloured drawing, big letters).
 */
export const chooseCover = (book: HandmadeBook | undefined, scores: ReadonlyMap<string, number>, preparing: boolean): string | null => {
  if (!book || book.coverPhotoId || preparing) return null;
  let best: string | null = null;
  let bestScore = COVER_LIKE;
  for (const p of book.photos) {
    const s = scores.get(p.id);
    if (s !== undefined && s >= bestScore) {
      best = p.id;
      bestScore = s;
    }
  }
  return best;
};

/** The bottom bar's line, in words. */
export const summaryOf = (tiles: TileView[]): string => {
  const sending = tiles.filter((t) => t.status === 'preparing' || t.status === 'uploading').length;
  const straightening = tiles.filter((t) => t.status === 'straightening').length;
  const ready = tiles.filter((t) => t.status === 'ready').length;
  if (!tiles.length) return 'No photos yet';
  if (sending) return `Waiting for ${sending === 1 ? '1 photo' : `${sending} photos`}`;
  if (straightening) return `Straightening ${straightening === 1 ? '1 page' : `${straightening} pages`}`;
  const notSent = tiles.filter((t) => t.status === 'failed').length;
  if (notSent) return `${ready} ready · ${notSent} need you`;
  return ready === 1 ? '1 photo ready' : `All ${ready} photos ready`;
};

/** Room for this many more photos (the book's cap, counting the ones on their way). */
export const roomLeft = (book: HandmadeBook | undefined, locals: LocalPhoto[]): number => {
  const inFlight = locals.filter((l) => l.stage === 'preparing' || l.stage === 'uploading').length;
  return Math.max(0, REF_LIMITS.handmade - (book?.photos.length ?? 0) - inFlight);
};

/** The story order after moving one photo by one place (Alt+Arrow, the menu), or null at an end. */
export const movedOrder = (book: HandmadeBook, photoId: string, dir: -1 | 1): string[] | null => {
  const keys = book.order.map((it) => ('photoId' in it ? it.photoId : `gap:${it.gapId}`));
  const i = keys.indexOf(photoId);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= keys.length) return null;
  const next = keys.slice();
  [next[i], next[j]] = [next[j], next[i]];
  return next;
};

/** Corner names in the quad's order, for the corner editor's labels. */
export const CORNER_NAMES = ['Top-left corner', 'Top-right corner', 'Bottom-right corner', 'Bottom-left corner'] as const;

/** "Top-left corner, 12 % from the left, 8 % from the top". */
export const cornerLabel = (i: number, p: Pt): string =>
  `${CORNER_NAMES[i]}, ${Math.round(Math.min(1, Math.max(0, p[0])) * 100)}% from the left, ${Math.round(Math.min(1, Math.max(0, p[1])) * 100)}% from the top`;

/** A corner moved by a nudge (px of the photo as shown), kept on the photo. */
export const nudged = (quad: Quad, i: number, dx: number, dy: number, shownW: number, shownH: number): Quad => {
  const next = quad.map(([x, y]) => [x, y]) as Quad;
  next[i] = [Math.min(1.05, Math.max(-0.05, next[i][0] + dx / Math.max(1, shownW))), Math.min(1.05, Math.max(-0.05, next[i][1] + dy / Math.max(1, shownH)))];
  return next;
};

/** Snaps a dragged corner onto the detected one when it is within 2 % of the photo. */
export const snapped = (p: Pt, detected: Pt | undefined): Pt => (detected && Math.hypot(p[0] - detected[0], p[1] - detected[1]) < 0.02 ? [detected[0], detected[1]] : p);
