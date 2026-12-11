// The Director's collection card (card 'collection'; PUB-3): what make_collection offered — the stories in reading
// order, the wrapper, and up to three masthead ideas that each name a story. One free tap ("Make the magazine"; kids:
// "Make the book") makes it and opens its studio. The Director never makes it itself. Ink only. The server stamps the card
// with what it made (`made`), so after a reload, on another device or back in this comic later it offers "Open it", never
// a second Make (which would make the same collection twice).

import React, { useState } from 'react';
import { BookCopy } from 'lucide-react';
import type { Msg } from '../../../shared/comic/doc';
import { collectionLabel, normalizeCollectionCard, storiesWord, type CollectionCard as CollectionCardData } from '../../../shared/comic/release/collection';
import { cn } from '../../../lib/utils';
import { OVERLINE, RADIUS_PANEL, TONE_TEXT } from '../../chat/studioDesign';
import { Button } from '../../ds/Button';
import type { StudioController } from '../types';
import { requestOpenComic } from './openComic';
import { createCollection, seriesErrorWords } from './seriesApi';

export const CollectionCard: React.FC<{
  card: CollectionCardData;
  message?: Msg;
  studio?: StudioController;
  /** Tests and the Gallery: nothing is sent when given. */
  api?: { create?: typeof createCollection; open?: (id: string) => boolean };
}> = ({ card: raw, studio, api }) => {
  const card = normalizeCollectionCard(raw);
  const [pick, setPick] = useState(0);
  const [state, setState] = useState<{ kind: 'idle' | 'busy' } | { kind: 'done'; setId: string } | { kind: 'error'; words: string }>({ kind: 'idle' });
  if (!card) return null;
  const label = collectionLabel({ wrapper: card.wrapper, family: card.family });
  const open = (id: string) => (api?.open ?? requestOpenComic)(id);
  const made = state.kind === 'done' ? state.setId : card.made;
  const make = async () => {
    setState({ kind: 'busy' });
    try {
      const masthead = card.mastheads[pick];
      const projectId = studio?.doc?.id;
      const { setId } = await (api?.create ?? createCollection)({
        projectIds: card.stories.map((s) => s.projectId),
        wrapper: card.wrapper,
        family: !!card.family,
        ...(masthead ? { masthead } : {}),
        ...(projectId ? { fromCard: { projectId, cardId: card.id } } : {})
      });
      setState({ kind: 'done', setId });
      open(setId);
    } catch (err) {
      setState({ kind: 'error', words: seriesErrorWords(err, 'The collection couldn’t be made. Try again.') });
    }
  };
  return (
    <div className={cn('w-full max-w-md border border-[var(--ds-hairline)] bg-[var(--ds-surface)] p-3', RADIUS_PANEL)} data-card="collection">
      <p className={OVERLINE}>
        {label} · {storiesWord(card.stories.length)} · free
      </p>
      <ol className="m-0 mt-2 list-decimal space-y-0.5 ps-5 text-[13px]">
        {card.stories.map((s) => (
          <li key={s.projectId} className="[overflow-wrap:anywhere]">
            {s.title}
          </li>
        ))}
      </ol>
      {card.mastheads.length > 0 && !made && (
        <fieldset className="mt-3">
          <legend className="text-[13px] font-medium">Masthead</legend>
          <div className="mt-1 flex flex-wrap gap-2" role="radiogroup" aria-label="Masthead">
            {card.mastheads.map((m, i) => (
              <Button key={m} type="button" size="sm" variant={pick === i ? 'default' : 'outline'} role="radio" aria-checked={pick === i} onClick={() => setPick(i)}>
                {m}
              </Button>
            ))}
          </div>
        </fieldset>
      )}
      <div className="mt-3">
        {made ? (
          <div className="flex flex-wrap items-center gap-2">
            <p className="m-0 text-[13px] text-[var(--ds-muted)]">Made. It’s in My comics.</p>
            <Button type="button" variant="outline" size="sm" onClick={() => open(made)}>
              Open it
            </Button>
          </div>
        ) : (
          <Button type="button" variant="outline" size="sm" loading={state.kind === 'busy'} disabled={state.kind === 'busy'} onClick={() => void make()}>
            <BookCopy className="h-4 w-4" aria-hidden /> {card.kids ? 'Make the book' : `Make the ${label.toLowerCase()}`}
          </Button>
        )}
      </div>
      {state.kind === 'error' && (
        <p role="alert" className={cn('m-0 mt-2 text-[13px]', TONE_TEXT.danger)}>
          {state.words}
        </p>
      )}
    </div>
  );
};

export default CollectionCard;
