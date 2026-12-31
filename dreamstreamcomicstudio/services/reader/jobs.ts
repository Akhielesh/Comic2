// Running one job on one file, the same in the worker and, where workers cannot start, in the page.
import type { ReadCaps } from '../../packages/platform-read/src/caps';
import { PARSERS, type JobName, type Parser } from './parsers';
import type { ReaderTrouble } from './types';

export interface Trouble {
  trouble: ReaderTrouble;
  say?: string;
}

/** What went wrong, in the reader's terms. An error a parser did not mean is the file's: nothing else goes into it. */
export const troubleOf = (error: unknown): Trouble => {
  const e = error as { name?: string; code?: unknown; say?: unknown; message?: string } | null;
  if (e?.name === 'ReadRefusal' && typeof e.code === 'string') return { trouble: e.code as ReaderTrouble, ...(typeof e.say === 'string' ? { say: e.say } : {}) };
  // Our own code did not arrive: the connection went, or the app was updated under an open page. Not the file's doing.
  if (e?.name === 'ParserMissing') return typeof navigator !== 'undefined' && navigator.onLine === false ? { trouble: 'offline' } : { trouble: 'failed', say: 'What is needed to show this file did not load. Reload the page, then open it again.' };
  // The file was moved, changed or let go of since it was chosen.
  if (e?.name === 'NotReadableError' || e?.name === 'NotFoundError') return { trouble: 'gone' };
  // Things in things in things, deeper than a device can count: refused like any other file that nests without end.
  if (e?.name === 'RangeError' && /call stack/i.test(e.message ?? '')) return { trouble: 'unsafe' };
  // Out of memory, or an answer too large to build.
  if (e?.name === 'RangeError' && /array|length|allocation|string/i.test(e.message ?? '')) return { trouble: 'too-large' };
  return { trouble: 'damaged' };
};

export const runJob = async (bytes: Uint8Array, name: JobName, options: unknown, caps: ReadCaps, tell: { part(part: unknown): void; progress(done: number): void }): Promise<unknown> => {
  const parse = (await PARSERS[name]().catch(() => {
    throw Object.assign(new Error(name), { name: 'ParserMissing' });
  })) as unknown as Parser<unknown, unknown, unknown>;
  return parse(bytes, { caps, options: options ?? {}, part: tell.part, progress: tell.progress });
};

/**
 * The buffers an answer can hand over instead of copying: the pictures of a document, a file out of a zip. `keep` is the
 * file itself, which stays here for the next job.
 */
export const handOver = (answer: unknown, keep: ArrayBufferLike): ArrayBuffer[] => {
  const found = new Set<ArrayBuffer>();
  const look = (value: unknown, depth: number): void => {
    if (!value || typeof value !== 'object' || depth > 4 || found.size > 5000) return;
    if (ArrayBuffer.isView(value)) {
      if (value.buffer !== keep && value.buffer instanceof ArrayBuffer) found.add(value.buffer);
      return;
    }
    if (value instanceof ArrayBuffer) {
      if (value !== keep) found.add(value);
      return;
    }
    // Lists are blocks and rows: bytes sit in records.
    if (Array.isArray(value) || value instanceof Map || value instanceof Set) return;
    for (const inner of Object.values(value)) look(inner, depth + 1);
  };
  look(answer, 0);
  return [...found];
};
