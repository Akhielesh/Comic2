// The parts of a book in plain words (docs/features/comic-studio-v4.md § A book with all its parts): the "In your book"
// row, the parts panel and the Director's BOOK PARTS line all say it from here, so the three never disagree. Pure.

import { DOC_LIMITS } from './limits.js';
import type { ComicDoc } from './doc.js';
import { bookPartsOf, isExtrasSlot, type BookSlot, type BookSlotKind } from './book.js';
import { numberable, pageNumbersShown } from './composition/designs.js';

/** One part as the row and the panel show it: a run of story pages is one part. */
export interface BookPart {
  kind: BookSlotKind | 'pages';
  /** "Cover", "12 pages", "The End", "Back cover". */
  label: string;
  /** The slots it stands for, in reading order (none while the pages are not written yet). */
  slots: BookSlot[];
}

/** The story's pages: the ones written, else the number the comic is planned for. */
export const bookPageCount = (doc: Pick<ComicDoc, 'pages' | 'format'>): number => {
  const n = doc.pages?.length || doc.format?.pageCount || 0;
  return Math.max(0, Math.min(DOC_LIMITS.pages, Math.floor(n)));
};

const pagesLabel = (n: number): string => `${n} ${n === 1 ? 'page' : 'pages'}`;

/** The book's parts in reading order, with its pages as one part, whether they are written yet or not. */
export function bookPartList(doc: ComicDoc): BookPart[] {
  const out: BookPart[] = [];
  const count = bookPageCount(doc);
  const pages: BookPart = { kind: 'pages', label: pagesLabel(count), slots: [] };
  let placed = count === 0;
  for (const slot of bookPartsOf(doc)) {
    if (slot.kind === 'page') {
      pages.slots.push(slot);
      if (!placed) out.push(pages);
      placed = true;
      continue;
    }
    // Pages not written yet stand where they will be: before the first part that closes the book.
    if (!placed && (slot.kind === 'end' || slot.kind === 'back_cover' || isExtrasSlot(slot.kind))) {
      out.push(pages);
      placed = true;
    }
    if (isExtrasSlot(slot.kind)) {
      const last = out[out.length - 1];
      if (last && isExtrasSlot(last.kind)) last.slots.push(slot);
      else out.push({ kind: slot.kind, label: 'Extras', slots: [slot] });
      continue;
    }
    out.push({ kind: slot.kind, label: slot.kind === 'previously' ? 'Previously' : slot.label, slots: [slot] });
  }
  if (!placed) out.push(pages);
  return out;
}

const inSentence: ReadonlySet<BookPart['kind']> = new Set<BookPart['kind']>(['title', 'back_cover', 'cover', 'extras_covers', 'extras_note', 'extras_sketches']);

/** "Cover, 12 pages, The End, back cover. Page numbers on." A comic with no pages to number says nothing of numbers. */
export function bookPartsLine(doc: ComicDoc): string {
  const parts = bookPartList(doc).map((p, i) => (i > 0 && inSentence.has(p.kind) ? p.label.charAt(0).toLowerCase() + p.label.slice(1) : p.label));
  const numbers = numberable(doc) ? ` Page numbers ${pageNumbersShown(doc) ? 'on' : 'off'}.` : '';
  return parts.length ? `${parts.join(', ')}.${numbers}` : `No pages yet.${numbers}`;
}
