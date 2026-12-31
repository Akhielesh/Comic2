// The library's books and documents, for the whole app: one store that a page, the reader and a chat share.
//
//   signed in    the account's shelf (server/src/routes/library.ts), as last read, with opened files kept on the device
//   signed out   this device only; nothing is ever sent
//
// Nothing here runs on a timer. The shelf is read when something asks for it and what is known is old, and after a
// change. A reading place is kept on the device at once and sent when the reader closes or the tab is hidden.
import { sizeWords } from '../../shared/library/words';
import { downloadName, FILE_KINDS, sniffKind, SNIFF_BYTES, zipKind } from '../../shared/library/fileKinds';
import { settleResource } from '../../shared/library/licence';
import { LIBRARY_LIMIT_BYTES, LIBRARY_MAX_FILE_BYTES, LIBRARY_MAX_HIGHLIGHTS, LIBRARY_MAX_TAGS, LIBRARY_WORTH_COMPRESSING } from '../../shared/library/limits';
import type { HighlightAsk, LibraryDoc, LibraryDocPatch, LibraryFileKind, LibraryHighlight, LibraryResource, LibraryUsage, NotKeptReason, ReadingPlace, SaveOutcome } from '../../shared/library/types';
import { ApiError } from '../apiClient';
import { appStatus } from '../appStatus';
import { libraryApi, LibraryOffError, type FileWords, type SaveWords } from './api';
import { DEVICE_LINK, deviceStore, type ChangeRow, type KeptFile } from './deviceStore';
import { GUEST, libraryOwner, onLibraryOwner } from './owner';

export interface LibraryState {
  /** The account id, or 'guest'. */
  owner: string;
  /** False until this owner's shelf was read once, from the device or the account. */
  ready: boolean;
  /** Newest first. */
  docs: readonly LibraryDoc[];
  usage: LibraryUsage;
  /** Where new files go: the account, or only this device. */
  where: 'account' | 'device';
  /** The account could not be read; what is shown is what this device last knew. */
  behind: boolean;
  /** When the account was last read (ms). */
  readAt: number | null;
  /** The account held nothing when it last said what it holds, on this visit or an earlier one on this device. */
  wasEmpty: boolean;
  /** Things kept on this device before anybody signed in, that the account could take over (`bringIn`). */
  fromBefore: number;
}

export type LibraryEvent =
  | { type: 'refreshed' }
  | { type: 'saved' | 'changed' | 'removed' | 'place'; id: string }
  | { type: 'highlight'; id: string; highlightId: string };

/** Why a file could not be opened or kept, in words a person can read. */
export class LibraryError extends Error {
  constructor(
    public readonly why: NotKeptReason | 'link-only' | 'offline' | 'gone' | 'device-full' | 'failed',
    message: string
  ) {
    super(message);
  }
}
/** What to tell the person: the library's own sentence, or `otherwise` for anything it did not say itself. */
export const saidWhy = (err: unknown, otherwise: string): string => (err instanceof LibraryError ? err.message : otherwise);

/** Older than this, the shelf is read again when somebody comes back to it. */
export const LIBRARY_STALE_MS = 5 * 60_000;

const emptyUsage = (): LibraryUsage => ({ usedBytes: 0, heldBytes: 0, limitBytes: LIBRARY_LIMIT_BYTES, maxFileBytes: LIBRARY_MAX_FILE_BYTES, count: 0 });
const blank = (owner: string): LibraryState => ({ owner, ready: false, docs: [], usage: emptyUsage(), where: owner === GUEST ? 'device' : 'account', behind: false, readAt: null, wasEmpty: false, fromBefore: 0 });

let state = blank(libraryOwner());
const watchers = new Set<() => void>();
const listeners = new Set<(event: LibraryEvent) => void>();

const change = (next: Partial<LibraryState>, event?: LibraryEvent): void => {
  state = { ...state, ...next };
  watchers.forEach((w) => w());
  if (event) listeners.forEach((l) => l(event));
};
const onDevice = (doc: LibraryDoc): boolean => doc.kept === 'device' || doc.id.startsWith(DEVICE_LINK);
const newest = (docs: LibraryDoc[]): LibraryDoc[] => docs.sort((a, b) => b.createdAt - a.createdAt);
/** What a device-only shelf takes up. */
const countDevice = (docs: readonly LibraryDoc[]): LibraryUsage => ({ ...emptyUsage(), usedBytes: docs.reduce((n, d) => n + (d.kept === 'device' ? (d.storedBytes ?? 0) : 0), 0), count: docs.length });
const usageWith = (docs: readonly LibraryDoc[], usage?: LibraryUsage): LibraryUsage => (state.where === 'device' ? countDevice(docs) : (usage ?? state.usage));
/** The account just said how much it holds. */
const heard = (usage?: LibraryUsage): Partial<LibraryState> => {
  if (!usage) return {};
  deviceStore.noteEmpty(state.owner, !usage.count);
  return { wasEmpty: !usage.count };
};

/** Put a doc on the shelf (or its newer self in its place), in memory and on the device. */
const shelve = (doc: LibraryDoc, event: LibraryEvent, usage?: LibraryUsage): void => {
  const docs = newest([doc, ...state.docs.filter((d) => d.id !== doc.id)]);
  change({ docs, usage: usageWith(docs, usage), ...heard(usage) }, event);
  void deviceStore.putDoc(state.owner, doc);
};
const find = (id: string): LibraryDoc => {
  const doc = state.docs.find((d) => d.id === id);
  if (!doc) throw new LibraryError('gone', 'This is not in your library any more.');
  return doc;
};

// ── Whose shelf ──────────────────────────────────────────────────────────────

/** Everything asked for before the owner changed is dropped when it answers. */
let era = 0;
const still = (asked: number): void => {
  if (asked !== era) throw new LibraryError('gone', 'The active account changed.');
};

onLibraryOwner((owner) => {
  era += 1;
  reading = null;
  change(blank(owner));
});

// ── Reading the shelf ────────────────────────────────────────────────────────

let reading: Promise<void> | null = null;

const applyChanges = (docs: LibraryDoc[], waiting: readonly ChangeRow[]): LibraryDoc[] =>
  docs.map((doc) => {
    let out = doc;
    for (const c of waiting) {
      if (c.item !== doc.id) continue;
      if (c.what === 'place') {
        const place = c.body as ReadingPlace;
        if (!out.place || out.place.when < place.when) out = { ...out, place, openedAt: Math.max(out.openedAt ?? 0, place.when) };
      } else if (c.what === 'highlight') {
        const mark = c.body as LibraryHighlight;
        out = { ...out, highlights: [...out.highlights.filter((h) => h.id !== mark.id), mark].sort((a, b) => a.createdAt - b.createdAt) };
      } else if (c.what === 'unhighlight') out = { ...out, highlights: out.highlights.filter((h) => h.id !== c.body) };
      else out = patched(out, c.body as LibraryDocPatch);
    }
    return out;
  });

const read = async (): Promise<void> => {
  const asked = era;
  const { owner } = state;
  // Signed out, the device is the shelf: another tab may have put something on it.
  if (!state.ready || owner === GUEST) {
    const [docs, waiting] = await Promise.all([deviceStore.docs(owner), deviceStore.changes(owner)]);
    still(asked);
    const known = newest(applyChanges(docs, waiting));
    // An account's covers are short-lived links: the old ones are gone by now, so the set-in-type cover shows until the shelf is read.
    change({ docs: known.map((d) => (onDevice(d) || !d.cover ? d : { ...d, cover: undefined })), ready: true, wasEmpty: deviceStore.wasEmpty(owner), ...(owner === GUEST ? { usage: countDevice(known), readAt: Date.now() } : {}) }, { type: 'refreshed' });
  }
  if (owner === GUEST) return;
  try {
    await flush();
    const { items, usage } = await libraryApi.list(owner);
    still(asked);
    const waiting = await deviceStore.changes(owner);
    still(asked);
    const here = state.docs.filter(onDevice);
    change({ docs: newest([...applyChanges(items, waiting), ...here]), usage, ...heard(usage), where: 'account', behind: false, readAt: Date.now() }, { type: 'refreshed' });
    await deviceStore.replaceAccountDocs(owner, items);
    const fromBefore = (await deviceStore.docs(GUEST)).length;
    if (asked === era && fromBefore !== state.fromBefore) change({ fromBefore });
  } catch (err) {
    if (asked !== era) return;
    if (err instanceof LibraryOffError) change({ where: 'device', behind: false, readAt: Date.now(), usage: countDevice(state.docs) }, { type: 'refreshed' });
    else change({ behind: true }, { type: 'refreshed' });
  }
};

/** Read the shelf now. Two calls at once are one read. */
const refresh = (): Promise<void> => {
  if (reading) return reading;
  const mine: Promise<void> = read()
    .catch(() => undefined)
    .finally(() => {
      if (reading === mine) reading = null;
    });
  reading = mine;
  return mine;
};
/** Have the shelf at hand: reads it only when it is not known yet, or old. */
const ensure = async (): Promise<void> => {
  if (state.ready && (state.owner === GUEST || (state.readAt !== null && Date.now() - state.readAt < LIBRARY_STALE_MS))) return;
  await refresh();
};

// ── Changes the server should hear about ─────────────────────────────────────

const send = async (c: ChangeRow): Promise<void> => {
  if (c.what === 'place') await libraryApi.place(c.owner, c.item, c.body as ReadingPlace);
  else if (c.what === 'highlight') await libraryApi.highlight(c.owner, c.item, c.body as LibraryHighlight);
  else if (c.what === 'unhighlight') await libraryApi.unhighlight(c.owner, c.item, c.body as string);
  else await libraryApi.update(c.owner, c.item, c.body as LibraryDocPatch);
};

/**
 * What a refusal means for a change that waits:
 *   gone     the item is not there any more, so neither is anything to change;
 *   refused  the server will never take these words;
 *   no-room  there are too many highlights: it waits until some are removed;
 *   broken   the server failed over this one, and may do so again: the others go first;
 *   later    nobody answered, or not for this person now: everything waits.
 */
type Refusal = 'gone' | 'refused' | 'no-room' | 'broken' | 'later';
const refusal = (err: unknown): Refusal => {
  if (!(err instanceof ApiError)) return 'later';
  if (err.status === 404) return err.code === 'NOT_FOUND' ? 'gone' : 'later';
  if ([400, 413, 415, 422].includes(err.status)) return 'refused';
  if (err.status === 409) return 'no-room';
  return err.status >= 500 ? 'broken' : 'later';
};
/** So many of these in one go, and it is the server that has trouble, not a change. */
const BROKEN_MAX = 3;
/** Who was told that there is no room for highlights: once, not at every visit. */
let roomToldTo: string | null = null;
const titleOf = (c: ChangeRow): string => state.docs.find((d) => d.id === c.item)?.title ?? 'your library';

let flushing: { owner: string; done: Promise<void> } | null = null;
/** Send what is waiting. What cannot be sent now stays on the device for the next time. */
const flush = (): Promise<void> => {
  if (state.owner === GUEST) return Promise.resolve();
  const { owner } = state;
  if (flushing?.owner === owner) return flushing.done;
  const mine = {
    owner,
    done: (async () => {
      const passed = new Set<string>();
      let broken = 0;
      let room = true;
      const same = (a: ChangeRow, b: ChangeRow) => a.id === b.id && JSON.stringify([a.what, a.body]) === JSON.stringify([b.what, b.body]);
      // Asked again each time round: a change made while another is on its way goes too, and only what was sent is let go.
      for (;;) {
        const next = (await deviceStore.changes(owner)).find((c) => !passed.has(c.id) && (room || c.what !== 'highlight'));
        if (!next || state.owner !== owner) return;
        try {
          await send(next);
          if (next.what === 'highlight') roomToldTo = null;
        } catch (err) {
          const why = refusal(err);
          if (why === 'later' || state.owner !== owner) return;
          if (why === 'broken' && (broken += 1) >= BROKEN_MAX) return;
          if (why === 'broken' || why === 'no-room') {
            passed.add(next.id);
            if (why === 'no-room') {
              room = false;
              if (roomToldTo !== owner) appStatus.report('warn', `Your newest highlights in "${titleOf(next)}" are on this device only.`, { detail: (err as ApiError).message, source: 'library' });
              roomToldTo = owner;
            }
            continue;
          }
          if (why === 'refused') appStatus.report('warn', `A change to "${titleOf(next)}" could not be saved.`, { detail: (err as ApiError).message, source: 'library' });
        }
        if ((await deviceStore.changes(owner)).some((c) => same(c, next))) await deviceStore.dropChange(owner, next.id);
      }
    })().finally(() => {
      if (flushing === mine) flushing = null;
    })
  };
  flushing = mine;
  return mine.done;
};

const note = async (doc: LibraryDoc, c: Pick<ChangeRow, 'id' | 'what' | 'body'>, now: boolean): Promise<void> => {
  if (onDevice(doc) || state.owner === GUEST) return;
  await deviceStore.putChange({ owner: state.owner, item: doc.id, ...c });
  if (now) await flush();
};

if (typeof document !== 'undefined') {
  // The tab goes to the background: the place reached is sent now, not when somebody returns.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void flush();
  });
}

// ── Saving ───────────────────────────────────────────────────────────────────

const remember = <T extends SaveOutcome>(out: T): T => {
  shelve(out.doc, { type: out.outcome === 'already' ? 'changed' : 'saved', id: out.doc.id }, out.usage);
  return out;
};

const sayWhy = (err: unknown): never => {
  if (err instanceof LibraryError || err instanceof LibraryOffError || (err as Error)?.name === 'AbortError') throw err;
  if (err instanceof ApiError) {
    const why = (err.details as { why?: NotKeptReason } | undefined)?.why;
    if (why) throw new LibraryError(why, err.message);
    if (err.status === 0) throw new LibraryError('offline', 'You seem to be offline. Try again when you are connected.');
    if (err.status === 429) throw new LibraryError('busy', 'That is a lot of saving at once. Try again in a minute.');
    if (err.status < 500 && err.message) throw new LibraryError('failed', err.message);
  }
  throw new LibraryError('failed', 'This could not be saved right now. Try again in a moment.');
};

const deviceLink = (resource: LibraryResource, words: SaveWords, why?: NotKeptReason): SaveOutcome => {
  const settled = settleResource(resource);
  if (!settled) throw new LibraryError('unsupported', 'Give the address of a file, starting with https.');
  const have = state.docs.find((d) => [d.fileUrl, d.pageUrl].some((u) => u && (u === settled.url || u === settled.pageUrl)));
  if (have) return { outcome: 'already', doc: have };
  const now = Date.now();
  const doc: LibraryDoc = {
    id: `${DEVICE_LINK}${crypto.randomUUID()}`,
    shelf: settled.shelf ?? 'document',
    title: settled.title,
    ...(settled.author ? { author: settled.author } : {}),
    ...(settled.pageCount ? { pageCount: settled.pageCount } : {}),
    ...(settled.sizeBytes ? { originalBytes: settled.sizeBytes } : {}),
    ...(settled.licence ? { licence: settled.licence } : {}),
    ...(settled.pageUrl ? { pageUrl: settled.pageUrl } : {}),
    kept: 'link',
    compression: 'none',
    fileUrl: settled.url,
    addedBy: words.addedBy,
    ...(words.chatId ? { chatId: words.chatId } : {}),
    ...(words.turnId ? { turnId: words.turnId } : {}),
    ...(words.connected ? { connected: true as const } : {}),
    highlights: [],
    tags: [],
    createdAt: now,
    updatedAt: now
  };
  return remember({ outcome: 'link', doc, ...(why ? { why } : {}) });
};

/**
 * Save what is at an address: the file when it may be kept, its link otherwise (the outcome says which, and why). Signed
 * out, a browser may not fetch files from other sites, so the link is kept on this device.
 */
const save = async (resource: LibraryResource, words: SaveWords & { linkOnly?: boolean }, signal?: AbortSignal): Promise<SaveOutcome> => {
  const asked = era;
  await ensure();
  still(asked);
  if (state.where === 'device') return deviceLink(resource, words);
  try {
    const out = await libraryApi.save(state.owner, resource, words, signal);
    still(asked);
    return remember(out);
  } catch (err) {
    if (err instanceof LibraryOffError && asked === era) {
      change({ where: 'device' });
      return deviceLink(resource, words);
    }
    return sayWhy(err);
  }
};

const digest = async (bytes: ArrayBuffer): Promise<string> =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');

/** What a file is, by its bytes. The names inside a zip stand near its end; the first bytes name an EPUB's type. */
const kindOf = async (file: Blob, name: string): Promise<LibraryFileKind | null> => {
  const head = new Uint8Array(await file.slice(0, SNIFF_BYTES).arrayBuffer());
  const kind = sniffKind(head, name, file.type);
  if (kind !== 'zip') return kind;
  const latin = new TextDecoder('windows-1252');
  const start = latin.decode(head);
  const end = latin.decode(await file.slice(-512 * 1024).arrayBuffer());
  const mimetype = /^PK[\s\S]{28}mimetype[\s\S]{0,40}?(application\/[\w.+-]+)/.exec(start)?.[1]?.replace(/PK$/, '') ?? null;
  const names = new Set(['META-INF/container.xml', 'word/document.xml', 'ppt/presentation.xml', 'xl/workbook.xml'].filter((n) => end.includes(n)));
  return zipKind(names, mimetype);
};

const squeeze = async (file: Blob): Promise<Blob> => new Response(file.stream().pipeThrough(new CompressionStream('gzip'))).blob();
const unsqueeze = async (file: Blob, type: string): Promise<Blob> => {
  const out = await new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).blob();
  return out.slice(0, out.size, type);
};

const keepOnDevice = async (file: Blob, words: FileWords): Promise<SaveOutcome> => {
  const asked = era;
  const { owner } = state;
  const kind = file.size ? await kindOf(file, words.name) : null;
  if (!kind) throw new LibraryError('unsupported', 'This kind of file cannot be kept in the library.');
  const { limitBytes, maxFileBytes } = emptyUsage();
  if (file.size > maxFileBytes) throw new LibraryError('too-big', `One file can be up to ${sizeWords(maxFileBytes)}.`);
  const hash = await digest(await file.arrayBuffer());
  still(asked);
  const have = state.docs.find((d) => d.hash === hash);
  if (have) return { outcome: 'already', doc: have };
  let kept: KeptFile = { blob: file, compression: 'none' };
  if (FILE_KINDS[kind].shrinks === 'words' && typeof CompressionStream !== 'undefined') {
    const small = await squeeze(file);
    if (small.size <= file.size * (1 - LIBRARY_WORTH_COMPRESSING)) kept = { blob: small, compression: 'gzip' };
  }
  still(asked);
  if (countDevice(state.docs).usedBytes + kept.blob.size > limitBytes) throw new LibraryError('full', 'Your library is full. Remove something to make room.');
  const now = Date.now();
  const doc: LibraryDoc = {
    id: crypto.randomUUID(),
    shelf: words.shelf ?? (kind === 'epub' ? 'book' : 'document'),
    kind,
    title: words.title?.trim() || words.name.replace(/\.[a-z0-9]{1,10}$/i, '').replace(/_+/g, ' ').trim() || 'Untitled',
    ...(words.author ? { author: words.author } : {}),
    ...(words.pageCount ? { pageCount: words.pageCount } : {}),
    kept: 'device',
    mimeType: FILE_KINDS[kind].mime,
    originalBytes: file.size,
    storedBytes: kept.blob.size,
    compression: kept.compression,
    hash,
    addedBy: words.addedBy,
    ...(words.chatId ? { chatId: words.chatId } : {}),
    ...(words.turnId ? { turnId: words.turnId } : {}),
    ...(words.connected ? { connected: true as const } : {}),
    highlights: [],
    tags: [],
    createdAt: now,
    updatedAt: now
  };
  try {
    await deviceStore.putFile(owner, doc.id, kept, true);
  } catch {
    still(asked);
    throw new LibraryError('device-full', 'This device has no room left for this file.');
  }
  if (asked !== era) void deviceStore.dropFile(owner, doc.id);
  still(asked);
  return remember({ outcome: 'kept', doc });
};

/** Keep a file from the person's own device, in the account when signed in and only here otherwise. */
const addFile = async (file: Blob, words: Omit<FileWords, 'addedBy' | 'name'> & { name?: string; addedBy?: FileWords['addedBy'] } = {}, signal?: AbortSignal): Promise<SaveOutcome> => {
  const asked = era;
  await ensure();
  still(asked);
  const about: FileWords = { ...words, addedBy: words.addedBy ?? 'upload', name: words.name ?? (file as File).name ?? 'Document' };
  if (state.where === 'device') return keepOnDevice(file, about);
  if (file.size > state.usage.maxFileBytes) throw new LibraryError('too-big', `One file can be up to ${sizeWords(state.usage.maxFileBytes)}, and this one is ${sizeWords(file.size)}.`);
  try {
    const out = await libraryApi.addFile(state.owner, file, about, signal);
    still(asked);
    // The person has it here already: keep the copy, so it opens at once and without a connection.
    if (out.outcome === 'kept') void deviceStore.putFile(state.owner, out.doc.id, { blob: file, compression: 'none' }, false);
    return remember(out);
  } catch (err) {
    if (err instanceof LibraryOffError && asked === era) {
      change({ where: 'device' });
      return keepOnDevice(file, about);
    }
    return sayWhy(err);
  }
};

/** Move something kept only on this device into the account, with its place, tags and highlights. */
const moveToAccount = async (id: string): Promise<SaveOutcome> => {
  const doc = find(id);
  if (doc.kept !== 'device' || state.where !== 'account') return { outcome: 'already', doc };
  const file = await open(id);
  const out = await addFile(file, { name: downloadName(doc.title, doc.kind), title: doc.title, author: doc.author, shelf: doc.shelf, pageCount: doc.pageCount, connected: doc.connected, addedBy: 'upload' });
  await carryNotes(doc, out.doc.id);
  await forget(doc);
  return { ...out, doc: state.docs.find((d) => d.id === out.doc.id) ?? out.doc };
};
/** What a reader added to a book goes with it: highlights, place and tags. */
const carryNotes = async (from: LibraryDoc, to: string): Promise<void> => {
  for (const h of from.highlights) await putHighlight(to, h);
  if (from.place) await setPlace(to, from.place);
  const { tags } = find(to);
  const more = from.tags.filter((t) => !tags.some((have) => have.toLowerCase() === t.toLowerCase()));
  if (more.length) await update(to, { tags: [...tags, ...more].slice(0, LIBRARY_MAX_TAGS) });
  await flush();
};

/**
 * Take what was kept on this device before signing in into the account, when its person says so (on a shared computer it
 * may be somebody else's). `stayed` counts what is still where it was, because the browser no longer has its file: nothing
 * of it is dropped, and once the same file is in the library again, bringing it in adds its highlights and place to it.
 */
const bringIn = async (): Promise<{ moved: number; stayed: number }> => {
  const asked = era;
  let moved = 0;
  let stayed = 0;
  for (const doc of await deviceStore.docs(GUEST)) {
    const file = doc.kept === 'link' ? null : await deviceStore.file(GUEST, doc.id);
    still(asked);
    if (state.where !== 'account') break;
    const about = { title: doc.title, author: doc.author, shelf: doc.shelf, pageCount: doc.pageCount };
    let into: string | undefined;
    if (file) into = (await addFile(file.compression === 'gzip' ? await unsqueeze(file.blob, doc.mimeType ?? '') : file.blob, { ...about, name: downloadName(doc.title, doc.kind) })).doc.id;
    else if (doc.kept === 'link') into = (await save({ ...about, url: doc.fileUrl ?? doc.pageUrl ?? '', pageUrl: doc.pageUrl, licence: doc.licence }, { addedBy: 'address' })).doc.id;
    else into = state.docs.find((d) => doc.hash && d.hash === doc.hash)?.id;
    if (!into) {
      stayed += 1;
      continue;
    }
    still(asked);
    await carryNotes(doc, into);
    moved += 1;
    await Promise.all([deviceStore.dropDoc(GUEST, doc.id), deviceStore.dropFile(GUEST, doc.id)]);
    still(asked);
    change({ fromBefore: Math.max(0, state.fromBefore - 1) });
  }
  return { moved, stayed };
};

// ── Opening ──────────────────────────────────────────────────────────────────

const download = async (url: string, total: number | undefined, onProgress?: (percent: number) => void, signal?: AbortSignal): Promise<Blob> => {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new LibraryError('failed', 'This could not be opened right now. Try again in a moment.');
  if (!onProgress || !res.body || !total) return res.blob();
  const parts: BlobPart[] = [];
  let got = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    onProgress(Math.min(100, Math.round((got / total) * 100)));
  }
  return new Blob(parts);
};

/**
 * The file itself, whole and as it was saved. From this device when it was opened before (that works offline), else from
 * the account, and then kept here for the next time.
 */
async function open(id: string, options: { onProgress?: (percent: number) => void; signal?: AbortSignal } = {}): Promise<Blob> {
  await ensure();
  const doc = find(id);
  if (doc.kept === 'link') throw new LibraryError('link-only', 'Only the link to this is kept.');
  const { owner } = state;
  const type = doc.kind ? FILE_KINDS[doc.kind].mime : (doc.mimeType ?? 'application/octet-stream');
  let kept = await deviceStore.file(owner, id);
  if (!kept) {
    if (doc.kept === 'device') throw new LibraryError('gone', 'This device no longer has this file. Its details and your highlights are still here.');
    const asked = era;
    try {
      const link = await libraryApi.link(owner, id, options.signal);
      kept = { blob: await download(link.url, doc.storedBytes, options.onProgress, options.signal), compression: link.compression };
    } catch (err) {
      if (err instanceof LibraryError || (err as Error)?.name === 'AbortError') throw err;
      if (err instanceof ApiError && err.status === 404) throw new LibraryError('gone', 'This is not in your library any more.');
      if ((err instanceof ApiError && err.status === 0) || err instanceof TypeError) throw new LibraryError('offline', 'This is not on this device yet, so it needs a connection. Try again in a moment.');
      throw new LibraryError('failed', 'This could not be opened right now. Try again in a moment.');
    }
    still(asked);
    void deviceStore.putFile(owner, id, kept, false);
  }
  return kept.compression === 'gzip' ? unsqueeze(kept.blob, type) : kept.blob.slice(0, kept.blob.size, type);
}

/**
 * A file for a download link. Such an address belongs to this app, and a kept web page opened from it ("open in a new
 * tab") would run as part of the app; as plain bytes the browser only ever saves it.
 */
export const forDownload = (file: Blob): Blob => file.slice(0, file.size, 'application/octet-stream');

/** The file as an address for a download. Call `release` when the browser has it. */
const openUrl = async (id: string, options: { onProgress?: (percent: number) => void; signal?: AbortSignal } = {}): Promise<{ url: string; release: () => void }> => {
  const url = URL.createObjectURL(forDownload(await open(id, options)));
  return { url, release: () => URL.revokeObjectURL(url) };
};

const isOffline = async (id: string): Promise<boolean> => deviceStore.hasFile(state.owner, id);

// ── Reading place and highlights ─────────────────────────────────────────────

/** Where the reading stopped. Kept here at once; sent when the reader closes (`flush`) or the tab is hidden. */
async function setPlace(id: string, place: Omit<ReadingPlace, 'when'> & { when?: number }): Promise<void> {
  const doc = find(id);
  const next: ReadingPlace = { ...place, percent: Math.max(0, Math.min(100, place.percent)), when: place.when ?? Date.now() };
  if (doc.place && doc.place.when > next.when) return;
  shelve({ ...doc, place: next, openedAt: next.when }, { type: 'place', id });
  await note(doc, { id: `place:${id}`, what: 'place', body: next }, false);
}

/** Add a highlight or change it. Returns it as kept, with an id. */
async function putHighlight(id: string, mark: Partial<LibraryHighlight> & Pick<LibraryHighlight, 'at' | 'text'>): Promise<LibraryHighlight> {
  const doc = find(id);
  const before = mark.id ? doc.highlights.find((h) => h.id === mark.id) : undefined;
  if (!before && doc.highlights.length >= LIBRARY_MAX_HIGHLIGHTS) throw new LibraryError('too-many', 'This has as many highlights as it can hold.');
  const now = Date.now();
  const next: LibraryHighlight = { hue: 1, asked: [], createdAt: now, ...before, ...mark, id: mark.id ?? crypto.randomUUID(), updatedAt: now };
  shelve({ ...doc, highlights: [...doc.highlights.filter((h) => h.id !== next.id), next].sort((a, b) => a.createdAt - b.createdAt) }, { type: 'highlight', id, highlightId: next.id });
  await note(doc, { id: `mark:${id}:${next.id}`, what: 'highlight', body: next }, true);
  return next;
}
const removeHighlight = async (id: string, highlightId: string): Promise<void> => {
  const doc = find(id);
  shelve({ ...doc, highlights: doc.highlights.filter((h) => h.id !== highlightId) }, { type: 'highlight', id, highlightId });
  await note(doc, { id: `mark:${id}:${highlightId}`, what: 'unhighlight', body: highlightId }, true);
};
/** A highlight was asked about in a chat: it remembers where, so the answer can be found from the book. */
const linkHighlight = async (id: string, highlightId: string, ask: Omit<HighlightAsk, 'when'> & { when?: number }): Promise<void> => {
  const mark = state.docs.find((d) => d.id === id)?.highlights.find((h) => h.id === highlightId);
  if (!mark || mark.asked.some((a) => a.chatId === ask.chatId && a.turnId === ask.turnId)) return;
  await putHighlight(id, { ...mark, asked: [...mark.asked, { ...ask, when: ask.when ?? Date.now() }] });
};

// ── Changing and removing ────────────────────────────────────────────────────

const patched = (doc: LibraryDoc, p: LibraryDocPatch): LibraryDoc => {
  const { author, ...rest } = p;
  const out = { ...doc, ...rest, updatedAt: Date.now() };
  if (author !== undefined) {
    if (author) out.author = author;
    else delete out.author;
  }
  return out;
};
async function update(id: string, p: LibraryDocPatch): Promise<void> {
  const asked = era;
  find(id);
  const waiting = (await deviceStore.changes(state.owner)).find((c) => c.id === `patch:${id}`)?.body as LibraryDocPatch | undefined;
  still(asked);
  const doc = find(id);
  shelve(patched(doc, p), { type: 'changed', id });
  await note(doc, { id: `patch:${id}`, what: 'patch', body: { ...waiting, ...p } }, true);
}

/** A picture for the cover, such as a PDF's first page. */
const setCover = async (id: string, picture: Blob): Promise<void> => {
  const doc = find(id);
  if (onDevice(doc)) {
    const cover = await new Promise<string>((ok, no) => {
      const reader = new FileReader();
      reader.onload = () => ok(String(reader.result));
      reader.onerror = () => no(reader.error);
      reader.readAsDataURL(picture);
    });
    return shelve({ ...find(id), cover }, { type: 'changed', id });
  }
  const fresh = await libraryApi.cover(state.owner, id, picture);
  shelve({ ...find(id), cover: fresh.cover }, { type: 'changed', id });
};

async function forget(doc: LibraryDoc, usage?: LibraryUsage): Promise<void> {
  const { owner } = state;
  const docs = state.docs.filter((d) => d.id !== doc.id);
  change({ docs, usage: usageWith(docs, usage), ...heard(usage) }, { type: 'removed', id: doc.id });
  await Promise.all([deviceStore.dropDoc(owner, doc.id), deviceStore.dropFile(owner, doc.id)]);
  for (const c of await deviceStore.changes(owner)) if (c.item === doc.id) await deviceStore.dropChange(owner, c.id);
}

/** Take it off the shelf for good, on every device. */
const remove = async (id: string): Promise<void> => {
  const doc = find(id);
  if (onDevice(doc)) return forget(doc);
  const asked = era;
  const { usage } = await libraryApi.remove(state.owner, id).catch(sayWhy);
  still(asked);
  return forget(doc, usage);
};

/** Whether the file can go and its link stay: a person's own file has nowhere to be found again, and one kept on this
 * device only takes no room in the account. */
const canBeLink = (doc: LibraryDoc): boolean => doc.kept === 'account' && Boolean(doc.fileUrl || doc.pageUrl);
/** Let the file go and keep where it came from, with its place and highlights. */
const keepAsLink = async (id: string): Promise<void> => {
  const doc = find(id);
  if (!canBeLink(doc)) throw new LibraryError('failed', 'This came from your device, so there is no link to go back to.');
  const asked = era;
  const { item, usage } = await libraryApi.toLink(state.owner, id).catch(sayWhy);
  still(asked);
  await deviceStore.dropFile(state.owner, id);
  shelve(item, { type: 'changed', id }, usage);
};

/** The list and every highlight as a file the person can keep: the library's own part of "a copy of my data". */
const exportList = async (): Promise<Blob> => {
  await ensure();
  const items = state.docs.map(({ cover: _cover, hash: _hash, ...doc }) => doc);
  return new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), items }, null, 2)], { type: 'application/json' });
};

export const library = {
  state: (): LibraryState => state,
  /** For useSyncExternalStore: told of every change. */
  subscribe: (watcher: () => void): (() => void) => {
    watchers.add(watcher);
    return () => void watchers.delete(watcher);
  },
  /** What happened, for whoever has to act on it (the reader, a chat). */
  onEvent: (listener: (event: LibraryEvent) => void): (() => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  get: (id: string): LibraryDoc | undefined => state.docs.find((d) => d.id === id),
  ensure,
  refresh,
  flush,
  save,
  addFile,
  moveToAccount,
  bringIn,
  open,
  openUrl,
  isOffline,
  setPlace,
  putHighlight,
  removeHighlight,
  linkHighlight,
  update,
  setCover,
  remove,
  canBeLink,
  keepAsLink,
  exportList
};
