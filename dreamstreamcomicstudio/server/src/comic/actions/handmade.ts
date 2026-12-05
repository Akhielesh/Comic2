// Feature actions of a handmade book. All free except Read (a small text step the family asks for directly).
//
//   handmade_flatten {photoId}      the stored flat of one photo with its recipe (idempotent by recipe hash). A photo
//                                   the phone could not analyse is found on the server first. The cover's flat is
//                                   adopted as the comic's cover the moment it lands.
//   handmade_cover {photoId}        the child's cover becomes the comic's cover AS IS: render_use (origin adopted, no
//                                   specHash, so nothing ever plans to redraw it); the old cover stays in Versions.
//   handmade_take_inbox {paths}     composer photos move into the book without a new upload (ref_transfer), each one
//                                   found on the server, and the likeliest cover is marked. Starts the book on a comic
//                                   with no pages.
//   handmade_read {photoIds?}       SPEND (text): reads the cover and every story page not read yet for its photo, recipe
//                                   and model (a page already read costs nothing), three at a time, one op per page as it
//                                   lands; a second look at uncertain lines; the story order from the writing. Quoted by
//                                   shared/comic/handmade/readQuote.ts (the button's own quote), so jobs.ts
//                                   runFeatureAction gates it exactly like translate: the tap is the confirmation unless
//                                   it passes the big-spend line with this turn's prior spend, a budget, or confirm
//                                   'always'. Every call goes through billedLlm (stage read, operation
//                                   comic.handmade.read) and the spend settles to actuals: a page the provider failed to
//                                   read costs nothing, Stop keeps the finished pages. A 10-minute lease, renewed with
//                                   every page, lets session.ts recoveryOps say "interrupted" after a restart.
//   handmade_confirm {secondLook?}  free (the platform pays the text check): the family's words become the comic's source,
//                                   its title, its title page and a name-free cover description; words the check stops
//                                   say which page, and "Ask for a second look" asks another model (5 a day). The cast
//                                   and the look are built right after (handmade_build).
//   handmade_build                  free, software only: the cast from the child's own figures (crops adopted as their
//                                   sheets, never drawn), the drawing-only style board, the handmade look and lettering.
//   handmade_plan {pages?}          SPEND (text), a direct ask like Read: the verbatim storyboard (handmade/planRun.ts),
//                                   quoted by shared/comic/handmade/planQuote.ts, the button's own quote.
//   handmade_draw {scope?, verdict?} free: offers the drawing on ONE approval card (jobs.ts offerHandmadeBook): page 1
//                                   first while nothing is drawn, else every page still to draw ('rest'). It always waits
//                                   for Approve, whatever the confirm setting; the cover is never drawn and the child's
//                                   own figures get no sheet. `verdict: 'looks_right'` records the Style check.
//   handmade_redraw {pageId}        SPEND (image), a direct ask: one drawn page again, closer to the cover (it drifted,
//                                   or page 1 was "not quite"). The tap that states its price is the confirmation within
//                                   the big-spend line; past it, confirm 'always' or a stale price, the standard approval
//                                   card. It is the core render_pages (force) underneath: the same lock, keys, balance
//                                   check, reservation and refusal of the cover. Never automatic.
//   handmade_mask                   free, software only: the cover with the artist's name hidden (the by-line box filled
//                                   with the notebook's paper), made now for the box as it is. It is made on its own
//                                   too, after the cover lands and after it is read, and again inside every publish.
//   handmade_forget_photos          free: "Remove the photos of the book", once the cover is straight and the words are
//                                   read and confirmed. Every original and every page flat leave the book, then storage
//                                   (only what nothing else in the doc uses any more); the cover, its masked copy, the
//                                   drawings the cast uses, the look's board and every word stay.
//
// Logs carry counts and milliseconds only (never a photo's content, never a word of the story).

import { newId } from '../../../../shared/comic/doc.js';
import { applyOps, type DocOp, type StudioAction } from '../../../../shared/comic/ops.js';
import { collectAssetPaths, type AssetRef, type RefAsset } from '../../../../shared/comic/doc.js';
import { HANDMADE_COVER_ALT, currentFlat, handmadeCoverAlt, photoById, photosRemoved, removePhotosHold, shownAssetOf } from '../../../../shared/comic/handmade/book.js';
import { COVER_LIKE, coverScore } from '../../../../shared/comic/handmade/detect.js';
import { handmadeStartOps, handmadeStartProblem } from '../../../../shared/comic/handmade/start.js';
import { handmadeDrawScope } from '../../../../shared/comic/handmade/draw.js';
import { refInboxOf } from '../../../../shared/comic/doc.js';
import { REF_LIMITS } from '../../../../shared/comic/refs.js';
import { logger } from '../../lib/logger.js';
import type { ActionHandler } from '../extensions.js';
import { detectStored, ensurePublicCover, flattenPhoto, flatteningIn, maskInBackground } from '../handmade/flatten.js';
import { estimateHandmadeReadAction, handmadeReadUnavailable, runHandmadeConfirm, runHandmadeRead } from '../handmade/readRun.js';
import { buildInBackground, runHandmadeBuild } from '../handmade/build.js';
import { estimateHandmadePlanAction, handmadePlanUnavailable, runHandmadePlan } from '../handmade/planRun.js';
import type { RunActionOptions, StartedAction } from '../jobs.js';
import { StudioError, type StudioContext } from '../types.js';

type FlattenAction = Extract<StudioAction, { type: 'handmade_flatten' }>;
type CoverAction = Extract<StudioAction, { type: 'handmade_cover' }>;
type TakeInboxAction = Extract<StudioAction, { type: 'handmade_take_inbox' }>;
type ReadAction = Extract<StudioAction, { type: 'handmade_read' }>;
type ConfirmAction = Extract<StudioAction, { type: 'handmade_confirm' }>;
type BuildAction = Extract<StudioAction, { type: 'handmade_build' }>;
type PlanAction = Extract<StudioAction, { type: 'handmade_plan' }>;
type DrawAction = Extract<StudioAction, { type: 'handmade_draw' }>;
type RedrawAction = Extract<StudioAction, { type: 'handmade_redraw' }>;
type MaskAction = Extract<StudioAction, { type: 'handmade_mask' }>;
type ForgetAction = Extract<StudioAction, { type: 'handmade_forget_photos' }>;

const finished = (outcome: StartedAction['outcome']): StartedAction => ({ outcome, done: Promise.resolve() });
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** The live status line (free software work). */
const activity = (ctx: StudioContext, label: string) => {
  const id = newId('act');
  ctx.session.emit({ type: 'activity', id, label, phase: 'start', cost: 'free' });
  return (ok: boolean) => ctx.session.emit({ type: 'activity', id, label, phase: 'end', ok, cost: 'free' });
};

const photoArg = (ctx: StudioContext, photoId: unknown) => {
  if (typeof photoId !== 'string' || !SAFE_ID.test(photoId)) throw new StudioError('BAD_REQUEST', 'Which photo?', { status: 400 });
  return photoById(ctx.session.doc.handmade, photoId);
};

const pageNumberOf = (ctx: StudioContext, photoId: string): number => {
  const order = ctx.session.doc.handmade?.order ?? [];
  const i = order.filter((it) => 'photoId' in it).findIndex((it) => 'photoId' in it && it.photoId === photoId);
  return i >= 0 ? i + 1 : 1;
};

/** Adopts the photo's flat as the comic's cover (no-op when it already is). Returns a refusal in words, or null. */
export const adoptHandmadeCover = (ctx: StudioContext, photoId: string, origin: RunActionOptions['origin']): string | null => {
  const doc = ctx.session.doc;
  const photo = photoById(doc.handmade, photoId);
  if (!photo) return 'That photo isn’t in the book any more.';
  const ops: DocOp[] = [];
  // Marking it the cover also cleans it as art (shared/comic/handmade/ops.ts withRole): a page flat made as text is not
  // the cover's flat, so the flat is read after the role lands.
  if (doc.handmade?.coverPhotoId !== photoId || photo.recipe.mode !== 'art') ops.push({ op: 'handmade_photo', photoId, patch: { role: 'cover' } });
  const shown = shownAssetOf(photoById((ops.length ? applyOps(doc, ops) : doc).handmade, photoId));
  if (!shown) {
    // Not straight yet: it is the cover now, and its flatten adopts it the moment it lands.
    if (ops.length) ctx.session.commit(ops, { origin: origin ?? 'user', label: 'Choose the cover photo' });
    return null;
  }
  const render = doc.cover.render;
  if (render.status === 'queued' || render.status === 'rendering') return 'The cover is being drawn right now. The child’s cover takes its place when it finishes.';
  if (render.asset?.path !== shown.path) ops.push({ op: 'render_use', target: { kind: 'cover' }, path: shown.path, at: Date.now() });
  // The child's own lettering is on the cover: no title is laid over it, and the reader describes it without a name
  // (what is drawn on it, once the cover is read).
  const alt = handmadeCoverAlt(photoById(doc.handmade, photoId) && doc.handmade ? { ...doc.handmade, coverPhotoId: photoId } : undefined, ctx.projectId);
  if (doc.cover.lettering !== 'in_art' || doc.cover.readerAlt !== alt) ops.push({ op: 'cover', patch: { lettering: 'in_art', readerAlt: alt } });
  if (!ops.length) return null;
  ctx.session.commit(ops, { origin: origin ?? 'user', label: 'Use the handmade cover' });
  void ctx.publishUrls([shown.path, ...(shown.variants || []).map((v) => v.path)]).catch(() => undefined);
  return null;
};

export async function runHandmadeFlatten(ctx: StudioContext, action: FlattenAction, opts?: RunActionOptions): Promise<StartedAction> {
  let photo = photoArg(ctx, action?.photoId);
  if (!photo) return finished({ status: 'blocked', message: 'That photo isn’t in the book any more.', code: 'NOT_FOUND' });
  const origin = opts?.origin ?? 'user';
  const started = Date.now();
  const original = photo.ref;
  if (!original) {
    // The photos of the book were removed: a page keeps its words but can never be straightened again.
    return finished(currentFlat(photo) ? { status: 'done', message: 'That page is already straight.' } : { status: 'blocked', message: 'The photos of the book were removed, so this page can’t be straightened again.', code: 'CONFLICT' });
  }
  // A photo nobody has looked at yet (it came from the composer, or the phone could not analyse it): find the page.
  if (photo.recipe.quadSource === 'auto' && photo.cleanup.confidence === 0 && !photo.cleanup.flags.length && !photo.recipe.asIs) {
    try {
      const found = await detectStored(ctx.assets, original.path, photo.recipe.mode);
      ctx.session.commit([{ op: 'handmade_photo', photoId: photo.id, patch: { recipe: found.recipe, cleanup: { confidence: found.confidence, flags: found.flags } } }], { origin: 'job', label: 'Find the page' });
      photo = photoById(ctx.session.doc.handmade, photo.id) ?? photo;
    } catch (err) {
      logger.warn('comic_handmade_detect_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
    }
  }
  const isCover = ctx.session.doc.handmade?.coverPhotoId === photo.id;
  if (currentFlat(photo)) {
    if (!isCover) return finished({ status: 'done', message: 'That page is already straight.' });
    adoptHandmadeCover(ctx, photo.id, origin);
    // The shared copy of the cover hides the artist's name (made once per cover and box).
    return { outcome: { status: 'done', message: 'That page is already straight.' }, done: ctx.track(maskInBackground(ctx, 'flatten')) };
  }
  const end = activity(ctx, `Straightening page ${pageNumberOf(ctx, photo.id)}…`);
  try {
    const result = await flattenPhoto({ assets: ctx.assets, userId: ctx.userId, projectId: ctx.projectId, photo });
    const now = photoById(ctx.session.doc.handmade, photo.id);
    if (!now || now.recipeHash !== result.recipeHash) {
      // The family moved a corner (or removed the photo) meanwhile: this flat is nobody's.
      void ctx.assets.remove([result.flat.path, ...(result.flat.variants || []).map((v) => v.path)]).catch(() => undefined);
      end(true);
      return finished({ status: 'done', message: 'That photo changed while it was being straightened; the new one is on its way.' });
    }
    const flags = [...new Set([...now.cleanup.flags.filter((f) => f !== 'finger_on_art'), ...result.flags])];
    const coverNow = ctx.session.doc.handmade?.coverPhotoId === photo.id;
    // The book's paper and crayons come from the cover (or from the first page straightened until there is one).
    const keepLook = coverNow || !ctx.session.doc.handmade?.paper;
    ctx.session.commit(
      [
        {
          op: 'handmade_flat',
          photoId: photo.id,
          recipeHash: result.recipeHash,
          flat: result.flat,
          cleanup: { confidence: now.cleanup.confidence, flags },
          ...(keepLook && result.paper ? { paper: result.paper } : {}),
          ...(keepLook && result.palette ? { palette: result.palette } : {})
        }
      ],
      { origin: 'job', label: 'Straighten page' }
    );
    void ctx.publishUrls([result.flat.path, ...(result.flat.variants || []).map((v) => v.path)]).catch(() => undefined);
    if (coverNow) adoptHandmadeCover(ctx, photo.id, origin);
    end(true);
    logger.info('comic_handmade_flattened', { projectId: ctx.projectId, ms: Date.now() - started, geometryOnly: result.geometryOnly, cover: coverNow });
    // A drawing the cast or the look uses (snapped for someone, a figure picked on this page or on the cover) is straight
    // now: the cast is built with it (free), in this stream, so the card shows the drawing as soon as it is cut.
    const book = ctx.session.doc.handmade;
    const build = !!book?.text?.confirmedAt && (book.picks ?? []).some((p) => p.photoId === photo!.id);
    // The new cover's shared copy, with the artist's name hidden (free, in this stream), then the build when it is due.
    if (coverNow) {
      const work = (async () => {
        await maskInBackground(ctx, 'flatten');
        if (build) await buildInBackground(ctx, origin, 'flatten');
      })();
      return { outcome: { status: 'done', message: 'Page found and straightened.' }, done: ctx.track(work).then(() => undefined, () => undefined) };
    }
    if (build) return { outcome: { status: 'done', message: 'Page found and straightened.' }, done: ctx.track(buildInBackground(ctx, origin, 'flatten')).then(() => undefined, () => undefined) };
    return finished({ status: 'done', message: 'Page found and straightened.' });
  } catch (err) {
    end(false);
    if (err instanceof StudioError && err.status < 500) return finished({ status: 'blocked', message: err.userMessage, code: err.code });
    logger.warn('comic_handmade_flatten_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
    return finished({ status: 'blocked', message: 'Couldn’t straighten this one. Use the photo as it is, or retake it.', code: 'INTERNAL' });
  }
}

export async function runHandmadeCover(ctx: StudioContext, action: CoverAction, opts?: RunActionOptions): Promise<StartedAction> {
  const photo = photoArg(ctx, action?.photoId);
  if (!photo) return finished({ status: 'blocked', message: 'That photo isn’t in the book any more.', code: 'NOT_FOUND' });
  const problem = adoptHandmadeCover(ctx, photo.id, opts?.origin ?? 'user');
  if (problem) return finished({ status: 'blocked', message: problem, code: 'CONFLICT' });
  const now = photoById(ctx.session.doc.handmade, photo.id);
  if (!shownAssetOf(now)) return finished({ status: 'done', message: 'This will be the comic’s cover as soon as it is straight.' });
  return { outcome: { status: 'done', message: 'This is the comic’s cover now, exactly as drawn.' }, done: ctx.track(maskInBackground(ctx, 'cover')) };
}

export async function runHandmadeTakeInbox(ctx: StudioContext, action: TakeInboxAction, opts?: RunActionOptions): Promise<StartedAction> {
  const paths = Array.isArray(action?.paths) ? [...new Set(action.paths.filter((p): p is string => typeof p === 'string' && p.length <= 512))] : [];
  const doc = ctx.session.doc;
  // A refusal the person must hear (the stream carries it as an error): the composer keeps its photos.
  const problem = handmadeStartProblem(doc);
  if (problem) throw new StudioError('CONFLICT', problem, { status: 409 });
  const inbox = refInboxOf(doc);
  const taking = paths.filter((p) => inbox.some((r) => r.path === p));
  const room = REF_LIMITS.handmade - (doc.handmade?.photos.length ?? 0);
  const moved = taking.slice(0, Math.max(0, room));
  const ops: DocOp[] = [...handmadeStartOps(doc), ...moved.map((path): DocOp => ({ op: 'ref_transfer', from: { kind: 'inbox' }, to: { kind: 'handmade' }, path }))];
  if (!ops.length) return finished({ status: 'nothing', message: 'Those photos aren’t waiting in the composer any more.', nextSteps: [] });
  ctx.session.commit(ops, { origin: opts?.origin ?? 'user', label: 'Make a book from these photos' });
  // Find each page on the server (the phone never analysed these) and mark the likeliest cover.
  const end = activity(ctx, moved.length === 1 ? 'Finding the page…' : `Finding ${moved.length} pages…`);
  let best: { id: string; score: number } | null = null;
  for (const path of moved) {
    const photo = ctx.session.doc.handmade?.photos.find((p) => p.ref?.path === path);
    if (!photo) continue;
    try {
      const found = await detectStored(ctx.assets, path);
      ctx.session.commit([{ op: 'handmade_photo', photoId: photo.id, patch: { recipe: found.recipe, cleanup: { confidence: found.confidence, flags: found.flags } } }], { origin: 'job', label: 'Find the page' });
      const score = await coverScore(found.preview);
      if (score >= COVER_LIKE && (!best || score > best.score)) best = { id: photo.id, score };
    } catch (err) {
      logger.warn('comic_handmade_detect_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
    }
  }
  if (best && !ctx.session.doc.handmade?.coverPhotoId) ctx.session.commit([{ op: 'handmade_photo', photoId: best.id, patch: { role: 'cover' } }], { origin: 'job', label: 'Find the cover' });
  end(true);
  const left = taking.length - moved.length;
  const message =
    `Moved ${moved.length === 1 ? 'the photo' : `${moved.length} photos`} into the book.` +
    (left > 0 ? ` ${left === 1 ? 'One photo stays' : `${left} photos stay`} in the composer: that's ${REF_LIMITS.handmade} photos, the most one book can hold.` : '');
  return finished({ status: 'done', message });
}

/** "Hide the artist's name on the cover": the masked copy made now for the box as it is (the by-line card's preview). */
export async function runHandmadeMask(ctx: StudioContext, _action: MaskAction): Promise<StartedAction> {
  if (!ctx.session.doc.handmade) return finished({ status: 'blocked', message: 'This comic has no handmade book.', code: 'NOT_FOUND' });
  const end = activity(ctx, 'Hiding the artist’s name on shared copies…');
  try {
    const state = await ensurePublicCover(ctx);
    end(true);
    if (state === 'masked') return finished({ status: 'done', message: 'Shared copies show the cover with the artist’s name hidden.' });
    if (state === 'no_box') return finished({ status: 'nothing', message: 'Draw a box over the name to hide it.', nextSteps: [] });
    if (state === 'shown') return finished({ status: 'nothing', message: 'Shared copies show the cover as it is, name and all.', nextSteps: [] });
    // The box kept moving while the copies were made: the cover stays out of shared copies until one is made for it.
    if (state === 'pending') return finished({ status: 'blocked', message: 'The name isn’t hidden yet: the box changed while it was being hidden. Try again.', code: 'CONFLICT' });
    return finished({ status: 'nothing', message: 'Shared copies show the cover as it is.', nextSteps: [] });
  } catch (err) {
    end(false);
    logger.warn('comic_handmade_mask_failed', { projectId: ctx.projectId, why: 'action', code: (err as StudioError)?.code });
    return finished({ status: 'blocked', message: 'Couldn’t hide the name just now. Try again in a moment.', code: 'INTERNAL' });
  }
}

/** A stored image's files: itself, its size variants and (an uploaded photo) the original kept for a crop's Reset. */
const pathsOf = (a: AssetRef | RefAsset | undefined): string[] => {
  if (!a) return [];
  const original = (a as RefAsset).original?.path;
  return [a.path, ...(a.variants || []).map((v) => v.path), ...(original ? [original] : [])];
};

/** Every file the book holds that removing the photos takes out (the originals, every page's flat; never the cover's). */
const removableOf = (doc: StudioContext['session']['doc']): string[] => {
  const book = doc.handmade;
  if (!book) return [];
  return book.photos.flatMap((p) => [...pathsOf(p.ref), ...(p.id === book.coverPhotoId ? [] : [...pathsOf(p.flat), ...pathsOf(p.publicFlat)])]);
};

/**
 * "Remove the photos of the book". Waits while the photos are still the only copy of the cover or of the words
 * (removePhotosHold), while the book is being read, or while a page is being straightened. The book forgets the photos
 * first (so it never points at a deleted file), then storage deletes every file nothing else in the doc still uses (a
 * cover version the family picked again keeps its file); files storage could not delete are kept in the book and
 * deleted by the next "Remove the photos". Free. Logs counts only.
 */
export async function runHandmadeForgetPhotos(ctx: StudioContext, _action: ForgetAction, opts?: RunActionOptions): Promise<StartedAction> {
  const doc = ctx.session.doc;
  const book = doc.handmade;
  if (!book) return finished({ status: 'blocked', message: 'This comic has no handmade book.', code: 'NOT_FOUND' });
  const origin = opts?.origin ?? 'user';
  const started = Date.now();
  const pendingBefore = book.removePending ?? [];
  if (photosRemoved(book) && !removableOf(doc).length) {
    if (!pendingBefore.length) return finished({ status: 'nothing', message: 'The photos of the book are already removed.', nextSteps: [] });
    // A removal storage didn't finish: delete what is left.
    const left = await removeFiles(ctx, pendingBefore);
    ctx.session.commit([{ op: 'handmade_forget', at: book.photosRemovedAt ?? started, pending: left }], { origin: 'job', label: 'Remove the photos of the book' });
    logger.info('comic_handmade_photos_removed', { projectId: ctx.projectId, files: pendingBefore.length - left.length, left: left.length, ms: Date.now() - started });
    return left.length
      ? finished({ status: 'blocked', message: 'Some files of the photos couldn’t be deleted just now. Try again in a moment.', code: 'NOT_AVAILABLE' })
      : finished({ status: 'done', message: 'The photos of the book are removed.' });
  }
  if (book.read && book.read.leaseUntil > Date.now()) {
    return finished({ status: 'blocked', message: 'The book is being read right now. Remove the photos once the reading is done.', code: 'CONFLICT' });
  }
  const hold = removePhotosHold(book);
  if (hold) return finished({ status: 'blocked', message: hold, code: 'CONFLICT' });
  if (flatteningIn(ctx.projectId)) {
    return finished({ status: 'blocked', message: 'A page is being straightened right now. Try again in a moment.', code: 'CONFLICT' });
  }
  // What leaves (no await before the commit, so nothing lands in between): the photos' files, and those of a page
  // that was the cover once (the forget takes them out of the cover's versions too).
  const candidates = [...new Set([...removableOf(doc), ...pendingBefore])];
  ctx.session.commit([{ op: 'handmade_forget', at: started }], { origin, label: 'Remove the photos of the book' });
  const used = new Set(collectAssetPaths(ctx.session.doc));
  const gone = candidates.filter((p) => !used.has(p));
  const left = await removeFiles(ctx, gone);
  if (left.length || pendingBefore.length) ctx.session.commit([{ op: 'handmade_forget', at: started, pending: left }], { origin: 'job', label: 'Remove the photos of the book' });
  logger.info('comic_handmade_photos_removed', { projectId: ctx.projectId, photos: book.photos.length, files: gone.length - left.length, kept: candidates.length - gone.length, left: left.length, ms: Date.now() - started });
  if (left.length) {
    return finished({ status: 'done', message: 'The photos are out of the book. Some of their files couldn’t be deleted just now: remove the photos again in a moment to finish.' });
  }
  return finished({ status: 'done', message: 'The photos of the book are removed. The words, the cover and the drawings the cast uses are kept.' });
}

/** Deletes files from storage; returns the ones it couldn't (a failed batch is tried once more, on its own). */
async function removeFiles(ctx: StudioContext, paths: string[]): Promise<string[]> {
  if (!paths.length) return [];
  try {
    await ctx.assets.remove(paths);
    return [];
  } catch (err) {
    try {
      await ctx.assets.remove(paths);
      return [];
    } catch {
      logger.warn('comic_handmade_forget_failed', { projectId: ctx.projectId, files: paths.length, code: (err as StudioError)?.code });
      return paths;
    }
  }
}

const flattenHandler: ActionHandler<FlattenAction> = { type: 'handmade_flatten', spend: false, run: runHandmadeFlatten };
const maskHandler: ActionHandler<MaskAction> = { type: 'handmade_mask', spend: false, run: runHandmadeMask };
const forgetHandler: ActionHandler<ForgetAction> = { type: 'handmade_forget_photos', spend: false, run: runHandmadeForgetPhotos };
const coverHandler: ActionHandler<CoverAction> = { type: 'handmade_cover', spend: false, run: runHandmadeCover };
const takeInboxHandler: ActionHandler<TakeInboxAction> = { type: 'handmade_take_inbox', spend: false, run: runHandmadeTakeInbox };

/** Read: a text spend with its own quote, so jobs.ts runFeatureAction gates it (and re-gates a stale tap) like translate. */
const readHandler: ActionHandler<ReadAction> = {
  type: 'handmade_read',
  spend: true,
  directAsk: true,
  unavailable: (ctx) => handmadeReadUnavailable(ctx),
  estimate: (ctx, action) => estimateHandmadeReadAction(ctx, action),
  run: runHandmadeRead
};
/** Confirm, then the cast and the look from the drawings (free) once the words are the comic's. */
const confirmAndBuild = async (ctx: StudioContext, action: ConfirmAction, opts: RunActionOptions): Promise<StartedAction> => {
  const started = await runHandmadeConfirm(ctx, action, opts);
  if (started.outcome.status !== 'done') return started;
  // The confirm's own stream carries "Getting the cast ready" while it builds (Cast & look shows it).
  const build = buildInBackground(ctx, opts.origin, 'confirm');
  return { outcome: started.outcome, done: ctx.track(Promise.all([started.done, build])).then(() => undefined, () => undefined) };
};
const confirmHandler: ActionHandler<ConfirmAction> = { type: 'handmade_confirm', spend: false, run: confirmAndBuild };
const buildHandler: ActionHandler<BuildAction> = { type: 'handmade_build', spend: false, run: runHandmadeBuild };
/** The storyboard: a text spend with its own quote, gated like Read (the tap is the confirmation within the line). */
const planHandler: ActionHandler<PlanAction> = {
  type: 'handmade_plan',
  spend: true,
  directAsk: true,
  unavailable: (ctx) => handmadePlanUnavailable(ctx),
  estimate: (ctx, action) => estimateHandmadePlanAction(ctx, action),
  run: runHandmadePlan
};

/** Draw: the quote on its approval card (never a spend itself). */
export async function runHandmadeDraw(ctx: StudioContext, action: DrawAction, opts: RunActionOptions): Promise<StartedAction> {
  const doc = ctx.session.doc;
  const book = doc.handmade;
  if (!book) return finished({ status: 'blocked', message: 'This comic isn’t a handmade book.', code: 'NOT_FOUND' });
  if (!doc.pages.some((p) => p.panels.length)) return finished({ status: 'blocked', message: 'Make the storyboard first: there is nothing to draw yet.', code: 'CONFLICT' });
  if (action?.verdict !== undefined && action.verdict !== 'looks_right') throw new StudioError('BAD_REQUEST', 'Does page 1 look like the cover?', { status: 400 });
  if (action?.scope !== undefined && action.scope !== 'first' && action.scope !== 'rest') throw new StudioError('BAD_REQUEST', 'Draw page 1 first, or the rest?', { status: 400 });
  if (action?.verdict === 'looks_right' && book.pilot) ctx.session.commit([{ op: 'handmade_pilot', verdict: 'looks_right' }], { origin: opts.origin ?? 'user', label: 'Page 1 looks like the cover' });
  // Page 1 first only while nothing is drawn or drawing: it never moves to page 2 (a failed redraw of page 1 keeps it).
  const scope = handmadeDrawScope(doc, action?.scope);
  const { offerHandmadeBook } = await import('../jobs.js');
  return offerHandmadeBook(ctx, scope, opts);
}

/** Redraw one page closer to the cover: a direct ask on the core render_pages (force). */
export async function runHandmadeRedraw(ctx: StudioContext, action: RedrawAction, opts: RunActionOptions): Promise<StartedAction> {
  const doc = ctx.session.doc;
  if (!doc.handmade) return finished({ status: 'blocked', message: 'This comic isn’t a handmade book.', code: 'NOT_FOUND' });
  const pageId = typeof action?.pageId === 'string' && SAFE_ID.test(action.pageId) ? action.pageId : null;
  const page = pageId ? doc.pages.find((p) => p.id === pageId) : undefined;
  if (!page) throw new StudioError('BAD_REQUEST', 'That page is no longer in the book.', { status: 400 });
  if (!page.render.asset?.path) return finished({ status: 'blocked', message: `Page ${page.n} isn’t drawn yet: draw it first.`, code: 'CONFLICT' });
  const jobs = await import('../jobs.js');
  const render = { type: 'render_pages' as const, pageIds: [page.id], force: true, includeCover: false as const, ...(typeof action.quotedUsd === 'number' ? { quotedUsd: action.quotedUsd } : {}) };
  // The tap that states its price is the confirmation within the big-spend line; past it (or confirm 'always') the
  // standard approval card, holding the render itself.
  const estimate = await jobs.quoteSpendFor(ctx, render);
  const waits = !opts.confirmed || jobs.directAskWaits(ctx.session.doc, estimate, opts.priorUsd, jobs.neverAskOffFor(ctx, opts));
  // Page 1 drawn again: the Style check asks afresh once it lands (jobs.ts offerRestAfterPilot clears the verdict).
  return jobs.startAction(ctx, render, { ...opts, confirmed: !waits, ...(waits ? { forceGate: 'policy' as const } : {}) });
}

const drawHandler: ActionHandler<DrawAction> = { type: 'handmade_draw', spend: false, run: runHandmadeDraw };
/** A spend with no estimate of its own: the core render_pages it starts quotes, gates and reserves (jobs.ts). */
const redrawHandler: ActionHandler<RedrawAction> = { type: 'handmade_redraw', spend: true, run: runHandmadeRedraw };

export const HANDMADE_ACTIONS: ActionHandler[] = [flattenHandler, coverHandler, takeInboxHandler, readHandler, confirmHandler, buildHandler, planHandler, drawHandler, redrawHandler, maskHandler, forgetHandler] as unknown as ActionHandler[];
