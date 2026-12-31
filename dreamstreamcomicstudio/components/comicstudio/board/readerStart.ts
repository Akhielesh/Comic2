// Where "Read from here" opens the reader (docs/features/comic-reader.md § Reading from a page). The studio names a page
// by its id, because its number can move; a reader opens at a number. Pure but for the reading place, which lives on this
// device.

import type { ComicDoc } from '../../../shared/comic/doc';
import { readPosition } from '../immersive/readerPrefs';
import { readerItems } from '../reader/readerModel';

export interface ReaderStart {
  /** The page number to open at; none opens the book the way a plain read does. */
  page?: number;
  /** It is the page that was asked for (else the place the person left off). */
  asked: boolean;
}

/**
 * The page asked for, when the reader can show it. A page that is gone, or not drawn, has no place in the book: the
 * reader opens where the person left off instead, and says nothing about it.
 */
export function readerStartOf(doc: ComicDoc, pageId: string): ReaderStart {
  const items = readerItems(doc);
  const asked = items.find((i) => i.page?.id === pageId)?.page;
  if (asked) return { page: asked.n, asked: true };
  const left = readPosition(doc.id);
  const page = left ? items.find((i) => i.key === left.key)?.page?.n : undefined;
  return { ...(page === undefined ? {} : { page }), asked: false };
}
