// The files of the chats on this page whose words are at hand: read a moment ago, unpacked from the chat, or read again
// from the file's bytes. By the hash of the bytes, so the same file on two messages is one file.
import { MAX_FILE_WORDS_BYTES } from '../../shared/files/chatFiles';
import type { ChatAttachment } from '../chatStorage';
import { indexPassages, type PassageIndex } from '../library/passages';
import type { OutlineEntry } from '../library/text';
import type { FileRef } from '../reader/askAbout';
import { onReadAs } from '../reader/readAs';
import type { FileKey } from '../reader/types';
import type { ReadAttached } from './read';
import type { AttachedReading } from './types';
import { bytesOfDataUrl, packWords, unpackWords, type FileWords } from './words';

/** Kept with the chat up to this many characters, about 500 pages; the chat is saved whole each time it changes. */
export const KEPT_WORDS_CHARS = 400_000;
/** The last files read, ready to be searched at once. */
const MAX_AT_HAND = 12;

export interface AtHand {
  read: AttachedReading;
  words: FileWords;
  index: PassageIndex;
  outline: OutlineEntry[];
  title?: string;
  author?: string;
  /** The words packed for a request, by the room they had. */
  packed: Map<string, Promise<string>>;
}

const atHand = new Map<FileKey, AtHand>();

const watchers = new Set<() => void>();
let changes = 0;
/** For what shows places of a file: told when the words of one arrive. `handChanges` fits useSyncExternalStore. */
export const onHand = (watcher: () => void): (() => void) => {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
};
export const handChanges = (): number => changes;
/** Also for the library's items, whose words live with the library (services/library/reference.ts). */
export const tellHand = (): void => {
  changes += 1;
  watchers.forEach((w) => w());
};

export const handOf = (key: FileKey): AtHand | undefined => atHand.get(key);
/** Tests only. */
export const __dropAllAtHand = (): void => {
  atHand.clear();
  coming.clear();
};

export const putAtHand = (key: FileKey, file: Pick<ReadAttached, 'read' | 'outline' | 'title' | 'author'> & { words: FileWords }): AtHand => {
  atHand.delete(key);
  const { read, words, outline, title, author } = file;
  const entry: AtHand = { read, words, index: indexPassages(words), outline, ...(title ? { title } : {}), ...(author ? { author } : {}), packed: new Map() };
  atHand.set(key, entry);
  while (atHand.size > MAX_AT_HAND) atHand.delete(atHand.keys().next().value as FileKey);
  tellHand();
  return entry;
};

/** Its words, packed, in at most `room` characters and `bytes` unpacked. Packed once for each room. */
export const packedOf = (entry: AtHand, room: number, bytes = MAX_FILE_WORDS_BYTES): Promise<string> => {
  const key = `${room}/${bytes}`;
  let packed = entry.packed.get(key);
  if (!packed) entry.packed.set(key, (packed = packWords(entry.words, room, bytes)));
  return packed;
};

/** What stands for a file in a chat: its hash, or the attachment itself for one from before files were read. */
export const keyOf = (attachment: Pick<ChatAttachment, 'id' | 'file'>): FileKey => attachment.file?.key || `old:${attachment.id}`;

/** A file that was put on a message, and not a passage asked about in a reader, a paste, a picture or a library item. */
export const isChatFile = (a: Pick<ChatAttachment, 'kind' | 'library' | 'file'>): boolean => a.kind === 'document' && !a.library && (!a.file || a.file.part === 'whole');

/** The file itself when it is on this device: on the message, among the files kept here, or in the library's own store. */
export const bytesOf = async (attachment: Pick<ChatAttachment, 'dataUrl' | 'file'>): Promise<Blob | null> => {
  if (attachment.dataUrl) return bytesOfDataUrl(attachment.dataUrl);
  const key = attachment.file?.key;
  if (!key) return null;
  const { fileStore } = await import('../reader/fileStore');
  const kept = await fileStore.get(key).catch(() => null);
  if (kept) return kept;
  const [{ library }, { deviceStore }] = await Promise.all([import('../library/store'), import('../library/deviceStore')]);
  await library.ensure().catch(() => undefined);
  const { owner, docs } = library.state();
  const doc = docs.find((d) => d.hash === key);
  return doc && (await deviceStore.hasFile(owner, doc.id).catch(() => false)) ? library.open(doc.id).catch(() => null) : null;
};

/** A book's own file, when this device has it. */
export const bytesOfBook = async (doc: { id: string }): Promise<Blob | null> => {
  const [{ library }, { deviceStore }] = await Promise.all([import('../library/store'), import('../library/deviceStore')]);
  const { owner } = library.state();
  return (await deviceStore.hasFile(owner, doc.id).catch(() => false)) ? library.open(doc.id).catch(() => null) : null;
};

// Somebody told the reader to read a file in another way: the words at hand were taken the old way.
onReadAs(({ key, name, blob }) => {
  if (!atHand.has(key)) return;
  void import('./read')
    .then(({ readAttached }) => readAttached(blob, name, new AbortController().signal))
    .then((again) => again.words && again.key === key && putAtHand(key, { ...again, words: again.words }))
    .catch(() => undefined);
});

const coming = new Map<FileKey, Promise<AtHand | null>>();

const bring = async (attachment: ChatAttachment): Promise<AtHand | null> => {
  const key = keyOf(attachment);
  const ref: FileRef | undefined = attachment.file;
  const kept = ref?.read?.words ? await unpackWords(ref.read.words) : null;
  // All of it was kept: nothing to read again.
  if (kept && ref?.read && kept.sections.length >= kept.total) return putAtHand(key, { read: ref.read, words: kept, outline: [] });
  // A file whose words could not be taken out will not give them up now, except when only the moment was wrong.
  const hopeless = ref?.read?.state === 'wordless' || (ref?.read?.state === 'unread' && ref.read.why !== 'failed' && ref.read.why !== 'not-ready');
  const file = hopeless ? null : await bytesOf(attachment).catch(() => null);
  if (file) {
    const { readAttached } = await import('./read');
    const again = await readAttached(file, attachment.name, new AbortController().signal);
    if (again.words) return putAtHand(key, { ...again, words: again.words });
  }
  return kept && ref?.read ? putAtHand(key, { read: ref.read, words: kept, outline: [] }) : null;
};

/** Its words, brought back once however many ask. */
export const broughtBack = (attachment: ChatAttachment): Promise<AtHand | null> => {
  const key = keyOf(attachment);
  const here = atHand.get(key);
  if (here) return Promise.resolve(here);
  let on = coming.get(key);
  if (!on) {
    on = bring(attachment)
      .catch(() => null)
      .finally(() => coming.delete(key));
    coming.set(key, on);
  }
  return on;
};
