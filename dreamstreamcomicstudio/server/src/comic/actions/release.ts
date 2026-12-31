// Feature actions "release" (PUB-1; docs/features/publishing-releases.md). Free, software only, never a model call:
//
//   cover_from_page {pageId, box}   "From a picture in the book · Free": a part of a drawn page becomes the cover. The box
//                                   is fitted to the cover's shape (the book's page shape), cut with sharp into a NEW image
//                                   in the comic's art lane (source 'derived', so it publishes like drawn art and is
//                                   image-checked by the publish gate like any cover), and set as the cover through the
//                                   render op, so the painted cover stays one tap away in its versions. The title becomes
//                                   software lettering (cover.lettering 'overlay'): a cut picture carries no title.
//                                   `cover.source` records where it came from, with what the cover was before.
//   cover_from_page_undo {path}     the cover it replaced comes back, with its lettering and reader description; refused
//                                   when the cover changed since (never half undone).
//
// A handmade book's cover is the child's own and is never replaced here. Only art the server wrote can be cut (a page
// that is an outside image is refused, so nothing is laundered past the publish boundary).

import { coverSpecHash, getRender, type AssetRef, type Box, type RenderState } from '../../../../shared/comic/doc.js';
import { coverBefore, coverShownNow, isCoverCut } from '../../../../shared/comic/coverPicture.js';
import { applyOps, metaOf, type DocOp, type StudioAction } from '../../../../shared/comic/ops.js';
import { normalizeCropBox, type CoverSource } from '../../../../shared/comic/release/card.js';
import { CROP_MIN_SHORT_PX, innerAspectBox } from '../../../../shared/comic/release/cropPick.js';
import { logger } from '../../lib/logger.js';
import type { ActionHandler } from '../extensions.js';
import type { RunActionOptions, StartedAction } from '../jobs.js';
import { isServerArt } from '../publication/snapshot.js';
import { StudioError, type StudioContext } from '../types.js';

type FromPage = Extract<StudioAction, { type: 'cover_from_page' }>;
type FromPageUndo = Extract<StudioAction, { type: 'cover_from_page_undo' }>;

const done = (message: string): StartedAction => ({ outcome: { status: 'done', message }, done: Promise.resolve() });
const blocked = (message: string, code: StudioError['code'] = 'BAD_REQUEST'): StartedAction => ({ outcome: { status: 'blocked', message, code }, done: Promise.resolve() });
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const isBusy = (r: RenderState | undefined) => r?.status === 'queued' || r?.status === 'rendering';

/** The cover's shape (width ÷ height): the book's page shape. */
const coverAspect = (fmt: string | undefined): number => {
  const [w, h] = String(fmt || '2:3').split(':').map(Number);
  return w > 0 && h > 0 ? w / h : 2 / 3;
};

const runFromPage = async (ctx: StudioContext, action: FromPage, opts: RunActionOptions): Promise<StartedAction> => {
  const doc = ctx.session.doc;
  if (doc.handmade) return blocked('A handmade book keeps its cover exactly as the child drew it.', 'CONFLICT');
  if (typeof action.pageId !== 'string' || !SAFE_ID.test(action.pageId)) return blocked('Which page?');
  const page = doc.pages.find((p) => p.id === action.pageId);
  const art = page?.render?.asset;
  if (!page || !art?.path || !(page.render.status === 'ready' || page.render.status === 'stale')) return blocked('That page isn’t drawn yet. Pick a drawn page.');
  if (!isServerArt(art)) return blocked('That page is an image from outside the studio, so it can’t become the cover. Pick a drawn page.');
  if (isBusy(doc.cover.render)) return blocked('The cover is being drawn right now. Try again when it finishes.', 'CONFLICT');
  const picked = normalizeCropBox(action.box);
  if (!picked) return blocked('Pick a part of the page.');
  const px = { w: art.w || 1536, h: art.h || Math.round((art.w || 1536) / coverAspect(doc.format?.pageAspect)) };
  const box = innerAspectBox(picked, coverAspect(doc.format?.pageAspect), px);
  if (Math.min(box.w * px.w, box.h * px.h) < CROP_MIN_SHORT_PX) return blocked('That part is too small to make a sharp cover. Pick a bigger part.');
  if (!ctx.assets.cropArt) return blocked('Cutting a cover from a page isn’t available right now.', 'NOT_AVAILABLE');

  let cut: AssetRef;
  try {
    cut = await ctx.assets.cropArt({ userId: ctx.userId, projectId: ctx.projectId, path: art.path, box });
    if (!cut.variants?.length) {
      const variants = await ctx.assets.ensureVariants(cut).catch(() => []);
      if (variants.length) cut = { ...cut, variants };
    }
  } catch (err) {
    if (!(err instanceof StudioError)) logger.warn('comic_cover_from_page_failed', { projectId: ctx.projectId, message: (err as Error)?.message });
    return blocked(`I couldn’t cut that picture${err instanceof StudioError ? `: ${err.userMessage.replace(/[.!]+$/, '')}` : ''}. Nothing was changed.`, err instanceof StudioError ? err.code : 'INTERNAL');
  }

  // The doc may have moved on while storage worked (a redraw of the page, a cover drawn meanwhile).
  const now = ctx.session.doc;
  const pageNow = now.pages.find((p) => p.id === page.id);
  if (pageNow?.render?.asset?.path !== art.path || isBusy(now.cover.render)) {
    void ctx.assets.remove([cut.path, ...(cut.variants || []).map((v) => v.path)]).catch(() => undefined);
    return blocked('The page or the cover changed while I was cutting it, so I left the cover as it is. Nothing was spent.', 'CONFLICT');
  }
  const source: CoverSource = {
    kind: 'page',
    pageId: page.id,
    box,
    // Exactly what the cover was (its picture, or none), so the Undo goes back to that and nothing older.
    prev: {
      ...(now.cover.render?.asset?.path ? { path: now.cover.render.asset.path } : { none: true as const }),
      ...(now.cover.lettering ? { lettering: now.cover.lettering } : {}),
      ...(now.cover.readerAlt ? { readerAlt: now.cover.readerAlt } : {}),
      ...(now.cover.render?.asset?.path && now.cover.render.kept ? { kept: true as const } : {})
    }
  };
  // The picture carries no title: the title is software lettering now. The old reader description described the painted
  // cover, so it goes (its Undo brings it back).
  const coverPatch: DocOp = { op: 'cover', patch: { lettering: 'overlay', source, ...(now.cover.readerAlt ? { readerAlt: undefined } : {}) } };
  const at = Date.now();
  const patch: Partial<RenderState> = {
    status: 'ready',
    // A part of a checked drawing holds nothing the drawing did not: it keeps the page's verdict (the gate still checks
    // anything unchecked).
    asset: { ...cut, source: 'derived', derivedFrom: art.path, ...(art.safety ? { safety: art.safety } : {}) },
    origin: 'derived',
    parentPath: art.path,
    costUsd: 0,
    note: `Cut from page ${page.n}`,
    updatedAt: at,
    error: undefined,
    // Fresh for the cover as it will be (overlay lettering): nothing plans to redraw it.
    specHash: coverSpecHash(applyOps(now, [coverPatch]))
  };
  // The picture first, so the painted cover keeps its own title setting in the versions.
  ctx.session.commit([{ op: 'render', target: { kind: 'cover' }, patch }, coverPatch], { origin: opts?.origin ?? 'user', label: `Cover from page ${page.n}` });
  void ctx.publishUrls([cut.path, ...(cut.variants || []).map((v) => v.path)]).catch(() => undefined);
  logger.info('comic_cover_from_page', { projectId: ctx.projectId, page: page.n });
  return done(`Page ${page.n}’s picture is your cover now, free. The cover you had is kept in its versions.`);
};

const runFromPageUndo = async (ctx: StudioContext, action: FromPageUndo, opts: RunActionOptions): Promise<StartedAction> => {
  const doc = ctx.session.doc;
  const render = getRender(doc, { kind: 'cover' });
  const back = coverBefore(doc);
  if (!render || render.asset?.path !== action.path || isBusy(render)) return blocked('The cover changed since, so I left it as it is.', 'CONFLICT');
  if (!back) return blocked(isCoverCut(doc) ? 'The cover you had isn’t in the cover’s versions any more, so I left this one. Pick it in the cover’s versions if it was kept.' : 'The cover changed since, so I left it as it is.', 'CONFLICT');
  if ('held' in back) return blocked('The cover you had is held back by the safety check, so I left this one.', 'CONFLICT');
  const ops: DocOp[] = [];
  // Its title and its description come back with it (shared/comic/coverPicture.ts).
  if ('version' in back) ops.push({ op: 'render_use', target: { kind: 'cover' }, path: back.version.path, at: Date.now(), kept: back.kept });
  else {
    // The comic had no cover before: back to none, with the cut kept in the cover's versions (it can be picked again).
    const cut = { ...render.asset!, ...metaOf(render), shown: coverShownNow(doc) };
    const { prev } = doc.cover.source ?? {};
    ops.push(
      {
        op: 'render',
        target: { kind: 'cover' },
        patch: { status: 'none', asset: undefined, history: [cut, ...render.history.filter((v) => v.path !== action.path)], origin: undefined, parentPath: undefined, specHash: undefined, note: undefined, costUsd: undefined, updatedAt: Date.now() }
      },
      { op: 'cover', patch: { lettering: prev?.lettering, readerAlt: prev?.readerAlt } }
    );
  }
  ops.push({ op: 'cover', patch: { source: undefined } });
  ctx.session.commit(ops, { origin: opts?.origin ?? 'user', label: 'Undo cover from page' });
  return done('version' in back ? 'Your earlier cover is back.' : 'The cover is empty again.');
};

const coverFromPageHandler: ActionHandler<FromPage> = { type: 'cover_from_page', spend: false, run: runFromPage };
const coverFromPageUndoHandler: ActionHandler<FromPageUndo> = { type: 'cover_from_page_undo', spend: false, run: runFromPageUndo };

export const RELEASE_ACTIONS: ActionHandler[] = [coverFromPageHandler as ActionHandler, coverFromPageUndoHandler as ActionHandler];

/** The box a cut takes for a cover, from a picked part (exported for the tests and the Director's tools). */
export const coverCutBox = (picked: Box, pageAspect: string | undefined, px: { w: number; h: number }): Box => innerAspectBox(picked, coverAspect(pageAspect), px);
