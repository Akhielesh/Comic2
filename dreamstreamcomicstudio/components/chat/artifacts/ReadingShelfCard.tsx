import React from 'react';
import type { ReadingShelfArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { listOf, moveTo, pageOf, saidBook } from '../../../shared/board/data/reading';
import type { ShelfBook } from '../../../shared/board/data/types';
import { Button } from '../../ds/Button';
import { Segmented } from '../../ds/Segmented';
import { FOCUS_RING, STATUS_INK, WIDGET_LABEL, WIDGET_LABEL_SIZE, WIDGET_LEAD, WIDGET_TITLE, WIDGET_VALUE } from '../studioDesign';
import { GlanceMeta, LinkGroup, PeekLine, Surface, SurfaceBody, SurfaceTitle, useCardFrame, useCoarsePointer, useCompact, useMeasure, usePeek, useWidgetView } from './kit';
import { BookCover } from './books/BookCover';
import { AddBook, Board, LogPages, Offered, PickForMe, progressWords, Year, yearWords } from './books/ShelfParts';
import { useReadingShelf, type ReadingShelf } from './books/useReadingShelf';
import './books/books.css';

// The person's own reading shelf, from their saved data (shared/board/data/reading.ts). The server never sees it: the
// card's data holds only what the assistant suggests to put there.
//  - compact: the book in hand, with the line to pull to today's page and the day it ends; what waits next beside it.
//  - detailed: the same, then the boards of spines, what to read next by length and mood, the weeks and the year.

/** The page the assistant was told about, for the book it was said of. */
const offerFor = (shelf: ReadingShelf, book: ShelfBook, log: ReadingShelfArtifact['log']): number | undefined => {
  if (!log) return undefined;
  if (log.title && saidBook(shelf.data, log.title)?.id !== book.id) return undefined;
  return log.page ?? pageOf(shelf.data, book.id) + (log.pages ?? 0);
};

const Reading: React.FC<{ shelf: ReadingShelf; book: ShelfBook; data: ReadingShelfArtifact }> = ({ shelf, book, data }) => (
  <div className="flex items-start gap-4">
    <BookCover title={book.title} by={book.by} cover={book.cover} priority className="w-24 shrink-0" />
    <div className="flex min-w-0 flex-1 flex-col gap-2">
      <div>
        <h3 className={cn('line-clamp-2', WIDGET_TITLE)}>{book.title}</h3>
        {book.by ? <p className={cn('m-0 truncate', WIDGET_LABEL)}>{book.by}</p> : null}
      </div>
      <p className={WIDGET_LEAD}>{progressWords(shelf, book)}</p>
      <LogPages shelf={shelf} book={book} offer={offerFor(shelf, book, data.log)} read={data.log?.pages} />
    </div>
  </div>
);

const waitingWords = (b: ShelfBook): string => `${b.title}, ${b.pages ? `${b.pages} pages` : 'length not listed'}.`;
const Waiting: React.FC<{ book: ShelfBook; on: boolean; onPick: () => void }> = ({ book, on, onPick }) => {
  const peek = usePeek(book.id, waitingWords(book));
  return (
    <button type="button" aria-pressed={on} {...peek.bind} onClick={onPick} aria-label={`${book.by ? `${book.by}: ` : ''}${waitingWords(book)}`} className={cn('book-press book-next shrink-0 cursor-pointer rounded-[var(--ds-radius-sm)]', FOCUS_RING)}>
      <BookCover title={book.title} by={book.by} cover={book.cover} size="mark" />
    </button>
  );
};

/** What waits: the next covers in a row, one of them ready to start. */
const Next: React.FC<{ want: readonly ShelfBook[]; count: number; reading: boolean; onStart: (b: ShelfBook) => void }> = ({ want, count, reading, onStart }) => {
  const [id, setId] = useWidgetView<string>('shelf-next', '');
  const shown = want.slice(0, count);
  const picked = shown.find((b) => b.id === id);
  const first = want[0];
  return (
    <LinkGroup className="min-w-0">
      <PeekLine className="mb-2">
        {picked ? waitingWords(picked) : reading ? `Next: ${first.title}${want.length > 1 ? `, and ${want.length - 1} more waiting` : ''}.` : `You are not reading anything now. ${want.length === 1 ? 'One book is' : `${want.length} books are`} waiting, first ${first.title}.`}
      </PeekLine>
      <div className="flex gap-2">{shown.map((b) => <Waiting key={b.id} book={b} on={b.id === picked?.id} onPick={() => setId(b.id === picked?.id ? '' : b.id)} />)}</div>
      {picked || !reading ? <Button size="sm" variant="outline" className="mt-2.5" onClick={() => onStart(picked ?? first)}>{`Start ${(picked ?? first).title}`}</Button> : null}
    </LinkGroup>
  );
};

export const ReadingShelfCard: React.FC<{ data: ReadingShelfArtifact }> = ({ data }) => {
  const compact = useCompact();
  const { showAll } = useCardFrame();
  const shelf = useReadingShelf();
  const coarse = useCoarsePointer();
  const [frame, { width }] = useMeasure<HTMLDivElement>();
  const [board, setBoard] = useWidgetView<'want' | 'finished'>('shelf-board', 'want');
  const reading = listOf(shelf.data, 'reading');
  const want = listOf(shelf.data, 'want');
  const finished = listOf(shelf.data, 'finished');
  const empty = !shelf.data.books.length;
  if (!shelf.ready) return <Surface tone="plain"><SurfaceBody className="min-h-40 pt-[var(--widget-pad)]"><p role="status" className={cn('m-0', WIDGET_LABEL)}>Opening your shelf.</p></SurfaceBody></Surface>;
  const start = (b: ShelfBook) => shelf.edit((d) => moveTo(d, b.id, 'reading', shelf.today), 'Started a book', `Reading now: ${b.title}`);
  // The book the pages were said of comes first.
  const said = data.log?.title ? saidBook(shelf.data, data.log.title) : undefined;
  const inHand = said?.list === 'reading' ? [said, ...reading.filter((b) => b.id !== said.id)] : reading;
  const lost = data.log?.title && !said ? <p className={cn('m-0', WIDGET_LABEL)}>{`${data.log.title} is not on your shelf yet, so its pages have nowhere to go. Add it first.`}</p> : null;
  const notSaved = shelf.unsaved ? <p role="status" className={cn('m-0', WIDGET_LABEL_SIZE, STATUS_INK.error)}>Not saved. This browser&rsquo;s storage is full or blocked.</p> : null;

  if (compact) {
    const book = inHand[0];
    return (
      <Surface tone="plain">
        <SurfaceBody className="flex flex-col gap-3 pt-[var(--widget-pad)]">
          <Offered shelf={shelf} data={data} compact />
          {lost}
          <div ref={frame} className="glance">
            <div className="shelf-glance" data-both={(book && want.length) || undefined}>
              {book ? <Reading shelf={shelf} book={book} data={data} /> : null}
              {want.length ? <Next want={want} count={!width ? 5 : book && width >= 576 ? 4 : Math.min(8, Math.floor((width + 8) / (width >= 576 ? 76 : coarse ? 56 : 52)))} reading={!!book} onStart={start} /> : null}
            </div>
          </div>
          {empty ? (
            <>
              {data.add?.length ? null : <p className={WIDGET_LEAD}>Your shelf is empty. Put a book on it that you want to read.</p>}
              <AddBook shelf={shelf} />
            </>
          ) : null}
          {notSaved}
          {empty ? null : (
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <GlanceMeta items={[yearWords(shelf).replace(/\.$/, '')]} />
              {showAll ? <Button size="sm" variant="ghost" className="-mx-3" onClick={showAll}>{data.pick ? 'Help me pick' : 'Open the shelf'}</Button> : null}
            </div>
          )}
        </SurfaceBody>
      </Surface>
    );
  }

  const pick = want.length > 1 ? (
    <section>
      <h4 className={cn('m-0 mb-2', WIDGET_VALUE)}>What should I read next?</h4>
      <PickForMe shelf={shelf} />
    </section>
  ) : null;
  return (
    <Surface header={<SurfaceTitle>My reading shelf</SurfaceTitle>} footer={<GlanceMeta items={['Only you can see this shelf', 'Moods are a guess from library subjects until you set them']} />}>
      <SurfaceBody className="flex flex-col gap-6">
        <Offered shelf={shelf} data={data} />
        {lost}
        {notSaved}
        {data.pick ? pick : null}
        {empty ? (
          <p className={WIDGET_LEAD}>Your shelf is empty. Put a book on it that you want to read, and log the pages as you go.</p>
        ) : (
          <>
            {inHand.length ? <div className="grid gap-x-8 gap-y-5 [grid-template-columns:repeat(auto-fit,minmax(min(100%,19rem),1fr))]">{inHand.map((b) => <Reading key={b.id} shelf={shelf} book={b} data={data} />)}</div> : <p className={WIDGET_LEAD}>You are not reading anything now.</p>}
            <section className="flex flex-col gap-4">
              <Segmented label="Which board" size="sm" className="self-start" value={board} onChange={(v) => setBoard(v === 'finished' ? 'finished' : 'want')} options={[{ value: 'want', label: `Want to read, ${want.length}` }, { value: 'finished', label: `Finished, ${finished.length}` }]} />
              <Board key={board} shelf={shelf} list={board} />
              <AddBook shelf={shelf} />
            </section>
          </>
        )}
        {empty ? <AddBook shelf={shelf} /> : null}
        {data.pick ? null : pick}
        {empty ? null : (
          <section>
            <h4 className={cn('m-0 mb-1', WIDGET_VALUE)}>Pages by week</h4>
            <Year shelf={shelf} />
          </section>
        )}
      </SurfaceBody>
    </Surface>
  );
};
