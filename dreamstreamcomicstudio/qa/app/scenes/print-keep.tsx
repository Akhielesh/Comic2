// QA scene `print-keep` (PUB-4; the scene contract is in qa/app/index.tsx): Print & keep and the Extras row
// (docs/features/publishing-releases.md § Print & keep, § Extras), for the layout smoke at every width (320 to 2560,
// 852×393 landscape included). A synthetic comic with earlier covers, two drawn sheets and notes under two pages.
//
//   ?surface=app&scene=print-keep                     the owner's sheet on Print shop PDF (sizes, crop marks, each page
//                                                     checked): the full-height sheet on a phone and a phone on its side,
//                                                     two panes (the page as it prints | the options) from 768 × 600
//                                  &tile=home         Print at home (the booklet and its three steps)
//                                  &tile=keepsake     Family keepsake (the Family link, Who is it for?, QR cards)
//                                  &kids=1            kids' words ("Print my book")
//                                  &view=reader       a reader of a public link with downloads on (two tiles)
//                                  &view=extras       the Publish sheet's Extras row, open (a switch per part, picks)
//
// Nothing reaches the network and nothing is made: Download answers in words (the scene's own run), the preview is the
// app's own sample art. Synthetic comic only.

import React, { useMemo, useState } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, HEADING, MUTED, RADIUS_PANEL } from '../../../components/chat/studioDesign';
import { Button } from '../../../components/ds/Button';
import { extrasDoc } from '../../../shared/comic/release/__fixtures__/extrasDoc';
import { SAMPLE_COVER_URL } from '../../../components/comicstudio/library/sampleArt';
import { bookPrintFacts } from '../../../components/comicstudio/export/printSources';
import { ExtrasRow } from '../../../components/comicstudio/publish/ExtrasRow';
import { PrintKeepSheet, type PrintJob, type PrintTile } from '../../../components/comicstudio/share/PrintKeepSheet';
import { useGalleryStudio } from '../../../components/comicstudio/style/StyleSamplesGallery';
import type { QaAppScene } from '../index';

const param = <T extends string>(name: string, allowed: readonly T[], fallback: T): T => {
  if (typeof window === 'undefined') return fallback;
  const v = new URLSearchParams(window.location.search).get(name);
  return (allowed as readonly string[]).includes(v ?? '') ? (v as T) : fallback;
};

/** The scene's Download: nothing is made, the line says what would have been saved. */
const sceneRun = async (job: PrintJob): Promise<string> =>
  job.kind === 'home'
    ? 'Saved the-lantern-thief-booklet-a4.pdf: 2 sheets to print on both sides.'
    : job.kind === 'shop'
      ? 'Saved the-lantern-thief-print-comic-book.pdf: 8 pages, 2 of them “My notes”.'
      : 'Saved the-lantern-thief-keepsake-cards-a4.pdf: four cards to cut out.';

const Scene: React.FC = () => {
  const view = useMemo(() => param<'owner' | 'reader' | 'extras'>('view', ['owner', 'reader', 'extras'], 'owner'), []);
  const tile = useMemo(() => param<PrintTile>('tile', ['home', 'shop', 'keepsake'], 'shop'), []);
  const kids = useMemo(() => param<'0' | '1'>('kids', ['0', '1'], '0') === '1', []);
  const doc = useMemo(extrasDoc, []);
  const studio = useGalleryStudio(doc);
  const facts = useMemo(() => bookPrintFacts(doc), [doc]);
  const [open, setOpen] = useState(true);
  const title = doc.cover.title || 'The Lantern Thief';
  return (
    <main className="min-h-screen px-4 py-6 sm:px-6" style={{ background: CANVAS_BG }} data-qa-scene="print-keep">
      <h1 className={cn(HEADING, 'm-0 mb-1 text-[20px]')}>{title}</h1>
      <p className={cn(MUTED, 'm-0 mb-4 text-[13px]')}>{view === 'extras' ? 'The Publish sheet’s Extras row' : 'Print & keep, made on this device'}</p>
      {view === 'extras' ? (
        <section className={cn('max-w-[560px] border border-[var(--ds-hairline)] bg-[var(--ds-surface)] p-4', RADIUS_PANEL)} aria-label="Publish">
          <ExtrasRow studio={studio} doc={studio.doc ?? doc} defaultOpen />
        </section>
      ) : (
        <>
          <Button variant="outline" onClick={() => setOpen(true)}>
            {kids ? 'Print my book' : 'Print & keep'}
          </Button>
          <PrintKeepSheet
            open={open}
            onClose={() => setOpen(false)}
            mode={view === 'reader' ? 'reader' : 'owner'}
            kids={kids}
            title={title}
            facts={facts}
            previewUrl={SAMPLE_COVER_URL}
            previewPage={{ aspect: 2 / 3 }}
            initial={view === 'reader' && tile === 'keepsake' ? 'shop' : tile}
            run={sceneRun}
            {...(view === 'owner' ? { link: 'https://comics.example/c/lantern-thief', dedication: 'For Grandma, with love' } : {})}
          />
        </>
      )}
    </main>
  );
};

const scene: QaAppScene = { id: 'print-keep', title: 'Print & keep (phone sheet, two panes, reader) and the Extras row (PUB-4)', Scene };
export default scene;
