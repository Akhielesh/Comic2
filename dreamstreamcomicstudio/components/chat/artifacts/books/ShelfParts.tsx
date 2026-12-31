// The pieces of the reading shelf: where you are in a book, a board of spines, one book taken in hand, what to read next,
// the year, and a way to add a book.
import React, { useEffect, useMemo, useState } from 'react';
import type { FoundBook, ReadingShelfArtifact } from '../../../../apiTypes';
import { cn } from '../../../../lib/utils';
import { booksNamed, readFreeText } from '../../../../services/books';
import { newRowId } from '../../../../services/board/datasets';
import { dayWords, shortDay } from '../../../../shared/board/data/dates';
import { addToShelf, LENGTHS, lengthOf, listOf, logPages, MOOD_WORDS, MOODS, moveTo, pageOf, pagesByWeek, paceOf, patchBook, pickNext, progressOf, reorder, setGoal, SHELF_WORDS, takeOff, yearOf, type LengthWish } from '../../../../shared/board/data/reading';
import type { Mood, ShelfBook, ShelfList } from '../../../../shared/board/data/types';
import { languageName } from '../../../../shared/books/language';
import { freeText, USUAL_LANGUAGE, workUrl } from '../../../../shared/books/ways';
import { Button, buttonClasses } from '../../../ds/Button';
import { FILTER_CHIP, FILTER_CHIP_ON } from '../../../ds/FilterChips';
import { IconButton } from '../../../ds/IconButton';
import { Input } from '../../../ds/Input';
import { Select } from '../../../ds/Select';
import { Slider } from '../../../ds/Slider';
import { Icon } from '../../../icons';
import { FOCUS_RING, HUE_MARK, HUE_SOFT_BG, INK, MUTED, WIDGET_BODY, WIDGET_CAPTION, WIDGET_CAPTION_SIZE, WIDGET_LABEL, WIDGET_LEAD, WIDGET_VALUE } from '../../studioDesign';
import { GlanceStrip, LinkGroup, PeekLine, useCoarsePointer, usePeek, useWidgetView } from '../kit';
import { QuietLink } from '../MarketParts';
import { BookCover, bookHue } from './BookCover';
import { names, peekWords } from './bookWords';
import type { ReadingShelf } from './useReadingShelf';

const count = (n: number, one: string): string => `${n.toLocaleString()} ${one}${n === 1 ? '' : 's'}`;

// ── Where you are ────────────────────────────────────────────────────────────

/** "Page 124 of 320. At your pace you finish on Friday." */
export const progressWords = (shelf: ReadingShelf, book: ShelfBook): string => {
  const p = progressOf(shelf.data, book, shelf.today);
  if (!p.pages && book.pages) return `You are on page ${p.page}. The catalogue lists ${book.pages} pages, so your copy is longer.`;
  if (!p.pages) return p.page ? `You are on page ${p.page}. How long the book is was not listed.` : 'Just started. How long the book is was not listed.';
  const where = p.page ? `Page ${p.page} of ${p.pages}.` : `${p.pages} pages ahead of you.`;
  return `${where} ${p.finish && p.left ? `At your ${p.byAll ? 'usual pace, over all your books,' : 'pace'} you finish ${/^(today|tomorrow)$/.test(dayWords(p.finish, shelf.today)) ? '' : 'on '}${dayWords(p.finish, shelf.today)}.` : 'Log pages on two days to see when you will finish.'}`;
};

/** Pull the line to the page you are on, then save it. `offer` is a page the assistant was told, `read` how many of them they said they read. */
export const LogPages: React.FC<{ shelf: ReadingShelf; book: ShelfBook; offer?: number; read?: number }> = ({ shelf, book, offer, read }) => {
  const page = pageOf(shelf.data, book.id);
  const listed = lengthOf(shelf.data, book);
  const [draft, setDraft] = useState(offer ?? page);
  const [length, setLength] = useState('');
  const [asking, setAsking] = useState(false);
  useEffect(() => setDraft(offer ?? page), [offer, page, book.id]);
  useEffect(() => { setAsking(false); setLength(''); }, [book.id, book.pages]);
  const save = (to: number) =>
    shelf.edit((d) => logPages(d, book.id, { page: to, ...(to === offer && read ? { pages: read } : {}) }, newRowId('l'), shelf.today), 'Logged pages', to === book.pages ? `Finished: ${book.title}` : `Saved: page ${to} of ${book.title}`);
  const changed = draft !== page && draft > 0;
  if (!listed || asking)
    return (
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const pages = Math.round(Number(length));
          if (pages >= Math.max(1, page)) shelf.edit((d) => patchBook(d, book.id, { pages: Math.min(20_000, pages) }), 'Set the length');
          if (pages === book.pages) setAsking(false);
        }}
      >
        <label className={cn('flex flex-col gap-1', WIDGET_LABEL)}>
          {book.pages ? 'How many pages your copy has' : 'How many pages it has'}
          <Input className="h-8 w-28" inputMode="numeric" value={length} onChange={(e) => setLength(e.target.value.replace(/\D/g, '').slice(0, 5))} />
        </label>
        <Button type="submit" size="sm" variant="outline" disabled={!Number(length) || Number(length) < page}>Save</Button>
        <Button size="sm" variant="ghost" onClick={() => shelf.edit((d) => moveTo(d, book.id, 'finished', shelf.today), 'Finished a book', `Finished: ${book.title}`)}>I finished it</Button>
        {asking && listed ? <Button size="sm" variant="ghost" onClick={() => setAsking(false)}>Back</Button> : null}
      </form>
    );
  return (
    <form
      className="flex flex-wrap items-center gap-x-3 gap-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (changed) save(draft);
      }}
    >
      <Slider className="min-w-36 flex-1" aria-label={`Your page in ${book.title}`} min={0} max={Math.max(listed, draft)} step={1} largeStep={10} value={draft} onValueChange={setDraft} valueText={(v) => `Page ${v} of ${listed}`} />
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <label className={cn('flex shrink-0 items-center gap-2', WIDGET_LABEL)}>
          <span className="shrink-0">On page</span>
          <Input className="h-8 w-16 shrink-0 px-2 text-center tabular-nums" inputMode="numeric" value={draft || ''} onChange={(e) => setDraft(Number(e.target.value.replace(/\D/g, '').slice(0, 5)) || 0)} />
        </label>
        <Button size="sm" variant="ghost" className="-ml-2 px-2" aria-label={`Change its length, now ${listed} pages`} onClick={() => setAsking(true)}>{`of ${listed}`}</Button>
        <Button type="submit" size="sm" variant={changed ? 'default' : 'outline'} disabled={!changed} className="min-w-16">{draft === listed ? 'Finished' : 'Save'}</Button>
      </div>
    </form>
  );
};

// ── The boards ───────────────────────────────────────────────────────────────

/** A title in up to three lines along the spine, cut between words when it is longer still. */
const LINE = 19;
const spineTitle = (title: string): { text: string; lines: number } => {
  const lines: string[] = [];
  for (const word of title.split(/:\s/)[0].split(/\s+/)) {
    const last = lines[lines.length - 1];
    if (last !== undefined && last.length + word.length < LINE) lines[lines.length - 1] = `${last} ${word}`;
    else if (lines.length === 3) return { text: `${lines.join('\n')}\u2026`, lines: 3 };
    else lines.push(word);
  }
  return { text: lines.join('\n'), lines: lines.length };
};
/** Wide as the book is thick: 26 px for a novella, 64 for a brick, and never too thin for its title. */
const spineWidth = (b: ShelfBook): number => Math.max(spineTitle(b.title).lines * 15 + 9, b.pages ? Math.round(Math.max(26, Math.min(64, 20 + b.pages / 12))) : 32);
const spineHeight = (b: ShelfBook): number => 152 + ((b.title.length * 7 + (b.pages ?? 0)) % 5) * 7;

const Spine: React.FC<{ book: ShelfBook; on: boolean; movable: boolean; over: boolean; onPick: () => void; onStep: (by: number) => void; onMove: (by: number) => void; onDrag: (id: string | null) => void; onOver: () => void; onDrop: () => void }> = ({ book, on, movable, over, onPick, onStep, onMove, onDrag, onOver, onDrop }) => {
  const hue = bookHue(book.title);
  const low = book.title.length % 2 === 0;
  const peek = usePeek(book.id, `${book.title}${book.by ? ` by ${book.by}` : ''}, ${book.pages ? `${book.pages} pages` : 'length not listed'}${book.stars ? `, ${count(book.stars, 'star')} from you` : ''}`);
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      aria-label={`${book.title}${book.by ? ` by ${book.by}` : ''}`}
      data-spine={book.id}
      tabIndex={on ? 0 : -1}
      draggable={movable}
      onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', book.title); onDrag(book.id); }}
      onDragEnd={() => onDrag(null)}
      onDragOver={(e) => { if (movable) { e.preventDefault(); onOver(); } }}
      onDrop={(e) => { e.preventDefault(); onDrop(); }}
      {...peek.bind}
      onClick={onPick}
      onKeyDown={(e) => {
        const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (!by) return;
        e.preventDefault();
        if (e.altKey && movable) onMove(by);
        else onStep(by);
      }}
      style={{ width: spineWidth(book), height: spineHeight(book) }}
      className={cn('book-spine relative flex shrink-0 cursor-pointer items-center justify-center overflow-hidden', HUE_SOFT_BG[hue], FOCUS_RING, '-outline-offset-2', on && 'outline outline-2 outline-[var(--ds-ink)]', over && 'border-l-2 border-[var(--ds-ink)]')}
    >
      <span aria-hidden className={cn('absolute inset-x-0 h-1.5', HUE_MARK.dot[hue], low ? 'bottom-3' : 'top-3')} />
      <span className={cn('absolute overflow-hidden whitespace-pre text-center font-medium leading-[15px]', low ? 'bottom-6 top-2' : 'bottom-2 top-6', WIDGET_CAPTION_SIZE, INK)}>{spineTitle(book.title).text}</span>
    </button>
  );
};

const Stars: React.FC<{ value?: number; onChange: (n: number | undefined) => void }> = ({ value = 0, onChange }) => (
  <div role="group" aria-label="Your rating" className="-ml-1.5 flex">
    {[1, 2, 3, 4, 5].map((n) => (
      <IconButton key={n} size="sm" label={count(n, 'star')} aria-pressed={n <= value} onClick={() => onChange(n === value ? undefined : n)} className={n <= value ? INK : MUTED}>
        <Icon name="star" size={20} tone={n <= value} style={n <= value ? ({ '--icon-tone-opacity': 1 } as React.CSSProperties) : undefined} />
      </IconButton>
    ))}
  </div>
);

/** One book in hand: everything that can be done with it. */
const InHand: React.FC<{ shelf: ReadingShelf; book: ShelfBook; first: boolean; last: boolean; onMove: (by: number) => void }> = ({ shelf, book, first, last, onMove }) => {
  const [note, setNote] = useState(book.note ?? '');
  useEffect(() => setNote(book.note ?? ''), [book.id, book.note]);
  const text = { title: book.title, by: book.by ? [book.by] : [], pages: book.pages, cover: book.cover, gutenberg: book.gutenberg, standardEbooks: book.standardEbooks, textIn: book.textIn };
  const free = freeText(text);
  const before = Array.isArray(book.before) ? book.before[book.before.length - 1] : undefined;
  const patch = (p: Partial<ShelfBook>, label: string) => shelf.edit((d) => patchBook(d, book.id, p), label);
  const move = (to: ShelfList, say: string) => shelf.edit((d) => moveTo(d, book.id, to, shelf.today), 'Moved a book', say);
  return (
    <div className="flex items-start gap-4">
      <BookCover title={book.title} by={book.by} cover={book.cover} size="small" className="w-16 shrink-0" />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div>
          <p className={cn('m-0', WIDGET_VALUE)}>{book.title}</p>
          <p className={cn('m-0', WIDGET_LABEL)}>
            {[book.by, book.year, book.pages ? `${book.pages} pages` : 'length not listed', book.finished ? `finished ${shortDay(book.finished)}` : before ? `read before, finished ${shortDay(before)}` : `on the list since ${shortDay(book.added)}`].filter(Boolean).join(', ')}
            {book.work ? <>. <QuietLink href={workUrl(book.work)}>At Open Library</QuietLink></> : null}
          </p>
        </div>
        {book.list === 'finished' ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Stars value={book.stars} onChange={(stars) => patch({ stars }, 'Rated a book')} />
            <Input
              className="h-8 min-w-48 flex-1"
              aria-label="What you thought, in one line"
              placeholder="What you thought, in one line"
              maxLength={200}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              onBlur={() => note.trim() !== (book.note ?? '') && patch({ note: note.trim() || undefined }, 'Wrote a note')}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            />
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          {book.list === 'want' ? <Button size="sm" variant="outline" onClick={() => move('reading', `Reading now: ${book.title}`)}>Start reading</Button> : null}
          {book.list === 'finished' ? <Button size="sm" variant="outline" onClick={() => move('want', `Back on your list: ${book.title}`)}>Read it again</Button> : null}
          {free?.language ? <Button size="sm" variant="outline" onClick={() => readFreeText(text)}>{free.language === USUAL_LANGUAGE ? 'Read it free' : `Read it free in ${languageName(free.language)}`}</Button> : null}
          {free && !free.language ? <a href={free.page} target="_blank" rel="noopener noreferrer" className={buttonClasses({ size: 'sm', variant: 'outline' })}>{`Look at ${free.at}`}</a> : null}
          <Button size="sm" variant="ghost" onClick={() => shelf.edit((d) => takeOff(d, book.id), 'Took a book off', `Off your shelf: ${book.title}`)}>Take it off</Button>
          {book.list === 'want' ? (
            <div className="flex min-w-0 items-center gap-1">
              <Select aria-label="Mood of the book" size="sm" wrapperClassName="w-36 min-w-0 shrink" value={book.mood ?? ''} onChange={(e) => patch({ mood: (e.target.value || undefined) as Mood | undefined }, 'Set the mood')} options={[{ value: '', label: 'No mood set' }, ...MOODS.map((m) => ({ value: m, label: MOOD_WORDS[m] }))]} />
              <IconButton size="sm" label="Read it sooner" disabled={first} onClick={() => onMove(-1)}><Icon name="arrow-left" size={16} /></IconButton>
              <IconButton size="sm" label="Read it later" disabled={last} onClick={() => onMove(1)}><Icon name="arrow-right" size={16} /></IconButton>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
};

export const Board: React.FC<{ shelf: ReadingShelf; list: 'want' | 'finished' }> = ({ shelf, list }) => {
  const books = listOf(shelf.data, list);
  const [picked, setPicked] = useWidgetView<string>(`shelf-${list}`, '');
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const coarse = useCoarsePointer();
  const book = books.find((b) => b.id === picked) ?? books[0];
  const at = books.findIndex((b) => b.id === book?.id);
  if (!book) return <p className={cn('m-0', WIDGET_BODY)}>{list === 'want' ? 'Nothing is waiting to be read. Add a book by its name below.' : 'Nothing is finished yet. The last page you log puts a book here.'}</p>;
  const focus = (id: string) => requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-spine="${CSS.escape(id)}"]`)?.focus());
  const step = (by: number) => {
    const next = books[at + by];
    if (!next) return;
    setPicked(next.id);
    focus(next.id);
  };
  const move = (id: string, to: number, back = false) => {
    shelf.edit((d) => reorder(d, id, to), 'Put the list in order');
    setPicked(id);
    if (back) focus(id);
  };
  const pages = books.reduce((n, b) => n + (b.pages ?? 0), 0);
  return (
    <LinkGroup className="glance flex flex-col gap-3">
      <PeekLine>{list === 'want' ? `${count(books.length, 'book')}${pages ? `, ${count(pages, 'page')} in all` : ''}. Next: ${books[0].title}.` : `${count(books.length, 'book')} finished${pages ? `, ${count(pages, 'page')}` : ''}. The last: ${books[0].title}.`}</PeekLine>
      <div className="book-board" data-few={books.length <= 8 || undefined}>
      <div className="book-shelf ds-fade-edge-x min-w-0 overflow-x-auto overscroll-x-contain">
        <div role="radiogroup" aria-label={SHELF_WORDS[list]} className="flex min-w-min items-end gap-0.5 pt-1">
          {books.map((b, i) => (
            <Spine
              key={b.id}
              book={b}
              on={b.id === book.id}
              movable={list === 'want' && !coarse}
              over={!!drag && over === b.id && drag !== b.id}
              onPick={() => setPicked(b.id)}
              onStep={step}
              onMove={(by) => move(b.id, i + by, true)}
              onDrag={(id) => { setDrag(id); setOver(null); }}
              onOver={() => setOver(b.id)}
              onDrop={() => { if (drag && drag !== b.id) move(drag, i); setDrag(null); setOver(null); }}
            />
          ))}
        </div>
      </div>
      <InHand key={book.id} shelf={shelf} book={book} first={at === 0} last={at === books.length - 1} onMove={(by) => move(book.id, at + by)} />
      </div>
    </LinkGroup>
  );
};

// ── What next ────────────────────────────────────────────────────────────────

function Chips<T extends string>({ label, value, options, onChange }: { label: string; value?: T; options: readonly { value: T; label: string }[]; onChange: (v: T | undefined) => void }) {
  return (
    <div role="group" aria-label={label} className="flex items-baseline gap-1.5">
      <span className={cn('w-12 shrink-0', WIDGET_LABEL)}>{label}</span>
      <div className="flex flex-wrap gap-1.5">
      {options.map((o) => <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(value === o.value ? undefined : o.value)} className={cn(FILTER_CHIP, FOCUS_RING, value === o.value && FILTER_CHIP_ON)}>{o.label}</button>)}
      </div>
    </div>
  );
}

export const PickForMe: React.FC<{ shelf: ReadingShelf }> = ({ shelf }) => {
  const [length, setLength] = useWidgetView<LengthWish | undefined>('pick-length', undefined);
  const [mood, setMood] = useWidgetView<Mood | undefined>('pick-mood', undefined);
  const [skip, setSkip] = useWidgetView<number>('pick-skip', 0);
  const picks = pickNext(shelf.data, { length, mood }, shelf.today);
  const fits = picks.filter((p) => p.fits);
  const pick = fits.length ? fits[skip % fits.length] : undefined;
  const nearest = picks[0];
  if (!nearest) return null;
  const unknown = mood ? picks.filter((p) => !p.book.mood).length : 0;
  const shown = pick ?? nearest;
  return (
    <div className="glance">
    <div className="book-board" data-few>
      <div className="flex flex-col gap-2 self-start">
        <Chips label="Length" value={length} onChange={(v) => { setLength(v); setSkip(0); }} options={(Object.keys(LENGTHS) as LengthWish[]).map((l) => ({ value: l, label: LENGTHS[l].label }))} />
        <Chips label="Mood" value={mood} onChange={(v) => { setMood(v); setSkip(0); }} options={MOODS.map((m) => ({ value: m, label: MOOD_WORDS[m] }))} />
      </div>
      <div className="flex items-start gap-4">
        <BookCover title={shown.book.title} by={shown.book.by} cover={shown.book.cover} size="small" className="w-16 shrink-0" />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <p className={WIDGET_LEAD}>{pick ? `Read ${shown.book.title}${shown.book.by ? ` by ${shown.book.by}` : ''}.` : `Nothing on your list is known to fit. The nearest is ${shown.book.title}.`}</p>
          <p className={cn('m-0', WIDGET_LABEL)}>{[...shown.why, ...(unknown && !shown.why.some((w) => w.startsWith('no mood')) ? [`${count(unknown, 'other book')} ${unknown === 1 ? 'has' : 'have'} no mood set`] : [])].join(', ').replace(/^./, (c) => c.toUpperCase()) || 'First on your list'}</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => shelf.edit((d) => moveTo(d, shown.book.id, 'reading', shelf.today), 'Started a book', `Reading now: ${shown.book.title}`)}>Start reading</Button>
            {fits.length > 1 ? <Button size="sm" variant="ghost" onClick={() => setSkip(skip + 1)}>Another one</Button> : null}
          </div>
        </div>
      </div>
    </div>
    </div>
  );
};

// ── The year ─────────────────────────────────────────────────────────────────

export const yearWords = (shelf: ReadingShelf): string => {
  const y = yearOf(shelf.data, shelf.today);
  if (!y.goal) return `${count(y.done, 'book')} finished in ${y.year}.`;
  const off = Math.round(Math.abs(y.onTrack!));
  return `${y.done} of ${y.goal} books in ${y.year}. ${y.done >= y.goal ? 'You reached your goal.' : off < 1 ? 'Right on pace.' : `${count(off, 'book')} ${y.onTrack! > 0 ? 'ahead of' : 'behind'} an even pace.`}`;
};

export const Year: React.FC<{ shelf: ReadingShelf }> = ({ shelf }) => {
  const y = yearOf(shelf.data, shelf.today);
  const weeks = useMemo(() => pagesByWeek(shelf.data, shelf.today), [shelf.data, shelf.today]);
  const pace = paceOf(shelf.data, shelf.today);
  const goal = (n: number) => shelf.edit((d) => setGoal(d, y.year, n), 'Set the goal for the year');
  return (
    <div className="flex flex-col gap-3">
      {weeks.some((w) => w.pages) ? (
        <GlanceStrip
          bars
          label="Pages read by week"
          say={pace ? `About ${count(Math.round(pace.perDay), 'page')} a day, read on ${pace.readDays} of the last ${pace.over} days.` : `${count(weeks.reduce((n, w) => n + w.pages, 0), 'page')} logged in 12 weeks.`}
          stops={weeks.map((w, i) => ({ id: w.start, label: shortDay(w.start), value: w.pages, detail: `Week of ${shortDay(w.start)}: ${count(w.pages, 'page')}.`, strong: i === weeks.length - 1 }))}
        />
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className={cn('m-0', WIDGET_BODY)}>{yearWords(shelf)}</p>
        <div className="flex items-center gap-1">
          <span className={WIDGET_LABEL}>Goal</span>
          <IconButton size="sm" label="One book fewer" disabled={!y.goal} onClick={() => goal((y.goal ?? 0) - 1)}><Icon name="minus" size={16} /></IconButton>
          <span className={cn('min-w-8 text-center tabular-nums', WIDGET_VALUE)}>{y.goal ?? 'None'}</span>
          <IconButton size="sm" label="One book more" onClick={() => goal((y.goal ?? Math.max(y.done, 11)) + 1)}><Icon name="plus" size={16} /></IconButton>
        </div>
      </div>
    </div>
  );
};

// ── Adding ───────────────────────────────────────────────────────────────────

/** Books the assistant found for what was asked. Nothing is on the shelf until it is pressed. */
export const Offered: React.FC<{ shelf: ReadingShelf; data: ReadingShelfArtifact; compact?: boolean }> = ({ shelf, data, compact }) => {
  const to = data.to ?? 'want';
  const open = (data.add ?? []).filter((b) => shelf.has({ work: b.id, title: b.title, by: names(b.by.slice(0, 2)) })?.list !== to);
  if (!open.length && !data.missing?.length && !data.unchecked?.length) return null;
  return (
    <div className="flex flex-col gap-2">
      {(compact ? open.slice(0, 2) : open).map((b) => (
        <div key={b.id} className="flex items-center gap-3">
          <BookCover title={b.title} by={b.by[0]} cover={b.cover} size="mark" className="w-10 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className={cn('m-0 line-clamp-2', WIDGET_VALUE)}>{b.title}</p>
            <p className={cn('m-0 line-clamp-2', WIDGET_CAPTION)}>{[names(b.by), b.year, b.pages ? `${b.pages} pages` : 'length not listed'].filter(Boolean).join(', ')}</p>
          </div>
          <Button size="sm" variant={open.length > 1 ? 'outline' : 'default'} onClick={() => shelf.add(b, to)}>{{ want: 'Want to read', reading: 'Reading it now', finished: 'I finished it' }[to]}</Button>
        </div>
      ))}
      {data.missing?.map((title) => <ByName key={title} shelf={shelf} title={title} list={to} />)}
      {data.unchecked?.map((title) => <ByName key={title} shelf={shelf} title={title} list={to} unchecked />)}
    </div>
  );
};

const ByName: React.FC<{ shelf: ReadingShelf; title: string; list: ShelfList; unchecked?: boolean; onDone?: () => void }> = ({ shelf, title, list, unchecked, onDone }) => {
  if (shelf.has({ title })) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <p className={cn('m-0', WIDGET_BODY)}>{unchecked ? `\u201c${title}\u201d could not be looked up just now.` : `The catalogue has no match for \u201c${title}\u201d.`}</p>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          shelf.edit((d) => addToShelf(d, { title: title.slice(0, 160) }, list, newRowId('b'), shelf.today), 'Put a book on the shelf', `On your shelf: ${title}`);
          onDone?.();
        }}
      >
        Add it by name
      </Button>
    </div>
  );
};

export const AddBook: React.FC<{ shelf: ReadingShelf }> = ({ shelf }) => {
  const [words, setWords] = useState('');
  const [state, setState] = useState<{ asked: string; busy?: boolean; books?: FoundBook[]; failed?: boolean } | null>(null);
  const find = async () => {
    const asked = words.trim();
    if (!asked) return;
    setState({ asked, busy: true });
    try {
      const books = await booksNamed(asked);
      setState((s) => (s?.asked === asked ? { asked, books } : s));
    } catch {
      setState((s) => (s?.asked === asked ? { asked, failed: true } : s));
    }
  };
  const done = () => {
    setState(null);
    setWords('');
  };
  return (
    <div className="flex flex-col gap-3">
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void find(); }}>
        <Input className="h-9 min-w-0 flex-1" aria-label="Add a book by its title" placeholder="Add a book by its title" maxLength={160} value={words} onChange={(e) => setWords(e.target.value)} />
        <Button type="submit" size="sm" className="h-9" variant="outline" loading={state?.busy} disabled={!words.trim()}>Find it</Button>
      </form>
      {state?.books?.length ? (
        <LinkGroup>
          <PeekLine>Press the one you mean.</PeekLine>
          <div className="mt-1.5 flex flex-wrap gap-3">{state.books.map((b) => <Candidate key={b.id} book={b} onAdd={() => { shelf.add(b, 'want'); done(); }} />)}</div>
        </LinkGroup>
      ) : null}
      {state?.books && !state.books.length ? <ByName shelf={shelf} title={state.asked} list="want" onDone={done} /> : null}
      {state?.failed ? (
        <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <p className={cn('m-0', WIDGET_BODY)}>The book catalogue did not answer just now.</p>
          <Button size="sm" variant="outline" onClick={() => { shelf.edit((d) => addToShelf(d, { title: state.asked }, 'want', newRowId('b'), shelf.today), 'Put a book on the shelf', `On your list to read: ${state.asked}`); done(); }}>Add it by name</Button>
        </div>
      ) : null}
    </div>
  );
};

const Candidate: React.FC<{ book: FoundBook; onAdd: () => void }> = ({ book, onAdd }) => {
  const peek = usePeek(book.id, peekWords(book));
  return (
    <button type="button" {...peek.bind} onClick={onAdd} aria-label={`Add ${peekWords(book)}`} className={cn('book-press w-16 cursor-pointer rounded-[var(--ds-radius-sm)] text-left', FOCUS_RING)}>
      <BookCover title={book.title} by={book.by[0]} cover={book.cover} size="small" />
      <span className={cn('mt-1 line-clamp-2', WIDGET_CAPTION)}>{names(book.by.slice(0, 1)) || 'Author not listed'}</span>
    </button>
  );
};
