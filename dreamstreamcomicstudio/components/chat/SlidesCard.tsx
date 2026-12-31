import React, { useCallback, useContext, useMemo, useSyncExternalStore } from 'react';
import { cn } from '../../lib/utils';
import { DECK_LIMITS } from '../../packages/platform-core/src/contract/deck';
import { pictureIdsIn } from '../../shared/pagePictures';
import { deckFromSlides, slidesDeck, type PictureOf, type SlidesDeck } from '../../shared/slideDeck';
import { LiveDot } from '../ds/LiveDot';
import { DeckDraftCard, SlidePreview } from './artifacts/DeckDraftCard';
import { AnswerArriving } from './answerContext';
import { ChatPictures } from './chatPictures';
import { MAKING_DOT, MAKING_TEXT, SECTION_CARD } from './studioDesign';

// Slides the chat made. The answer holds only their words (a ```slides block, CodeBlock.tsx); shared/slideDeck.ts lays
// them out, with the chat's own pictures where the slides name one, and the slide card shows them and builds the
// PowerPoint file on the person's own device.

/** Finds the chat's pictures; a new function when one of those the slides name arrives. */
const usePictureOf = (code: string): PictureOf => {
  const { urlOf, subscribe } = useContext(ChatPictures);
  const ids = useMemo(() => pictureIdsIn(code), [code]);
  // An address stands for one picture for ever, so which ones are there says everything about what the slides show.
  const there = useSyncExternalStore(subscribe, () => ids.filter(urlOf).join());
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useCallback((id) => urlOf(id), [urlOf, there]);
};

/** The deck while it is being written: the slide that is arriving, drawn as it will be. */
const MakingSlides: React.FC<{ code: string }> = ({ code }) => {
  const pictureOf = usePictureOf(code);
  // Without the line that is still being written: half a word would jump about on the slide.
  const lines = code.slice(0, code.lastIndexOf('\n') + 1);
  const deck = useMemo(() => deckFromSlides(lines, pictureOf), [lines, pictureOf]);
  const last = deck?.slides.at(-1);
  return (
    <div data-surface="" className={cn('my-2 overflow-hidden', SECTION_CARD)}>
      <div className="flex items-center gap-2.5 px-3 py-2.5">
        <LiveDot className={MAKING_DOT} />
        <div className="min-w-0 flex-1 truncate text-sm font-semibold tracking-tight" role="status">
          <span className={MAKING_TEXT}>Making your slides</span>
        </div>
        {deck && <span className="shrink-0 text-[11px] tabular-nums text-[var(--ds-muted)]">{deck.slides.length === 1 ? '1 slide' : `${deck.slides.length} slides`}</span>}
      </div>
      {deck && last && (
        <div className="border-t border-[var(--ds-hairline-soft)] p-3">
          <SlidePreview slide={last} deck={deck} label="" decorative />
        </div>
      )}
    </div>
  );
};

export const SlidesCard: React.FC<{ code: string; streaming?: boolean }> = ({ code, streaming = false }) => {
  if (streaming) return <MakingSlides code={code} />;
  return <FinishedSlides code={code} />;
};

/** What the person asked for and does not see on the slides. */
const missingFrom = ({ leftOut, lost }: SlidesDeck): string[] => [
  ...(leftOut ? [`A file holds ${DECK_LIMITS.slides} slides, so the last ${leftOut === 1 ? 'one is' : `${leftOut} are`} not here. Ask for the rest as a second deck.`] : []),
  ...(lost ? [lost === 1 ? 'A picture could not be put in. Its description stands in its place.' : `${lost} pictures could not be put in. Their descriptions stand in their place.`] : [])
];

const FinishedSlides: React.FC<{ code: string }> = ({ code }) => {
  const answerArriving = useContext(AnswerArriving);
  const pictureOf = usePictureOf(code);
  const made = useMemo(() => slidesDeck(code, pictureOf), [code, pictureOf]);
  if (!made) return <p className="my-2 text-[13px] text-[var(--ds-muted)]">These slides did not arrive. Ask for them again.</p>;
  // A picture made for this answer comes with the answer's end: no word of a lost one, and no file without it, before that.
  if (answerArriving && made.lost) return <MakingSlides code={`${code}\n`} />;
  return (
    <div className="my-2">
      <DeckDraftCard data={{ draftId: 'slides', deck: made.deck, overlaps: [], governed: true }} />
      {missingFrom(made).map((said) => (
        <p key={said} className="!mb-0 !mt-2 text-[13px] text-[var(--ds-muted)]">{said}</p>
      ))}
    </div>
  );
};
