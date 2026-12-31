import type { DeckDraftArtifact } from '../../../../apiTypes';
import { storyFromDeck } from '../../../../packages/platform-core/src/models/deck';
import { makeDeckFile } from './deckFiles';
import { keptStory } from './deckStore';

/** The PowerPoint file of a deck in an answer, made once more with what the person changed: a question about it finds it this way. */
export const deckFileAgain = async (data: DeckDraftArtifact, signal?: AbortSignal): Promise<Blob | null> => {
  const first = data.story ?? (data.deck?.slides?.length ? storyFromDeck(data.deck) : null);
  if (!first?.slides?.length) return null;
  return (await makeDeckFile(keptStory(data.draftId, first), 'pptx', { signal })).file.blob;
};
