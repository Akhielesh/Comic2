// Reads a zip's list of contents, and single small entries, straight from a file on disk. EPUB and office documents are
// zips; this is all the library needs to tell them apart and to read a book's title and cover, without loading the file.
import { stat } from 'node:fs/promises';
import { inflateRaw } from 'node:zlib';
import { promisify } from 'node:util';
import { readRange } from './tempFile.js';

const inflate = promisify(inflateRaw);

/** Enough for any real book; a list longer than this is not read. */
const MAX_DIRECTORY_BYTES = 8 * 1024 * 1024;
const END_BYTES = 65_557; // the end record plus the longest comment it may carry

export interface ZipEntry {
  name: string;
  method: number;
  packed: number;
  size: number;
  offset: number;
}

/** The entries by name, or null when it is not a zip this can read. */
export const zipEntries = async (file: string): Promise<Map<string, ZipEntry> | null> => {
  const { size } = await stat(file);
  const from = Math.max(0, size - END_BYTES);
  const tail = await readRange(file, from, size - from);
  let end = -1;
  for (let i = tail.length - 22; i >= 0; i -= 1) {
    if (tail.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) return null;
  const length = tail.readUInt32LE(end + 12);
  const start = tail.readUInt32LE(end + 16);
  if (length > MAX_DIRECTORY_BYTES || start + length > size) return null;
  const dir = await readRange(file, start, length);
  const out = new Map<string, ZipEntry>();
  for (let at = 0; at + 46 <= dir.length && dir.readUInt32LE(at) === 0x02014b50; ) {
    const nameLength = dir.readUInt16LE(at + 28);
    const name = dir.toString('utf8', at + 46, at + 46 + nameLength);
    out.set(name, {
      name,
      method: dir.readUInt16LE(at + 10),
      packed: dir.readUInt32LE(at + 20),
      size: dir.readUInt32LE(at + 24),
      offset: dir.readUInt32LE(at + 42)
    });
    at += 46 + nameLength + dir.readUInt16LE(at + 30) + dir.readUInt16LE(at + 32);
  }
  return out;
};

/** One entry's bytes, or null when it is larger than `maxBytes` once unpacked, packed some other way, or damaged. */
export const readZipEntry = async (file: string, entry: ZipEntry | undefined, maxBytes: number): Promise<Buffer | null> => {
  if (!entry || entry.size > maxBytes || entry.packed > maxBytes + 1024) return null;
  const head = await readRange(file, entry.offset, 30);
  if (head.length < 30 || head.readUInt32LE(0) !== 0x04034b50) return null;
  const packed = await readRange(file, entry.offset + 30 + head.readUInt16LE(26) + head.readUInt16LE(28), entry.packed);
  if (entry.method === 0) return packed;
  if (entry.method !== 8) return null;
  return inflate(packed, { maxOutputLength: maxBytes }).catch(() => null);
};
