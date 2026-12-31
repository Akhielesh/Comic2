// The printings of one book, standing in the order they came out: pick by cover, by language, by length.
import React, { useEffect, useMemo, useRef } from 'react';
import type { BookDetails, BookEdition, FoundBook } from '../../../../apiTypes';
import { cn } from '../../../../lib/utils';
import { languageName } from '../../../../shared/books/language';
import { editionLanguages, hoursWords, readingMinutes } from '../../../../shared/books/match';
import { editionUrl } from '../../../../shared/books/ways';
import { Select } from '../../../ds/Select';
import { FOCUS_RING, WIDGET_CAPTION, WIDGET_VALUE } from '../../studioDesign';
import { FactList, LinkGroup, PeekLine, useCoarsePointer, usePeek, type GlanceFact } from '../kit';
import { QuietLink } from '../MarketParts';
import { BookCover } from './BookCover';
import { editionWords } from './bookWords';

const One: React.FC<{ edition: BookEdition; book: FoundBook; on: boolean; onPick: () => void; onStep: (by: number) => void }> = ({ edition, book, on, onPick, onStep }) => {
  const peek = usePeek(edition.id, editionWords(edition));
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      aria-label={editionWords(edition) || 'An edition with nothing listed'}
      tabIndex={on ? 0 : -1}
      data-on={on || undefined}
      data-edition={edition.id}
      {...peek.bind}
      onClick={onPick}
      onKeyDown={(e) => {
        const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (!by) return;
        e.preventDefault();
        onStep(by);
      }}
      className={cn('book-press flex w-14 shrink-0 cursor-pointer snap-start flex-col gap-1 rounded-[var(--ds-radius-sm)] text-center', FOCUS_RING)}
    >
      <BookCover title={edition.title ?? book.title} by={edition.publisher} cover={edition.cover} size="small" />
      <span className={cn('tabular-nums', WIDGET_CAPTION)}>{edition.year ?? 'No year'}</span>
    </button>
  );
};

export const Editions: React.FC<{ book: FoundBook; details: BookDetails; picked?: BookEdition; language: string; onLanguage: (tag: string) => void; onPick: (id: string) => void }> = ({ book, details, picked, language, onLanguage, onPick }) => {
  const row = useRef<HTMLDivElement>(null);
  const coarse = useCoarsePointer();
  const languages = useMemo(() => editionLanguages(details.editions), [details.editions]);
  const shown = language ? details.editions.filter((e) => e.language === language) : details.editions;
  // The edition that is picked stands in view, without the page moving.
  const at = picked?.id;
  useEffect(() => {
    const strip = row.current;
    const one = at && strip?.querySelector<HTMLElement>(`[data-edition="${at}"]`);
    if (!strip || !one) return;
    const left = one.offsetLeft - strip.offsetLeft;
    if (left < strip.scrollLeft || left + one.offsetWidth > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = left - (strip.clientWidth - one.offsetWidth) / 2;
  }, [at, language]);
  if (!details.editions.length) return null;
  const years = shown.flatMap((e) => e.year ?? []);
  const lengths = shown.flatMap((e) => e.pages ?? []).sort((a, b) => a - b);
  const span = years.length > 1 ? `, ${Math.min(...years)} to ${Math.max(...years)}` : '';
  const total = details.editionCount && details.editionCount > details.editions.length ? details.editionCount : null;
  const step = (from: string, by: number) => {
    const next = shown[shown.findIndex((e) => e.id === from) + by];
    if (!next) return;
    onPick(next.id);
    requestAnimationFrame(() => row.current?.querySelector<HTMLElement>(`[data-edition="${next.id}"]`)?.focus());
  };
  const facts: GlanceFact[] = picked
    ? [
        ...(picked.title ? [{ label: 'Title', value: picked.title }] : []),
        { label: 'Publisher', value: picked.publisher ?? 'Not listed' },
        { label: 'Length', value: picked.pages ? `${picked.pages} pages` : 'Not listed', ...(picked.pages ? { detail: `About ${hoursWords(readingMinutes(picked.pages))} to read at 40 pages an hour` } : {}) },
        ...(picked.translator ? [{ label: 'Translator', value: picked.translator }] : []),
        ...(picked.language && languages.length > 1 ? [{ label: 'Language', value: languageName(picked.language) }] : []),
        ...(picked.form ? [{ label: 'Kind', value: picked.form }] : []),
        ...(picked.isbn ? [{ label: 'ISBN', value: picked.isbn }] : [])
      ]
    : [];
  return (
    <section className="min-w-0">
      <LinkGroup>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <h4 className={cn('m-0', WIDGET_VALUE)}>Pick an edition</h4>
          {languages.length > 1 ? (
            <Select
              aria-label="Language of the edition"
              size="sm"
              wrapperClassName="w-44"
              value={language}
              onChange={(e) => onLanguage(e.target.value)}
              options={[{ value: '', label: 'Every language' }, ...languages.map((l) => ({ value: l.tag, label: `${languageName(l.tag)}, ${l.count}` }))]}
            />
          ) : null}
        </div>
        <PeekLine className="my-1">{`${shown.length} printing${shown.length === 1 ? '' : 's'}${span}${lengths.length > 1 && lengths[0] !== lengths[lengths.length - 1] ? `, from ${lengths[0]} to ${lengths[lengths.length - 1]} pages` : ''}.`}</PeekLine>
        <div ref={row} role="radiogroup" aria-label="Editions by year" className={cn('ds-fade-edge-x -mx-1 flex gap-2.5 overflow-x-auto overscroll-x-contain px-1 py-1.5', coarse && 'snap-x')}>
          {shown.map((e) => <One key={e.id} edition={e} book={book} on={e.id === picked?.id} onPick={() => onPick(e.id)} onStep={(by) => step(e.id, by)} />)}
        </div>
      </LinkGroup>
      {picked ? <FactList facts={facts} className="mt-2" /> : null}
      {picked ? (
        <p className={cn('m-0 mt-2', WIDGET_CAPTION)}>
          <QuietLink href={editionUrl(picked.id)}>This edition at Open Library</QuietLink>
          {total ? `. ${total.toLocaleString()} editions are listed there; these are the best described of the first ones.` : null}
        </p>
      ) : null}
    </section>
  );
};
