// The free settings of the book that the Pages tab and the parts panel (simple/BookParts.tsx) both offer: page numbers,
// the maker's name, what the last page says, and a book without a cover (docs/features/comic-studio-v4.md § A book with
// all its parts). Each sends only the key it changes, never the whole settings, so the parts nobody touched go on
// following the comic by themselves. Free, one Undo each (the caller's).

import React from 'react';
import { BOOK_NAME_MAX, bookOf, type ComicDoc } from '../../../shared/comic/doc';
import { authorPatch, bookHasCover, closingWords } from '../../../shared/comic/book';
import { numberable, pageNumbersShown } from '../../../shared/comic/composition/designs';
import type { BookPatch } from '../../../shared/comic/ops';
import { Segmented } from '../../ds/Segmented';
import { FIELD } from '../../chat/studioDesign';
import { SwitchRow, cx } from './ui';

/** Sends one change of the book; `said` is what a toast or a status line says about it. */
export type BookCommit = (patch: BookPatch, said: string) => unknown;

interface BookFieldProps {
  doc: ComicDoc;
  commit: BookCommit;
  disabled?: boolean;
  className?: string;
}

/** Only for a comic whose pages can carry a number (not a webtoon, a strip or a handmade book). */
export const PageNumbersRow: React.FC<BookFieldProps> = ({ doc, commit, disabled, className }) =>
  numberable(doc) ? (
    <SwitchRow
      className={className}
      label="Page numbers"
      description="In the bottom corner of every page"
      checked={pageNumbersShown(doc)}
      disabled={disabled}
      onChange={(on) => commit({ pageNumbers: on }, on ? 'Page numbers on' : 'Page numbers off')}
    />
  ) : null;

/** A book that starts with page 1. The switch reads as S3 names it: on means no cover. */
export const NoCoverRow: React.FC<BookFieldProps> = ({ doc, commit, disabled, className }) => {
  const none = !bookHasCover(doc);
  const drawn = !!doc.cover?.render?.asset?.path;
  return (
    <SwitchRow
      className={className}
      label="No cover"
      description={drawn ? 'Your cover is kept, and left out of the book' : 'The book starts with page 1, and no cover is drawn'}
      checked={none}
      disabled={disabled}
      onChange={(on) => commit({ cover: on ? 'none' : null }, on ? 'The book has no cover' : 'The book has a cover again')}
    />
  );
};

/** Where the maker's name shows, or how to make it show. */
export const nameNote = (doc: ComicDoc, young = false): string => {
  if (young) return 'First name or a pen name. It prints in your book. A shared link does not show it.';
  const book = bookOf(doc);
  if (!book.titlePage && !book.endPage) return `It prints once the title page or “${closingWords(doc)}” is on.`;
  const where = [book.titlePage ? 'on the title page' : '', book.endPage ? 'in the credits' : ''].filter(Boolean).join(' and ');
  return `Your name or a pen name. It prints ${where}.`;
};

/**
 * The maker's name. Kept when the field loses focus, on Enter, and when the panel around it closes with the words still
 * in it (a press outside a popover takes the field away before it can lose focus); Escape puts the old name back.
 */
export const BookNameField: React.FC<BookFieldProps & { young?: boolean }> = ({ doc, commit, disabled, className, young }) => {
  const id = React.useId();
  const now = doc.book?.author ?? '';
  const [draft, setDraft] = React.useState<string | null>(null);
  const keep = () => {
    if (draft === null) return;
    setDraft(null);
    const patch = authorPatch(doc, draft.trim() || null);
    if ((patch.author ?? '') === now) return;
    commit(patch, patch.author ? `The book is by ${patch.author}` : 'Your name is off the book');
  };
  const latest = React.useRef(keep);
  React.useEffect(() => {
    latest.current = keep;
  });
  React.useEffect(() => () => latest.current(), []);
  return (
    <div className={cx('min-w-0', className)}>
      <label htmlFor={id} className="mb-1 block text-[12px] font-medium text-[var(--ds-ink)]">
        Your name
      </label>
      <input
        id={id}
        type="text"
        value={draft ?? now}
        placeholder={young ? 'A first name or a pen name' : 'Your name or a pen name'}
        maxLength={BOOK_NAME_MAX}
        disabled={disabled}
        autoComplete="off"
        aria-describedby={`${id}-n`}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={keep}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault();
            keep();
          } else if (e.key === 'Escape' && draft !== null) {
            e.stopPropagation();
            setDraft(null);
          }
        }}
        className={cx('min-h-[36px] w-full px-3 text-base sm:text-[13.5px] coarse:min-h-[44px] coarse:text-base', FIELD)}
      />
      <p id={`${id}-n`} className="mt-1 text-[11.5px] leading-snug text-[var(--ds-muted)] [overflow-wrap:anywhere]">
        {nameNote(doc, young)}
      </p>
    </div>
  );
};

type Closing = 'the_end' | 'to_be_continued';
const CLOSINGS: { value: Closing; label: string }[] = [
  { value: 'the_end', label: 'The End' },
  { value: 'to_be_continued', label: 'To be continued' }
];

export const ClosingField: React.FC<BookFieldProps> = ({ doc, commit, disabled, className }) => {
  const now: Closing = doc.book?.closing === 'to_be_continued' ? 'to_be_continued' : 'the_end';
  return (
    <div className={cx('min-w-0', className)}>
      <p className="mb-1 text-[12px] font-medium text-[var(--ds-ink)]">Last page says</p>
      <Segmented<Closing>
        label="Last page says"
        size="sm"
        value={now}
        disabled={disabled}
        options={CLOSINGS}
        onChange={(next) => {
          if (next !== now) commit({ closing: next === 'to_be_continued' ? next : null }, `The last page says “${next === 'to_be_continued' ? 'To be continued' : 'The End'}”`);
        }}
      />
    </div>
  );
};
