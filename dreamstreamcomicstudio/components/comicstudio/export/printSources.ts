// Print & keep (PUB-4): what a print holds, as print pages (printEdition.ts PrintPage), for every way in:
//   - a book: the owner's doc with their own signed images (the real cover), or a public snapshot with its pub/ images
//     (the masked cover of a handmade book), through the one export sequence (sequence.ts collectExportSlots: cover,
//     title, Meet the cast, pages, The End, the Extras, back cover), each page as its art and its words layer;
//   - a whole collection (PUB-3): the collection's cover and plates in setSequence order, each story's own drawn pages in
//     between, from each story's public payload. Refused in words when the collection or any story turned downloads off.
// Also the preflight facts of a book (shared/comic/release/preflight.ts). Nothing here calls /api: a collection's stories
// are read through the public payload the reader already uses.

import type { ComicDoc, Page } from '../../../shared/comic/doc';
import { wearsPlate } from '../../../shared/comic/composition/plate';
import { coverLettered } from '../../../shared/comic/lettering/coverTitle';
import { setSequence, type SetStoryCard } from '../../../shared/comic/book';
import { pagePrintFacts, type PagePrintFacts } from '../../../shared/comic/release/preflight';
import type { PublicComicPayload } from '../../../shared/comic/publication';
import { setPlateLayout } from '../timeline/plates';
import { renderSlotWith } from './batch';
import { ExportError } from './errors';
import { exportFileStem } from './filenames';
import { prepareExportFonts } from './fonts';
import { pathUrlFor, renderImageToBlob, renderPlateLayoutToBlob, type RasterOptions } from './rasterize';
import { collectExportSlots, localizedFor, trimAspectOf, type ExportSlot, type UrlFor } from './sequence';
import type { PrintPage, PrintSource } from './printEdition';
import { publicDownloadsAllowed, publicExportLanguage, publicExportUrlFor } from './publicDownload';

/** A page carries words that are not part of its picture (overlay lettering, a page design's furniture and words, its
 *  page number; on a cover the title, kicker, badge and byline set over the art). */
const hasWordsLayer = (doc: ComicDoc, slot: ExportSlot): boolean =>
  slot.kind === 'cover' ? coverLettered(doc.cover) : doc.format?.lettering === 'overlay' || wearsPlate(doc);

/** The printed shape of a slot: a page on its page-design plate, the cover's art, a plate at the trim. */
const printAspect = (doc: ComicDoc, slot: ExportSlot): number => {
  if (slot.plate) return trimAspectOf(doc);
  if (slot.kind === 'page' && slot.page) return pagePrintFacts(doc, slot.page)?.aspect ?? slot.aspect;
  return slot.aspect;
};

/** Width of a plate whose long edge is `longEdge` px. */
const plateWidthFor = (aspect: number, longEdge: number) => Math.max(200, Math.round(aspect >= 1 ? longEdge : longEdge * aspect));

/** Print pages of a (localized) book's export slots. */
function slotPages(book: ComicDoc, slots: readonly ExportSlot[], urlFor: UrlFor, measure: RasterOptions['measure']): PrintPage[] {
  const coverUrl = slots.find((s) => s.kind === 'cover')?.url;
  const urlForPath = pathUrlFor(urlFor);
  return slots.map((slot): PrintPage => {
    const aspect = printAspect(book, slot);
    if (slot.plate) {
      return {
        key: slot.key,
        label: slot.label,
        kind: 'plate',
        aspect,
        render: async ({ longEdge, signal }) => ({ art: await renderSlotWith(book, slot, { signal, mime: 'image/png', plateWidth: plateWidthFor(aspect, longEdge), measure }, { coverUrl }) })
      };
    }
    const words = hasWordsLayer(book, slot);
    return {
      key: slot.key,
      label: slot.label,
      kind: 'page',
      aspect,
      render: async ({ longEdge, signal }) => {
        const base: RasterOptions = { signal, measure, urlForPath };
        // The picture at its own resolution (never upscaled past the print size), then the words at the print size.
        const art = await renderSlotWith(book, slot, { ...base, maxEdge: longEdge, mime: 'image/jpeg', quality: 0.92, ...(words ? { layer: 'art' as const } : {}) }, { coverUrl });
        const letters = words ? await renderSlotWith(book, slot, { ...base, longEdge, mime: 'image/png', layer: 'letters' }, { coverUrl }) : undefined;
        return { art, ...(letters ? { letters } : {}) };
      }
    };
  });
}

/** A book as print pages: the edition in `lang` (a published one for a public link), every page in reading order. */
export async function bookPrintSource(doc: ComicDoc, urlFor: UrlFor, opts: { lang?: string } = {}): Promise<PrintSource> {
  const book = localizedFor(doc, opts.lang);
  const { slots, skipped } = collectExportSlots(book, urlFor);
  const fonts = await prepareExportFonts([book]);
  const pages = slotPages(book, slots, urlFor, fonts.measure);
  const title = book.cover?.title?.trim() || book.brief?.title?.trim() || 'Untitled comic';
  return { title, fileStem: exportFileStem(book), lang: book.format?.language || 'en', pages, skipped, lastIsBack: slots[slots.length - 1]?.kind === 'back_cover' };
}

/** The preflight facts of a book's drawn pages (the cover and plates print as drawn). */
export const bookPrintFacts = (doc: ComicDoc): PagePrintFacts[] =>
  [...(doc.pages ?? [])]
    .sort((a, b) => a.n - b.n)
    .filter((p: Page) => !!p.render?.asset?.path && (p.render.status === 'ready' || p.render.status === 'stale'))
    .map((p) => pagePrintFacts(doc, p))
    .filter((f): f is PagePrintFacts => !!f);

// ── A whole collection ───────────────────────────────────────────────────────

export const collectionDownloadsOff = (title: string) => `“${title}” can’t be printed in the collection: its author turned off downloads.`;

/**
 * A collection printed whole, as one magazine: its cover, "This book belongs to", the contents with true page numbers,
 * the editor's note, then each story's opener and its own drawn pages (in its published language), Next issue and the
 * colophon. `stories` are the stories' public payloads in the collection's order.
 */
export async function collectionPrintSource(set: PublicComicPayload, stories: readonly PublicComicPayload[]): Promise<PrintSource> {
  if (!publicDownloadsAllowed(set.publication)) throw new ExportError('The author turned off downloads for this collection.', 'downloads_off');
  const off = stories.find((s) => !publicDownloadsAllowed(s.publication));
  if (off) throw new ExportError(collectionDownloadsOff(off.doc.cover?.title || off.doc.brief?.title || 'A story'), 'downloads_off');
  // Each story's edition and pages, with its own URLs (pub/ only).
  const parts = await Promise.all(
    stories.map(async (s) => {
      const lang = publicExportLanguage(s, s.publication.defaultLang);
      const book = localizedFor(s.doc, lang);
      const urlFor = publicExportUrlFor(s.urls);
      const { slots, skipped } = collectExportSlots(book, urlFor);
      const fonts = await prepareExportFonts([book]);
      const pageSlots = slots.filter((x) => x.kind === 'page');
      return { slug: s.publication.slug, title: book.cover?.title || book.brief?.title || 'Story', pages: slotPages(book, pageSlots, urlFor, fonts.measure), skipped: skipped.map((w) => `${book.brief?.title || 'Story'}: ${w}`) };
    })
  );
  const cards: SetStoryCard[] = parts.map((p, i) => ({ slug: p.slug, n: i + 1, title: p.title, pageCount: Math.max(1, p.pages.length) }));
  const slots = setSequence(set.doc, cards);
  const setUrl = publicExportUrlFor(set.urls);
  const aspect = trimAspectOf(set.doc);
  const pages: PrintPage[] = [];
  for (const slot of slots) {
    if (slot.kind === 'cover') {
      const url = setUrl(set.doc.cover?.render?.asset);
      const a = set.doc.cover?.render?.asset;
      if (!url) continue;
      pages.push({ key: 'cover', label: 'Cover', kind: 'page', aspect: a?.w && a.h ? a.w / a.h : aspect, render: async ({ longEdge, signal }) => ({ art: await renderImageToBlob(url, { signal, maxEdge: longEdge, mime: 'image/jpeg', quality: 0.92 }) }) });
      continue;
    }
    if (slot.kind === 'story') {
      const part = parts.find((p) => p.slug === slot.story?.slug);
      if (part) pages.push(...part.pages.map((p) => ({ ...p, key: `${part.slug}:${p.key}`, label: `${part.title}, ${p.label.toLowerCase()}` })));
      continue;
    }
    const layout = setPlateLayout(set.doc, slot, slots);
    pages.push({ key: slot.key, label: layout.alt.split('.')[0] || 'Plate', kind: 'plate', aspect, render: async ({ longEdge, signal }) => ({ art: await renderPlateLayoutToBlob(set.doc, layout, { signal, mime: 'image/png', plateWidth: plateWidthFor(aspect, longEdge) }) }) });
  }
  const title = set.doc.brief?.title?.trim() || set.doc.cover?.title?.trim() || 'Collection';
  return { title, fileStem: exportFileStem(set.doc), lang: set.doc.format?.language || 'en', pages, skipped: parts.flatMap((p) => p.skipped), collection: true };
}
