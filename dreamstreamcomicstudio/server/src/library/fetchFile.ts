// Fetch one file from an address into a temporary folder, or say why it cannot be kept. Only https, only public hosts,
// checked again on every redirect (ai/tools/mcpClient.ts); never past a sign-in, a paywall or a refusal.
import path from 'node:path';
import { Readable } from 'node:stream';
import type { ReadableStream as NodeWebStream } from 'node:stream/web';
import { FILE_KINDS, sniffKind, zipKind } from '../../../shared/library/fileKinds.js';
import type { LibraryFileKind, NotKeptReason } from '../../../shared/library/types.js';
import { fetchPublicUrl } from '../ai/tools/mcpClient.js';
import { LIBRARY_USER_AGENT } from './robots.js';
import { readRange, receiveFile, TooBigError, type ArrivedFile } from './tempFile.js';
import { readZipEntry, zipEntries, type ZipEntry } from './zipFile.js';

export const FETCH_TIMEOUT_MS = 60_000;

export class NotKept extends Error {
  constructor(
    public readonly why: NotKeptReason,
    public readonly sizeBytes?: number
  ) {
    super(why);
  }
}

export interface IdentifiedFile extends ArrivedFile {
  kind: LibraryFileKind;
  entries?: Map<string, ZipEntry>;
}

/** What an arrived file is, by its bytes. Throws NotKept('unsupported') for anything the library cannot hold. */
export const identify = async (file: ArrivedFile, name = '', declared = ''): Promise<IdentifiedFile> => {
  const first = file.bytes ? sniffKind(file.head, name, declared) : null;
  if (first && first !== 'zip') return { ...file, kind: first };
  const entries = first === 'zip' ? await zipEntries(file.path) : null;
  if (entries) {
    const mimetype = await readZipEntry(file.path, entries.get('mimetype'), 256);
    const kind = zipKind(new Set(entries.keys()), mimetype?.toString('latin1') ?? null);
    if (kind) return { ...file, kind, entries };
  }
  throw new NotKept('unsupported', file.bytes);
};

/** A page that asks for a sign-in or a payment instead of showing the work. A tag is read up to the next "<", never past it. */
const LOCKED_PAGE = /<input\b[^<>]*\btype\s*=\s*["']?password\b|"isAccessibleForFree"\s*:\s*"?false/i;

/** A site that says no: it wants a sign-in, a payment, or no visit from a program. */
export const LOCKED_STATUS: ReadonlySet<number> = new Set([401, 402, 403, 405, 407, 429, 451]);

const fileName = (address: string): string => {
  const last = new URL(address).pathname.split('/').pop() ?? '';
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
};

export interface FetchWish {
  url: string;
  /** What the caller believes it is. A web page is only kept when a page was expected. */
  kind?: LibraryFileKind;
  maxBytes: number;
  dir: string;
  signal?: AbortSignal;
}

export const fetchFile = async ({ url, kind, maxBytes, dir, signal }: FetchWish): Promise<IdentifiedFile> => {
  const limit = AbortSignal.any([AbortSignal.timeout(FETCH_TIMEOUT_MS), ...(signal ? [signal] : [])]);
  let res: Response;
  try {
    res = await fetchPublicUrl(url, {
      headers: { 'User-Agent': LIBRARY_USER_AGENT, Accept: `${kind ? `${FILE_KINDS[kind].mime}, ` : ''}application/pdf, application/epub+zip, */*;q=0.5` },
      signal: limit
    });
  } catch {
    throw new NotKept('unreachable');
  }
  const drop = async (why: NotKeptReason, size?: number): Promise<never> => {
    await res.body?.cancel().catch(() => undefined);
    throw new NotKept(why, size);
  };
  if (LOCKED_STATUS.has(res.status)) return drop('refused');
  if (!res.ok || !res.body) return drop('unreachable');
  const declaredBytes = Number(res.headers.get('content-length')) || 0;
  if (declaredBytes > maxBytes) return drop('too-big', declaredBytes);
  const declared = res.headers.get('content-type') ?? '';
  const pageExpected = kind === 'html' || /\.html?$/i.test(new URL(url).pathname);
  if (!pageExpected && /^\s*(?:text\/html|application\/xhtml)/i.test(declared)) return drop('not-a-file');

  let file: ArrivedFile;
  try {
    file = await receiveFile(Readable.fromWeb(res.body as unknown as NodeWebStream<Uint8Array>), path.join(dir, 'arrived'), maxBytes, limit);
  } catch (err) {
    if (err instanceof TooBigError) throw new NotKept('too-big');
    throw new NotKept('unreachable');
  }
  // Cut off on the way: half a book is not a book.
  if (declaredBytes && file.bytes < declaredBytes) throw new NotKept('unreachable');
  const known = await identify(file, fileName(url), declared);
  if (known.kind === 'html') {
    if (!pageExpected) throw new NotKept('not-a-file');
    if (LOCKED_PAGE.test((await readRange(file.path, 0, Math.min(file.bytes, 512 * 1024))).toString('utf8'))) throw new NotKept('refused');
  }
  return known;
};
