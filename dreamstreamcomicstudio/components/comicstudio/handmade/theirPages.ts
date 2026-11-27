// "Their page" for the owner's reader (Handmade Books): each comic page → the cleaned handwritten pages its words came
// from (line src → segment → photo flat). Its own small module, loaded only for a handmade book (ReaderTab imports it
// on first need), so no other comic's studio download carries the story source builder.

import type { ComicDoc } from '../../../shared/comic/doc';
import { shownAssetOf } from '../../../shared/comic/handmade/book';
import { theirPagesOf } from '../../../shared/comic/handmade/draw';
import { buildSource, type SourceBook } from '../../../shared/comic/handmade/source';

/**
 * Page id → the cleaned handwritten pages its words came from (paths), for the owner's reader. Empty when the comic is
 * not a handmade book or its photos were removed (their flats are gone): the button is never shown then.
 */
export const theirPagesMap = (doc: Pick<ComicDoc, 'handmade' | 'pages'>, source?: SourceBook | null): Record<string, string[]> => {
  const book = doc.handmade;
  if (!book) return {};
  const src = source === undefined ? buildSource(book) : source;
  const out: Record<string, string[]> = {};
  for (const page of doc.pages) {
    const paths = theirPagesOf(book, src, page)
      .map((p) => shownAssetOf(p)?.path)
      .filter((p): p is string => !!p);
    if (paths.length) out[page.id] = paths;
  }
  return out;
};
