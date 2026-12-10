// The release look card in the conversation (card 'release_look'; PUB-1): what the Director's design_release changed,
// before → after in words ("Poster card · Storybook title · “Book one”"), the link card as it will look, and one Undo
// that writes the look back (free client ops) while the comic still has the look the card made; after that the card says
// the look moved on. Free; ink only. It settles to its line once the chat moves past it (shared/comic/settle.ts).

import React, { useMemo, useState } from 'react';
import { Undo2 } from 'lucide-react';
import type { Card } from '../../../shared/comic/doc';
import { normalizeReleaseLook, releaseLookOf, releaseLookUndoOps, releaseLookWords, sameReleaseLook } from '../../../shared/comic/release/look';
import { estimateMeasure } from '../../../shared/comic/lettering/layout';
import { cn } from '../../../lib/utils';
import { MUTED, RADIUS_PANEL } from '../../chat/studioDesign';
import { GhostButton } from '../board/ui';
import type { CardProps } from '../extensions';
import { CardArt } from './CardArt';
import { cardPlanFor } from './publishFlowModel';

type ReleaseLookData = Extract<Card, { type: 'release_look' }>;

export const ReleaseLookChatCard: React.FC<Pick<CardProps<ReleaseLookData>, 'card' | 'studio'>> = ({ card, studio }) => {
  const doc = studio.doc;
  const [undone, setUndone] = useState(false);
  const before = normalizeReleaseLook(card.before);
  const after = normalizeReleaseLook(card.after);
  const plan = useMemo(() => (doc && after.card && after.card.template !== 'cover' ? cardPlanFor(doc, studio.publication, after.card, estimateMeasure) : null), [doc, after.card, studio.publication]);
  if (!doc) return null;
  const current = !undone && sameReleaseLook(releaseLookOf(doc), after);
  const undo = () => {
    setUndone(true);
    // The look before, with the cover's title style exactly as it was (its place too), as one free patch.
    void studio.patch(releaseLookUndoOps(doc, { before, beforeTitleStyle: card.beforeTitleStyle }), { label: 'Put the earlier look back', onFailed: () => setUndone(false) });
  };
  const now = releaseLookWords(after) || 'As drawn · Cover card';
  const was = releaseLookWords(before) || 'as drawn';
  return (
    <section aria-label="Release look" className={cn('flex min-w-0 flex-col gap-2 border border-[var(--ds-hairline)] bg-[var(--ds-surface)] p-3', RADIUS_PANEL)} data-testid="release-look-card">
      <p className="m-0 text-[12.5px] font-semibold text-[var(--ds-ink)]">New release look · Free</p>
      <p className="m-0 min-w-0 text-[12.5px] text-[var(--ds-ink)]">
        {now}
        <span className={MUTED}> · was {was}</span>
      </p>
      {plan && (
        <div className="w-full max-w-[280px] overflow-hidden rounded-[var(--ds-radius-sm)] border border-[var(--ds-hairline-soft)]">
          <CardArt plan={plan} doc={doc} urlFor={studio.urlFor} mark={false} className="block h-auto w-full" label="The link card people will see" />
        </div>
      )}
      {doc.publication?.status === 'live' && <p className={cn('m-0 text-[12px]', MUTED)}>Readers see it after you tap Update in Share.</p>}
      <div className="flex min-w-0 items-center justify-between gap-2">
        {current ? (
          <GhostButton onClick={undo} className="tap-target">
            <Undo2 className="h-3.5 w-3.5" aria-hidden /> Undo
          </GhostButton>
        ) : (
          <span className={cn('text-[12px]', MUTED)}>{undone ? 'Put back.' : 'The look has changed since.'}</span>
        )}
      </div>
    </section>
  );
};

export default ReleaseLookChatCard;
