// "In your book" (docs/features/comic-studio-v4.md § A book with all its parts). Two pieces:
//
//   BookPartsRow    always on the Book card: tiny pages in reading order (cover, title page, the pages as one stack,
//                   The End, back cover), the same in words, and one Change button. Its own props and ref go to that
//                   button, so a picker's trigger drops straight in (`wide`: the panel is tall, and that popover scrolls):
//                     <PicturePicker title="In your book" wide trigger={(p) => <BookPartsRow doc={doc} {...p} />} …>
//                       <BookPartsPanel doc={doc} commit={…} />
//                     </PicturePicker>
//   BookPartsPanel  what Change opens: every page in reading order (tap one to read it once it is written), a switch for
//                   each part, the maker's name, what the last page says, and the caller's own slots (who it's for, what
//                   each step costs, "Show me the pages before you draw").
//
// Every part is made by the software, so nothing here spends and nothing is coloured. The words come from
// shared/comic/bookWords.ts, the same the Director speaks from.

import React, { useId, useMemo, useRef, useState } from 'react';
import { bookOf, type ComicDoc, type Page } from '../../../shared/comic/doc';
import { closingWords, creditLinesOf, isExtrasSlot, type BookSlotKind } from '../../../shared/comic/book';
import { bookPageCount, bookPartList, bookPartsLine } from '../../../shared/comic/bookWords';
import type { BookPatch } from '../../../shared/comic/ops';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, INK, MUTED, OVERLINE, WRAP_TEXT } from '../../chat/studioDesign';
import { isRtl, nextRovingIndex } from '../../ds/roving';
import { BookNameField, ClosingField, NoCoverRow, PageNumbersRow } from '../board/BookFields';
import { PageScript } from '../board/PageScript';
import { SwitchRow } from '../board/ui';
import { GhostButton } from '../conversation/ui';
import { PagesGlyph } from '../conversation/cards/tiles';
import { PlateView } from '../timeline/PlateView';
import type { PlateKind } from '../timeline/plates';

type UrlFor = (path: string, opts?: { width?: number }) => string | undefined;

/** The paper of a tiny page: the book's own shape, a hairline round it. */
const LEAF = 'block shrink-0 overflow-hidden rounded-[3px] border border-[var(--ds-hairline)] bg-[var(--ds-surface)]';

const aspectOf = (doc: ComicDoc): string => (doc.format?.pageAspect ?? '2:3').replace(':', ' / ');

/** A software page's kind for its plate ("Previously" and the Extras included), or undefined for a cover or a page. */
const plateOf = (kind: BookSlotKind | 'pages'): PlateKind | undefined => (kind === 'pages' || kind === 'page' || kind === 'cover' ? undefined : (kind as PlateKind));

/** One tiny page: the drawn picture, the software page itself, or paper with its number (a cover: its title in lines). */
const Leaf: React.FC<{ doc: ComicDoc; kind: BookSlotKind; path?: string; n?: number; part?: number; urlFor?: UrlFor; className?: string }> = ({ doc, kind, path, n, part, urlFor, className }) => {
  const plate = plateOf(kind);
  const url = !plate && path ? urlFor?.(path, { width: 120 }) : undefined;
  return (
    <span aria-hidden className={cn(LEAF, className)} style={{ aspectRatio: aspectOf(doc) }}>
      {plate ? (
        <PlateView doc={doc} kind={plate} part={part} urlFor={urlFor ? (p) => urlFor(p, { width: 120 }) : undefined} decorative className="h-full w-full" />
      ) : url ? (
        <img src={url} alt="" className="h-full w-full object-cover" draggable={false} loading="lazy" />
      ) : kind === 'cover' ? (
        <span className="flex h-full w-full flex-col items-center bg-[var(--ds-well-strong)]" style={{ gap: '8%', paddingTop: '28%' }}>
          <span className="block rounded-full bg-[var(--ds-muted)]" style={{ height: '7%', width: '64%' }} />
          <span className="block rounded-full bg-[var(--ds-muted)] opacity-60" style={{ height: '5%', width: '42%' }} />
        </span>
      ) : (
        <span className="grid h-full w-full place-items-center text-[12px] font-semibold tabular-nums text-[var(--ds-muted)]">{n}</span>
      )}
    </span>
  );
};

export interface BookPartsRowProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  doc: ComicDoc;
  /** Signed picture addresses (the drawn cover); without it the cover is a plain tiny page. */
  urlFor?: UrlFor;
  ref?: React.Ref<HTMLButtonElement>;
}

/** The always visible row. Everything beside doc, urlFor and className goes to its one button. */
export const BookPartsRow: React.FC<BookPartsRowProps> = ({ doc, urlFor, className, ref, ...button }) => {
  const parts = bookPartList(doc);
  const line = bookPartsLine(doc);
  const lineId = useId();
  return (
    <div className={cn('min-w-0', className)} data-testid="book-parts-row">
      <div className="flex min-w-0 items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className={cn('m-0', OVERLINE)}>In your book</p>
          <div className="mt-1 flex min-w-0 items-end gap-1.5 overflow-hidden" data-testid="book-parts-pages">
            {parts.map((p) =>
              p.kind === 'pages' ? (
                <span key="pages" className="-mt-1 -mx-1 shrink-0">
                  <PagesGlyph count={bookPageCount(doc)} size={44} />
                </span>
              ) : (
                <Leaf key={p.kind} doc={doc} kind={p.kind} path={p.slots[0]?.asset?.path} urlFor={urlFor} className="mb-0.5 h-8" />
              )
            )}
          </div>
        </div>
        <GhostButton size="sm" aria-label="Change what is in your book" aria-describedby={lineId} {...button} {...(ref ? { ref } : {})} className="shrink-0">
          Change
        </GhostButton>
      </div>
      <p id={lineId} className={cn('m-0 mt-1 text-[12.5px] leading-snug', INK, WRAP_TEXT)}>
        {line}
      </p>
    </div>
  );
};

// ── The panel ────────────────────────────────────────────────────────────────

interface StripItem {
  key: string;
  kind: BookSlotKind;
  /** Under the tiny page: "Cover", "1", "The End". */
  caption: string;
  /** What a screen reader hears: "Page 1". */
  name: string;
  n?: number;
  page?: Page;
  path?: string;
  /** Which plate of a section that spans several ("Behind the pages"). */
  part?: number;
  /** Something to read or see: a written page, the cover's words, a software page. */
  opens: boolean;
}

const written = (page: Page | undefined): boolean => !!page && page.panels.length > 0;

/** Whether the pages have their words yet: before that the caller may offer "Show me the pages before you draw". */
export const pagesWritten = (doc: Pick<ComicDoc, 'pages'>): boolean => (doc.pages ?? []).some(written);

const stripItems = (doc: ComicDoc): StripItem[] =>
  bookPartList(doc).flatMap((part): StripItem[] => {
    if (part.kind !== 'pages')
      return part.slots.map((s) => ({ key: s.key, kind: s.kind, ...(s.part ? { part: s.part } : {}), caption: isExtrasSlot(s.kind) ? s.label : part.label, name: isExtrasSlot(s.kind) ? s.label : part.label, path: s.asset?.path, opens: true }));
    if (!part.slots.length)
      return Array.from({ length: bookPageCount(doc) }, (_, i) => ({ key: `blank_${i + 1}`, kind: 'page' as const, caption: String(i + 1), name: `Page ${i + 1}`, n: i + 1, opens: false }));
    return part.slots.map((s) => ({ key: s.key, kind: 'page' as const, caption: String(s.page?.n ?? ''), name: `Page ${s.page?.n ?? ''}`.trim(), n: s.page?.n, page: s.page, path: s.asset?.path, opens: written(s.page) }));
  });

/** What a tapped page shows under the strip: its script, the cover's words, or the software page large enough to read. */
const Opened: React.FC<{ doc: ComicDoc; item: StripItem; urlFor?: UrlFor }> = ({ doc, item, urlFor }) => {
  if (item.page) return <PageScript doc={doc} page={item.page} dense />;
  if (item.kind === 'cover') {
    const { title, tagline, byline, direction } = doc.cover;
    const drawn = item.path ? urlFor?.(item.path, { width: 360 }) : undefined;
    return (
      <div className="flex min-w-0 items-start gap-3">
        {drawn && <img src={drawn} alt="Your cover" className="w-24 shrink-0 rounded-[3px] border border-[var(--ds-hairline)]" draggable={false} />}
        <div className="min-w-0 space-y-1 text-[12.5px] leading-snug">
          <p className={cn('m-0 text-[14px] font-semibold', INK, WRAP_TEXT)}>{title?.trim() || doc.brief.title}</p>
          {tagline?.trim() && <p className={cn('m-0', INK, WRAP_TEXT)}>{tagline}</p>}
          {byline && <p className={cn('m-0', INK, WRAP_TEXT)}>{byline}</p>}
          {direction?.trim() && <p className={cn('m-0', MUTED, WRAP_TEXT)}>It shows: {direction}</p>}
          {!item.path && <p className={cn('m-0', MUTED)}>Not drawn yet.</p>}
        </div>
      </div>
    );
  }
  return (
    <div className="mx-auto w-full max-w-[180px] overflow-hidden rounded-[3px] border border-[var(--ds-hairline)]">
      <PlateView doc={doc} kind={plateOf(item.kind)} part={item.part} urlFor={urlFor ? (p) => urlFor(p, { width: 360 }) : undefined} className="block w-full" />
    </div>
  );
};

/** The book's pages in reading order: one tab stop, the arrows move, a press opens the page under the strip. */
const PagesStrip: React.FC<{ doc: ComicDoc; urlFor?: UrlFor }> = ({ doc, urlFor }) => {
  const items = useMemo(() => stripItems(doc), [doc]);
  const [open, setOpen] = useState<string | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const strip = useRef<HTMLUListElement>(null);
  const id = useId();
  const enabled = items.map((i) => i.opens);
  const opened = items.find((i) => i.key === open && i.opens);
  const stop = items.find((i) => i.key === focus && i.opens)?.key ?? opened?.key ?? items.find((i) => i.opens)?.key;
  const onKeyDown = (e: React.KeyboardEvent, at: number) => {
    const next = nextRovingIndex(e.key, at, enabled, isRtl(strip.current));
    if (next === null) return;
    e.preventDefault();
    setFocus(items[next].key);
    const to = strip.current?.querySelector<HTMLElement>(`[data-part="${next}"]`);
    to?.focus({ preventScroll: true });
    to?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  };
  const tile = (item: StripItem) => (
    <>
      <Leaf doc={doc} kind={item.kind} path={item.path} n={item.n} part={item.part} urlFor={urlFor} className="h-14" />
      <span className="mt-1 block truncate text-center text-[11px] leading-tight tabular-nums" style={{ maxWidth: '4.5rem' }}>{item.caption}</span>
    </>
  );
  return (
    <div className="min-w-0">
      <ul ref={strip} aria-label="Pages in reading order" className="m-0 flex min-w-0 list-none gap-1 overflow-x-auto overscroll-x-contain p-1">
        {items.map((item, i) => (
          <li key={item.key} className="shrink-0">
            {item.opens ? (
              <button
                type="button"
                data-part={i}
                tabIndex={item.key === stop ? 0 : -1}
                aria-label={item.name}
                aria-expanded={item.key === opened?.key}
                aria-controls={item.key === opened?.key ? id : undefined}
                onKeyDown={(e) => onKeyDown(e, i)}
                onClick={() => {
                  setFocus(item.key);
                  setOpen(item.key === opened?.key ? null : item.key);
                }}
                className={cn('flex min-w-[44px] flex-col items-center rounded-[6px] px-1 py-1.5 text-[var(--ds-ink)] hover:bg-[var(--ds-hover)]', item.key === opened?.key && 'bg-[var(--ds-well-strong)]', FOCUS_RING)}
              >
                {tile(item)}
              </button>
            ) : (
              <span className="flex min-w-[44px] flex-col items-center px-1 py-1.5 text-[var(--ds-muted)]">
                <span className="sr-only">{item.name}, not written yet</span>
                <span aria-hidden className="contents">
                  {tile(item)}
                </span>
              </span>
            )}
          </li>
        ))}
      </ul>
      {opened ? (
        <section id={id} aria-label={opened.name} className="mt-2 max-h-72 min-w-0 overflow-y-auto overscroll-contain rounded-xl border border-[var(--ds-hairline)] p-3">
          {opened.page && <p className={cn('m-0 mb-2', OVERLINE)}>{opened.name}</p>}
          <Opened doc={doc} item={opened} urlFor={urlFor} />
        </section>
      ) : (
        <p className={cn('m-0 mt-1 text-[11.5px] leading-snug', MUTED)}>
          {pagesWritten(doc) ? 'Tap a page to read it.' : 'Your pages are not written yet. Once they are, tap one to read it.'}
        </p>
      )}
    </div>
  );
};

export interface BookPartsPanelProps {
  doc: ComicDoc;
  /** Sends one change of the book (one key, never the whole settings); `said` names it for an Undo. */
  commit: (patch: BookPatch, said: string) => unknown;
  /** Someone who can look but not change (or while a change must wait): every control is off. */
  readOnly?: boolean;
  /** A child's account: the name field says what a shared link does with a name. */
  young?: boolean;
  /** Signed picture addresses for the drawn pages. */
  urlFor?: UrlFor;
  /** What each step costs. */
  stepsSlot?: React.ReactNode;
  /** Who it's for. */
  audienceSlot?: React.ReactNode;
  /** "Show me the pages before you draw": shown only while the pages are not written. */
  firstSlot?: React.ReactNode;
}

export const BookPartsPanel: React.FC<BookPartsPanelProps> = ({ doc, commit, readOnly, young, urlFor, stepsSlot, audienceSlot, firstSlot }) => {
  const book = bookOf(doc);
  const credits = creditLinesOf(doc).map((l) => l.text);
  const last = closingWords(doc);
  const field = { doc, commit, disabled: readOnly };
  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="book-parts-panel">
      <p role="status" className={cn('m-0 text-[13px] leading-snug', INK, WRAP_TEXT)}>
        {bookPartsLine(doc)}
      </p>
      <PagesStrip doc={doc} urlFor={urlFor} />
      <div className="-mx-2 grid min-w-0 gap-0.5" role="group" aria-label="What is in your book">
        <PageNumbersRow {...field} />
        <SwitchRow
          label="The End and credits"
          description={book.endPage && credits.length ? credits.join(' · ') : 'A last page that says who made it and who is in it'}
          checked={book.endPage}
          disabled={readOnly}
          onChange={(on) => commit({ endPage: on }, on ? `“${last}” added` : `“${last}” taken out`)}
        />
        <SwitchRow
          label="Back cover"
          description="What the story is about, in a few words"
          checked={book.backCover === 'auto'}
          disabled={readOnly}
          onChange={(on) => commit({ backCover: on ? 'auto' : 'none' }, on ? 'Back cover added' : 'Back cover taken out')}
        />
        <SwitchRow
          label="Title page"
          description="The title on a page of its own, after the cover"
          checked={book.titlePage}
          disabled={readOnly}
          onChange={(on) => commit({ titlePage: on }, on ? 'Title page added' : 'Title page taken out')}
        />
        <NoCoverRow {...field} />
      </div>
      <BookNameField {...field} young={young} />
      <ClosingField {...field} />
      <p className={cn('m-0 text-[11.5px] leading-snug', MUTED)}>These parts are free to change, now or later.</p>
      {audienceSlot}
      {!pagesWritten(doc) && firstSlot}
      {stepsSlot}
    </div>
  );
};
