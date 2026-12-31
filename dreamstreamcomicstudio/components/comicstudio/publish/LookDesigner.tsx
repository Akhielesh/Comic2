// "Make it look great" (PUB-1; docs/features/publishing-releases.md): the release look in one place, folded to one row
// ("Look · Poster card · Storybook title · Change"). Open, it shows the cover as readers see it (the art with its
// software title, kicker and badge) and the link card in the messenger mock with the square guide, beside the cover
// and card designers. Everything here is free and applies at once; a live comic shows it after Update, as today.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ComicDoc } from '../../../shared/comic/doc';
import { bookHasCover } from '../../../shared/comic/book';
import type { PublicationOwnerView } from '../../../shared/comic/publication';
import { CARD_TEMPLATE_LABEL, releaseCardOf } from '../../../shared/comic/release/card';
import { drawnCardOf } from '../../../shared/comic/release/cardInput';
import { estimateMeasure } from '../../../shared/comic/lettering/layout';
import { Collapse } from '../../ds/Collapse';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, OVERLINE, RADIUS_CONTROL } from '../../chat/studioDesign';
import { CoverTitleLayer } from '../lettering/CoverTitleLayer';
import { LinkPreviewMock } from '../share/LinkPreviewMock';
import { comicTitle, shareLinkFor } from '../share/shareModel';
import type { StudioController } from '../types';
import { CardArt } from './CardArt';
import { CardDesigner } from './CardDesigner';
import { CoverDesigner } from './CoverDesigner';
import { cardPlanFor, coverAspectOf, lookSummary } from './publishFlowModel';

/** The cover as readers see it: the art (or page 1 while there is none) and its software lettering. */
export const CoverPreview: React.FC<{ studio: StudioController; doc: ComicDoc; className?: string }> = ({ studio, doc, className }) => {
  const aspect = coverAspectOf(doc);
  // A book set to "No cover" opens on page 1, whatever cover it keeps.
  const wanted = bookHasCover(doc);
  const cover = wanted ? doc.cover?.render?.asset : undefined;
  const asset = cover ?? doc.pages.find((p) => p.render?.asset)?.render.asset;
  const url = asset ? studio.urlFor(asset, { width: 720 }) : undefined;
  return (
    <div className={cn('relative w-full overflow-hidden bg-[var(--ds-well)]', RADIUS_CONTROL, className)} style={{ aspectRatio: String(aspect) }} data-testid="cover-preview">
      {url && <img src={url} alt="" className="absolute inset-0 h-full w-full object-cover" />}
      {cover && <CoverTitleLayer doc={doc} aspect={aspect} />}
      {wanted && !cover && <span className="absolute inset-x-0 bottom-0 bg-ds-surface/85 px-2 py-1 text-center text-[12px] text-[var(--ds-ink)]">No cover yet: page 1 stands in</span>}
    </div>
  );
};

export interface LookDesignerProps {
  studio: StudioController;
  doc: ComicDoc;
  view?: PublicationOwnerView | null;
  /** Open from the start (the live sheet's "Change"). */
  defaultOpen?: boolean;
  disabled?: boolean;
  /** A count the sheet raises for the readiness line's "Pick a picture": each raise opens the row and the cover picker. */
  reveal?: number;
}

export const LookDesigner: React.FC<LookDesignerProps> = ({ studio, doc, view, defaultOpen = false, disabled, reveal = 0 }) => {
  const [open, setOpen] = useState(defaultOpen);
  const sectionRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!reveal) return;
    setOpen(true);
    sectionRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [reveal]);
  const [said, setSaid] = useState('');
  const chosen = releaseCardOf(doc);
  // The card people will see: a design this comic can't draw yet shows as the Cover card, as the server draws it.
  const drawn = useMemo(() => drawnCardOf(doc, chosen), [doc, chosen]);
  const card = drawn.card;
  const plan = useMemo(() => cardPlanFor(doc, view, card, estimateMeasure), [doc, view, card]);
  const first = useRef(true);
  const sig = JSON.stringify(card);
  const label = CARD_TEMPLATE_LABEL[card.template];
  // "Card preview updated: Poster" for screen readers, on every change (never on the first paint). The words change each
  // time (the design's name and a turn marker the reader never hears as words), so a live region always announces it.
  const turn = useRef(0);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    turn.current += 1;
    setSaid(`Card preview updated: ${label}${turn.current % 2 ? '' : '\u00a0'}`);
  }, [sig, label]);
  const id = 'release-look-panel';
  const url = shareLinkFor(view) || 'https://comics.dreamstreamstudio.ai/c/…';
  const summary = lookSummary(doc);

  return (
    <section ref={sectionRef} aria-label="Make it look great" className="min-w-0 rounded-[var(--ds-radius-panel)] border border-[var(--ds-hairline)] bg-[var(--ds-surface)]">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        className={cn('flex min-h-[44px] w-full min-w-0 items-center justify-between gap-3 px-3 py-2 text-left', RADIUS_CONTROL, FOCUS_RING)}
      >
        <span className="min-w-0">
          <span className={cn('block', OVERLINE)}>Make it look great</span>
          <span className="block truncate text-[13px] text-[var(--ds-ink)]">{summary}</span>
        </span>
        <span className="shrink-0 text-[13px] font-medium text-[var(--ds-ink)] underline underline-offset-4">{open ? 'Done' : 'Change'}</span>
      </button>
      <Collapse open={open} id={id}>
        <div className="grid min-w-0 gap-4 px-3 pb-3 lg:grid-cols-[minmax(0,240px)_minmax(0,1fr)]">
          <div className="min-w-0 space-y-3">
            <CoverPreview studio={studio} doc={doc} className="mx-auto max-w-[200px]" />
            <LinkPreviewMock
              title={comicTitle(doc)}
              description={doc.brief?.logline || undefined}
              url={url}
              squareGuide
              card={<CardArt plan={plan} doc={doc} urlFor={studio.urlFor} className="h-full w-full" label={`Link card: ${label}`} />}
            />
            {drawn.why && (
              <p className="m-0 text-[12px] text-[var(--ds-muted)]">
                The {CARD_TEMPLATE_LABEL[chosen.template]} card can’t be drawn yet: {drawn.why} People see the Cover card until then.
              </p>
            )}
          </div>
          <div className="min-w-0 space-y-5">
            <CoverDesigner studio={studio} doc={doc} disabled={disabled} pick={reveal} />
            <div className="border-t border-[var(--ds-hairline-soft)] pt-4">
              <CardDesigner studio={studio} doc={doc} view={view} disabled={disabled} />
            </div>
          </div>
        </div>
      </Collapse>
      <p className="sr-only" aria-live="polite">
        {said}
      </p>
    </section>
  );
};

export default LookDesigner;
