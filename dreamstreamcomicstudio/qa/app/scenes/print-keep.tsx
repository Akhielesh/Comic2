// QA scene `print-keep` (PUB-4; the scene contract is in qa/app/index.tsx): Print & keep and the Extras row
// (docs/features/publishing-releases.md § Print & keep, § Extras), for the layout smoke at every width (320 to 2560,
// 852×393 landscape included). A synthetic comic with earlier covers, two drawn sheets and notes under two pages.
//
//   ?surface=app&scene=print-keep                     the owner's Print & keep on Print shop PDF (sizes, crop marks, each page
//                                                     checked), laid out in the page exactly as the sheet lays it out at this
//                                                     width: one column on a phone and a phone on its side, two panes (the
//                                                     page as it prints | the options) from 768 × 600
//                                  &sheet=1           the real sheet, open over the page (the full-height sheet on a phone).
//                                                     It is modal, so the page behind it leaves the accessibility tree: the
//                                                     layout smoke measures the panel in the page instead, as every overlay
//                                                     scene starts closed (ds-overlays)
//                                  &tile=home         Print at home (the booklet and its three steps)
//                                  &tile=keepsake     Family keepsake (the Family link, Who is it for?, QR cards)
//                                  &kids=1            kids' words ("Print my book")
//                                  &view=reader       a reader of a public link with downloads on (two tiles)
//                                  &view=extras       the Publish sheet's Extras row, open (a switch per part, picks)
//
// Nothing reaches the network and nothing is made: Download answers in words (the scene's own run), the preview is the
// app's own sample art. Synthetic comic only.

import React, { useEffect, useMemo, useState } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, HEADING, INK, MUTED, RADIUS_PANEL } from '../../../components/chat/studioDesign';
import { Button } from '../../../components/ds/Button';
import { extrasDoc } from '../../../shared/comic/release/__fixtures__/extrasDoc';
import { SAMPLE_COVER_URL } from '../../../components/comicstudio/library/sampleArt';
import { bookPrintFacts } from '../../../components/comicstudio/export/printSources';
import { ExtrasRow } from '../../../components/comicstudio/publish/ExtrasRow';
import { PRINT_WIDE_QUERY, PrintKeepPanel, PrintKeepSheet, type PrintJob, type PrintKeepProps, type PrintTile } from '../../../components/comicstudio/share/PrintKeepSheet';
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

/** The sheet's own width rule (two panes from 768 × 600), so the panel in the page is laid out as the sheet lays it out. */
const usePrintWide = (): boolean => {
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(PRINT_WIDE_QUERY).matches);
  useEffect(() => {
    const mq = typeof window !== 'undefined' ? window.matchMedia?.(PRINT_WIDE_QUERY) : undefined;
    if (!mq) return;
    const on = () => setWide(mq.matches);
    on();
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  return wide;
};

const Scene: React.FC = () => {
  const view = useMemo(() => param<'owner' | 'reader' | 'extras'>('view', ['owner', 'reader', 'extras'], 'owner'), []);
  const tile = useMemo(() => param<PrintTile>('tile', ['home', 'shop', 'keepsake'], 'shop'), []);
  const kids = useMemo(() => param<'0' | '1'>('kids', ['0', '1'], '0') === '1', []);
  const sheetFirst = useMemo(() => param<'0' | '1'>('sheet', ['0', '1'], '0') === '1', []);
  const doc = useMemo(extrasDoc, []);
  const studio = useGalleryStudio(doc);
  const facts = useMemo(() => bookPrintFacts(doc), [doc]);
  const wide = usePrintWide();
  const [open, setOpen] = useState(sheetFirst);
  const title = doc.cover.title || 'The Lantern Thief';
  const heading = kids ? 'Print my book' : 'Print & keep';
  const props: PrintKeepProps = {
    mode: view === 'reader' ? 'reader' : 'owner',
    kids,
    title,
    facts,
    previewUrl: SAMPLE_COVER_URL,
    previewPage: { aspect: 2 / 3 },
    initial: view === 'reader' && tile === 'keepsake' ? 'shop' : tile,
    run: sceneRun,
    ...(view === 'owner' ? { link: 'https://comics.example/c/lantern-thief', dedication: 'For Grandma, with love' } : {})
  };
  return (
    <main aria-labelledby="print-keep-scene-title" className={cn('min-h-[100dvh] min-w-0 py-6', wide ? 'px-6' : 'px-4', CANVAS_BG, INK)} data-qa-scene="print-keep">
      <h1 id="print-keep-scene-title" className={cn(HEADING, 'm-0 mb-1 text-[20px]')}>
        {title}
      </h1>
      <p className={cn(MUTED, 'm-0 mb-4 text-[13px]')}>{view === 'extras' ? 'The Publish sheet’s Extras row' : 'Print & keep, made on this device'}</p>
      {view === 'extras' ? (
        <section className={cn('max-w-[560px] border border-[var(--ds-hairline)] bg-[var(--ds-surface)] p-4', RADIUS_PANEL)} aria-label="Publish">
          <ExtrasRow studio={studio} doc={studio.doc ?? doc} defaultOpen />
        </section>
      ) : (
        <>
          <Button variant="outline" onClick={() => setOpen(true)}>
            {heading}
          </Button>
          {/* The sheet's panel in the page, laid out for this width as the sheet lays it out (what the layout smoke measures);
              while the real sheet is open it is the only panel (one of each id on the page). */}
          {!open && (
            <section
              aria-labelledby="print-keep-panel-title"
              // Two panes in a box as wide as the dialog; on a phone the column the full-height sheet gives it (the page's
              // own 16 px sides, at most 720 px), so the panel is measured at the width it really gets.
              className={cn('mt-4 min-w-0', wide ? cn('max-w-[960px] border border-[var(--ds-hairline)] bg-[var(--ds-surface)] p-4', RADIUS_PANEL) : 'max-w-[720px]')}
              data-part="print-keep-panel"
            >
              <h2 id="print-keep-panel-title" className={cn(HEADING, 'm-0 mb-3 text-[17px]')}>
                {heading}
              </h2>
              <PrintKeepPanel {...props} wide={wide} phone={!wide} />
            </section>
          )}
          <PrintKeepSheet open={open} onClose={() => setOpen(false)} {...props} />
        </>
      )}
    </main>
  );
};

const scene: QaAppScene = { id: 'print-keep', title: 'Print & keep (phone sheet, two panes, reader) and the Extras row (PUB-4)', Scene };
export default scene;
