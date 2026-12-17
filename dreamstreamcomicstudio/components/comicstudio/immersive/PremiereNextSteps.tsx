// The owner's next steps on the End card after their premiere (fn-premiere; docs/features/comic-reader.md § Premiere).
// Only the studio's own reader passes them (ImmersiveReader `premiere`): a shared, public or embedded reader never does.
//
//   - Grown-ups: Share a private link (the normal Share sheet: a read-only link, readers may download), Publish to the
//     Library (the same sheet's publish, with its PG-13 check), and Make a cover when the cover is not drawn yet (the
//     board's own cover draw, so the usual Approve rules apply; its price in ink beside the words), and Start issue 2
//     (PUB-2: one free tap, the studio's own button in `startIssue`).
//   - Young creators and the simple voice: Read it again, Read to me, Make another, in the done chips' one order
//     (shared/comic/chipPolicy.ts doneSteps): a young creator hears it first, so Read to me leads; simple reads first.
//     The first step is the filled one. No Library, no prices. Kept to these three (KID's chip policy): a young creator's
//     Make book 2 is on My comics and the Director's card, not here.
// Ink on the paper like the rest of the End card (END_CARD_RECIPES): no colour, no spark, and nothing beside the price.

import React from 'react';
import { ImagePlus, LibraryBig, Plus, RotateCcw, Share2, Volume2, type LucideIcon, Printer } from 'lucide-react';
import { MAKE_ANOTHER, READ_TO_ME, doneSteps } from '../../../shared/comic/chipPolicy';
import { END_CARD_RECIPES } from './EndCard';

export interface PremiereNextStepsProps {
  /** Young creators and the simple voice get the kids' three. */
  kids: boolean;
  /** The kids' order (doneSteps): 'young' puts Read to me first, 'simple' (the default) Read it again. */
  voice?: 'young' | 'simple';
  readAgain(): void;
  onShare?: () => void;
  onPublish?: () => void;
  /** The cover is not drawn yet: its price (in this person's terms) and the draw. */
  cover?: { price: string; onDraw(): void } | null;
  onReadToMe?: () => void;
  onMakeAnother?: () => void;
  /** PUB-2: the studio's Start issue 2 button (free), after the grown-ups' other steps (never in the kids' three). */
  startIssue?: React.ReactNode;
  /** PUB-4: Print & keep (grown-ups; a young creator's three steps stay three). */
  onPrint?: () => void;
}

const ICON = 'h-4 w-4 shrink-0';

interface KidStep {
  id: string;
  label: string;
  Icon: LucideIcon;
  onClick(): void;
  quiet: boolean;
}

export const PremiereNextSteps: React.FC<PremiereNextStepsProps> = ({ kids, voice = 'simple', readAgain, onShare, onPublish, cover, onReadToMe, onMakeAnother, startIssue, onPrint }) => {
  const { filled, outlined, ghost } = END_CARD_RECIPES;
  if (kids) {
    // The done chips' order; a step this reader cannot take (no voice for the book) drops out and the next leads.
    const steps = doneSteps(voice)
      .map((s): KidStep | null =>
        s === READ_TO_ME
          ? onReadToMe
            ? { id: 'to-me', label: 'Read to me', Icon: Volume2, onClick: onReadToMe, quiet: false }
            : null
          : s === MAKE_ANOTHER
            ? onMakeAnother
              ? { id: 'another', label: 'Make another', Icon: Plus, onClick: onMakeAnother, quiet: true }
              : null
            : { id: 'again', label: 'Read it again', Icon: RotateCcw, onClick: readAgain, quiet: false }
      )
      .filter((s): s is KidStep => !!s);
    return (
      <div className="mt-2 flex max-w-full flex-wrap justify-center gap-2" data-part="premiere-steps" data-kids="">
        {steps.map(({ id, label, Icon, onClick, quiet }, i) => (
          <button key={id} type="button" onClick={onClick} className={quiet ? ghost : i === 0 ? filled : outlined} {...(i === 0 && !quiet ? { 'data-primary': '' } : {})}>
            <Icon className={ICON} aria-hidden /> {label}
          </button>
        ))}
      </div>
    );
  }
  return (
    <div className="mt-2 flex max-w-full flex-col items-center gap-2" data-part="premiere-steps">
      <p className="text-[12px] text-[var(--ds-reader-ink-soft)]">What next?</p>
      <div className="flex max-w-full flex-wrap justify-center gap-2">
        {onShare && (
          <button type="button" onClick={onShare} className={filled} data-primary="">
            <Share2 className={ICON} aria-hidden /> Share a private link
          </button>
        )}
        {onPublish && (
          <button type="button" onClick={onPublish} className={outlined}>
            <LibraryBig className={ICON} aria-hidden /> Publish to the Library
          </button>
        )}
      </div>
      <div className="flex max-w-full flex-wrap justify-center gap-1">
        <button type="button" onClick={readAgain} className={ghost}>
          <RotateCcw className={ICON} aria-hidden /> Read again
        </button>
        {cover && (
          <button type="button" onClick={cover.onDraw} className={ghost} data-spend="">
            <ImagePlus className={ICON} aria-hidden /> Make a cover <span className="tabular-nums">· {cover.price}</span>
          </button>
        )}
        {startIssue}
        {onPrint && (
          <button type="button" onClick={onPrint} className={ghost} data-part="premiere-print">
            <Printer className={ICON} aria-hidden /> Print &amp; keep
          </button>
        )}
      </div>
    </div>
  );
};

export default PremiereNextSteps;
