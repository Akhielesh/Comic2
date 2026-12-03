// Handmade Books: which step of the Book bench a book is at (Photos · Read · Check · Cast & look · Storyboard · Draw).
// Pure, light and server-safe: the bench opens on it (components/comicstudio/handmade/HandmadeBench.tsx), and the stage
// (shared/comic/stage.ts) names it as the comic's next step, so the strip, My comics and the side panel send the family
// to the same step the bench shows.

import type { HandmadeBook } from './types.js';
import { storyPhotos } from './reading.js';

export type BenchStep = 'photos' | 'read' | 'check' | 'cast' | 'storyboard' | 'draw';

/**
 * Why a Director draft of a handmade book can't start yet: its story is the child's words, and a draft arranges only the
 * confirmed ones (the verbatim storyboard), never writing a story over them. The server's claim and the chat's offer
 * (routes/comic.ts draftStartBlock) and the offer card (DraftOfferCard draftOfferBlock) say these same words.
 */
export const HANDMADE_DRAFT_WAIT =
  'This book’s story is the words in it, so the Director never writes a new one. Read and confirm the words on the Book bench first: its storyboard keeps every one of them.';

type PageRender = { render: { status: string; asset?: { path?: string } } };

/** A page of the storyboard has a drawing, or is drawing, or is waiting on its approval (the Draw step's work). */
const drawStarted = (pages: readonly PageRender[]): boolean =>
  pages.some((p) => !!p.render?.asset?.path || p.render?.status === 'queued' || p.render?.status === 'rendering');

/** The step the bench opens on: where the book is (`pages`: the storyboard's, so a book being drawn opens on Draw). */
export const benchStepOf = (book: HandmadeBook | undefined, pages: readonly PageRender[] = []): BenchStep => {
  if (!book) return 'photos';
  if (book.pilot || drawStarted(pages)) return 'draw';
  if (book.status === 'reading' || book.status === 'interrupted') return 'read';
  if (book.status === 'planned') return 'storyboard';
  if (book.status === 'confirmed') return book.build ? 'storyboard' : 'cast';
  if (book.status === 'review') return 'check';
  return storyPhotos(book).some((p) => p.read?.status === 'ready') ? 'check' : 'photos';
};
