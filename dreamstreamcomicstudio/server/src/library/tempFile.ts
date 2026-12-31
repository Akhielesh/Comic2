// A file on its way into the library passes through the machine's disk, never whole through its memory: it is written to
// a private temporary folder as it arrives, measured and fingerprinted on the way, and the folder is always removed.
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdtemp, open, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { constants, createGzip } from 'node:zlib';
import { SNIFF_BYTES } from '../../../shared/library/fileKinds.js';

export class TooBigError extends Error {
  constructor(public readonly limit: number) {
    super('file is over the limit');
  }
}

export interface ArrivedFile {
  path: string;
  bytes: number;
  /** SHA-256, as hex. */
  hash: string;
  /** The first bytes, for telling what it is. */
  head: Uint8Array;
}

/** Run `work` with a folder of its own that is gone afterwards, whatever happened. */
export const withTempDir = async <T>(work: (dir: string) => Promise<T>): Promise<T> => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'library-'));
  try {
    return await work(dir);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
};

/** A file that stopped arriving: no byte came for this long. */
const IDLE_MS = 20_000;

/** Write a stream to disk, stopping at `maxBytes`, and when nothing arrives any more. */
export const receiveFile = async (source: Readable, to: string, maxBytes: number, signal?: AbortSignal, idleMs = IDLE_MS): Promise<ArrivedFile> => {
  const hash = createHash('sha256');
  const head: Buffer[] = [];
  let headBytes = 0;
  let bytes = 0;
  const stalled = new AbortController();
  const idle = setTimeout(() => stalled.abort(new Error('the file stopped arriving')), idleMs);
  const meter = new Transform({
    transform(chunk: Buffer, _enc, done) {
      idle.refresh();
      bytes += chunk.length;
      if (bytes > maxBytes) return done(new TooBigError(maxBytes));
      hash.update(chunk);
      if (headBytes < SNIFF_BYTES) {
        const part = chunk.subarray(0, SNIFF_BYTES - headBytes);
        head.push(Buffer.from(part));
        headBytes += part.length;
      }
      return done(null, chunk);
    }
  });
  try {
    await pipeline(source, meter, createWriteStream(to, { mode: 0o600 }), { signal: AbortSignal.any([stalled.signal, ...(signal ? [signal] : [])]) });
  } finally {
    clearTimeout(idle);
  }
  return { path: to, bytes, hash: hash.digest('hex'), head: Buffer.concat(head) };
};

/** A lossless copy at `to`, and how large it came out. */
export const gzipFile = async (from: string, to: string, signal?: AbortSignal): Promise<number> => {
  await pipeline(createReadStream(from), createGzip({ level: constants.Z_BEST_COMPRESSION }), createWriteStream(to, { mode: 0o600 }), { signal });
  return (await stat(to)).size;
};

/** Read part of a file. */
export const readRange = async (file: string, start: number, length: number): Promise<Buffer> => {
  const handle = await open(file, 'r');
  try {
    const out = Buffer.alloc(length);
    const { bytesRead } = await handle.read(out, 0, length, start);
    return out.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
};
