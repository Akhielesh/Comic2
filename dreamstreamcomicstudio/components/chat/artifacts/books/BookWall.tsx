// The table: covers side by side, narrowed and put in order as the person moves the controls. Pointing at a cover says
// what it is in the line above and lights its mark on the length scale.
import React, { useMemo, useState } from 'react';
import type { BookAsk, FoundBook } from '../../../../apiTypes';
import { cn } from '../../../../lib/utils';
import { languageName } from '../../../../shared/books/language';
import { hoursWords, isFree, narrowBooks, readingMinutes, sortBooks, type BookOrder } from '../../../../shared/books/match';
import { accessWords } from '../../../../shared/books/ways';
import { Button } from '../../../ds/Button';
import { FILTER_CHIP, FILTER_CHIP_ON } from '../../../ds/FilterChips';
import { Select } from '../../../ds/Select';
import { Slider } from '../../../ds/Slider';
import { FOCUS_RING, INK, MUTED, WIDGET_BODY, WIDGET_CAPTION, WIDGET_CAPTION_SIZE, WIDGET_LABEL_SIZE } from '../../studioDesign';
import { LinkGroup, PeekLine, useLinked, useMeasure, usePeek, useWidgetView } from '../kit';
import { BookCover } from './BookCover';
import { listSentence, names, peekWords } from './bookWords';

export interface WallView {
  /** 0: any length. */
  max: number;
  free: boolean;
  language: string;
  order: BookOrder;
}
const ORDERS: { value: BookOrder; label: string }[] = [
  { value: 'fit', label: 'Best match' },
  { value: 'short', label: 'Shortest first' },
  { value: 'long', label: 'Longest first' },
  { value: 'new', label: 'Newest first' },
  { value: 'old', label: 'Oldest first' },
  { value: 'rated', label: 'Best rated' }
];

const Cover: React.FC<{ book: FoundBook; want?: string; priority: boolean; onOpen: () => void }> = ({ book, want, priority, onOpen }) => {
  const peek = usePeek(book.id, peekWords(book));
  return (
    <button type="button" {...peek.bind} onClick={onOpen} className={cn('book-press flex min-w-0 cursor-pointer flex-col gap-2 rounded-[var(--ds-radius-sm)] text-left', FOCUS_RING, 'outline-offset-4')}>
      <BookCover title={book.title} by={book.by[0]} cover={book.cover} priority={priority} />
      <span className="flex min-w-0 flex-col">
        <span className={cn('line-clamp-2 [overflow-wrap:anywhere]', WIDGET_BODY)}>{book.title}</span>
        <span className={cn('truncate', WIDGET_CAPTION)}>{names(book.by.slice(0, 1)) || 'Author not listed'}</span>
        <span className={cn('tabular-nums', WIDGET_CAPTION)}>{[book.year, book.pages ? `${book.pages} pages` : 'length not listed'].filter(Boolean).join(', ')}</span>
        {isFree(book) ? <span className={cn(WIDGET_CAPTION_SIZE, INK)}>{accessWords(book, want)}</span> : null}
      </span>
    </button>
  );
};

const Mark: React.FC<{ book: FoundBook; at: number; out: boolean }> = ({ book, at, out }) => {
  const { on } = useLinked(book.id);
  return <span className={cn('absolute bottom-0 w-0.5 -translate-x-1/2 rounded-full', on ? 'h-full bg-[var(--ds-ink)]' : out ? 'h-1/4 bg-[var(--ds-faint)]' : 'h-1/2 bg-[var(--ds-muted)]')} style={{ left: `${at * 100}%` }} />;
};

const useWall = (books: readonly FoundBook[]) => {
  const [view, setView] = useWidgetView<WallView>('book-wall', { max: 0, free: false, language: '', order: 'fit' });
  const shown = useMemo(() => {
    const { fit, unknown } = narrowBooks(books, { ...(view.max ? { maxPages: view.max } : {}), ...(view.free ? { free: true } : {}), ...(view.language ? { language: view.language } : {}) });
    return { books: sortBooks(fit, view.order), unknown };
  }, [books, view]);
  return { view, setView, ...shown };
};

export const BookWall: React.FC<{ books: readonly FoundBook[]; ask: BookAsk; shared?: string; unknown?: number; onOpen: (b: FoundBook) => void }> = ({ books, ask, shared, unknown: before = 0, onOpen }) => {
  const { view, setView, books: shown, unknown } = useWall(books);
  const [all, setAll] = useState(false);
  const lengths = useMemo(() => books.flatMap((b) => b.pages ?? []), [books]);
  const low = Math.floor(Math.min(...lengths) / 50) * 50;
  const high = Math.ceil(Math.max(...lengths) / 50) * 50;
  const scale = lengths.length > 3 && high - low >= 100;
  const max = view.max || high;
  const free = books.filter(isFree).length;
  const languages = useMemo(() => {
    const n = new Map<string, number>();
    for (const b of books) for (const l of b.languages ?? []) n.set(l, (n.get(l) ?? 0) + 1);
    return [...n].filter(([, c]) => c < books.length).sort((a, b) => b[1] - a[1]).slice(0, 24).map(([tag]) => tag);
  }, [books]);
  const set = (patch: Partial<WallView>) => setView((v) => ({ ...v, ...patch }));
  // Whole rows only: two on a wide card, three on a narrow one. The width is the grid's own (books.css, .book-wall).
  const [grid, { width }] = useMeasure<HTMLDivElement>();
  const columns = width ? Math.max(1, Math.floor((width + 16) / (Math.max(88, width * 0.11) + 16))) : 6;
  const first = columns * (columns > 4 ? 2 : 3);
  const cut = all ? shown : shown.slice(0, first);
  const blind = view.max ? unknown : before;
  return (
    <LinkGroup>
      <div className="glance flex flex-col gap-4">
        <div className="flex flex-col gap-3">
          <PeekLine>{view.max || view.free || view.language || view.order !== 'fit' ? (shown.length ? `${shown.length} of ${books.length} books fit. First: ${shown[0].title}.` : 'None of these books fits that.') : listSentence(shown, ask, shared)}</PeekLine>
          <div className="book-controls">
            {scale ? (
              <div className="min-w-0">
                <p className={cn('m-0 flex justify-between gap-3', WIDGET_LABEL_SIZE)}>
                  <span className={cn('min-w-0 truncate', INK)}>{view.max ? `Up to ${view.max} pages, about ${hoursWords(readingMinutes(view.max))}` : 'Any length'}</span>
                  {view.max ? null : <span className={cn('shrink-0 tabular-nums', MUTED)}>{`${low} to ${high} pages`}</span>}
                </p>
                {/* Each book's own mark, on the slider's scale: its thumb is 16 px wide, so the ends are 8 px in. */}
                <div aria-hidden className="relative mx-2 h-4">{books.map((b) => (b.pages ? <Mark key={b.id} book={b} at={(b.pages - low) / (high - low)} out={!shown.includes(b)} /> : null))}</div>
                <Slider aria-label="Longest it may be" min={low} max={high} step={10} value={max} onValueChange={(v) => set({ max: v >= high ? 0 : v })} valueText={(v) => (v >= high ? 'Any length' : `Up to ${v} pages`)} />
              </div>
            ) : null}
            <div className="flex flex-wrap items-center gap-2" data-part="choices">
              {free && free < books.length ? (
                <button type="button" aria-pressed={view.free} onClick={() => set({ free: !view.free })} className={cn(FILTER_CHIP, FOCUS_RING, view.free && FILTER_CHIP_ON)}>{`Free in the USA, ${free}`}</button>
              ) : null}
              {languages.length ? <Select aria-label="Exists in this language" size="sm" wrapperClassName="book-choice" value={view.language} onChange={(e) => set({ language: e.target.value })} options={[{ value: '', label: 'Any language' }, ...languages.map((l) => ({ value: l, label: languageName(l) }))]} /> : null}
              <Select aria-label="Order" size="sm" wrapperClassName="book-choice" value={view.order} onChange={(e) => set({ order: e.target.value as BookOrder })} options={ORDERS} />
            </div>
          </div>
        </div>
        {cut.length ? (
          <div ref={grid} className="book-wall">
            {cut.map((b, i) => <Cover key={b.id} book={b} want={view.language || ask.language} priority={i < 6} onOpen={() => onOpen(b)} />)}
          </div>
        ) : (
          <Button size="sm" variant="outline" className="self-start" onClick={() => setView({ max: 0, free: false, language: '', order: view.order })}>Show them all again</Button>
        )}
        {shown.length > first ? <Button size="sm" variant="ghost" className="-ml-3 self-start" onClick={() => setAll((v) => !v)}>{all ? 'Show fewer' : `Show all ${shown.length}`}</Button> : null}
        {blind ? <p className={cn('m-0', WIDGET_CAPTION)}>{`${blind} more ${blind === 1 ? 'has' : 'have'} no page count listed, so ${blind === 1 ? 'it is' : 'they are'} left out of this length.`}</p> : null}
      </div>
    </LinkGroup>
  );
};
