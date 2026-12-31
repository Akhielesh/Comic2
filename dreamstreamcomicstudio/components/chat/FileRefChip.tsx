// Words from a file that went with a message: the file's name and the place, and a press opens the file there again.
import React from 'react';
import { askHint, askRequest, type FileRef } from '../../services/reader/askAbout';
import { openInReader } from '../../services/reader/openFile';
import { cn } from '../../lib/utils';
import { Icon, iconForFile } from '../icons';
import { CLIP_TEXT, FOCUS_RING, HAIRLINE, INK, MUTED, RADIUS_CONTROL, TRANSITION } from './studioDesign';

const BOX = `flex h-14 max-w-[min(16rem,100%)] min-w-0 items-center gap-2.5 bg-[var(--ds-surface-soft)] ps-3 pe-4 text-start ${RADIUS_CONTROL} ${HAIRLINE}`;

const Words: React.FC<{ item: FileRef }> = ({ item }) => (
  <>
    <Icon name={item.part === 'quote' ? 'quote' : iconForFile(item.name)} className={cn('size-5 shrink-0', MUTED)} />
    <span className="min-w-0">
      <span dir="auto" className={cn('block text-[13px] font-medium leading-[18px]', CLIP_TEXT, INK)}>{item.title ?? item.name}</span>
      <span className={cn('block text-xs leading-4', CLIP_TEXT, MUTED)}>{askHint(item)}</span>
    </span>
  </>
);

/** In the message box, where it can still be taken off. */
export const DraftFileRef: React.FC<{ item: FileRef }> = ({ item }) => <span className={BOX}><Words item={item} /></span>;

/** On a sent message. A file that was only at hand then can no longer be opened from it. */
export const SentFileRef: React.FC<{ item: FileRef; chatId?: string }> = ({ item, chatId }) => {
  const request = askRequest(item, chatId);
  if (!request) return <DraftFileRef item={item} />;
  return (
    <button type="button" aria-label={`Open ${item.title ?? item.name}. ${askHint(item)}`} onClick={() => void openInReader(request)} className={cn(BOX, 'hover:bg-[var(--ds-raised)]', TRANSITION, FOCUS_RING)}>
      <Words item={item} />
    </button>
  );
};
