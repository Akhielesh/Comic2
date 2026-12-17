// "Add to <shelf>" (PUB-3; docs/features/series-and-collections.md): in the Share sheet's published moment, after a comic
// goes out by link, one tap puts it on one of the person's family shelves (at most two offered; a shelf it is already on is
// not). The shelves are read once, when the moment shows (an event, never a timer): one read of the private listing
// (sets/seriesApi.ts familyShelves). Free; nothing is published by the tap (the shelf page follows its own refresh).

import React, { useEffect, useState } from 'react';
import { BookCopy } from 'lucide-react';
import { collectionsOf, isSetDoc } from '../../../shared/comic/release/set';
import { cn } from '../../../lib/utils';
import { RADIUS_CONTROL, TONE_TEXT } from '../../chat/studioDesign';
import { Button } from '../../ds/Button';
import type { StudioController } from '../types';
import { changeSeriesMembers, familyShelves, seriesErrorWords, type FamilyShelf } from './seriesApi';

export interface FamilyShelfRowProps {
  studio: StudioController;
  /** Tests and the Gallery: nothing is read or sent when given. */
  api?: { shelves?: typeof familyShelves; change?: typeof changeSeriesMembers };
}

export const FamilyShelfRow: React.FC<FamilyShelfRowProps> = ({ studio, api }) => {
  const doc = studio.doc;
  const [shelves, setShelves] = useState<FamilyShelf[] | null>(null);
  const [state, setState] = useState<{ kind: 'idle' } | { kind: 'busy'; id: string } | { kind: 'added'; title: string } | { kind: 'error'; words: string }>({ kind: 'idle' });
  const read = api?.shelves ?? familyShelves;
  useEffect(() => {
    let alive = true;
    void read().then((found) => alive && setShelves(found), () => alive && setShelves([]));
    return () => {
      alive = false;
    };
  }, [read]);
  if (!doc || isSetDoc(doc)) return null;
  if (state.kind === 'added') {
    return (
      <p className="m-0 text-[13px] text-[var(--ds-muted)]" role="status" data-part="family-shelf-row">
        Added to {state.title}.
      </p>
    );
  }
  const on = new Set(collectionsOf(doc).map((p) => p.setId));
  const offer = (shelves ?? []).filter((s) => !on.has(s.id)).slice(0, 2);
  if (!offer.length) return null;
  const add = async (shelf: FamilyShelf) => {
    setState({ kind: 'busy', id: shelf.id });
    try {
      await (api?.change ?? changeSeriesMembers)(shelf.id, { add: doc.id });
      setState({ kind: 'added', title: shelf.title });
      void studio.refresh().catch(() => undefined);
    } catch (err) {
      setState({ kind: 'error', words: seriesErrorWords(err, 'It couldn’t go on the shelf. Try again.') });
    }
  };
  return (
    <div className={cn('flex min-w-0 flex-wrap items-center gap-2 border border-[var(--ds-hairline)] p-2', RADIUS_CONTROL)} data-part="family-shelf-row">
      {offer.map((s) => (
        <Button key={s.id} type="button" variant="outline" size="sm" loading={state.kind === 'busy' && state.id === s.id} disabled={state.kind === 'busy'} onClick={() => void add(s)} className="max-w-full">
          <BookCopy className="h-4 w-4 shrink-0" aria-hidden /> <span className="min-w-0 truncate">Add to {s.title}</span>
        </Button>
      ))}
      {state.kind === 'error' && (
        <p role="alert" className={cn('m-0 w-full text-[13px]', TONE_TEXT.danger)}>
          {state.words}
        </p>
      )}
    </div>
  );
};

export default FamilyShelfRow;
