// The cover of a book or a document: its own picture, or its title set in type on a tint that is always the same for it.
import React from 'react';
import type { LibraryDoc } from '../../../shared/library/types';
import { cn } from '../../../lib/utils';
import { RevealImage } from '../../ds/CoverImage';
import { HUE_SOFT_BG, INK, MUTED } from '../studioDesign';
import { coverSlot, kindWords } from './shelfModel';

const TITLE = 'relative text-pretty font-semibold tracking-[-0.01em] [overflow-wrap:anywhere]';

/** `tile` on a shelf, `card` beside an item's details, `mark` in a row (its first letter). */
export const ItemCover: React.FC<{ doc: LibraryDoc; size?: 'tile' | 'card' | 'mark' }> = ({ doc, size = 'tile' }) => {
  const ground = cn('absolute inset-0 flex flex-col overflow-hidden', HUE_SOFT_BG[coverSlot(doc) - 1]);
  const spine = <span aria-hidden className="absolute inset-y-0 left-0 w-1.5 bg-[var(--ds-hairline)]" />;
  const type =
    size === 'mark' ? (
      <span aria-hidden className={cn(ground, 'items-center justify-center text-sm font-semibold leading-none', INK)}>{[...doc.title.replace(/^(?:the|an?)\s+/i, '')][0]?.toUpperCase()}</span>
    ) : size === 'card' ? (
      <span className={cn(ground, 'p-2 pl-3.5')}>
        {spine}
        <span className={cn('line-clamp-6 text-xs leading-4', TITLE, INK)}>{doc.title}</span>
      </span>
    ) : (
      <span className={cn(ground, 'justify-between p-3 pl-4')}>
        {spine}
        <span className={cn('line-clamp-6 text-base leading-5', TITLE, INK)}>{doc.title}</span>
        <span className={cn('flex min-w-0 items-end justify-between gap-2 text-xs leading-4', MUTED)}>
          <span className="line-clamp-2 min-w-0 [overflow-wrap:anywhere]">{doc.author}</span>
          <span className="shrink-0">{kindWords(doc)}</span>
        </span>
      </span>
    );
  return doc.cover ? <RevealImage src={doc.cover} revealKey={`${doc.id}:${doc.updatedAt}`} alt="" fit="cover" fallback={type} /> : type;
};
