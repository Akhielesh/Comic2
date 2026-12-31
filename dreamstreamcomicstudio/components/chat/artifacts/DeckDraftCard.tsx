// A slide deck. The card holds what the deck says (`DeckStory`); the layout engine in platform-core turns it into
// finished slides, and the same slides are drawn here, shown full screen and written to the PowerPoint and PDF files.
//  - compact: the opening slide, what the deck argues, and a look through every slide without opening it.
//  - detailed: the deck to read, change, present and download (deck/DeckStudio).
//  - slides made for a deck already in the chat: put in it with one press (deck/DeckAddition).
// It loads with the first deck of a chat (ChatArtifacts), because the layout engine is not part of every conversation.
import React, { useMemo } from 'react';
import type { DeckDraftArtifact } from '../../../apiTypes';
import { storyFromDeck, type DeckStory } from '../../../packages/platform-core/src/models/deck';
import { WIDGET_LEAD } from '../studioDesign';
import { Surface, SurfaceBody, useCompact } from './kit';
import { DeckAddition } from './deck/DeckAddition';
import { DeckGlance } from './deck/DeckGlance';
import { DeckStudio } from './deck/DeckStudio';
import { useDeck } from './deck/deckStore';
import './deck/deck.css';

const Deck: React.FC<{ data: DeckDraftArtifact; first: DeckStory }> = ({ data, first }) => {
  const compact = useCompact();
  const handle = useDeck(data.into ? `part:${data.draftId}` : data.draftId, first);
  if (data.into) return <DeckAddition handle={handle} into={data.into} />;
  if (compact) return <DeckGlance story={handle.story} />;
  return <DeckStudio handle={handle} draftId={data.draftId} noPicture={data.noPicture} older={!data.story} />;
};

export const DeckDraftCard: React.FC<{ data: DeckDraftArtifact }> = ({ data }) => {
  const first = useMemo(() => {
    const story = data.story ?? (data.deck?.slides?.length ? storyFromDeck(data.deck) : null);
    return story?.slides?.length ? story : null;
  }, [data.story, data.deck]);
  if (!first) {
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <p className={WIDGET_LEAD}>This deck has no slides yet. Say what it should show and to whom, and it can be made.</p>
        </SurfaceBody>
      </Surface>
    );
  }
  return <Deck data={data} first={first} />;
};
