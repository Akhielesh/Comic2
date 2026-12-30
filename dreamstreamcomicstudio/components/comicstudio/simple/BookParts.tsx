// "In your book": what the comic is made of, in reading order. A small first version with the names and props of the full
// one (BookPartsRow, BookPartsPanel, pagesWritten): the Book card is written against those, so the full component takes
// this file's place as it is.

import React, { useId } from 'react';
import { bookOf, type ComicDoc } from '../../../shared/comic/doc';
import { bookSequence, isExtrasSlot, type BookSlotKind } from '../../../shared/comic/book';
import type { BookPatch } from '../../../shared/comic/ops';
import { cn } from '../../../lib/utils';
import { INK, MUTED, OVERLINE, WRAP_TEXT } from '../../chat/studioDesign';
import { SwitchRow } from '../board/ui';
import { GhostButton } from '../conversation/ui';
import { PagesGlyph } from '../conversation/cards/tiles';

type UrlFor = (path: string, opts?: { width?: number }) => string | undefined;

/** Whether the pages have their words yet. */
export const pagesWritten = (doc: Pick<ComicDoc, 'pages'>): boolean => (doc.pages ?? []).some((p) => p.panels.length > 0);

interface Part {
  kind: BookSlotKind | 'pages';
  label: string;
  path?: string;
}

/** The book's parts in reading order, its pages as one part (the number asked for while none is written). */
const partsOf = (doc: ComicDoc): Part[] => {
  const parts: Part[] = [];
  const count = doc.pages.length || Math.max(1, Math.round(doc.format.pageCount || 1));
  const pages: Part = { kind: 'pages', label: `${count} page${count === 1 ? '' : 's'}` };
  const front: ReadonlySet<BookSlotKind> = new Set<BookSlotKind>(['cover', 'title', 'previously', 'cast']);
  for (const slot of bookSequence(doc)) {
    if (!parts.includes(pages) && !front.has(slot.kind)) parts.push(pages);
    if (slot.kind === 'page' || (isExtrasSlot(slot.kind) && parts.some((p) => p.label === 'Extras'))) continue;
    parts.push({ kind: slot.kind, label: isExtrasSlot(slot.kind) ? 'Extras' : slot.label, ...(slot.asset?.path ? { path: slot.asset.path } : {}) });
  }
  if (!parts.includes(pages)) parts.push(pages);
  return parts;
};

/** "Cover, 12 pages, The End, back cover." */
const partsLine = (doc: ComicDoc): string => {
  const words = partsOf(doc).map((p, i) => (i === 0 || p.label === 'The End' ? p.label : p.label.charAt(0).toLowerCase() + p.label.slice(1)));
  return `${words.join(', ')}.${bookOf(doc).pageNumbers ? ' Page numbers on.' : ''}`;
};

const LEAF = 'grid h-8 shrink-0 place-items-center overflow-hidden rounded-[3px] border border-[var(--ds-hairline)] bg-[var(--ds-surface)]';

export interface BookPartsRowProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  doc: ComicDoc;
  /** Signed picture addresses (the drawn cover). */
  urlFor?: UrlFor;
  ref?: React.Ref<HTMLButtonElement>;
}

/** The always visible row. Everything beside doc, urlFor and className goes to its one button. */
export const BookPartsRow: React.FC<BookPartsRowProps> = ({ doc, urlFor, className, ref, ...button }) => {
  const lineId = useId();
  return (
    <div className={cn('min-w-0', className)} data-testid="book-parts-row">
      <div className="flex min-w-0 items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className={cn('m-0', OVERLINE)}>In your book</p>
          <div className="mt-1 flex min-w-0 items-end gap-1.5 overflow-hidden" data-testid="book-parts-pages" aria-hidden>
            {partsOf(doc).map((p) => {
              if (p.kind === 'pages') {
                return (
                  <span key="pages" className="-mx-1 -my-1 shrink-0">
                    <PagesGlyph count={doc.pages.length || doc.format.pageCount || 1} size={44} />
                  </span>
                );
              }
              const url = p.path ? urlFor?.(p.path, { width: 120 }) : undefined;
              return (
                <span key={p.kind} className={cn(LEAF, 'mb-1')} style={{ aspectRatio: (doc.format.pageAspect ?? '2:3').replace(':', ' / ') }}>
                  {url ? <img src={url} alt="" className="h-full w-full object-cover" draggable={false} loading="lazy" /> : <span className="block h-0.5 w-3 rounded-full bg-[var(--ds-muted)]" />}
                </span>
              );
            })}
          </div>
        </div>
        <GhostButton size="sm" aria-label="Change what is in your book" aria-describedby={lineId} {...button} {...(ref ? ({ ref } as object) : {})} className="shrink-0">
          Change
        </GhostButton>
      </div>
      <p id={lineId} className={cn('m-0 mt-1 text-[12.5px] leading-snug', INK, WRAP_TEXT)}>
        {partsLine(doc)}
      </p>
    </div>
  );
};

export interface BookPartsPanelProps {
  doc: ComicDoc;
  /** Sends one change of the book (one key, never the whole settings); `said` names it for an Undo. */
  commit: (patch: BookPatch, said: string) => unknown;
  readOnly?: boolean;
  young?: boolean;
  urlFor?: UrlFor;
  /** What each step costs. */
  stepsSlot?: React.ReactNode;
  /** Who it's for. */
  audienceSlot?: React.ReactNode;
  /** "Show me the pages before you draw": shown only while the pages are not written. */
  firstSlot?: React.ReactNode;
}

export const BookPartsPanel: React.FC<BookPartsPanelProps> = ({ doc, commit, readOnly, stepsSlot, audienceSlot, firstSlot }) => {
  const book = bookOf(doc);
  const row = (label: string, checked: boolean, patch: (on: boolean) => BookPatch) => (
    <SwitchRow label={label} checked={checked} disabled={readOnly} onChange={(on) => commit(patch(on), `${label}: ${on ? 'on' : 'off'}`)} />
  );
  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="book-parts-panel">
      <p role="status" className={cn('m-0 text-[13px] leading-snug', INK, WRAP_TEXT)}>
        {partsLine(doc)}
      </p>
      <div className="-mx-2 grid min-w-0 gap-0.5" role="group" aria-label="What is in your book">
        {row('Page numbers', !!book.pageNumbers, (on) => ({ pageNumbers: on }))}
        {row('The End and credits', book.endPage, (on) => ({ endPage: on }))}
        {row('Back cover', book.backCover === 'auto', (on) => ({ backCover: on ? 'auto' : 'none' }))}
        {row('Title page', book.titlePage, (on) => ({ titlePage: on }))}
      </div>
      <p className={cn('m-0 text-[11.5px] leading-snug', MUTED)}>These parts are free to change, now or later.</p>
      {audienceSlot}
      {!pagesWritten(doc) && firstSlot}
      {stepsSlot}
    </div>
  );
};
