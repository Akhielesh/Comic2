// How a book ends, in words. A file of its own, because My comics settles old plans on its first view (settle.ts) and
// needs these two words, not the whole book with its versions and history behind it.

import type { ComicDoc } from './doc.js';

/** What the last page says, on the printed page and on the readers' End card alike. */
export const closingWords = (doc: Pick<ComicDoc, 'book'>): 'The End' | 'To be continued' => (doc.book?.closing === 'to_be_continued' ? 'To be continued' : 'The End');
