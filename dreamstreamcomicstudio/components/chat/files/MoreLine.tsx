// What the app added to a later question by itself: passages of a file or a book that came before. A quiet line, since the
// person did not attach it; pressing it opens the place.
import React from 'react';
import { askRequest, type FileRef } from '../../../services/reader/askAbout';
import { openInReader } from '../../../services/reader/openFile';
import type { LibraryRef } from '../../../services/library/reference';
import { cn } from '../../../lib/utils';
import { Icon, iconForFile } from '../../icons';
import { COARSE_HIT_AREA } from '../../ds/layout';
import { useOpenItem } from '../library/useOpenItem';
import { FOCUS_RING, MUTED, TRANSITION } from '../studioDesign';

const LINE = cn('flex min-w-0 max-w-full basis-full items-center gap-1.5 text-start text-xs leading-4', MUTED);

const Line: React.FC<{ name: string; place?: string; more?: number; onOpen?(): void }> = ({ name, place, more = 0, onOpen }) => {
  const where = `${place ?? 'more passages'}${more > 0 ? ` and ${more} more` : ''}`;
  const words = (
    <>
      <Icon name={iconForFile(name)} className="size-3.5 shrink-0" />
      <span dir="auto" className="min-w-0 truncate">Also from {name}</span>
      <span className="max-w-[50%] shrink-0 truncate tabular-nums">{where}</span>
    </>
  );
  return onOpen ? (
    <button type="button" aria-label={`Open ${name}. Also sent: ${where}`} onClick={onOpen} className={cn(LINE, 'hover:text-[var(--ds-ink)]', TRANSITION, FOCUS_RING, COARSE_HIT_AREA)}>{words}</button>
  ) : (
    <span className={LINE}>{words}</span>
  );
};

export const FileMoreLine: React.FC<{ item: FileRef; chatId?: string }> = ({ item, chatId }) => {
  const request = askRequest(item, chatId);
  return <Line name={item.name} {...(item.label ? { place: item.label } : {})} more={(item.sent?.length ?? 1) - 1} {...(request ? { onOpen: () => void openInReader(request) } : {})} />;
};

export const LibraryMoreLine: React.FC<{ item: LibraryRef; chatId?: string }> = ({ item, chatId }) => {
  const [open, viewer] = useOpenItem();
  return (
    <>
      <Line name={item.title} {...(item.label ? { place: item.label } : {})} onOpen={() => open({ id: item.itemId, title: item.title, ...(item.at ? { at: item.at } : {}), ...(chatId ? { chatId } : {}) })} />
      {viewer}
    </>
  );
};
