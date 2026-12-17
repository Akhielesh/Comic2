// The Change card in the chat (card 'change'; VIS-5, docs/features/direct.md § The Director in pictures): a panel
// redraw the Director started from the person's words landed, drawn from their picks. While the page still shows that
// take it is VIS-2's own ChangeCard (Before/After, Keep, Back to the earlier take · Free, Try another · price); once the
// page moved on, the take was kept, or it can't show at the comic's rating, it is one quiet line (every take stays in
// Versions; the board's SafetyVeil speaks for a held take). Loaded lazily by the layout feature module (../index.ts).

import React, { useState } from 'react';
import type { ChangeCard as ChangeCardData } from '../../../../shared/comic/doc';
import { isDirectedTake } from '../../../../shared/comic/direct/trayGate';
import { kidsControlsOf } from '../../../../shared/comic/direct/profile';
import { effectiveRating, safetyStatusOf } from '../../../../shared/comic/safety';
import { cn } from '../../../../lib/utils';
import { MUTED } from '../../../chat/studioDesign';
import type { CardProps } from '../../extensions';
import { studioByok } from '../../board/boardModel';
import { useFormFactor } from '../../mobile/useFormFactor';
import { useStudioPrices } from '../../usage/useStudioPrices';
import { ChangeCard, isTakeKept } from './ChangeCard';

/** Why the chat card is a line (null: it shows the comparison). */
export type ChatChangeState = 'live' | 'kept' | 'moved' | 'veiled' | 'gone';

export const ChatChangeCard: React.FC<CardProps<ChangeCardData>> = ({ card, studio }) => {
  const doc = studio.doc;
  const ff = useFormFactor();
  const prices = useStudioPrices(studio);
  const [, bump] = useState(0);
  if (!doc) return null;
  const page = doc.pages.find((p) => p.id === card.pageId);
  const panel = page?.panels.find((p) => p.id === card.panelIds?.[0]);
  const rating = effectiveRating(doc, studio.caps?.ratingCeiling).rating;
  const asset = page?.render.asset;
  const status = asset ? safetyStatusOf(asset.safety, rating) : null;
  const state: ChatChangeState = !page || !panel
    ? 'gone'
    : asset?.path !== card.path || !isDirectedTake(page)
      ? 'moved'
      : isTakeKept(doc.id, card.path)
        ? 'kept'
        : status === 'over_rating' || status === 'blocked'
          ? 'veiled'
          : 'live';
  const kid = kidsControlsOf(doc, studio.caps ?? undefined);
  if (state === 'live' && page) {
    return (
      <div data-testid="chat-change-card" data-state="live" className="min-w-0">
        <ChangeCard studio={studio} doc={doc} page={page} byok={studioByok(studio, doc)} {...(prices ? { prices } : {})} phone={ff.widthClass === 'compact'} kid={kid} rating={rating} onKeep={() => bump((n) => n + 1)} />
      </div>
    );
  }
  const where = page && panel ? `Panel ${panel.n} on page ${page.n}` : 'That panel';
  const line =
    state === 'kept'
      ? `${where} redrawn · kept.`
      : state === 'veiled'
        ? `${where} redrawn. The board shows it with the safety check's words.`
        : state === 'moved'
          ? `${where} changed since this take. Every take stays in Versions.`
          : 'That panel is no longer in the comic.';
  return (
    <p data-testid="chat-change-card" data-state={state} role="status" className={cn('m-0 text-[12.5px] leading-snug [overflow-wrap:anywhere]', MUTED)}>
      {line}
    </p>
  );
};

export default ChatChangeCard;
