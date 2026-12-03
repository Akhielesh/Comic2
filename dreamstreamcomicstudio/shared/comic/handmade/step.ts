// Handmade Books: which step of the Book bench a book is at (Photos · Read · Check · Cast & look · Storyboard · Draw).
// Pure, light and server-safe: the bench opens on it (components/comicstudio/handmade/HandmadeBench.tsx), and the stage
// (shared/comic/stage.ts) names it as the comic's next step, so the strip, My comics and the side panel send the family
// to the same step the bench shows.

import type { HandmadeBook } from './types.js';
import { storyPhotos } from './reading.js';

export type BenchStep = 'photos' | 'read' | 'check' | 'cast' | 'storyboard' | 'draw';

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
