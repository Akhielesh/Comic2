// "From your library" in the message box: pick a book or a document, and it goes with the message as a reference.
import React, { useState } from 'react';
import type { LibraryDoc } from '../../../shared/library/types';
import { referenceFor, type LibraryAttachment } from '../../../services/library/reference';
import { saidWhy } from '../../../services/library/store';
import { useLibrary } from '../../../services/library/useLibrary';
import { cn } from '../../../lib/utils';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../../ds/Dialog';
import { Row } from '../../ds/Row';
import { SearchField } from '../../ds/SearchField';
import { HAIRLINE, INK, MUTED, RADIUS_CONTROL, RADIUS_PANEL } from '../studioDesign';
import { ItemCover } from './ItemCover';
import { kindWords, onShelf, progressWords } from './shelfModel';

export const LibraryPicker: React.FC<{ onPick: (file: LibraryAttachment) => void; onClose: () => void }> = ({ onPick, onClose }) => {
  const { docs, ready } = useLibrary();
  const [query, setQuery] = useState('');
  const [reading, setReading] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const found = onShelf(docs, { query }).slice(0, 40);
  const pick = async (doc: LibraryDoc) => {
    if (reading) return;
    setReading(doc.id);
    setNote('');
    try {
      onPick(await referenceFor(doc));
      onClose();
    } catch (err) {
      setNote(saidWhy(err, 'This could not be read. Try again in a moment.'));
      setReading(null);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="flex max-h-[min(40rem,calc(100dvh-2rem))] flex-col gap-4 overflow-y-auto">
        <DialogHeader>
          <DialogTitle>From your library</DialogTitle>
          <DialogDescription>The answer gets its contents and the passages that fit your question, not the whole file.</DialogDescription>
        </DialogHeader>
        {docs.length > 5 || query ? <SearchField value={query} onChange={setQuery} label="Search your books and documents" placeholder="Title, author or highlight" /> : null}
        {note ? <p role="status" className={cn('m-0 text-sm leading-5', INK)}>{note}</p> : null}
        {found.length ? (
          <ul aria-label="Books and documents" className={cn('m-0 min-h-0 list-none divide-y divide-[var(--ds-hairline)] overflow-y-auto p-0', HAIRLINE, RADIUS_PANEL)}>
            {found.map((d) => (
              <Row
                key={d.id}
                as="li"
                className="rounded-none"
                title={d.title}
                meta={reading === d.id ? ['Reading it'] : [d.author, kindWords(d), progressWords(d)].filter(Boolean)}
                leading={<span aria-hidden className={cn('relative block h-12 w-8 overflow-hidden', RADIUS_CONTROL)}><ItemCover doc={d} size="mark" /></span>}
                onOpen={() => void pick(d)}
                aria-busy={reading === d.id || undefined}
              />
            ))}
          </ul>
        ) : (
          <p className={cn('m-0 text-sm leading-6', MUTED)}>{!ready ? 'Opening your library' : query ? 'Nothing matches.' : 'No books or documents yet. Add them in the Library, or ask a chat for a free one.'}</p>
        )}
      </DialogContent>
    </Dialog>
  );
};
