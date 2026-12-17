// My comics → New collection (PUB-3; docs/features/series-and-collections.md): Collection, Magazine or Family shelf. One
// tap makes it (free) and opens its studio, where the stories are added. Kids get "Make a book" and the treasury.

import React, { useState } from 'react';
import { BookCopy, ChevronDown } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { TONE_TEXT } from '../../chat/studioDesign';
import { Button } from '../../ds/Button';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../ds/Menu';
import { createCollection, seriesErrorWords, type NewCollection } from './seriesApi';

export const NEW_COLLECTION_KINDS: { id: string; label: string; hint: string; input: Omit<NewCollection, 'projectIds'> }[] = [
  { id: 'collection', label: 'Collection', hint: 'Your comics together, with a cover and contents', input: { wrapper: 'anthology' } },
  { id: 'magazine', label: 'Magazine', hint: 'A masthead, cover lines and an editor’s letter', input: { wrapper: 'magazine' } },
  { id: 'family', label: 'Family shelf', hint: 'Only people with the link can read it', input: { wrapper: 'treasury', family: true } }
];

export const NewCollectionMenu: React.FC<{ kids?: boolean; onCreated(setId: string): void; api?: typeof createCollection }> = ({ kids = false, onCreated, api }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const make = async (input: Omit<NewCollection, 'projectIds'>) => {
    setBusy(true);
    setError(null);
    try {
      const { setId } = await (api ?? createCollection)({ projectIds: [], ...input, ...(kids && !input.family ? { wrapper: 'treasury' as const } : {}) });
      onCreated(setId);
    } catch (err) {
      setError(seriesErrorWords(err, 'The collection couldn’t be made. Try again.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="inline-flex flex-col items-start">
      <Menu>
        <MenuTrigger asChild>
          <Button variant="outline" loading={busy} disabled={busy} aria-haspopup="menu">
            <BookCopy aria-hidden /> {kids ? 'Make a book' : 'New collection'} <ChevronDown aria-hidden />
          </Button>
        </MenuTrigger>
        <MenuContent align="end">
          {NEW_COLLECTION_KINDS.map((k) => (
            <MenuItem key={k.id} onSelect={() => void make(k.input)}>
              <span className="flex flex-col">
                <span>{k.label}</span>
                <span className="text-[12px] text-[var(--ds-muted)]">{k.hint}</span>
              </span>
            </MenuItem>
          ))}
        </MenuContent>
      </Menu>
      {error && (
        <span role="alert" className={cn('mt-1 text-[12px]', TONE_TEXT.danger)}>
          {error}
        </span>
      )}
    </span>
  );
};

export default NewCollectionMenu;
