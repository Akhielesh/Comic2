// How a file gets into the library: from an address, or from the person's own device. One path for both: it lands on
// disk, is told apart by its bytes, packed only when that really makes it smaller, given room, uploaded, and settled.
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { FILE_KINDS } from '../../../shared/library/fileKinds.js';
import { settleResource } from '../../../shared/library/licence.js';
import { LIBRARY_TEXT_LIMITS, LIBRARY_WORTH_COMPRESSING, LIBRARY_WORTH_COMPRESSING_PDF } from '../../../shared/library/limits.js';
import type { LibraryAddedBy, LibraryCompression, LibraryResource, LicenceEvidence, SaveOutcome } from '../../../shared/library/types.js';
import { storable } from '../../../shared/library/plain.js';
import { logger } from '../lib/logger.js';
import { smallCover } from './cover.js';
import { epubFacts } from './epubFacts.js';
import { fetchFile, identify, NotKept, type IdentifiedFile } from './fetchFile.js';
import { libraryMaxFileBytes } from './limits.js';
import { siteAllowsPrograms } from './robots.js';
import { licenceColumns, type NewItemRow } from './rows.js';
import { addLink, clearHold, findByAddress, findByHash, folderOf, holdRoom, lapseRoom, putCover, putFile, readItem, settleItem } from './store.js';
import { gzipFile, receiveFile, TooBigError, withTempDir } from './tempFile.js';

// ── One machine: a few files arriving, two worked on at a time ───────────────

const RUNNING_MAX = 2;
const WAITING_MAX = 8;
let running = 0;
const waiting: (() => void)[] = [];

/** Take a turn, or NotKept('busy') when the queue is long already. */
export const inTurn = async <T>(work: () => Promise<T>): Promise<T> => {
  if (running >= RUNNING_MAX) {
    if (waiting.length >= WAITING_MAX) throw new NotKept('busy');
    await new Promise<void>((go) => waiting.push(go));
  } else running += 1;
  try {
    return await work();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running -= 1;
  }
};

/** Files still on their way. They wait on disk, not in a turn: a slow connection keeps nobody else from saving. */
const IN_HAND_EACH = 3;
const inHand = new Map<string, number>();

/** Count a save from its first byte to its last step; NotKept('busy') when one person, or everybody, has enough going. */
export const counted = async <T>(owner: string, work: () => Promise<T>): Promise<T> => {
  const mine = inHand.get(owner) ?? 0;
  const all = [...inHand.values()].reduce((n, m) => n + m, 0);
  // As many as can later wait for a turn, so none is turned away after it arrived.
  if (mine >= IN_HAND_EACH || all >= RUNNING_MAX + WAITING_MAX) throw new NotKept('busy');
  inHand.set(owner, mine + 1);
  try {
    return await work();
  } finally {
    const left = (inHand.get(owner) ?? 1) - 1;
    if (left > 0) inHand.set(owner, left);
    else inHand.delete(owner);
  }
};

// ── Packing ──────────────────────────────────────────────────────────────────

interface Packed {
  path: string;
  bytes: number;
  compression: LibraryCompression;
}

/** A lossless pass, kept only when it is worth it. Pictures inside a document are never touched. */
export const packFile = async (file: IdentifiedFile, dir: string): Promise<Packed> => {
  const plain: Packed = { path: file.path, bytes: file.bytes, compression: 'none' };
  const { shrinks } = FILE_KINDS[file.kind];
  if (shrinks === 'never') return plain;
  const packed = path.join(dir, 'packed.gz');
  const bytes = await gzipFile(file.path, packed);
  const least = shrinks === 'maybe' ? LIBRARY_WORTH_COMPRESSING_PDF : LIBRARY_WORTH_COMPRESSING;
  return bytes <= file.bytes * (1 - least) ? { path: packed, bytes, compression: 'gzip' } : plain;
};

/** The type a stored object is served with. A web page is stored as plain words: storage never serves it as a page. */
const storedType = (file: IdentifiedFile, compression: LibraryCompression): string => {
  if (compression === 'gzip') return 'application/gzip';
  const { mime, shrinks } = FILE_KINDS[file.kind];
  return shrinks === 'words' && file.kind !== 'rtf' ? 'text/plain' : mime;
};

// ── Keeping ──────────────────────────────────────────────────────────────────

export interface SaveOrigin {
  addedBy: LibraryAddedBy;
  chatId?: string;
  turnId?: string;
  /** It came out of a connected account. */
  connected?: boolean;
}

interface Facts {
  id: string;
  title: string;
  /** The title was the person's or the finder's, not a guess from a file name. */
  titleGiven: boolean;
  author?: string;
  language?: string;
  pageCount?: number;
  shelf?: LibraryResource['shelf'];
  sizeBytes?: number;
  url?: string;
  pageUrl?: string;
  licence?: LicenceEvidence;
}

const clip = (v: string | undefined, max: number): string | null => (v && storable(v.replace(/\s+/g, ' ').trim(), max).trim()) || null;

const rowOf = (f: Facts, origin: SaveOrigin): NewItemRow => ({
  id: f.id,
  shelf: f.shelf ?? 'document',
  title: clip(f.title, LIBRARY_TEXT_LIMITS.title) ?? 'Untitled',
  author: clip(f.author, LIBRARY_TEXT_LIMITS.author),
  language: clip(f.language, LIBRARY_TEXT_LIMITS.language),
  page_count: f.pageCount ?? null,
  file_url: f.url ?? null,
  page_url: f.pageUrl ?? null,
  ...licenceColumns(f.licence),
  added_by: origin.addedBy,
  chat_id: origin.chatId ?? null,
  turn_id: origin.turnId ?? null,
  connected: origin.connected === true
});

const outcomeOf = async (owner: string, id: string, outcome: 'kept' | 'already'): Promise<SaveOutcome> => {
  const item = await readItem(owner, id);
  if (!item) throw new Error('library item is gone right after it was saved');
  return { outcome, doc: item.doc, usage: item.usage };
};

type Settled = Awaited<ReturnType<typeof settleItem>>;

/**
 * A save broke off, or only its answer was lost. The hold lapses first, so nothing can become an item any more; then the
 * shelf says what happened. The files of an item that made it are never touched. Null when nothing was kept.
 */
const whatBecameOf = async (owner: string, hold: string, hash: string, paths: string[], err: unknown): Promise<Settled | null> => {
  await lapseRoom(owner, hold);
  const there = await findByHash(owner, hash);
  if (there?.object_path === paths[0]) return { ok: true, id: there.id };
  // An upload that ran out of time may still land. Its hold stays and names it, and a save after half an hour clears it.
  if (!(err as { timeout?: boolean } | null)?.timeout) await clearHold(owner, hold, paths);
  return there ? { ok: true, already: true, id: there.id } : null;
};

/** Pack, make room, upload and settle a file that is on disk and told apart. */
const keep = async (owner: string, file: IdentifiedFile, dir: string, facts: Facts, origin: SaveOrigin): Promise<SaveOutcome> => {
  const book = file.kind === 'epub' && file.entries ? await epubFacts(file.path, file.entries) : {};
  const cover = book.cover ? await smallCover(book.cover) : null;
  const packed = await packFile(file, dir);
  const hold = randomUUID();
  const object = `${folderOf(owner)}/${hold}.${packed.compression === 'gzip' ? 'gz' : FILE_KINDS[file.kind].ext}`;
  const picture = cover ? `${folderOf(owner)}/${hold}.cover.webp` : null;
  const paths = [object, ...(picture ? [picture] : [])];

  const room = await holdRoom(owner, hold, packed.bytes, paths);
  if (room.ok === false) throw new NotKept(room.reason, file.bytes);
  let settled: Settled;
  try {
    await putFile(object, packed.path, storedType(file, packed.compression));
    if (picture && cover) await putCover(picture, cover);
    settled = await settleItem(owner, hold, {
      ...rowOf(
        {
          ...facts,
          title: facts.titleGiven ? facts.title : book.title || facts.title,
          author: facts.author || book.author,
          language: facts.language || book.language,
          shelf: facts.shelf ?? (file.kind === 'epub' ? 'book' : 'document')
        },
        origin
      ),
      kind: file.kind,
      object_path: object,
      cover_path: picture,
      mime_type: FILE_KINDS[file.kind].mime,
      original_bytes: file.bytes,
      stored_bytes: packed.bytes,
      compression: packed.compression,
      content_hash: file.hash
    });
    if (!settled.ok || !settled.id) throw new Error('library hold lapsed before the upload finished');
  } catch (err) {
    const found = await whatBecameOf(owner, hold, file.hash, paths, err).catch((e: Error) => {
      // The database does not answer either: the hold lapses by itself, and a later save clears what it names.
      logger.warn('library_undo_failed', { message: e.message });
      return null;
    });
    if (!found) throw err;
    settled = found;
  }
  if (settled.left?.length) await clearHold(owner, hold, settled.left);
  return outcomeOf(owner, settled.id!, settled.already ? 'already' : 'kept');
};

/** Keep the address only, and say why (nothing to say when the person asked for just the link). */
const keepLink = async (owner: string, facts: Facts, origin: SaveOrigin, why?: NotKept): Promise<SaveOutcome> => {
  const added = await addLink(owner, { ...rowOf(facts, origin), original_bytes: why?.sizeBytes ?? facts.sizeBytes ?? null });
  if (!added.ok || !added.id) throw new NotKept('too-many');
  const { doc, usage } = await outcomeOf(owner, added.id, 'already');
  return doc.kept === 'link' ? { outcome: 'link', doc, ...(why ? { why: why.why } : {}), usage } : { outcome: 'already', doc, usage };
};

export interface AddressWish extends SaveOrigin {
  resource: LibraryResource;
  /** The person asked for the link and nothing more. */
  linkOnly?: boolean;
  signal?: AbortSignal;
}

/**
 * Save what is at an address: the file when it may be kept and there is room, its link otherwise. Throws NotKept only
 * when not even the link fits.
 */
export const saveFromAddress = async (owner: string, wish: AddressWish): Promise<SaveOutcome> => {
  const resource = settleResource(wish.resource);
  if (!resource) throw new NotKept('unsupported');
  const already = await findByAddress(owner, resource.url);
  if (already?.kept === 'account') return outcomeOf(owner, already.id, 'already');
  const facts: Facts = {
    id: already?.id ?? randomUUID(),
    title: resource.title,
    titleGiven: true,
    author: resource.author,
    language: resource.language,
    pageCount: resource.pageCount,
    shelf: resource.shelf,
    sizeBytes: resource.sizeBytes,
    url: resource.url,
    pageUrl: resource.pageUrl,
    licence: resource.licence
  };
  if (wish.linkOnly) return keepLink(owner, facts, wish);
  const maxBytes = libraryMaxFileBytes();
  try {
    if (!resource.licence) throw new NotKept('no-licence', resource.sizeBytes);
    if (resource.sizeBytes && resource.sizeBytes > maxBytes) throw new NotKept('too-big', resource.sizeBytes);
    return await counted(owner, async () => {
      if (wish.addedBy === 'auto' && !(await siteAllowsPrograms(resource.url, wish.signal))) throw new NotKept('refused', resource.sizeBytes);
      return withTempDir(async (dir) => {
        const file = await fetchFile({ url: resource.url, kind: resource.kind, maxBytes, dir, signal: wish.signal });
        return inTurn(() => keep(owner, file, dir, facts, wish));
      });
    });
  } catch (err) {
    if (!(err instanceof NotKept)) throw err;
    return keepLink(owner, facts, wish, err);
  }
};

export interface UploadWish extends SaveOrigin {
  body: Readable;
  /** The file's name on the person's device. */
  name: string;
  title?: string;
  author?: string;
  shelf?: LibraryResource['shelf'];
  pageCount?: number;
  signal?: AbortSignal;
}

/** Keep a file from the person's own device. There is no address to fall back on, so a refusal is thrown (NotKept). */
export const saveUpload = (owner: string, wish: UploadWish): Promise<SaveOutcome> =>
  counted(owner, () =>
    withTempDir(async (dir) => {
      const arrived = await receiveFile(wish.body, path.join(dir, 'arrived'), libraryMaxFileBytes(), wish.signal).catch((err: unknown) => {
        throw err instanceof TooBigError ? new NotKept('too-big') : err;
      });
      const title = wish.title ?? wish.name.replace(/\.[a-z0-9]{1,10}$/i, '').replace(/[_]+/g, ' ');
      return inTurn(async () =>
        keep(
          owner,
          await identify(arrived, wish.name),
          dir,
          { id: randomUUID(), title, titleGiven: Boolean(wish.title), author: wish.author, shelf: wish.shelf, pageCount: wish.pageCount },
          wish
        )
      );
    })
  );
