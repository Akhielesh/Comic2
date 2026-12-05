// The owner's next steps on the End card after their premiere (fn-premiere; docs/features/comic-reader.md § Premiere).
// Only the studio's own reader passes them (ImmersiveReader `premiere`): a shared, public or embedded reader never does.
//
//   - Grown-ups: Share a private link (the normal Share sheet: a read-only link, readers may download), Publish to the
//     Library (the same sheet's publish, with its PG-13 check), and Make a cover when the cover is not drawn yet (the
//     board's own cover draw, so the usual Approve rules apply; its price in ink beside the words). Start issue 2 is
//     not offered.
//   - Young creators and the simple voice: Read it again, Read to me, Make another. No Library, no prices.
// Ink on the paper like the rest of the End card (END_CARD_RECIPES): no colour, no spark, and nothing beside the price.

import React from 'react';
import { ImagePlus, LibraryBig, Plus, RotateCcw, Share2, Volume2 } from 'lucide-react';
import { END_CARD_RECIPES } from './EndCard';

export interface PremiereNextStepsProps {
  /** Young creators and the simple voice get the kids' three. */
  kids: boolean;
  readAgain(): void;
  onShare?: () => void;
  onPublish?: () => void;
  /** The cover is not drawn yet: its price (in this person's terms) and the draw. */
  cover?: { price: string; onDraw(): void } | null;
  onReadToMe?: () => void;
  onMakeAnother?: () => void;
}

const ICON = 'h-4 w-4 shrink-0';

export const PremiereNextSteps: React.FC<PremiereNextStepsProps> = ({ kids, readAgain, onShare, onPublish, cover, onReadToMe, onMakeAnother }) => {
  const { filled, outlined, ghost } = END_CARD_RECIPES;
  if (kids) {
    return (
      <div className="mt-2 flex max-w-full flex-wrap justify-center gap-2" data-part="premiere-steps" data-kids="">
        <button type="button" onClick={readAgain} className={filled} data-primary="">
          <RotateCcw className={ICON} aria-hidden /> Read it again
        </button>
        {onReadToMe && (
          <button type="button" onClick={onReadToMe} className={outlined}>
            <Volume2 className={ICON} aria-hidden /> Read to me
          </button>
        )}
        {onMakeAnother && (
          <button type="button" onClick={onMakeAnother} className={ghost}>
            <Plus className={ICON} aria-hidden /> Make another
          </button>
        )}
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
      </div>
    </div>
  );
};

export default PremiereNextSteps;
