// "My comics" in the "Use a look from…" sheet (STY-4): the person's other comics as covers, newest first, from the list
// the studio already holds (no request here). A tap opens one (the sheet loads it then: loadStudioProject and the
// pictures' signed URLs, never on a timer). Covers are the comic's own colour (ART_SCOPE); the words are ink and muted
// ink. Empty: "No other comics yet".

import React from 'react';
import { BookOpen } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { ART_PLACEHOLDER, ART_SCOPE, FOCUS_RING, HAIRLINE, INK, MUTED, RADIUS_CONTROL, WRAP_TEXT } from '../../chat/studioDesign';
import { SOURCE_COPY, type SheetComic } from './sourceModel';

export interface MyComicsGridProps {
  comics: readonly SheetComic[];
  onOpen(comic: SheetComic): void;
  /** The comic being opened (its cover says so; the others wait). */
  opening?: string | null;
  /** The open one in a two-pane layout (pressed). */
  current?: string | null;
  /** Columns (2 on a phone, 3 on its side or in a tablet pane). */
  cols?: 2 | 3 | 4;
  className?: string;
}

const COLS: Readonly<Record<2 | 3 | 4, string>> = { 2: 'grid-cols-2', 3: 'grid-cols-3', 4: 'grid-cols-4' };

export const MyComicsGrid: React.FC<MyComicsGridProps> = ({ comics, onOpen, opening, current, cols = 2, className }) => {
  if (!comics.length) {
    return (
      <div className={cn('flex flex-col items-center gap-1.5 px-4 py-8 text-center', className)} data-slot="my-comics-empty">
        <BookOpen className={cn('size-6', MUTED)} aria-hidden />
        <p className={cn('m-0 text-[14px] font-medium', INK)}>{SOURCE_COPY.noComics}</p>
        <p className={cn('m-0 text-[12.5px]', MUTED)}>{SOURCE_COPY.noComicsDetail}</p>
      </div>
    );
  }
  return (
    <ul className={cn('m-0 grid list-none gap-2 p-0', COLS[cols], className)} aria-label={SOURCE_COPY.comicList} data-slot="my-comics-grid">
      {comics.map((c) => {
        const busy = opening === c.id;
        return (
          <li key={c.id} className="min-w-0">
            <button
              type="button"
              data-source-comic={c.id}
              aria-pressed={current === c.id || undefined}
              aria-busy={busy || undefined}
              disabled={!!opening && !busy}
              onClick={() => onOpen(c)}
              className={cn(
                'flex w-full min-w-0 flex-col overflow-hidden bg-[var(--ds-surface-soft)] text-start hover:bg-[var(--ds-hover)] disabled:opacity-60 aria-pressed:border-[var(--ds-ink)] aria-pressed:bg-[var(--ds-active)]',
                RADIUS_CONTROL,
                HAIRLINE,
                FOCUS_RING
              )}
            >
              <span className={cn('relative block aspect-[3/4] w-full overflow-hidden', ART_SCOPE, ART_PLACEHOLDER)} aria-hidden>
                {c.cover ? <img src={c.cover} alt="" loading="lazy" decoding="async" draggable={false} className="h-full w-full object-cover object-top" /> : null}
                {busy && <span className="studio-shimmer absolute inset-0" />}
              </span>
              <span className={cn('line-clamp-2 min-h-11 px-2 py-1.5 text-[12.5px] font-medium leading-snug', INK, WRAP_TEXT)}>{c.title}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
};
