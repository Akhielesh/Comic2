// Starting a handmade book on a comic: the ops every way in commits (New comic's third start, the first photo sent to
// the book, "Use these photos" in the composer). Pure.
//
// The book starts collecting; pages are 3:4 (a notebook page with room), lettering is overlay (the child's words are
// never painted by a model) and the audience is kids, so the content rating caps at PG (safety.ts effectiveRating).
// The comic stays private: nothing here touches publication.

import type { ComicDoc } from '../doc.js';
import type { DocOp } from '../ops.js';

/** Why a comic cannot become a handmade book, in words; null when it can. */
export const handmadeStartProblem = (doc: Pick<ComicDoc, 'pages' | 'handmade'>): string | null =>
  !doc.handmade && doc.pages.length > 0 ? 'This comic already has pages. Start a new comic from the handmade book instead.' : null;

/** The ops that make `doc` a handmade book (none for what is already so). */
export const handmadeStartOps = (doc: Pick<ComicDoc, 'handmade' | 'format' | 'brief'>): DocOp[] => {
  const ops: DocOp[] = [];
  if (!doc.handmade) ops.push({ op: 'handmade_status', status: 'collecting' });
  if (doc.format.pageAspect !== '3:4' || doc.format.lettering !== 'overlay') ops.push({ op: 'format', patch: { pageAspect: '3:4', lettering: 'overlay' } });
  if (!doc.brief.audience) ops.push({ op: 'brief', patch: { audience: 'kids' } });
  return ops;
};
