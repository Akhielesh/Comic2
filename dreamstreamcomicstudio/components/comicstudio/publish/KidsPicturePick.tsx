// The kids' Publish sheet part (PUB-1): a big picture of the link card and "Pick your favourite picture", three parts of
// their own pages. A tap sets the card to the Panel design with that picture; with no cover yet, the same page also
// becomes the cover (free, cover_from_page), so the link never shows a blank. No templates, no prices, no words like
// "visibility" or "preview image". A handmade book's own cover is never replaced.

import React, { useEffect, useMemo, useRef } from 'react';
import type { ComicDoc } from '../../../shared/comic/doc';
import type { PublicationOwnerView } from '../../../shared/comic/publication';
import { releaseCardOf } from '../../../shared/comic/release/card';
import { CARD_CROP_ASPECT } from '../../../shared/comic/release/cardLayout';
import { drawnCardOf } from '../../../shared/comic/release/cardInput';
import { estimateMeasure } from '../../../shared/comic/lettering/layout';
import type { StudioController } from '../types';
import { CardArt } from './CardArt';
import { CropPicker } from './CropPicker';
import { cardCropChoices, cardPlanFor, coverCropChoices, favouritePictureOps } from './publishFlowModel';

export const KidsPicturePick: React.FC<{ studio: StudioController; doc: ComicDoc; view?: PublicationOwnerView | null; disabled?: boolean; reveal?: number }> = ({ studio, doc, view, disabled, reveal = 0 }) => {
  const picks = useMemo(() => cardCropChoices(doc, 3), [doc]);
  const sectionRef = useRef<HTMLElement>(null);
  // The readiness line's "Pick a picture" (no cover yet): bring the three pictures into view, the first one focused.
  useEffect(() => {
    if (!reveal) return;
    sectionRef.current?.scrollIntoView?.({ block: 'nearest' });
    sectionRef.current?.querySelector<HTMLElement>('[role="radio"][tabindex="0"]')?.focus();
  }, [reveal]);
  const card = releaseCardOf(doc);
  const plan = useMemo(() => cardPlanFor(doc, view, drawnCardOf(doc, card).card, estimateMeasure), [doc, view, card]);
  if (!picks.length) return null;
  const value = card.template === 'panel' && card.crop ? card.crop : null;
  const pick = (v: { pageId: string; box: { x: number; y: number; w: number; h: number } }) => {
    void studio.patch(favouritePictureOps(doc, v), { label: 'Pick your favourite picture' });
    if (!doc.cover?.render?.asset && !doc.handmade) {
      const forCover = coverCropChoices(doc, 6).find((c) => c.pageId === v.pageId) ?? coverCropChoices(doc, 1)[0];
      if (forCover) void studio.act({ type: 'cover_from_page', pageId: forCover.pageId, box: forCover.box });
    }
  };
  return (
    <section ref={sectionRef} aria-label="Your link picture" className="min-w-0 space-y-3">
      <div className="overflow-hidden rounded-[var(--ds-radius-panel)] border border-[var(--ds-hairline)]">
        <CardArt plan={plan} doc={doc} urlFor={studio.urlFor} className="block h-auto w-full" label="The picture people see with your link" />
      </div>
      <CropPicker doc={doc} urlFor={studio.urlFor} picks={picks} aspect={CARD_CROP_ASPECT} value={value} onChange={pick} label="Pick your favourite picture" simple disabled={disabled} />
    </section>
  );
};

export default KidsPicturePick;
