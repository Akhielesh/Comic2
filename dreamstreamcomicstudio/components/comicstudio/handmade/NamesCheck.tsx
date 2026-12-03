// "Names in this story" for a handmade book (product spec §3 step 9): where the artist's name appears in the words a
// link shows (the by-line's salted hashes, matched on the device) and in the title drawn on the cover (part of the
// picture: retyping the comic's title never clears it), and the names in the story, so real friends' names are a
// choice. Its own small module: the chat's publish card shows it without the share sheet's handmade part
// (HandmadeShare, loaded only for a handmade book), so no other comic's card or sheet carries the by-line card.

import React, { useId } from 'react';
import { CircleCheck, CircleHelp, TriangleAlert } from 'lucide-react';
import { mentionPlaceWords, type NamesCheck as NamesCheckResult } from '../../../shared/comic/handmade/privacy';
import { Button } from '../../ds/Button';
import { CHIP, CHIP_VARIANT, MUTED, OVERLINE, TONE_TEXT } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';

/** "Names in this story". */
export function NamesCheck({ check, acknowledged, onAcknowledge }: { check: NamesCheckResult; acknowledged: boolean; onAcknowledge(): void }) {
  const heading = useId();
  const found = check.byline.length > 0;
  // The title the child drew on the cover is part of the picture: retyping the comic's title never changes it.
  const onCover = check.byline.some((m) => m.place === 'cover_art');
  const inWords = check.byline.some((m) => m.place !== 'cover_art');
  return (
    <section aria-labelledby={heading} className="flex min-w-0 flex-col gap-2">
      <p id={heading} className={OVERLINE}>
        Names in this story
      </p>
      {found ? (
        <div className="flex min-w-0 flex-col gap-2" role="group" aria-label="Where the artist’s name appears">
          <p className="m-0 flex items-start gap-2 text-[13px] leading-5 text-[var(--ds-ink)]">
            <TriangleAlert aria-hidden className={cn('mt-0.5 size-4 shrink-0', TONE_TEXT.warning)} />
            <span>{inWords ? 'The artist’s name appears in the words anyone with the link will read:' : 'The artist’s name is on the cover anyone with the link will see:'}</span>
          </p>
          <ul className="m-0 flex list-none flex-col gap-1 p-0 pl-6">
            {check.byline.slice(0, 8).map((m, i) => (
              <li key={`${m.place}-${m.page ?? 0}-${i}`} className="text-[13px] leading-5 text-[var(--ds-ink)] [overflow-wrap:anywhere]">
                <span className="font-medium">{mentionPlaceWords(m)}:</span> <span className={MUTED}>“{m.text}”</span>
              </li>
            ))}
            {check.byline.length > 8 && <li className={cn('text-[13px] leading-5', MUTED)}>and {check.byline.length - 8} more</li>}
          </ul>
          {onCover && (
            <p className={cn('m-0 pl-6 text-[12px] leading-5', MUTED)}>
              The title drawn on the cover is part of the picture, and only the box over the name is hidden: changing the comic’s title doesn’t change it. Make the box cover
              the name in the drawn title too, or keep it.
            </p>
          )}
          {inWords && <p className={cn('m-0 pl-6 text-[12px] leading-5', MUTED)}>Change those words in the studio (the title, the book’s pages, Check for the story’s words), or keep them.</p>}
          {!acknowledged ? (
            <div className="pl-6">
              <Button size="sm" variant="outline" onClick={onAcknowledge}>
                Share with the name in it
              </Button>
            </div>
          ) : (
            <p className="m-0 pl-6 text-[12px] leading-5 text-[var(--ds-ink)]" role="status">
              The name stays in the words.
            </p>
          )}
        </div>
      ) : check.known ? (
        <p className="m-0 flex items-start gap-2 text-[13px] leading-5 text-[var(--ds-ink)]">
          <CircleCheck aria-hidden className={cn('mt-0.5 size-4 shrink-0', TONE_TEXT.success)} />
          <span>The artist’s name isn’t in the words.</span>
        </p>
      ) : (
        // Nothing to match it against: never a green "isn't there".
        <p className="m-0 flex items-start gap-2 text-[13px] leading-5 text-[var(--ds-ink)]">
          <CircleHelp aria-hidden className={cn('mt-0.5 size-4 shrink-0', MUTED)} />
          <span>We couldn’t read the artist’s name from the cover. Look for it in the title and the words yourself.</span>
        </p>
      )}
      {check.names.length > 0 && (
        <div className="flex min-w-0 flex-col gap-1.5">
          <p className="m-0 text-[13px] leading-5 text-[var(--ds-ink)]">These names appear in the story. Real friends’ names will be visible to anyone with the link.</p>
          <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0" aria-label="Names in the story">
            {check.names.map((n) => (
              <li key={n} className={cn(CHIP, CHIP_VARIANT.filled, 'text-[13px] leading-5')}>
                {n}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
