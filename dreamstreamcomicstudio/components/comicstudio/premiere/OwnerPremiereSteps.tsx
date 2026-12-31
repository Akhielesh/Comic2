// The owner's next steps at The End of their premiere (fn-premiere; docs/features/comic-reader.md § Premiere): the
// studio side of immersive/PremiereNextSteps, rendered on the End card of the owner's own reader only (ReaderTab).
//
//   - Grown-ups: Share a private link opens the normal Share sheet (a read-only link that readers may download);
//     Publish to the Library opens the same sheet on its Library choice (onPublish; publishing keeps its PG-13 check
//     and every rule the sheet already has, a live comic's ask-first included). Make a cover
//     shows only while the cover has no art and is not drawing: its price in this person's terms (useCostFormat: never
//     $ for an allowance account), in ink, sent as the board's own cover draw (render_cover with the quote), so the
//     server's approval rules and balance check apply as they do on the Pages tab.
//   - Young creators and the simple voice: Read it again · Read to me · Make another, in the done chips' order for
//     their voice (`voice`: young hears it first). No Library, no price, and the price sheet is never even read for them.

import React from 'react';
import { bookHasCover } from '../../../shared/comic/book';
import type { ComicDoc } from '../../../shared/comic/doc';
import { estimateOne, hasImage, isBusy, studioByok } from '../board/boardModel';
import { useCostFormat } from '../board/costFormat';
import { PremiereNextSteps } from '../immersive/PremiereNextSteps';
import type { StudioController } from '../types';
import { useStudioPrices } from '../usage/useStudioPrices';
import { StartIssueButton } from '../sets/StartIssue';
import { seriesOf } from '../../../shared/comic/release/set';

export interface OwnerPremiereStepsProps {
  studio: StudioController;
  doc: ComicDoc;
  kids: boolean;
  /** The kids' order (chipPolicy doneSteps): 'young' puts Read to me first. */
  voice?: 'young' | 'simple';
  readAgain(): void;
  /** Leave the reader for the Share sheet (Share a private link). */
  onShare(): void;
  /** Leave the reader for the Share sheet on its Library choice (Publish to the Library). */
  onPublish(): void;
  /** Read it aloud from the cover (only when this device has a voice for the book). */
  onReadToMe?: () => void;
  /** Leave the reader (before the cover draw, so its progress or approval is in view). */
  onLeave(): void;
  /** The built-in prices only (the Gallery): the price sheet is never read. */
  fixedPrices?: boolean;
  /** PUB-4: leave the reader for Print & keep (grown-ups). */
  onPrint?: () => void;
}

/** The cover still needs drawing: no art yet and nothing drawing it. */
export const coverToMake = (doc: Pick<ComicDoc, 'cover' | 'book'>): boolean => bookHasCover(doc) && !hasImage(doc.cover?.render) && !isBusy(doc.cover?.render);

export const OwnerPremiereSteps: React.FC<OwnerPremiereStepsProps> = ({ studio, doc, kids, voice, readAgain, onShare, onPublish, onReadToMe, onLeave, fixedPrices, onPrint }) => {
  const cost = useCostFormat(studio.caps);
  // Kids never see a price: their steps never read the price sheet.
  const prices = useStudioPrices(kids || fixedPrices ? null : studio);
  const makeCover = !kids && coverToMake(doc);
  const coverUsd = makeCover ? estimateOne(doc, 'cover', studioByok(studio, doc), 1, prices).usd : 0;
  return (
    <PremiereNextSteps
      kids={kids}
      {...(voice ? { voice } : {})}
      readAgain={readAgain}
      onShare={onShare}
      onPublish={onPublish}
      cover={
        makeCover
          ? {
              price: cost.quote(coverUsd),
              onDraw: () => {
                onLeave();
                void studio.act({ type: 'render_cover', quotedUsd: coverUsd });
              }
            }
          : null
      }
      onReadToMe={onReadToMe}
      {...(!kids && onPrint ? { onPrint } : {})}
      startIssue={
        doc.handmade ? undefined : (
          <StartIssueButton
            projectId={doc.id}
            n={seriesOf(doc) ? undefined : 2}
            seriesTitle={seriesOf(doc)?.title}
            kids={kids}
            faces={doc.cast.filter((c) => c.tier !== 'extra').slice(0, 4).map((c) => ({ name: c.name, url: c.sheet?.status === 'ready' || c.sheet?.status === 'stale' ? studio.urlFor(c.sheet.asset, { width: 480 }) : undefined }))}
            variant="ghost"
            size="sm"
            onOpened={onLeave}
          />
        )
      }
      onMakeAnother={() => {
        onLeave();
        studio.runClientAction({ type: 'new_comic' });
      }}
    />
  );
};

export default OwnerPremiereSteps;
