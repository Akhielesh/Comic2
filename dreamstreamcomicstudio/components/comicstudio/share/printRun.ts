// Print & keep (PUB-4): the three ways a PrintKeepSheet's `run` makes its file. Each loads the exporters only on the
// click (pdf-lib and the canvas pipeline stay out of the first load) and answers with the line the sheet shows.
//   - the owner's book: their own doc and signed images (the real cover), every page as it reads in the studio;
//   - a reader's book: the public snapshot only (downloadPublicPrint: pub/ images, a published language, the author's
//     download switch, a handmade book's masked cover);
//   - a collection, whole: the collection's own payload and each story's (collectionPrintSource), refused in words when
//     any of them turned downloads off.
// No /api call is made by any of them: a collection's stories are read through the public payload readers already use.

import type { ComicDoc } from '../../../shared/comic/doc';
import { TARGET_PRINT_DPI } from '../../../shared/comic/release/print';
import type { PublicComicPayload } from '../../../shared/comic/publication';
import type { UrlFor } from '../export/sequence';
import type { PublicDownloadSource } from '../export/publicLanguages';
import type { PrintJob } from './PrintKeepSheet';
import type { ExportProgress } from '../export/batch';

type Ctl = { signal: AbortSignal; onProgress(p: ExportProgress): void };

/** The booklet's usual resolution (export/booklet.ts HOME_DPI; repeated here so the exporters stay out of the first load). */
const HOME_PRINT_DPI = 200;

// A print drawn under its usual resolution to fit this device's memory says so (the whole file is planned before drawing).
const lowerDpi = (dpi: number | undefined, target: number) => (typeof dpi === 'number' && dpi < target ? ` Drawn at ${dpi} dpi to fit this device’s memory.` : '');
export const doneShop = (r: { fileName: string; pages: number; padded: number; failed: unknown[]; dpi?: number }) =>
  `Saved ${r.fileName}: ${r.pages} pages${r.padded ? `, ${r.padded} of them “My notes”` : ''}.${r.failed.length ? ` ${r.failed.length} couldn’t be drawn and ${r.failed.length === 1 ? 'was' : 'were'} left out.` : ''}${lowerDpi(r.dpi, TARGET_PRINT_DPI)}`;
export const doneBooklet = (r: { fileName: string; sheets: number; failed: unknown[]; dpi?: number }) =>
  `Saved ${r.fileName}: ${r.sheets} ${r.sheets === 1 ? 'sheet' : 'sheets'} to print on both sides.${r.failed.length ? ` ${r.failed.length} ${r.failed.length === 1 ? 'page' : 'pages'} couldn’t be drawn.` : ''}${lowerDpi(r.dpi, HOME_PRINT_DPI)}`;

/** The owner's book (and their keepsake cards, which need the Family link). */
export function ownerPrintRun(doc: ComicDoc, urlFor: UrlFor, keepsake?: { link?: string; coverUrl?: string }) {
  return async (job: PrintJob, ctl: Ctl): Promise<string> => {
    if (job.kind === 'cards') {
      const { exportKeepsakeCards } = await import('../export/keepsakeCard');
      const { exportFileStem } = await import('../export/filenames');
      const r = await exportKeepsakeCards(
        { title: doc.cover?.title || doc.brief?.title || 'Our comic', url: keepsake?.link ?? '', ...(job.forWhom ? { forWhom: job.forWhom } : {}), ...(keepsake?.coverUrl ? { coverUrl: keepsake.coverUrl } : {}) },
        { paper: job.paper, fileStem: exportFileStem(doc), signal: ctl.signal }
      );
      return `Saved ${r.fileName}: four cards to cut out.`;
    }
    const { bookPrintSource } = await import('../export/printSources');
    const source = await bookPrintSource(doc, urlFor);
    if (job.kind === 'home') return doneBooklet(await (await import('../export/booklet')).exportBooklet(source, { paper: job.paper, ...ctl }));
    return doneShop(await (await import('../export/printEdition')).exportPrintPdf(source, { trim: job.trim, marks: job.marks, ...ctl }));
  };
}

/** A reader's print of a published comic (downloads on). */
export function readerPrintRun(src: PublicDownloadSource, lang?: string) {
  return async (job: PrintJob, ctl: Ctl): Promise<string> => {
    const { downloadPublicPrint } = await import('../export/publicDownload');
    if (job.kind === 'home') return doneBooklet((await downloadPublicPrint(src, 'booklet', { lang, paper: job.paper, ...ctl })) as Parameters<typeof doneBooklet>[0]);
    if (job.kind === 'shop') return doneShop((await downloadPublicPrint(src, 'print', { lang, trim: job.trim, marks: job.marks, ...ctl })) as Parameters<typeof doneShop>[0]);
    throw new Error('Keepsake cards are the owner’s.');
  };
}

/** A whole collection, as one magazine: its stories are read once, on the click, through their public payloads. */
export function collectionPrintRun(set: PublicComicPayload, loadStory: (slug: string, signal: AbortSignal) => Promise<PublicComicPayload>, slugs: readonly string[]) {
  return async (job: PrintJob, ctl: Ctl): Promise<string> => {
    ctl.onProgress({ done: 0, total: Math.max(1, slugs.length), label: 'Gathering the stories…' });
    const stories: PublicComicPayload[] = [];
    for (const slug of slugs) stories.push(await loadStory(slug, ctl.signal));
    const { collectionPrintSource } = await import('../export/printSources');
    const source = await collectionPrintSource(set, stories);
    if (job.kind === 'home') return doneBooklet(await (await import('../export/booklet')).exportBooklet(source, { paper: job.paper, ...ctl }));
    if (job.kind === 'shop') return doneShop(await (await import('../export/printEdition')).exportPrintPdf(source, { trim: job.trim, marks: job.marks, ...ctl }));
    throw new Error('Keepsake cards are made for one comic.');
  };
}
