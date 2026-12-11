// Gallery (PUB-4): Print & keep and the Extras, on a synthetic comic (no real person, no real art, no network):
// the owner's Print & keep panel on each tile, the readers' two tiles, the Extras row of the Publish sheet, the three
// Extras plates as they print and read, and the creator's note under a page.

import React from 'react';
import type { ComicDoc } from '../../../shared/comic/doc';
import { extrasDoc } from '../../../shared/comic/release/__fixtures__/extrasDoc';
import { bookPrintFacts } from '../export/printSources';
import { CreatorNote } from '../immersive/CreatorNote';
import { ExtrasRow } from '../publish/ExtrasRow';
import { Demo, useGalleryStudio } from '../style/StyleSamplesGallery';
import { PlateView } from '../timeline/PlateView';
import { PrintKeepPanel, type PrintJob } from './PrintKeepSheet';

/** A comic with earlier covers, two sheets, notes under two pages and its Extras on. */
export const extrasDemoDoc = (): ComicDoc => extrasDoc();

const noRun = async (job: PrintJob) => (job.kind === 'home' ? 'Saved the-lantern-thief-booklet-a4.pdf: 2 sheets to print on both sides.' : 'Saved the-lantern-thief-print-comic-book.pdf: 8 pages, 0 of them “My notes”.');

export const PrintGallery: React.FC = () => {
  const doc = React.useMemo(extrasDemoDoc, []);
  const studio = useGalleryStudio(doc);
  const facts = React.useMemo(() => bookPrintFacts(doc), [doc]);
  const plate = (kind: 'extras_covers' | 'extras_sketches' | 'extras_note') => (
    <PlateView doc={doc} kind={kind} urlFor={(p) => studio.urlFor(p, { width: 360 })} className="block aspect-[2/3] w-full max-w-[220px] rounded-[var(--ds-radius-control)]" />
  );
  return (
    <div className="grid min-w-0 gap-6" data-gallery="print-keep">
      <Demo title="Print & keep · the owner's three tiles (Print shop PDF open: trims, crop marks, each page checked)">
        <PrintKeepPanel mode="owner" title="The Lantern Thief" facts={facts} initial="shop" run={noRun} link="https://comics.example/c/lanterns" />
      </Demo>
      <Demo title="Print & keep · Print at home with the three-step guide (kids: Print my book)">
        <PrintKeepPanel mode="owner" kids title="The Lantern Thief" facts={facts} initial="home" run={noRun} />
      </Demo>
      <Demo title="Print & keep · Family keepsake: the link, Who is it for?, QR cards">
        <PrintKeepPanel mode="owner" title="The Lantern Thief" initial="keepsake" run={noRun} link="https://comics.example/c/lanterns" dedication="For Grandma, with love" />
      </Demo>
      <Demo title="Print & keep · a reader with downloads on (two tiles)">
        <PrintKeepPanel mode="reader" title="The Lantern Thief" facts={facts} run={noRun} />
      </Demo>
      <Demo title="Extras row in the Publish sheet">
        <ExtrasRow studio={studio} doc={doc} defaultOpen />
      </Demo>
      <Demo title="The Extras after The End: Alternate covers · Sketches · Behind the pages">
        <div className="flex flex-wrap gap-3">
          {plate('extras_covers')}
          {plate('extras_sketches')}
          {plate('extras_note')}
        </div>
      </Demo>
      <Demo title="The creator's note under a page (a strip of its own, never over the art)">
        <div className="relative h-[120px] overflow-hidden rounded-[var(--ds-radius-control)] bg-[var(--ds-well)]" style={{ ['--sa-left' as string]: '0px', ['--sa-right' as string]: '0px', ['--sa-bottom' as string]: '0px' }}>
          <CreatorNote notes={[{ pageId: 'pg_2', n: 2, text: 'I redrew the market roofs three times before the lanterns felt stolen.' }]} height={96} />
        </div>
      </Demo>
    </div>
  );
};

export default PrintGallery;
