// A library item on a message: what went with it, named. In the message box it can be taken off again; on a sent message
// it opens the book where the words came from.
import React from 'react';
import { BookOpen, BookText } from 'lucide-react';
import { referenceHint, type LibraryRef } from '../../../services/library/reference';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, HAIRLINE, INK, MUTED, RADIUS_CONTROL, TRANSITION } from '../studioDesign';
import { useOpenItem } from './useOpenItem';

const BOX = `flex h-14 max-w-[min(16rem,100%)] min-w-0 items-center gap-2.5 bg-[var(--ds-surface-soft)] pl-3 pr-4 text-left ${RADIUS_CONTROL} ${HAIRLINE}`;

const Words: React.FC<{ item: LibraryRef }> = ({ item }) => (
  <span className="min-w-0">
    <span className={cn('block truncate text-[13px] font-medium leading-[18px]', INK)}>{item.title}</span>
    <span className={cn('block truncate text-xs leading-4', MUTED)}>{referenceHint(item)}</span>
  </span>
);

/** In the message box. */
export const DraftReference: React.FC<{ item: LibraryRef }> = ({ item }) => (
  <span className={BOX}>
    <BookText aria-hidden className={cn('size-5 shrink-0', MUTED)} />
    <Words item={item} />
  </span>
);

/** On a sent message. */
export const SentReference: React.FC<{ item: LibraryRef; chatId?: string }> = ({ item, chatId }) => {
  const [open, viewer] = useOpenItem();
  return (
    <>
      <button
        type="button"
        aria-label={`Open ${item.title}. ${referenceHint(item)}`}
        onClick={() => open({ id: item.itemId, title: item.title, ...(item.at ? { at: item.at } : {}), ...(item.highlightId ? { highlightId: item.highlightId } : {}), ...(chatId ? { chatId } : {}) })}
        className={cn(BOX, 'cursor-pointer hover:bg-[var(--ds-raised)]', TRANSITION, FOCUS_RING)}
      >
        <BookOpen aria-hidden className={cn('size-5 shrink-0', MUTED)} />
        <Words item={item} />
      </button>
      {viewer}
    </>
  );
};
