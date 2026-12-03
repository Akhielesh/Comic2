// What reading a handmade book costs right now, and what it will read: the ONE quote the Read button shows and the
// server gates and charges against (handmade_read), so the two never disagree (tests lock them). Pure.
//
// A read takes the cover (when its reading is not current) and every story page whose reading is not current for its
// photo, recipe and model; pages already read cost nothing (a page too blurry to read is read again only when asked
// for by name). A page still on its way (no straight page yet) waits. A photo whose original was removed is never read.

import { estimateHandmadeRead, type HandmadeReadWork, type SpendEstimate } from '../models.js';
import { currentFlat } from './book.js';
import { coverReadIsCurrent, familyOrdered, readKeyOf, storyPhotos } from './reading.js';
import type { HandmadeBook, HandmadePhoto } from './types.js';

export interface HandmadeReadQuote {
  estimate: SpendEstimate;
  work: HandmadeReadWork;
  /** Story pages this read reads, in story order. */
  pageIds: string[];
  /** The cover is read too. */
  cover: boolean;
  /** Photos that have to be straight before they can be read. */
  waiting: string[];
  /** Story pages in the book (read or not). */
  storyPages: number;
}

const sizeOf = (p: HandmadePhoto) => {
  const flat = currentFlat(p);
  return { w: flat?.w ?? 1536, h: flat?.h ?? 2048 };
};

/**
 * A photo needs no read now: its reading is current for `model` (or, without one, for the model that read it) and
 * finished. A page the model found too blurry or dark is finished too (the same photo reads the same way again: a
 * retake or new corners give it a new key), unless the family asks for that page by name ("Read this page").
 */
const isDone = (p: HandmadePhoto, model: string | undefined, named: boolean): boolean => {
  // The original was removed: nothing can read this photo again, and its reading (if any) is kept as it is.
  if (!p.ref) return true;
  const r = p.read;
  if (!r || r.key !== readKeyOf(p, model ?? r.model)) return false;
  return r.status === 'ready' || (r.status === 'unreadable' && !named);
};

/**
 * The read as it stands: `photoIds` narrows it to those photos ("Read this page"); `model` is the reading model (the
 * server's route; the client leaves it out and trusts each page's own).
 */
export function quoteHandmadeRead(book: HandmadeBook, opts: { byok: boolean; model?: string; photoIds?: readonly string[] }): HandmadeReadQuote {
  const only = opts.photoIds?.length ? new Set(opts.photoIds) : null;
  const story = storyPhotos(book);
  const coverPhoto = book.coverPhotoId ? book.photos.find((p) => p.id === book.coverPhotoId) : undefined;
  const waiting: string[] = [];
  const pages: HandmadePhoto[] = [];
  for (const p of story) {
    if (only && !only.has(p.id)) continue;
    if (isDone(p, opts.model, !!only)) continue;
    if (!currentFlat(p)) waiting.push(p.id);
    else pages.push(p);
  }
  let cover = false;
  if (coverPhoto?.ref && (!only || only.has(coverPhoto.id))) {
    const current = coverReadIsCurrent(book) && (!opts.model || book.cover?.key === readKeyOf(coverPhoto, opts.model));
    if (!current) {
      if (!currentFlat(coverPhoto)) waiting.push(coverPhoto.id);
      else cover = true;
    }
  }
  const work: HandmadeReadWork = {
    pages: pages.map(sizeOf),
    cover: cover && coverPhoto ? sizeOf(coverPhoto) : null,
    strips: pages.length > 0,
    // The order is read again with the whole book; a single page read again, or an order the family set, keeps it.
    orderPages: !only && story.length > 1 && !familyOrdered(book) && (pages.length > 0 || !book.joins) ? story.length : 0
  };
  return {
    estimate: estimateHandmadeRead(work, { byok: opts.byok, ...(opts.model ? { model: opts.model } : {}) }),
    work,
    pageIds: pages.map((p) => p.id),
    cover,
    waiting,
    storyPages: story.length
  };
}
