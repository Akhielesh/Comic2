import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { BookFinderArtifact, FoundBook } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { bookDetails, readFreeText } from '../../../services/books';
import { isFree } from '../../../shared/books/match';
import { accessWords, inLanguage, mainWay } from '../../../shared/books/ways';
import { SHELF_WORDS } from '../../../shared/board/data/reading';
import { Button, buttonClasses } from '../../ds/Button';
import { Icon } from '../../icons';
import { FOCUS_RING, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_TITLE, WIDGET_VALUE } from '../studioDesign';
import { GlanceMeta, LinkGroup, PeekLine, Surface, SurfaceBody, SurfaceTitle, safeHref, useCardFrame, useCoarsePointer, useCompact, useLiveData, useMeasure, usePeek, useWidgetView } from './kit';
import { ReadLine, readItems, useNow } from './liveWords';
import { BookCover } from './books/BookCover';
import { BookPage, type DetailState } from './books/BookPage';
import { askLimits, askTitle, bookSentence, names, peekWords } from './books/bookWords';
import { BookWall } from './books/BookWall';
import { Passage } from './books/Passage';
import { useReadingShelf, type ReadingShelf } from './books/useReadingShelf';
import './books/books.css';

// Books to pick from.
//  - compact: the one to start with (its cover, how long it takes, why it fits, one way to get it) and the next few
//    standing beside it; a press on one of them puts it in front, a second press takes it back.
//  - detailed: a table of covers that narrows as the controls move; a book opens in its place, with its editions, a free
//    recording and every way to get it. A book asked for by name opens at once.

/** Everything a question can hold, so a new one starts clean. */
const ASKED = ['query', 'title', 'author', 'subject', 'line', 'like', 'work', 'language', 'max_pages', 'min_pages', 'from_year', 'to_year', 'free_only'];

const Small: React.FC<{ book: FoundBook; on: boolean; onPick: () => void }> = ({ book, on, onPick }) => {
  const peek = usePeek(book.id, peekWords(book));
  return (
    <button type="button" aria-pressed={on} aria-label={peekWords(book)} {...peek.bind} onClick={onPick} className={cn('book-press book-next shrink-0 cursor-pointer rounded-[var(--ds-radius-sm)]', FOCUS_RING)}>
      <BookCover title={book.title} by={book.by[0]} cover={book.cover} size="mark" />
    </button>
  );
};

const WayButton: React.FC<{ book: FoundBook; want?: string }> = ({ book, want }) => {
  const { way } = mainWay(book, want);
  return way.file ? (
    <Button size="sm" onClick={() => readFreeText(book)}>{way.label}</Button>
  ) : (
    <a href={safeHref(way.url)} target="_blank" rel="noopener noreferrer" className={buttonClasses({ size: 'sm' })}>{way.label}</a>
  );
};

const BookGlance: React.FC<{ data: BookFinderArtifact; shelf: ReadingShelf }> = ({ data, shelf }) => {
  const { showAll } = useCardFrame();
  const now = useNow(60_000);
  const coarse = useCoarsePointer();
  const [pick, setPick] = useWidgetView<string>('book-pick', data.books[0].id);
  const [, setOpen] = useWidgetView<string>('book-open', data.details?.id ?? '');
  const found = data.books.find((b) => b.id === pick) ?? data.books[0];
  const book = data.details?.id === found.id ? inLanguage(found, data.details.texts, data.ask.language) : found;
  // As many of the next books as stand in one row: larger ones beside the text on a wide card, a full row under it.
  const [frame, { width }] = useMeasure<HTMLDivElement>();
  const near = data.books.slice(1, 1 + (!width ? 5 : width >= 576 ? 4 : Math.min(8, Math.floor((width + 8) / (coarse ? 56 : 52)))));
  const on = shelf.has({ work: book.id, title: book.title, by: book.by.slice(0, 2).join(', ') });
  const more = data.books.length > 1 ? `All ${data.books.length} books` : 'Editions and more';
  return (
    <Surface tone="plain">
      <SurfaceBody className="pt-[var(--widget-pad)]">
        <LinkGroup>
          <div ref={frame} className="glance">
            <div className="book-glance">
              <BookCover title={book.title} by={names(book.by)} cover={book.cover} size="wall" priority className="self-start" />
              <div className="flex min-w-0 flex-col gap-1.5">
                <div>
                  <h3 className={cn('line-clamp-2', WIDGET_TITLE)}>{book.title}</h3>
                  <p className={cn('m-0 truncate', WIDGET_LABEL)}>{[names(book.by) || 'Author not listed', book.year].filter(Boolean).join(', ')}</p>
                </div>
                {book.passage ? <Passage words={book.passage} className="line-clamp-3" /> : null}
                <PeekLine className="line-clamp-4">{bookSentence(book, data.ask)}</PeekLine>
                <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                  <WayButton book={book} want={data.ask.language} />
                  {on ? <span className={WIDGET_LABEL}>{SHELF_WORDS[on.list]}</span> : <Button size="sm" variant="ghost" aria-label="Want to read" className="px-2" onClick={() => shelf.add(book, 'want', data.details?.id === book.id ? data.details.subjects : undefined)}><Icon name="bookmark" size={16} /><span className="book-save">Want to read</span></Button>}
                </div>
              </div>
              {near.length ? (
                <div data-part="row" role="group" aria-label="More books" className="flex gap-2">
                  {near.map((b) => <Small key={b.id} book={b} on={b.id === book.id} onPick={() => setPick(b.id === book.id ? data.books[0].id : b.id)} />)}
                </div>
              ) : null}
            </div>
          </div>
        </LinkGroup>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <GlanceMeta items={[isFree(book) ? accessWords(book, data.ask.language) : '', ...askLimits(data.ask), ...readItems(data.source, now).slice(0, 2)]} />
          {showAll ? (
            <Button
              size="sm"
              variant="ghost"
              className="-mx-3"
              onClick={() => {
                if (data.books.length > 1 && !data.details) setOpen('');
                showAll();
              }}
            >
              {more}
            </Button>
          ) : null}
        </div>
      </SurfaceBody>
    </Surface>
  );
};

/** Books that hold a remembered line: the words lead, so it is a list to read and not a wall. */
const LineList: React.FC<{ books: readonly FoundBook[]; onOpen: (b: FoundBook) => void }> = ({ books, onOpen }) => (
  <ul className="m-0 flex list-none flex-col gap-5 p-0">
    {books.slice(0, 8).map((b) => (
      <li key={b.id} className="flex items-start gap-4">
        <button type="button" onClick={() => onOpen(b)} aria-label={`Open ${b.title}`} className={cn('book-press w-16 shrink-0 cursor-pointer rounded-[var(--ds-radius-sm)]', FOCUS_RING)}>
          <BookCover title={b.title} by={b.by[0]} cover={b.cover} size="small" />
        </button>
        <div className="flex min-w-0 flex-col gap-1">
          <p className={cn('m-0', WIDGET_VALUE)}>{b.title}</p>
          <p className={cn('m-0', WIDGET_CAPTION)}>{[names(b.by) || 'Author not listed', b.year ?? 'year not listed', (b.passageMatch ?? 0) >= 0.95 ? 'word for word' : 'most of the words'].join(', ')}</p>
          {b.passage ? <Passage words={b.passage} /> : null}
          <div><Button size="sm" variant="outline" onClick={() => onOpen(b)}>Look at this book</Button></div>
        </div>
      </li>
    ))}
  </ul>
);

export const BookFinderCard: React.FC<{ data: BookFinderArtifact }> = ({ data }) => {
  const compact = useCompact();
  const live = useLiveData();
  const shelf = useReadingShelf();
  const [open, setOpen] = useWidgetView<string>('book-open', data.details?.id ?? '');
  // Books reached from another one ("on the same shelf"), so going back is one step at a time.
  const [trail, setTrail] = useWidgetView<FoundBook[]>('book-trail', []);
  const [loaded, setLoaded] = useWidgetView<Record<string, DetailState>>('book-details', {});
  const known = useMemo(() => [...data.books, ...trail, ...(data.details?.like?.books ?? [])], [data, trail]);
  const book = trail[trail.length - 1] ?? known.find((b) => b.id === open) ?? (data.books.length === 1 ? data.books[0] : undefined);
  const state: DetailState = !book ? { status: 'none' } : data.details?.id === book.id && loaded[book.id]?.status !== 'ready' ? { status: 'ready', details: data.details } : loaded[book.id] ?? { status: 'none' };

  const canLoad = live.canRefresh;
  const load = useCallback(
    (id: string, again = false) => {
      setLoaded((l) => ({ ...l, [id]: l[id]?.status === 'ready' ? l[id] : { status: 'loading' } }));
      bookDetails(id, again, data.ask.language).then(
        (details) => setLoaded((l) => ({ ...l, [id]: { status: 'ready', details } })),
        () => setLoaded((l) => ({ ...l, [id]: { status: 'failed', why: 'Editions, contents and recordings could not be looked up just now. The ways to get it below still work.' } }))
      );
    },
    [setLoaded, data.ask.language]
  );
  const id = book?.id;
  const waiting = state.status === 'none';
  useEffect(() => {
    if (!compact && id && waiting && canLoad) load(id);
  }, [compact, id, waiting, canLoad, load]);

  if (!data.books?.length) return null;
  if (compact) return <BookGlance data={data} shelf={shelf} />;

  const list = data.books.length > 1;
  const back = trail.length ? () => setTrail((t) => t.slice(0, -1)) : book && list ? () => setOpen('') : live.back;
  const backTo = trail.length > 1 ? trail[trail.length - 2].title : trail.length ? known.find((b) => b.id === open)?.title ?? 'the book' : list ? `all ${data.books.length} books` : 'the last list';
  const subject = (s: string) => {
    const blank = Object.fromEntries(ASKED.map((k) => [k, undefined]));
    setTrail([]);
    setOpen('');
    void live.refresh({ ...blank, subject: s });
  };
  return (
    <Surface
      header={
        book ? back ? (
          <Button size="sm" variant="ghost" onClick={back} className="-ml-2.5 -mt-1 max-w-[calc(100%+0.625rem)]"><Icon name="chevron-left" size={16} /><span className="truncate">{`Back to ${backTo}`}</span></Button>
        ) : null : <>
          <SurfaceTitle>{askTitle(data.ask)}</SurfaceTitle>
          <GlanceMeta items={[data.total && data.total > data.books.length ? `The best ${data.books.length} of ${data.total.toLocaleString()} in the catalogue` : `${data.books.length} book${data.books.length === 1 ? '' : 's'}`, ...askLimits(data.ask)]} />
        </>
      }
      right={!book && live.back ? <Button size="sm" variant="ghost" onClick={live.back} className="-my-1 -mr-2">Back to the last book</Button> : null}
      footer={<ReadLine source={state.status === 'ready' ? { ...data.source, at: state.details.at } : data.source} />}
    >
      <SurfaceBody className={book && !back ? 'pt-[var(--widget-pad)]' : undefined}>
        {live.refreshing ? <p role="status" className={cn('m-0 mb-2', WIDGET_BODY)}>{`Looking for books${live.patch?.subject ? ` about ${String(live.patch.subject).toLowerCase()}` : ''}.`}</p> : null}
        {live.error && !live.refreshing ? <p role="status" className={cn('m-0 mb-2', WIDGET_BODY)}>The book catalogue did not answer just now. What is here still holds.</p> : null}
        {book ? (
          <BookPage key={book.id} book={book} ask={data.ask} state={state} shelf={shelf} onRetry={canLoad ? () => load(book.id, true) : undefined} onOpen={(b) => setTrail((t) => [...t, b])} onSubject={canLoad ? subject : undefined} />
        ) : data.ask.line ? (
          <LineList books={data.books} onOpen={(b) => setOpen(b.id)} />
        ) : (
          <BookWall books={data.books} ask={data.ask} shared={data.shared} unknown={data.unknown} onOpen={(b) => setOpen(b.id)} />
        )}
      </SurfaceBody>
    </Surface>
  );
};
