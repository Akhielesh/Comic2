// Files being read while the person writes. The message box holds the attachments; this holds what is known about each one
// so far, outside the box, so a switch to another chat and back finds it done.
//
//   startReading(attachment, file)     as soon as it is attached
//   useDraftFile(id)                   for its chip: reading, then what was read
//   stillReading(attachments)          those whose words are not out yet
//   withReadings(attachments)          the attachments as the chat keeps them, once they are
import { useSyncExternalStore } from 'react';
import type { ChatAttachment } from '../chatStorage';
import type { FileRef } from '../reader/askAbout';
import { KEPT_WORDS_CHARS, putAtHand } from './hand';
import type { AttachedReading } from './types';
import { packWords } from './words';

export interface DraftFile {
  file: File;
  reading: boolean;
  /** Of a long one: how much of it has been read, in hundredths. */
  done?: number;
  /** Set when the reading is done, whatever came of it. */
  ref?: FileRef;
  /** The first page, small. */
  picture?: string;
}

const drafts = new Map<string, DraftFile>();
const stops = new Map<string, AbortController>();
const watchers = new Set<() => void>();
let changes = 0;
const tell = (): void => {
  changes += 1;
  watchers.forEach((w) => w());
};
const subscribe = (watcher: () => void): (() => void) => {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
};
const change = (id: string, next: Partial<DraftFile>): void => {
  const now = drafts.get(id);
  if (!now) return;
  drafts.set(id, { ...now, ...next });
  tell();
};

const CHIP_WIDTH = 96;
/** A file that takes longer than this says how far it is. */
const SAY_AFTER_MS = 1_500;
/** Indexing and packing a long book are both work for this page: a keystroke gets in between them. */
const breath = (): Promise<void> => new Promise((resolve) => setTimeout(resolve));

const refOf = (key: string, attachment: ChatAttachment, kind: FileRef['kind'], read: AttachedReading): FileRef => ({
  key,
  name: attachment.name,
  kind,
  part: 'whole',
  ...(attachment.file?.source ? { source: attachment.file.source } : {}),
  ...(attachment.file?.connected ? { connected: true as const } : {}),
  read
});

/** The chip is whole without it: what cannot be drawn is not. */
const showFirstPage = async (id: string, file: File, signal: AbortSignal): Promise<void> => {
  try {
    const { drawPages } = await import('./pages');
    const [first] = await drawPages(file, [1], { width: CHIP_WIDTH, signal });
    if (first && !signal.aborted) change(id, { picture: first.dataUrl });
  } catch {
    // Locked, damaged or let go of.
  }
};

const run = async (attachment: ChatAttachment, file: File, signal: AbortSignal): Promise<void> => {
  const { id } = attachment;
  // Beside the reading, so a message that goes the moment the words are out takes the picture along.
  if (/\.pdf$/i.test(attachment.name) || file.type === 'application/pdf') void showFirstPage(id, file, signal);
  try {
    const { readAttached } = await import('./read');
    const begun = Date.now();
    const out = await readAttached(file, attachment.name, signal, (share) => {
      const done = Math.floor(share * 20) * 5;
      if (done < 100 && Date.now() - begun > SAY_AFTER_MS && done !== drafts.get(id)?.done) change(id, { done });
    });
    let { read } = out;
    if (out.words) {
      // At hand before the chip says so: the send that follows finds it.
      putAtHand(out.key, { ...out, words: out.words });
      await breath();
      const words = await packWords(out.words, KEPT_WORDS_CHARS).catch(() => '');
      if (words) read = { ...read, words };
    }
    if (signal.aborted) return;
    change(id, { reading: false, ref: refOf(out.key, attachment, out.kind, read) });
  } catch {
    // Let go of, or this page could not load its reader: the file goes as it is, and the model is told.
    if (!signal.aborted) change(id, { reading: false, ref: refOf(`unread-${id}`, attachment, 'other', { state: 'unread', why: 'failed', label: 'File', size: file.size }) });
  }
};

export const startReading = (attachment: ChatAttachment, file: File): void => {
  const stop = new AbortController();
  stops.set(attachment.id, stop);
  drafts.set(attachment.id, { file, reading: true });
  tell();
  void run(attachment, file, stop.signal);
};

/** Taken off the message, or gone with it. */
export const forgetDraftFile = (id: string): void => {
  stops.get(id)?.abort();
  stops.delete(id);
  drafts.delete(id);
};

export const draftFile = (id: string): DraftFile | undefined => drafts.get(id);
export const stillReading = (attachments: readonly Pick<ChatAttachment, 'id'>[]): string[] => attachments.filter((a) => drafts.get(a.id)?.reading).map((a) => a.id);
export const withReadings = (attachments: readonly ChatAttachment[]): ChatAttachment[] =>
  attachments.map((a) => {
    const ref = drafts.get(a.id)?.ref;
    const picture = drafts.get(a.id)?.picture;
    return ref ? { ...a, file: picture && ref.read ? { ...ref, read: { ...ref.read, picture } } : ref } : a;
  });

export const useDraftFile = (id: string): DraftFile | undefined => useSyncExternalStore(subscribe, () => drafts.get(id), () => undefined);
/** The files among these that are still being read, as one string so a box redraws only when that changes. */
export const useStillReading = (attachments: readonly Pick<ChatAttachment, 'id'>[]): string => {
  const now = (): string => stillReading(attachments).join(' ');
  return useSyncExternalStore(subscribe, now, now);
};
/** Changes whenever anything is known about a file that was not before: read `draftFile` for each after it. */
export const useDraftChanges = (): number => useSyncExternalStore(subscribe, () => changes, () => changes);
