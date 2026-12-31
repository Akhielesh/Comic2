// What a request says about the files of its chat, beside the passages in the messages: each file with all of its words,
// packed, so the model can ask for the rest (read_file on the server), the bytes a script may need, and the pages of a
// scan as pictures. The server holds them for the one answer.
import type { ChatFileInput } from '../../apiTypes';
import { MAX_ALL_FILE_WORDS_BYTES, MAX_ALL_FILE_WORDS_CHARS, MAX_CHAT_FILES, MAX_FILE_WORDS_BYTES, MAX_FILE_WORDS_CHARS, plainFileName, freeFileName } from '../../shared/files/chatFiles';
import { FILE_KINDS } from '../../shared/library/fileKinds';
import type { LibraryDoc } from '../../shared/library/types';
import type { ChatTurn } from '../chatStorage';
import { pagesNamed } from '../library/compose';
import { referencesAtHand } from '../library/reference';
import type { DocText } from '../library/text';
import type { FileKey } from '../reader/types';
import { broughtBack, bytesOf, bytesOfBook, handOf, keyOf, packedOf, type AtHand } from './hand';
import { filesIn, type ChatFileOf } from './send';
import type { AttachedReading } from './types';
import { scannedOf, wholeOf } from './whole';
import { bytesOfWords, packWords } from './words';

/** An answer waits this long for the words of earlier files to come back, and not longer. */
const WAIT_MS = 6_000;
/** Earlier files whose bytes go again for a script ("now chart the second column"), all of them together, in base64. */
const AGAIN_CHARS = 2_000_000;
/** Pages of a scan that go as pictures with one question. */
export const MAX_PAGE_PICTURES = 4;
/** A page as a picture: enough to read 9 point print. */
const PAGE_WIDTH = 1_400;

type Turns = readonly ChatTurn[];

const within = <T>(work: Promise<T>, ms: number): Promise<T | null> => {
  let clock: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([work, new Promise<null>((resolve) => (clock = setTimeout(() => resolve(null), ms)))]).finally(() => clearTimeout(clock));
};

const lastAsked = (turns: Turns): ChatTurn | undefined => [...turns].reverse().find((t) => t.role === 'user');

/** A chat was opened: have the words of its newest files ready for the next question. */
export const warmFiles = async (turns: Turns): Promise<void> => {
  for (const { attachment } of filesIn(turns).slice(-5).reverse()) await broughtBack(attachment);
};

export interface PagePictures {
  key: FileKey;
  pages: number[];
  /** `data:image/jpeg` addresses, in the order of `pages`. */
  pictures: string[];
}

/** What stands for a book from the library where a file has its hash. */
const bookKey = (doc: Pick<LibraryDoc, 'id'>): FileKey => `library:${doc.id}`;
/** What is known of a book's words, as it is for a file on a message. */
const readingOf = (doc: LibraryDoc, text: DocText): AttachedReading => {
  const { scanned, wordless } = doc.kind === 'pdf' ? scannedOf(text) : { scanned: [], wordless: 0 };
  const has = text.sections.some((s) => s.text.trim());
  const pages = doc.pageCount ?? text.pageCount;
  return {
    state: has ? (wordless ? 'partly' : 'read') : wordless ? 'wordless' : 'unread',
    ...(has || wordless ? {} : { why: 'empty' as const }),
    label: doc.kind ? FILE_KINDS[doc.kind].label : 'Document',
    size: doc.originalBytes ?? 0,
    ...(pages ? { steps: { count: pages, ...(doc.kind === 'pptx' ? { one: 'slide', many: 'slides' } : { one: 'page', many: 'pages' }) } } : {}),
    ...(scanned.length ? { scanned } : {}),
    ...(wordless ? { wordless } : {})
  };
};

/**
 * Which pages without words to look at: the ones the question names; else the first ones of a scan, or the few there are
 * in a file that was just attached. The many picture pages of an illustrated book only go when they are asked for.
 */
const pagesToLookAt = (read: AttachedReading, question: string, fresh: boolean): number[] => {
  const scanned = read.scanned ?? [];
  const named = pagesNamed(question).filter((n) => scanned.includes(n));
  const unasked = read.state === 'wordless' || (fresh && scanned.length <= MAX_PAGE_PICTURES) ? scanned : [];
  return (named.length ? named : unasked).slice(0, MAX_PAGE_PICTURES);
};

/**
 * Pages without words of the files and books in question, drawn on this device, for a model that sees pictures. Of those
 * on this message; for a later question, of the newest scan.
 */
export const pagePictures = async (turns: Turns, question: string): Promise<PagePictures[]> => {
  const asked = lastAsked(turns);
  const files = filesIn(turns);
  const fresh = new Set((asked?.attachments ?? []).map((a) => keyOf(a)));
  for (const { library: ref } of asked?.attachments ?? []) if (ref) fresh.add(bookKey({ id: ref.itemId }));
  const scans: { key: FileKey; read: AttachedReading; bytes(): Promise<Blob | null> }[] = [
    ...referencesAtHand(turns).reverse().map(({ doc, text }) => ({ key: bookKey(doc), read: readingOf(doc, text), bytes: () => bytesOfBook(doc) })),
    ...files.flatMap(({ key, attachment }) => (attachment.file?.read ? [{ key, read: attachment.file.read, bytes: () => bytesOf(attachment) }] : []))
  ].filter((s) => s.read.scanned?.length);
  const mine = scans.filter((s) => fresh.has(s.key));
  const wanted = mine.length ? mine : scans.slice(-1);
  const out: PagePictures[] = [];
  let left = MAX_PAGE_PICTURES;
  for (const { key, read, bytes } of wanted) {
    const pages = pagesToLookAt(read, question, fresh.has(key)).slice(0, left);
    const file = pages.length ? await bytes().catch(() => null) : null;
    if (!file) continue;
    const { drawPages } = await import('./pages');
    const drawn = await drawPages(file, pages, { key, width: PAGE_WIDTH }).catch(() => []);
    if (!drawn.length) continue;
    out.push({ key, pages: drawn.map((d) => d.page), pictures: drawn.map((d) => d.dataUrl) });
    left -= drawn.length;
  }
  return out;
};

const inputOf = (name: string, read: AttachedReading, fresh: boolean, connected: boolean, pages?: number[]): ChatFileInput => ({
  name,
  label: read.label,
  ...(read.steps ? { steps: read.steps } : {}),
  state: read.state,
  ...(read.why ? { why: read.why } : {}),
  ...(read.wordless ? { wordless: read.wordless } : {}),
  ...(pages?.length ? { pictured: pages } : {}),
  ...(fresh ? { fresh: true as const } : {}),
  ...(connected ? { connected: true as const } : {})
});

const mimeOf = (dataUrl: string): string => /^data:([^;,]*)/.exec(dataUrl)?.[1] ?? '';

export interface FilesOfRequest {
  files: ChatFileInput[];
  /** Earlier files whose bytes go again, for a script. */
  again: { name: string; mimeType: string; dataUri: string }[];
}

/**
 * The files of the chat for one request: those of this message first, then the newest earlier ones and the library's items.
 * `room`: characters the request has left.
 */
export const filesForRequest = async (turns: Turns, { room, pictures = [], bytes }: { room: number; pictures?: readonly PagePictures[]; bytes: number }): Promise<FilesOfRequest> => {
  const asked = lastAsked(turns);
  const freshKeys = new Set((asked?.attachments ?? []).map((a) => keyOf(a)));
  const all = filesIn(turns);
  const isFresh = (f: ChatFileOf): boolean => freshKeys.has(f.key);
  const ordered = [...all.filter(isFresh), ...all.filter((f) => !isFresh(f)).reverse()].slice(0, MAX_CHAT_FILES);
  const books = referencesAtHand(turns).slice(0, Math.max(0, MAX_CHAT_FILES - ordered.length));
  if (!ordered.length && !books.length) return { files: [], again: [] };

  await within(Promise.all(ordered.map((f) => broughtBack(f.attachment))), WAIT_MS);
  let left = Math.min(MAX_ALL_FILE_WORDS_CHARS, Math.max(0, room));
  let leftBytes = MAX_ALL_FILE_WORDS_BYTES;
  const files: ChatFileInput[] = [];
  const add = async (input: ChatFileInput, pack: ((room: number, bytes: number) => Promise<string>) | null): Promise<void> => {
    const words = pack && left > 1_000 ? await pack(Math.min(MAX_FILE_WORDS_CHARS, left), Math.min(MAX_FILE_WORDS_BYTES, leftBytes)).catch(() => '') : '';
    left -= words.length;
    leftBytes -= words ? bytesOfWords(words) : 0;
    files.push(words ? { ...input, words } : input);
  };
  for (const f of ordered) {
    const entry: AtHand | undefined = handOf(f.key);
    const read: AttachedReading = entry?.read ?? f.attachment.file?.read ?? { state: 'unread', why: 'not-here', label: 'File', size: 0 };
    const input = inputOf(f.name, read, isFresh(f), f.attachment.file?.connected === true, pictures.find((p) => p.key === f.key)?.pages);
    await add(input, entry ? (chars, unpacked) => packedOf(entry, chars, unpacked) : null);
  }
  for (const { doc, text } of books) {
    const name = freeFileName(plainFileName(doc.title), (n) => files.some((f) => f.name === n));
    const fresh = Boolean(asked?.attachments?.some((a) => a.library?.itemId === doc.id));
    const sections = text.sections.filter((s) => s.text.trim());
    await add(
      inputOf(name, readingOf(doc, text), fresh, doc.connected === true, pictures.find((p) => p.key === bookKey(doc))?.pages),
      sections.length ? (chars, unpacked) => packWords({ sections, total: wholeOf(doc.kind === 'pdf' || doc.kind === 'pptx', text, sections) }, chars, unpacked) : null
    );
  }

  const again: FilesOfRequest['again'] = [];
  let roomAgain = Math.min(AGAIN_CHARS, bytes);
  for (const f of ordered) {
    const { dataUrl } = f.attachment;
    if (isFresh(f) || !dataUrl || dataUrl.length > roomAgain || again.length >= 3) continue;
    roomAgain -= dataUrl.length;
    again.push({ name: f.name, mimeType: f.attachment.mimeType || mimeOf(dataUrl), dataUri: dataUrl });
  }
  return { files, again };
};
