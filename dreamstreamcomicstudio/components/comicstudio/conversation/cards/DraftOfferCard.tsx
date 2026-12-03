// "draft_offer" card (comic-studio-v4.md, Draft it for me): a bare "you decide" in chat asks before the writer runs.
//
// The reply above it says what the Director will do and what planning uses, in this person's terms (the server words
// the price: a share of their usage when governed, never $). The card is the choice, read against the LIVE doc:
//   - "Draft the whole comic" (or "Switch and draft" on a hands-on comic) sends start_director_draft with the card's
//     idea and id, through the normal stream path (screen, cooldown, the claim); the server then stamps the card;
//   - "Not now" sends the free decline_draft_offer, which stamps the card and starts nothing;
//   - while a draft plans, once a plan exists, while an approval is open or something draws, it reads one plain line
//     and offers nothing (a stale card never starts a second plan);
//   - once answered (the server's stamp) it reads the answer in one line and offers nothing, even where settled cards
//     are off (SETTLED_CARDS, the kill switch): an offer the creator declined, or took for a draft since paused, never
//     starts the writer from earlier in the chat;
//   - a handmade book's offer is its storyboard ("Make the storyboard": every word kept, in order), and it waits, offering
//     nothing, while the storyboard itself can't be made: words not confirmed, changed since, or none (planBlock.ts, the
//     rule the server's claim reads).
// Ink only: the button spends (the writer), so no colour sits on it or beside it.

import React, { useState } from 'react';
import type { DraftOfferCard as DraftOfferCardData } from '../../../../shared/comic/doc';
import { DIRECTOR_DRAFT_IDEA_LIMIT } from '../../../../shared/comic/doc';
import { HANDMADE_DRAFT_WAIT } from '../../../../shared/comic/handmade/step';
import { storyboardBlock } from '../../../../shared/comic/handmade/planBlock';
import type { StudioAction } from '../../../../shared/comic/ops';
import { cn } from '../../../../lib/utils';
import { MUTED, WRAP_TEXT } from '../../../chat/studioDesign';
import type { ComicStudioController } from '../../useStudio';
import { CardShell, GhostButton, PrimaryButton } from '../ui';

type Studio = Pick<ComicStudioController, 'act' | 'doc' | 'busy' | 'messageBusy' | 'renderingTotal'>;

/**
 * Why the offer cannot be taken right now (one plain line), or null when it can: the states the server's claim refuses
 * (routes/comic.ts draftStartBlock), so a live button never answers with a refusal.
 */
export const draftOfferBlock = (studio: Pick<Studio, 'doc' | 'renderingTotal'>): string | null => {
  const doc = studio.doc;
  if (!doc) return null;
  const status = doc.directorDraft?.status;
  if (status === 'planning') return 'The Director is drafting your comic. The plan appears here when it’s ready.';
  if (doc.gate?.status === 'open') return 'Answer the open approval first.';
  if (doc.pages.length) return 'This comic has a page plan now. Review it on the board.';
  // Every page deleted after a plan: a whole new draft is not offered over it.
  if (status === 'review') return 'The saved draft no longer has pages. Switch to hands-on in Drafting mode to start again.';
  if (doc.planStatus !== 'none') return 'This comic’s page plan has no pages left. Add a page on the board to carry on.';
  if (studio.renderingTotal > 0) return 'Something is still drawing. You can draft once it finishes.';
  // A handmade book's draft arranges its confirmed words, never a story written over them: it waits whenever the
  // storyboard would (words not confirmed, changed since Confirm, or none), the same rule the server's claim reads.
  if (doc.handmade && storyboardBlock(doc.handmade)) return HANDMADE_DRAFT_WAIT;
  return null;
};

/** An answered offer in one line: the same words as its settled summary (shared/comic/settle.ts summaryOf). */
export const draftOfferAnswerText = (answer: DraftOfferCardData['answer']): string | null =>
  answer === 'draft' ? 'You asked the Director for a full draft' : answer === 'not_now' ? 'Not now' : null;

/** The action "Draft the whole comic" sends: the card's idea (the saved script when the card has none). */
export const draftOfferAction = (card: DraftOfferCardData, doc: NonNullable<Studio['doc']>): Extract<StudioAction, { type: 'start_director_draft' }> | null => {
  const idea = (typeof card.idea === 'string' && card.idea.trim() ? card.idea : doc.source.script || '').trim();
  if (!idea || idea.length > DIRECTOR_DRAFT_IDEA_LIMIT) return null;
  return {
    type: 'start_director_draft',
    idea,
    expectedRev: doc.rev,
    offerId: card.id,
    ...(doc.directorDraft?.status === 'hands_on' ? { confirmSwitch: true as const } : {})
  };
};

export const DraftOfferCard: React.FC<{ card: DraftOfferCardData; studio: Studio }> = ({ card, studio }) => {
  const [request, setRequest] = useState<'draft' | 'not_now' | null>(null);
  const [problem, setProblem] = useState('');
  const doc = studio.doc;
  if (!doc || !card || typeof card.id !== 'string') return null;
  const handsOn = doc.directorDraft?.status === 'hands_on';
  const label = handsOn ? 'Switch and draft' : doc.handmade ? 'Make the storyboard' : 'Draft the whole comic';
  const answered = draftOfferAnswerText(card.answer);
  const blocked = answered ?? draftOfferBlock(studio);
  const action = draftOfferAction(card, doc);

  const send = async (kind: 'draft' | 'not_now') => {
    if (request) return;
    const next: StudioAction | null = kind === 'draft' ? action : { type: 'decline_draft_offer', cardId: card.id };
    if (!next) return;
    setRequest(kind);
    setProblem('');
    try {
      const result = (await studio.act(next)) as { ok?: boolean; aborted?: boolean; error?: string } | undefined;
      if (result && result.ok === false && !result.aborted) setProblem(result.error || 'That didn’t go through. Try again in a moment.');
    } catch {
      setProblem('That didn’t go through. Try again in a moment.');
    } finally {
      setRequest(null);
    }
  };

  return (
    // The reply above says what the Director will do and what planning uses; the card is only the choice.
    <CardShell aria-label={handsOn ? 'Hand the comic to the Director' : label} className="min-w-0 max-w-full">
      {blocked ? (
        <p role="status" className={cn('text-[13px] leading-snug', MUTED, WRAP_TEXT)}>
          {blocked}
        </p>
      ) : (
        <>
          {handsOn && (
            <p className={cn('mb-3 text-[12.5px] leading-snug', MUTED, WRAP_TEXT)}>You switched to hands-on. This hands the comic back to the Director.</p>
          )}
          <div className="flex min-w-0 flex-wrap gap-2">
            <PrimaryButton size="sm" disabled={!action || !!request || studio.busy} busy={request === 'draft'} onClick={() => void send('draft')}>
              {label}
            </PrimaryButton>
            <GhostButton size="sm" disabled={!!request} busy={request === 'not_now'} onClick={() => void send('not_now')}>
              Not now
            </GhostButton>
          </div>
        </>
      )}
      {problem && (
        <p role="alert" className={cn('mt-2 text-[12.5px] leading-snug text-[var(--ds-ink)]', WRAP_TEXT)}>
          {problem}
        </p>
      )}
    </CardShell>
  );
};
