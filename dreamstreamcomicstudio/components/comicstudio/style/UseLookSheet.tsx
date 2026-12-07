// "Use this look" (STY-5; style-from-drawings.md § Studio Originals as looks): where a published Studio Original's look
// goes. One AdaptiveSheet: a popover on the button on tablets and desktops, a bottom sheet on phones (two columns when a
// phone is held sideways). Rows of 56 px: [New comic], then the person's newest 6 comics and "More…" for the rest, all
// from the comic list App already holds (never fetched here). New comic opens the form led by the look; a comic opens
// and the look is adopted there for free, with Undo. Focus is held in the sheet and goes back to the button; the arrow
// keys move between rows (mirrored right to left). No price, no colour: adopting a look spends nothing.
//
// Kept light: the Library loads it on the first tap, with no adoption rules or kits in it.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, ChevronDown, Plus } from 'lucide-react';
import type { Project } from '../../../types';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, HAIRLINE, INK, MUTED, RADIUS_CONTROL, WRAP_TEXT } from '../../chat/studioDesign';
import { AdaptiveSheet } from '../mobile/sheets/AdaptiveSheet';
import type { ResolvedPresentation } from '../mobile/sheets/snap';
import { useFormFactor } from '../mobile/useFormFactor';
import { comicsForSheet, gridStep } from './sheetComics';

/** Every word the sheet says. */
export const USE_LOOK_COPY = {
  title: (book: string) => `Use the look of ${book}`,
  lead: 'Free · you can undo it',
  where: 'Where the look goes',
  newComic: 'New comic',
  newComicDetail: 'Starts with this look',
  comicDetail: 'Adds the look',
  more: 'More…',
  moreLabel: (n: number) => (n === 1 ? 'Show 1 more comic' : `Show ${n} more comics`),
  loading: 'Loading your comics…',
  none: 'Your comics show here once you make one.'
} as const;

/** The newest comics shown before "More…". */
export const USE_LOOK_FIRST = 6;

export interface UseLookSheetProps {
  open: boolean;
  onClose: () => void;
  /** The "Use this look" button (the popover sits on it; focus returns to it). */
  anchorRef?: React.RefObject<HTMLElement | null>;
  /** The book's title. */
  book: string;
  /** App's comic list; null while it loads. */
  projects: readonly Project[] | null;
  onNewComic: () => void;
  onComic: (projectId: string) => void;
}

const ROW = cn(
  'flex min-h-14 w-full min-w-0 items-center gap-3 px-3 py-2 text-start hover:bg-[var(--ds-hover)] focus-visible:bg-[var(--ds-hover)]',
  RADIUS_CONTROL,
  FOCUS_RING
);
/** Right to left: the sheet's own direction, or the page's (a bottom sheet sits at the end of the page). */
const isRtl = (el: HTMLElement): boolean =>
  getComputedStyle(el).direction === 'rtl' || (el.closest('[dir]')?.getAttribute('dir') ?? document.documentElement.dir) === 'rtl';
/** The rows in order (New comic, the comics, More…). */
const rowsIn = (list: HTMLElement | null): HTMLButtonElement[] => (list ? Array.from(list.querySelectorAll<HTMLButtonElement>('button[data-use-look-row]')) : []);
const THUMB = cn('flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden bg-[var(--ds-well)]', RADIUS_CONTROL, HAIRLINE);

export const UseLookSheet: React.FC<UseLookSheetProps> = ({ open, onClose, anchorRef, book, projects, onNewComic, onComic }) => {
  const ff = useFormFactor();
  const [presentation, setPresentation] = useState<ResolvedPresentation>('popover');
  const [all, setAll] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);
  const focusAt = useRef<number | null>(null);
  const comics = useMemo(() => (projects ? comicsForSheet(projects, undefined) : null), [projects]);
  const shown = comics ? (all ? comics : comics.slice(0, USE_LOOK_FIRST)) : [];
  const hidden = comics ? comics.length - shown.length : 0;
  // A phone held sideways shows the rows in two columns.
  const cols = presentation === 'bottom' && ff.heightClass === 'compact' ? 2 : 1;

  useEffect(() => {
    if (!open) setAll(false);
  }, [open]);
  // "More…" hands focus to the first comic it showed.
  useEffect(() => {
    if (focusAt.current === null) return;
    rowsIn(listRef.current)[focusAt.current]?.focus();
    focusAt.current = null;
  }, [all]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLUListElement>) => {
    const list = rowsIn(e.currentTarget);
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    const rtl = isRtl(e.currentTarget);
    const next = gridStep(e.key, at, list.length, cols, rtl);
    if (next === null || next === at) return;
    e.preventDefault();
    list[next]?.focus();
  };

  const body = (
    <div className="flex min-w-0 flex-col gap-2 p-3" data-use-look="">
      {presentation === 'popover' && (
        <div className="px-1">
          <h2 className={cn('m-0 text-[15px] font-semibold leading-snug', INK, WRAP_TEXT)}>
            {USE_LOOK_COPY.title(book)}
          </h2>
          <p className={cn('m-0 text-[12.5px]', MUTED)}>{USE_LOOK_COPY.lead}</p>
        </div>
      )}
      {presentation !== 'popover' && <p className={cn('m-0 px-1 text-[12.5px]', MUTED)}>{USE_LOOK_COPY.lead}</p>}
      <ul ref={listRef} className={cn('m-0 grid list-none gap-1 p-0', cols === 2 ? 'grid-cols-2' : 'grid-cols-1')} aria-label={USE_LOOK_COPY.where} onKeyDown={onKeyDown} data-cols={cols}>
        <li className="min-w-0">
          <button type="button" className={ROW} data-autofocus="" data-use-look-row="new" onClick={onNewComic}>
            <span className={THUMB} aria-hidden>
              <Plus className={cn('h-5 w-5', INK)} />
            </span>
            <span className="flex min-w-0 flex-col">
              <span className={cn('text-[14px] font-medium leading-snug', INK, WRAP_TEXT)}>{USE_LOOK_COPY.newComic}</span>
              <span className={cn('text-[12.5px] leading-snug', MUTED)}>{USE_LOOK_COPY.newComicDetail}</span>
            </span>
          </button>
        </li>
        {shown.map((c, i) => (
          <li key={c.id} className="min-w-0">
            <button type="button" className={ROW} data-use-look-row={c.id} onClick={() => onComic(c.id)}>
              <span className={THUMB} aria-hidden>
                {c.cover ? <img src={c.cover} alt="" loading="lazy" decoding="async" draggable={false} className="h-full w-full object-cover" /> : <BookOpen className={cn('h-5 w-5', MUTED)} />}
              </span>
              <span className="flex min-w-0 flex-col">
                <span className={cn('line-clamp-2 text-[14px] font-medium leading-snug', INK, WRAP_TEXT)}>{c.title}</span>
                <span className={cn('text-[12.5px] leading-snug', MUTED)}>{USE_LOOK_COPY.comicDetail}</span>
              </span>
            </button>
          </li>
        ))}
        {hidden > 0 && (
          <li className="min-w-0">
            <button
              type="button"
              className={ROW}
              aria-label={USE_LOOK_COPY.moreLabel(hidden)}
              data-use-look-row="more"
              onClick={() => {
                focusAt.current = shown.length + 1;
                setAll(true);
              }}
            >
              <span className={THUMB} aria-hidden>
                <ChevronDown className={cn('h-5 w-5', MUTED)} />
              </span>
              <span className={cn('text-[14px] font-medium', INK)}>{USE_LOOK_COPY.more}</span>
            </button>
          </li>
        )}
      </ul>
      <p className="sr-only" role="status" aria-live="polite">
        {comics === null ? USE_LOOK_COPY.loading : ''}
      </p>
      {comics === null && (
        <p className={cn('m-0 px-1 text-[12.5px]', MUTED)} aria-hidden>
          {USE_LOOK_COPY.loading}
        </p>
      )}
      {comics !== null && comics.length === 0 && <p className={cn('m-0 px-1 text-[12.5px]', MUTED)}>{USE_LOOK_COPY.none}</p>}
    </div>
  );

  return (
    <AdaptiveSheet
      open={open}
      onClose={onClose}
      label={USE_LOOK_COPY.title(book)}
      title={USE_LOOK_COPY.title(book)}
      anchorRef={anchorRef}
      placement="below"
      align="start"
      detents={['content', 'full']}
      modal
      onPresentation={setPresentation}
      className="w-[min(24rem,calc(100vw-2rem))]"
    >
      {body}
    </AdaptiveSheet>
  );
};

export default UseLookSheet;
