// A file on a message: its first page or its kind, its name, and how much of it was read. Pressing it opens the reader.
import React, { useMemo } from 'react';
import { Loader2 } from 'lucide-react';
import { useDraftFile } from '../../../services/chatFiles/drafts';
import type { ChatAttachment } from '../../../services/chatStorage';
import { cn } from '../../../lib/utils';
import { Icon, iconForFile } from '../../icons';
import { FOCUS_RING, HAIRLINE, INK, MUTED, RADIUS_CONTROL, TRANSITION } from '../studioDesign';
import { amountOf } from './fileWords';
import { openChatFile } from './openChatFile';

const BOX = cn('flex h-14 min-w-0 max-w-64 cursor-pointer items-center gap-2.5 bg-[var(--ds-surface-soft)] ps-3 pe-4 text-start hover:bg-[var(--ds-raised)]', RADIUS_CONTROL, HAIRLINE, TRANSITION, FOCUS_RING);

const Mark: React.FC<{ name: string; picture?: string }> = ({ name, picture }) =>
  picture ? (
    <img src={picture} alt="" className={cn('h-10 w-8 shrink-0 rounded-[var(--ds-radius-sm)] object-cover object-top', HAIRLINE)} />
  ) : (
    <Icon name={iconForFile(name)} className={cn('size-5 shrink-0', MUTED)} />
  );

const MOST = 27;
/** The end of a long name says what the file is, so the middle is what gives way. */
const Name: React.FC<{ name: string }> = ({ name }) => {
  const letters = [...name];
  const long = letters.length > MOST;
  return (
    <span className={cn('block truncate text-[length:var(--ds-text-sm)] font-medium leading-[1.125rem]', INK)} title={long ? name : undefined}>
      {long ? `${letters.slice(0, MOST - 11).join('').trimEnd()}…${letters.slice(-10).join('').trimStart()}` : name}
    </span>
  );
};

const Chip: React.FC<{ name: string; amount: string; reading?: boolean; picture?: string; onOpen(): void }> = ({ name, amount, reading = false, picture, onOpen }) => (
  <button type="button" data-chat-file="" aria-busy={reading || undefined} onClick={onOpen} className={BOX}>
    <Mark name={name} {...(picture ? { picture } : {})} />
    <span className="sr-only">{`Open ${name}. ${amount}`}</span>
    <span aria-hidden className="min-w-0" dir="auto">
      <Name name={name} />
      <span className={cn('flex min-w-0 items-center gap-1.5 text-xs leading-4', MUTED)}>
        {reading ? <Loader2 className="size-3 shrink-0 animate-spin motion-reduce:animate-none" /> : null}
        <span className="truncate">{amount}</span>
      </span>
    </span>
  </button>
);

/** In the message box, from the moment it is attached. */
export const DraftFileChip: React.FC<{ item: ChatAttachment }> = ({ item }) => {
  const draft = useDraftFile(item.id);
  const read = draft?.ref?.read ?? item.file?.read;
  const reading = draft?.reading === true;
  return (
    <Chip
      name={item.name}
      amount={reading ? (draft?.done ? `Reading, ${draft.done}%` : 'Reading') : read ? amountOf(read) : 'File'}
      reading={reading}
      picture={draft?.picture ?? read?.picture}
      onOpen={() => void openChatFile(item, draft ? { file: draft.file } : {})}
    />
  );
};

/** On a sent message. `otherwise` runs when no reader took it. */
export const SentFileChip: React.FC<{ item: ChatAttachment; chatId?: string; turnId?: string; otherwise?(): void }> = ({ item, chatId, turnId, otherwise }) => (
  <Chip
    name={item.name}
    amount={item.file?.read ? amountOf(item.file.read) : 'File'}
    picture={item.file?.read?.picture}
    onOpen={() => void openChatFile(item, { ...(chatId ? { chatId } : {}), ...(turnId ? { turnId } : {}) }).then((taken) => { if (!taken) otherwise?.(); })}
  />
);

const textOf = (address: string): string => {
  try {
    return new TextDecoder().decode(Uint8Array.from(atob(address.slice(address.indexOf(',') + 1)), (c) => c.charCodeAt(0)));
  } catch {
    return '';
  }
};

/** Words that were pasted into a message, on the message that was sent: they open like any other file. */
export const PastedChip: React.FC<{ item: ChatAttachment; chatId?: string; turnId?: string }> = ({ item, chatId, turnId }) => {
  const lines = useMemo(() => textOf(item.dataUrl).replace(/\n$/, '').split('\n').length, [item.dataUrl]);
  return (
    <Chip
      name="Pasted text"
      amount={`${lines.toLocaleString()} ${lines === 1 ? 'line' : 'lines'}`}
      onOpen={() => void openChatFile({ ...item, name: 'Pasted text.txt' }, { ...(chatId ? { chatId } : {}), ...(turnId ? { turnId } : {}) })}
    />
  );
};
