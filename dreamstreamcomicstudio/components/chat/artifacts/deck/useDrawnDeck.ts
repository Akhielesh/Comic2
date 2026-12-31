// A story laid out for the screen. A picture that does not arrive is laid out again without its place, the same way the
// files do it, so a slide never shows an empty frame.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { layoutStory, type DeckScenes, type DeckStory } from '../../../../packages/platform-core/src/models/deck';
import { withoutPictures } from './deckFiles';
import { loadLookFaces } from './faces';

export interface DrawnDeck {
  deck: DeckScenes;
  /** Addresses of pictures that did not load. */
  lost: ReadonlySet<string>;
  onPictureMissing: (url: string) => void;
}

const NONE: ReadonlySet<string> = new Set();

export const useDrawnDeck = (story: DeckStory): DrawnDeck => {
  const [lost, setLost] = useState<ReadonlySet<string>>(NONE);
  useEffect(() => loadLookFaces(story.look), [story.look]);
  const deck = useMemo(() => layoutStory(withoutPictures(story, lost)), [story, lost]);
  const onPictureMissing = useCallback((url: string) => setLost((was) => (was.has(url) ? was : new Set([...was, url]))), []);
  return { deck, lost, onPictureMissing };
};
