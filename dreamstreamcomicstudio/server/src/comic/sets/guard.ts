// The series guard (PUB-2): a series project is a page of issues, never a comic that is planned, drawn or directed. Every
// entry point that could plan, draw, spend or change pages refuses a series doc with one plain line (sets/guard.test.ts
// lists them): the Director's message and draft stream (routes/comic.ts), every action (jobs.ts startAction), and the
// edit sanitizer (jobs.ts sanitizePatchOps), which lets a series change only its title and line, its cover words, and its
// reader and book settings. Its stage is never computed (workspaceActivity.ts: a series has no stages).

import type { DocOp } from '../../../../shared/comic/ops.js';
import { isCollectionDoc, isSetDoc } from '../../../../shared/comic/release/set.js';
import { logger } from '../../lib/logger.js';
import { StudioError, type StudioContext } from '../types.js';

/**
 * The edits a set accepts (its title and logline, cover words, reader and book settings, link card, and a collection's
 * own design: PUB-3's `collection` op; PUB-5: on a series, the same op carries only its rhythm and whether its page shows
 * issues still to come).
 */
export const SET_DOC_PATCH_OPS: ReadonlySet<string> = new Set(['brief', 'cover', 'reader', 'book', 'release', 'collection']);

export const SET_DOC_REFUSAL = 'This is a series page: open one of its issues to plan or draw, or use “+ Issue” to start the next one.';
export const COLLECTION_DOC_REFUSAL = 'This is a collection: open one of its stories to plan or draw, or add a comic you made.';

/** Throws the plain refusal when `doc` is a series (optionally allowing one edit op). */
export function refuseSetDoc(doc: { set?: unknown } | null | undefined, op?: string): void {
  if (!isSetDoc(doc)) return;
  if (op && SET_DOC_PATCH_OPS.has(op)) return;
  throw new StudioError('BAD_REQUEST', isCollectionDoc(doc) ? COLLECTION_DOC_REFUSAL : SET_DOC_REFUSAL, { status: 400 });
}

/**
 * After an edit to a series' own words: a new series title reaches every issue's private pointer (sets/service.ts
 * retitleMembers), in the background of this request (each issue under its own lock, after the series' commit), so the
 * Share sheet, title pages and the Director all say the new name. Readers keep the published title until the series page
 * is published again. Nothing to do for any other edit.
 */
export function retitleAfterPatch(ctx: Pick<StudioContext, 'session' | 'userId' | 'projectId' | 'track'>, ops: readonly DocOp[]): void {
  if (!isSetDoc(ctx.session.doc)) return;
  if (!ops.some((op) => op.op === 'brief' && typeof (op.patch as { title?: unknown } | undefined)?.title === 'string')) return;
  const work = import('./service.js')
    .then((m) => m.retitleMembers({ store: m.seriesDocs() }, { userId: ctx.userId, setId: ctx.projectId }))
    .catch((err) => logger.warn('comic_series_retitle_failed', { message: (err as Error)?.message }));
  void ctx.track(work);
}
