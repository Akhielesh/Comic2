// Every place a file can come from, to bytes (openFile.ts has the way in). Loaded with the first file that is opened.
import { downloadName } from '../../shared/library/fileKinds';
import type { LibraryDoc } from '../../shared/library/types';
import { ApiError, postForFile } from '../apiClient';
import { getChatSession, type ChatAttachment, type ChatTurn } from '../chatStorage';
import { turnCarriesConnectorData } from '../../components/chat/connectorPrivacy';
import type { DeckDraftArtifact, DocumentArtifact, FilesArtifact, ResourceBundleArtifact } from '../../apiTypes';
import { readerCaps } from './device';
import { fileStore } from './fileStore';
import { toOpenFile, tooLarge } from './identify';
import { isDeckPath } from './madeDeck';
import { madeDocument } from './madeDocument';
import { readOnce } from './readerClient';
import { ReaderError, type FileKey, type OpenFile, type OpenRequest } from './types';

export interface SourceIo {
  signal: AbortSignal;
  /** 0 to 1. */
  progress(done: number): void;
}

/** What a source gives: the bytes and, when it knows better than the request did, the name and the rest of it. */
interface Found {
  blob: Blob;
  request: OpenRequest;
  /** The name is one we made from a title or an address, not the file's own. */
  ours?: boolean;
}

const gone = (say: string): ReaderError => new ReaderError('gone', say);

// ── A data address, and base64 ───────────────────────────────────────────────

const base64Bytes = (words: string): Uint8Array<ArrayBuffer> => {
  const raw = atob(words.replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, ''));
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
};

/** `data:text/csv;base64,…` as a blob. Not through `fetch`: that is a connection the page's policy may refuse. */
export const dataUrlBlob = (address: string): Blob | null => {
  const comma = address.indexOf(',');
  if (!address.startsWith('data:') || comma === -1) return null;
  const head = address.slice(5, comma);
  try {
    const body = address.slice(comma + 1);
    const bytes = /;base64$/i.test(head) ? base64Bytes(decodeURIComponent(body)) : new TextEncoder().encode(decodeURIComponent(body));
    return new Blob([bytes], { type: head.replace(/;base64$/i, '').split(';')[0] || 'text/plain' });
  } catch {
    return null;
  }
};

// ── A chat ───────────────────────────────────────────────────────────────────

const turnOf = async (chatId: string, turnId: string): Promise<ChatTurn> => {
  const turn = (await getChatSession(chatId))?.turns.find((t) => t.id === turnId);
  if (!turn) throw gone('The message this file was on is not on this device any more.');
  return turn;
};

const fromAttachment = async (request: OpenRequest, source: { chatId: string; turnId: string; attachmentId: string }, io: SourceIo): Promise<Found> => {
  const attachment: ChatAttachment | undefined = (await turnOf(source.chatId, source.turnId)).attachments?.find((a) => a.id === source.attachmentId);
  if (!attachment) throw gone('This file is not on the message any more.');
  // A book or document brought from the library: open that, not the passages the message carries.
  if (attachment.library) {
    try {
      return await fromLibrary(request, attachment.library.itemId, io);
    } catch (error) {
      if (io.signal.aborted || !attachment.dataUrl) throw error;
    }
  }
  const { file } = attachment;
  const known: OpenRequest = { ...request, name: request.name || attachment.name, mime: request.mime ?? attachment.mimeType, ...(file?.connected ? { connected: true as const } : {}) };
  // One too large to travel with the message stayed on this device, or went to the library (services/chatFiles/keep.ts).
  const blob = dataUrlBlob(attachment.dataUrl) ?? (file ? await fileStore.get(file.key) : null);
  if (blob) return { blob, request: known };
  const kept = file ? await inLibrary((doc) => doc.hash === file.key) : undefined;
  if (kept) return fromLibrary(known, kept.id, io);
  throw gone('This file was not kept with the message. Attach it again to open it.');
};

const fromMade = async (asked: OpenRequest, source: { chatId: string; turnId: string; name: string }, signal?: AbortSignal): Promise<Found> => {
  const turn = await turnOf(source.chatId, source.turnId);
  // Made from a connected account, as a file on a message says of itself: whoever asks for it need not know.
  const fromAccount = turnCarriesConnectorData(turn) || (turn.variants ?? []).some((v) => v.connectorData === true);
  const request: OpenRequest = { ...asked, ...(fromAccount ? { connected: true as const } : {}) };
  const shown = turn.variants?.[typeof turn.activeVariant === 'number' ? turn.activeVariant : (turn.variants?.length ?? 0) - 1];
  // The answer that is shown first, then the others: a link in an older one still finds its file.
  const cards = [shown?.artifacts, turn.artifacts, ...(turn.variants ?? []).map((v) => v.artifacts)].flatMap((a) => a ?? []);
  for (const card of cards) {
    if (card.type === 'files') {
      const file = (card.data as FilesArtifact | undefined)?.files?.find((f) => f.name === source.name);
      const blob = file ? dataUrlBlob(file.dataUri) : null;
      if (file && blob) return { blob, request: { ...request, name: request.name || nameOf(file.name), mime: request.mime ?? file.mimeType } };
    } else if (card.type === 'resource_bundle') {
      const file = (card.data as ResourceBundleArtifact | undefined)?.files?.find((f) => f.name === source.name);
      if (file) return { blob: new Blob([file.content], { type: 'text/plain' }), request: { ...request, name: request.name || nameOf(file.name) } };
    } else if (card.type === 'document' && card.data) {
      const { name, words } = madeDocument(card.data as DocumentArtifact);
      if (name === source.name) return { blob: new Blob([words], { type: 'text/markdown' }), request: { ...request, name: request.name || name } };
    } else if (card.type === 'deck_draft' && card.data && isDeckPath(source.name, (card.data as DeckDraftArtifact).draftId)) {
      const { deckFileAgain } = await import('../../components/chat/artifacts/deck/deckAgain');
      const blob = await deckFileAgain(card.data as DeckDraftArtifact, signal);
      if (blob) return { blob, request: { ...request, name: request.name || nameOf(source.name) } };
    }
  }
  throw gone('This file is not in the answer any more.');
};

const nameOf = (path: string): string => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

// ── The library ──────────────────────────────────────────────────────────────

const aboutDoc = (doc: LibraryDoc): NonNullable<OpenRequest['about']> => ({
  title: doc.title,
  ...(doc.author ? { author: doc.author } : {}),
  ...(doc.pageUrl ? { pageUrl: doc.pageUrl } : {}),
  ...(doc.licence ? { licence: doc.licence } : {}),
  ...(doc.cover ? { coverUrl: doc.cover } : {})
});

/** The first of the person's items that is this one, when it holds a file. */
async function inLibrary(is: (doc: LibraryDoc) => boolean): Promise<LibraryDoc | undefined> {
  const { library } = await import('../library');
  await library.ensure().catch(() => undefined);
  return library.state().docs.find((doc) => doc.kept !== 'link' && is(doc));
}

async function fromLibrary(request: OpenRequest, itemId: string, io: SourceIo): Promise<Found> {
  const { library, LibraryError } = await import('../library');
  await library.ensure();
  const doc = library.get(itemId);
  if (!doc) throw gone('This is not in your library any more.');
  const found = (blob: Blob): Found => ({
    blob,
    request: {
      ...request,
      name: request.name || downloadName(doc.title, doc.kind),
      source: { from: 'library', itemId },
      about: { ...aboutDoc(doc), ...request.about },
      ...(doc.connected ? { connected: true as const } : {})
    },
    ours: true
  });
  if (doc.kept === 'link') {
    // No file is kept, only where it can be read: read it from there.
    if (!doc.fileUrl) throw gone(doc.pageUrl ? 'Only the link to this is in your library. Open its page to read it.' : 'Only the title of this is in your library.');
    const { blob } = await fetchLink(doc.fileUrl, io);
    return found(blob);
  }
  try {
    return found(await library.open(itemId, { signal: io.signal, onProgress: (percent) => io.progress(percent / 100) }));
  } catch (error) {
    if (!(error instanceof LibraryError)) throw error;
    throw new ReaderError(error.why === 'offline' ? 'offline' : error.why === 'gone' ? 'gone' : 'failed', error.message);
  }
}

// ── A mail ───────────────────────────────────────────────────────────────────

const fromEmail = async (request: OpenRequest, source: { connectionId: string; messageId: string; attachmentId: string }, io: SourceIo): Promise<Found> => {
  const { fetchAttachment } = await import('../emailApi');
  let words: string;
  try {
    words = (await fetchAttachment(source.connectionId, source.messageId, source.attachmentId)).data;
  } catch (error) {
    throw fetchTrouble(error, 'This attachment could not be fetched from your mail. Try again in a moment.');
  }
  io.signal.throwIfAborted();
  if (!words) throw new ReaderError('empty');
  return { blob: new Blob([base64Bytes(words)], { type: request.mime ?? '' }), request: { ...request, connected: true } };
};

// ── An address ───────────────────────────────────────────────────────────────

/** Why the server would not or could not fetch it, as the reader says it. */
const fetchTrouble = (error: unknown, otherwise: string): unknown => {
  if (error instanceof ReaderError || (error as Error | null)?.name === 'AbortError') return error;
  if (!(error instanceof ApiError)) return new ReaderError(typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'failed', undefined);
  // The route's own sentence, when it has one (server/src/routes/files.ts).
  const said = error.code && error.message ? error.message : undefined;
  switch (error.status) {
    case 0:
      return new ReaderError('offline');
    case 401:
      return new ReaderError('refused', 'Sign in to open files from the web here.');
    case 403:
    case 451:
      return new ReaderError('refused', said);
    case 404:
    case 410:
      return new ReaderError('gone', said);
    case 413:
      return new ReaderError('too-large', said);
    case 415:
    case 422:
      return new ReaderError('unsupported', said);
    case 429:
      return new ReaderError('failed', said ?? 'Too many files were opened just now. Wait a minute and try again.');
    case 408:
    case 504:
      return new ReaderError('slow', said);
    default:
      return new ReaderError('failed', said ?? otherwise);
  }
};

/** The file's own name, from the header that carries one (RFC 6266), or the end of its address. */
export const linkName = (url: string, disposition: string | null): string => {
  const wide = /filename\*\s*=\s*(?:UTF-8|ISO-8859-1)?'[^']*'([^;]+)/i.exec(disposition ?? '')?.[1];
  const plain = /filename\s*=\s*(?:"([^"]+)"|([^;]+))/i.exec(disposition ?? '');
  const last = (() => {
    try {
      return new URL(url).pathname.split('/').filter(Boolean).pop() ?? '';
    } catch {
      return '';
    }
  })();
  const decoded = (words: string): string => {
    try {
      return decodeURIComponent(words);
    } catch {
      return words;
    }
  };
  return nameOf(wide ? decoded(wide.trim()) : (plain?.[1] ?? plain?.[2]?.trim() ?? decoded(last))).slice(0, 200);
};

/** All of a response, counted while it comes and stopped at the limit. */
const readAll = async (res: Response, io: SourceIo): Promise<Blob> => {
  const { fileBytes } = readerCaps();
  const said = Number(res.headers.get('Content-Length'));
  if (said > fileBytes) {
    void res.body?.cancel().catch(() => undefined);
    throw tooLarge(said);
  }
  const type = res.headers.get('Content-Type')?.split(';')[0] ?? '';
  if (!res.body) return res.blob();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let got = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    got += value.length;
    if (got > fileBytes) {
      void reader.cancel().catch(() => undefined);
      throw tooLarge(got);
    }
    parts.push(value as Uint8Array<ArrayBuffer>);
    if (said > 0) io.progress(Math.min(1, got / said));
  }
  return new Blob(parts, { type });
};

const fetchLink = async (url: string, io: SourceIo): Promise<{ blob: Blob; name: string }> => {
  if (!/^https?:\/\//i.test(url)) throw new ReaderError('unsupported', 'Only files at a web address can be opened here.');
  const kept = await fileStore.byLink(url);
  if (kept) return kept;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new ReaderError('offline');
  try {
    const res = await postForFile('/api/files/open', { url }, { signal: io.signal });
    return { blob: await readAll(res, io), name: linkName(url, res.headers.get('Content-Disposition')) };
  } catch (error) {
    // The connection broke off while the file was coming.
    if (error instanceof TypeError) throw new ReaderError('offline');
    throw fetchTrouble(error, 'This file could not be fetched just now. Try again in a moment.');
  }
};

const fromLink = async (request: OpenRequest, url: string, io: SourceIo): Promise<Found> => {
  // The copy in the person's library comes first: it is theirs, it opens offline, and its highlights are there.
  const { library } = await import('../library');
  const doc = library.state().ready ? library.state().docs.find((d) => d.kept !== 'link' && (d.fileUrl === url || d.pageUrl === url)) : undefined;
  if (doc) {
    try {
      return await fromLibrary(request, doc.id, io);
    } catch (error) {
      if (io.signal.aborted) throw error;
      // It is there but cannot be read just now: the address may still answer.
    }
  }
  const { blob, name } = await fetchLink(url, io);
  return { blob, request: { ...request, name: request.name || name || 'Document' }, ours: true };
};

// ── Inside a zip ─────────────────────────────────────────────────────────────

/** Files open now, newest last: what is inside a zip is read from the zip that is open. */
const open = new Map<FileKey, { blob: Blob; depth: number; connected: boolean }>();
const OPEN = 6;
const remember = (file: OpenFile): void => {
  const depth = file.source.from === 'zip' ? (open.get(file.source.parent)?.depth ?? 0) + 1 : 0;
  open.delete(file.key);
  open.set(file.key, { blob: file.blob, depth, connected: file.request.connected === true });
  for (const key of open.keys()) if (open.size > OPEN) open.delete(key);
};

/** A file that is open now, and how many zips deep it lies: for its neighbours (the captions beside a film) and its list. */
export const openNow = (key: FileKey): { readonly blob: Blob; readonly depth: number } | null => open.get(key) ?? null;

const fromZip = async (request: OpenRequest, source: { parent: FileKey; path: string }, io: SourceIo): Promise<Found> => {
  const parent = open.get(source.parent);
  const blob = parent?.blob ?? (await fileStore.get(source.parent));
  if (!blob) throw gone('Open the zip file again, then choose the file inside it.');
  if ((parent?.depth ?? 0) + 1 > readerCaps().zipDepth) throw new ReaderError('unsupported', 'This file is inside a zip inside another zip. Unpack it on your device, then open it here.');
  let bytes: Uint8Array;
  try {
    bytes = await readOnce(blob, 'zip-file', { path: source.path }, { signal: io.signal });
  } catch (error) {
    // A password for a zip cannot be typed here, so the reader must not ask for one.
    if (error instanceof ReaderError && error.trouble === 'password') throw new ReaderError('unsupported', 'The files in this zip are locked with a password. Unpack it on your device, then open them here.');
    throw error;
  }
  return { blob: new Blob([bytes as Uint8Array<ArrayBuffer>]), request: { ...request, name: request.name || nameOf(source.path), ...(parent?.connected ? { connected: true as const } : {}) } };
};

// ── All of them ──────────────────────────────────────────────────────────────

const find = async (request: OpenRequest, io: SourceIo): Promise<Found> => {
  const { source } = request;
  // Bytes at hand are the file, wherever they came from; a mail stays private.
  if (request.blob) return { blob: request.blob, request: { ...request, name: request.name || 'Document', ...(source.from === 'email' ? { connected: true as const } : {}) } };
  switch (source.from) {
    case 'attachment':
      return fromAttachment(request, source, io);
    case 'made':
      return fromMade(request, source, io.signal);
    case 'library':
      return fromLibrary(request, source.itemId, io);
    case 'email':
      return fromEmail(request, source, io);
    case 'link':
      return fromLink(request, source.url, io);
    case 'zip':
      return fromZip(request, source, io);
    case 'bytes':
      throw gone('This file is not here any more. Choose it again to open it.');
  }
};

/** The whole way: found, checked, known. Throws a `ReaderError`, or an AbortError when it was let go of. */
export const readyFile = async (request: OpenRequest, io: SourceIo): Promise<OpenFile> => {
  const found = await find(request, io);
  io.signal.throwIfAborted();
  const file = await toOpenFile(found.blob, found.request, { ours: found.ours });
  io.signal.throwIfAborted();
  remember(file);
  // For the next time, and for a day without a connection. A mail's file is fetched again instead of lying here.
  if (file.source.from === 'link' && !file.request.connected) void fileStore.keep(file.key, found.blob, { name: file.name, url: file.source.url });
  return file;
};
