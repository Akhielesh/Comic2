// The series guard (PUB-2): a series project is a page of issues, never a comic that is planned, drawn or directed. Every
// entry point that could plan, draw, spend or change pages refuses a series doc with one plain line (sets/guard.test.ts
// lists them): the Director's message and draft stream (routes/comic.ts), every action (jobs.ts startAction), and the
// edit sanitizer (jobs.ts sanitizePatchOps), which lets a series change only its title and line, its cover words, and its
// reader and book settings. Its stage is never computed (workspaceActivity.ts: a series has no stages).

import { isSetDoc } from '../../../../shared/comic/release/set.js';
import { StudioError } from '../types.js';

/** The edits a series accepts (its title and logline, cover words, reader and book settings, link card). */
export const SET_DOC_PATCH_OPS: ReadonlySet<string> = new Set(['brief', 'cover', 'reader', 'book', 'release']);

export const SET_DOC_REFUSAL = 'This is a series page: open one of its issues to plan or draw, or use “+ Issue” to start the next one.';

/** Throws the plain refusal when `doc` is a series (optionally allowing one edit op). */
export function refuseSetDoc(doc: { set?: unknown } | null | undefined, op?: string): void {
  if (!isSetDoc(doc)) return;
  if (op && SET_DOC_PATCH_OPS.has(op)) return;
  throw new StudioError('BAD_REQUEST', SET_DOC_REFUSAL, { status: 400 });
}
