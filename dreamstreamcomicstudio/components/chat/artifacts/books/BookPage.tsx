// One book, opened: what it is, how long it takes, every way to get it, which edition, what is in it, how it sounds, and
// what stands next to it.
import React, { useEffect, useMemo, useState } from 'react';
import type { BookAsk, BookDetails, FoundBook } from '../../../../apiTypes';
import { cn } from '../../../../lib/utils';
import { shortDay } from '../../../../shared/board/data/dates';
import { finishDay, paceOf, SHELF_WORDS } from '../../../../shared/board/data/reading';
import { fitWords, startEdition } from '../../../../shared/books/match';
import { languageName } from '../../../../shared/books/language';
import { freeText, inLanguage, USUAL_LANGUAGE, waysToGet } from '../../../../shared/books/ways';
import { keepFreeText, readFreeText } from '../../../../services/books';
import { Button, buttonClasses } from '../../../ds/Button';
import { Slider } from '../../../ds/Slider';
import { FOCUS_RING, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LEAD, WIDGET_MEASURE, WIDGET_TITLE, WIDGET_VALUE } from '../../studioDesign';
import { GlanceMeta, LinkGroup, PeekLine, safeHref, usePeek, useWidgetView } from '../kit';
import { QuietLink } from '../MarketParts';
import { AudioPlayer } from './AudioPlayer';
import { BookCover } from './BookCover';
import { bookSentence, missingWords, names, peekWords } from './bookWords';
import { Editions } from './Editions';
import { Passage } from './Passage';
import type { ReadingShelf } from './useReadingShelf';

export type DetailState = { status: 'none' } | { status: 'loading' } | { status: 'ready'; details: BookDetails } | { status: 'failed'; why: string };

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="min-w-0">
    <h4 className={cn('m-0 mb-1', WIDGET_VALUE)}>{title}</h4>
    {children}
  </section>
);

const Near: React.FC<{ book: FoundBook; onOpen: () => void }> = ({ book, onOpen }) => {
  const peek = usePeek(book.id, peekWords(book));
  return (
    <button type="button" {...peek.bind} onClick={onOpen} aria-label={peekWords(book)} className={cn('book-press w-16 shrink-0 cursor-pointer rounded-[var(--ds-radius-sm)] text-left', FOCUS_RING)}>
      <BookCover title={book.title} by={book.by[0]} cover={book.cover} size="small" />
    </button>
  );
};

export const BookPage: React.FC<{
  book: FoundBook;
  ask: BookAsk;
  state: DetailState;
  shelf: ReadingShelf;
  onRetry?: () => void;
  onOpen?: (b: FoundBook) => void;
  onSubject?: (subject: string) => void;
}> = ({ book: found, ask, state, shelf, onRetry, onOpen, onSubject }) => {
  const details = state.status === 'ready' ? state.details : undefined;
  const [language, setLanguage] = useWidgetView<string>(`edition-language-${found.id}`, '');
  // The language that was asked for, or picked here: the free text is the one in it, where the editions say which that is.
  const want = language || ask.language;
  const book = useMemo(() => inLanguage(found, details?.texts, want), [found, details, want]);
  const [editionId, setEditionId] = useWidgetView<string>(`edition-${book.id}`, '');
  const pace = paceOf(shelf.data, shelf.today)?.perDay;
  const [perDay, setPerDay] = useWidgetView<number>('pages-a-day', pace ? Math.max(5, Math.min(100, Math.round(pace / 5) * 5)) : 25);
  const [allContents, setAllContents] = useState(false);
  const [kept, setKept] = useState<{ busy?: boolean; say?: string }>({});
  useEffect(() => {
    setAllContents(false);
    setKept({});
  }, [book.id]);

  const picked = useMemo(() => {
    const list = details?.editions ?? [];
    return list.find((e) => e.id === editionId && (!language || e.language === language)) ?? startEdition(list, want ?? USUAL_LANGUAGE);
  }, [details, editionId, language, want]);
  // The book's own cover stands until somebody picks another edition's.
  const chosen = editionId && picked?.id === editionId ? picked : undefined;
  const pages = chosen?.pages ?? book.pages;
  const done = pages ? finishDay(pages, perDay, shelf.today) : null;

  const ways = waysToGet(book, chosen, want);
  const main = ways[0];
  const others = ways.slice(1).filter((w) => !(w.kind === 'listen' && details?.audio));
  const text = freeText(book);
  const on = shelf.has({ work: book.id, title: book.title, by: book.by.slice(0, 2).join(', ') });
  const why = fitWords(book, ask).filter((w) => !/^(?:Rated|Free)/.test(w));

  return (
    <div className="glance">
      <div className="book-page">
        <div data-part="cover">
          <BookCover title={chosen?.title ?? book.title} by={names(book.by)} cover={chosen?.cover ?? book.cover} size="large" priority />
        </div>
        <div className="flex min-w-0 flex-col gap-3">
          <div>
            <h3 className={WIDGET_TITLE}>{book.title}</h3>
            {book.subtitle ? <p className={cn('m-0', WIDGET_LABEL)}>{book.subtitle}</p> : null}
            <p className={cn('m-0 mt-0.5', WIDGET_LABEL)}>{[names(book.by) || 'Author not listed', book.year ? `first published in ${book.year}` : ''].filter(Boolean).join(', ')}</p>
          </div>
          <p className={cn('text-pretty', WIDGET_LEAD)}>{bookSentence({ ...book, pages }, {})}{why.length ? ` ${why.join('. ')}.` : ''}</p>
          <div className="flex flex-wrap items-center gap-2">
            {main.file ? (
              <Button size="sm" onClick={() => readFreeText(book)}>{main.label}</Button>
            ) : (
              <a href={safeHref(main.url)} target="_blank" rel="noopener noreferrer" className={buttonClasses({ size: 'sm' })}>{main.label}</a>
            )}
            {on ? <span className={WIDGET_BODY}>{`On your shelf: ${SHELF_WORDS[on.list].toLowerCase()}`}</span> : <Button size="sm" variant="outline" onClick={() => shelf.add(book, 'want', details?.subjects)}>Want to read</Button>}
            {text?.language ? (
              <Button
                size="sm"
                variant="outline"
                loading={kept.busy}
                onClick={async () => {
                  setKept({ busy: true });
                  setKept({ say: await keepFreeText(book) });
                }}
              >
                Keep in my library
              </Button>
            ) : null}
          </div>
          <p role="status" className={cn('m-0 min-h-4', WIDGET_CAPTION)}>{kept.say ?? `At ${main.at}. ${main.note}`}</p>
        </div>

        {pages && done ? (
          <section data-part="pace">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4">
              <h4 className={cn('m-0', WIDGET_VALUE)}>{`At ${perDay} pages a day you finish on ${shortDay(done)}`}</h4>
              <span className={WIDGET_CAPTION}>{pace ? `You read about ${Math.round(pace)} a day` : 'If you start today'}</span>
            </div>
            <Slider aria-label="Pages a day" className="mt-1.5" min={5} max={100} step={5} value={perDay} onValueChange={setPerDay} valueText={(v) => `${v} pages a day`} />
          </section>
        ) : null}

        <div data-part="more" className="flex min-w-0 flex-col gap-5">
          {book.passage ? <Section title="Where the line is"><Passage words={book.passage} /></Section> : null}

          {state.status === 'loading' ? <p role="status" className={cn('m-0 min-h-24', WIDGET_LABEL)}>Looking up editions, contents and a free recording.</p> : null}
          {state.status === 'failed' ? (
            <div role="status" className="flex flex-wrap items-center gap-3">
              <p className={cn('m-0', WIDGET_BODY)}>{state.why}</p>
              {onRetry ? <Button size="sm" variant="outline" onClick={onRetry}>Try again</Button> : null}
            </div>
          ) : null}

          {details?.about ? (
            <Section title="What it is about">
              <p className={cn('m-0', WIDGET_BODY, WIDGET_MEASURE)}>{details.about}</p>
              {details.opening ? <p className={cn('m-0 mt-2', WIDGET_BODY, WIDGET_MEASURE)}>{`It opens with: \u201c${details.opening.replace(/^["\u201c]|["\u201d]$/g, '')}\u201d`}</p> : null}
              {details.subjects?.length && onSubject ? (
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className={WIDGET_LABEL}>More about</span>
                  {details.subjects.slice(0, 5).map((s) => <Button key={s} size="sm" variant="secondary" onClick={() => onSubject(s)}>{s}</Button>)}
                </div>
              ) : null}
            </Section>
          ) : null}

          {details ? <Editions book={book} details={details} picked={picked} language={language} onLanguage={(tag) => { setLanguage(tag); setEditionId(''); }} onPick={setEditionId} /> : null}
          {details?.audio ? <Section title={details.audio.language && details.audio.language !== (want ?? USUAL_LANGUAGE) ? `Listen free, in ${languageName(details.audio.language)}` : 'Listen free'}><AudioPlayer key={details.audio.url} audio={details.audio} /></Section> : null}

          <Section title={main.kind === 'library' ? 'Ways to get it' : 'Other ways to get it'}>
            <ul className="m-0 grid list-none gap-x-8 gap-y-2 p-0 [grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr))]">
              {(main.kind === 'library' ? ways : others).map((w) => (
                <li key={w.kind}>
                  <QuietLink href={w.url} className={WIDGET_VALUE}>{w.label}</QuietLink>
                  <span className={WIDGET_LABEL}>{` at ${w.at}`}</span>
                  <p className={cn('m-0', WIDGET_CAPTION)}>{w.note}</p>
                </li>
              ))}
            </ul>
          </Section>

          {details?.contents?.length ? (
            <Section title={`In the book: ${details.contents.length} parts`}>
              <ol className={cn('m-0 list-none gap-x-8 p-0 [column-width:15rem]', WIDGET_BODY)}>
                {(allContents ? details.contents : details.contents.slice(0, 8)).map((c, i) => <li key={i} className="py-0.5 [break-inside:avoid]">{c}</li>)}
              </ol>
              {details.contents.length > 8 ? <Button size="sm" variant="ghost" className="-ml-3" onClick={() => setAllContents((v) => !v)}>{allContents ? 'Show fewer' : `Show all ${details.contents.length}`}</Button> : null}
            </Section>
          ) : null}

          {details?.like && onOpen ? (
            <section className="min-w-0">
              <LinkGroup>
                <h4 className={cn('m-0', WIDGET_VALUE)}>On the same shelf</h4>
                <PeekLine>{`Also filed under ${details.like.subject.toLowerCase()}.`}</PeekLine>
                <div className="ds-fade-edge-x -mx-1 mt-1 flex gap-2.5 overflow-x-auto overscroll-x-contain px-1 py-1.5">
                  {details.like.books.map((b) => <Near key={b.id} book={b} onOpen={() => onOpen(b)} />)}
                </div>
              </LinkGroup>
            </section>
          ) : null}

          {details?.missing.length ? (
            <div role="status" className="flex flex-wrap items-center gap-3">
              <p className={cn('m-0', WIDGET_LABEL)}>{missingWords(details.missing)}</p>
              {onRetry ? <Button size="sm" variant="outline" onClick={onRetry}>Try again</Button> : null}
            </div>
          ) : null}
          <GlanceMeta items={['Reading time is worked out at 40 pages an hour', 'Page counts differ by edition']} />
        </div>
      </div>
    </div>
  );
};
