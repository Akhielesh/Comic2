// A package's parts, taken out one at a time. The directory at the end of the file is read first and measured against the
// caps; nothing is unpacked until its name is asked for, and never more of it than the directory said there would be.
import { Inflate, inflateSync } from 'fflate';
import { READ_CAPS, type ReadCaps } from './caps.js';
import { ReadRefusal } from './contract.js';
import { decodeWords } from './decode.js';

export interface Zip {
  /** Files in the order of the directory, without folders. Slashes point one way and none leads out of the package. */
  names: string[];
  /** Unpacked, as the directory says; 0 when there is no such file. */
  size(name: string): number;
  has(name: string): boolean;
  bytes(name: string): Uint8Array;
  /** The part as words: its byte order mark, then what its XML says, then UTF-8. */
  text(name: string): string;
  /** The words of a large part, piece by piece: for a sheet too large to hold as one string. */
  pieces(name: string, on: (words: string, last: boolean) => void): void;
  /** When it was last changed, as the zip wrote it down (no time zone); null when it says nothing. */
  changed(name: string): Date | null;
  /** Locked with a password: `bytes` refuses it. */
  locked(name: string): boolean;
  /** Entries left out because their name leads out of the package or is not a name at all. */
  leftOut: number;
}

interface Entry {
  name: string;
  size: number;
  packed: number;
  method: number;
  locked: boolean;
  at: number;
  time: number;
  date: number;
}

const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const END = 0x06054b50;
const END64 = 0x06064b50;
const END64_LOCATOR = 0x07064b50;
const U32 = 0xffffffff;

const damaged = (): ReadRefusal => new ReadRefusal('damaged');

/** A name safe to use inside the package, or null when it leads out of it. */
export const safeEntryName = (raw: string): string | null => {
  const name = raw.replace(/\\/g, '/');
  // eslint-disable-next-line no-control-regex
  if (!name || name.length > 1000 || /[\u0000-\u001f\u007f]/.test(name) || name.startsWith('/') || /^[a-z]:/i.test(name)) return null;
  const steps = name.split('/').filter((step) => step !== '' && step !== '.');
  if (!steps.length || steps.includes('..')) return null;
  return steps.join('/') + (name.endsWith('/') ? '/' : '');
};

/**
 * Open a package. `listing`: the reader only shows what is inside (the 'zip' reader), so one file that cannot be taken out
 * does not close the others, and the unpacked total is counted as files are taken out.
 */
export const openZip = (bytes: Uint8Array, caps: ReadCaps = READ_CAPS, how: { listing?: boolean } = {}): Zip => {
  if (bytes.length > caps.fileBytes) throw new ReadRefusal('too-large');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (at: number): number => view.getUint16(at, true);
  const u32 = (at: number): number => view.getUint32(at, true);
  /** An eight byte number. Past what a file here can be, it is simply too large. */
  const u64 = (at: number): number => u32(at) + u32(at + 4) * 2 ** 32;

  const readEntries = (): { entries: Entry[]; leftOut: number } => {
    // The end record is the last thing in the file, before a comment of at most 65,535 bytes.
    let end = bytes.length - 22;
    const stop = Math.max(0, end - 0xffff);
    while (end >= stop && u32(end) !== END) end -= 1;
    if (end < stop || end < 0) throw damaged();
    let count = u16(end + 10);
    let length = u32(end + 12);
    let start = u32(end + 16);
    let directoryEnd = end;
    if ((count === 0xffff || start === U32 || length === U32) && end >= 20 && u32(end - 20) === END64_LOCATOR) {
      const far = u64(end - 20 + 8);
      if (far + 56 > bytes.length || u32(far) !== END64) throw damaged();
      count = u64(far + 32);
      length = u64(far + 40);
      start = u64(far + 48);
      directoryEnd = far;
    }
    const most = how.listing ? caps.listedEntries : caps.entries;
    if (count > most) throw new ReadRefusal('too-large', `There are ${count.toLocaleString('en')} files in it. Up to ${most.toLocaleString('en')} can be shown here. Download it and unpack it on your device.`);
    // A few bytes put before the zip (a self-extracting file, a stray header) shift every address by the same amount.
    const shift = directoryEnd - length - start;
    if (shift < 0) throw damaged();

    const entries: Entry[] = [];
    let leftOut = 0;
    let at = start + shift;
    for (let i = 0; i < count; i += 1) {
      if (at + 46 > bytes.length || u32(at) !== CENTRAL) throw damaged();
      const flags = u16(at + 8);
      const nameLength = u16(at + 28);
      const extraLength = u16(at + 30);
      const nameAt = at + 46;
      const extraAt = nameAt + nameLength;
      const next = extraAt + extraLength + u16(at + 32);
      if (next > bytes.length) throw damaged();
      let packed = u32(at + 20);
      let size = u32(at + 24);
      let where = u32(at + 42);
      const nameBytes = bytes.subarray(nameAt, extraAt);
      let name = flags & 0x800 ? new TextDecoder().decode(nameBytes) : decodeWords(nameBytes).text;
      for (let e = extraAt; e + 4 <= extraAt + extraLength; ) {
        const id = u16(e);
        const n = u16(e + 2);
        const stopAt = e + 4 + n;
        if (stopAt > extraAt + extraLength) break;
        if (id === 1) {
          let v = e + 4;
          const long = (now: number): number => {
            if (now !== U32 || v + 8 > stopAt) return now;
            v += 8;
            return u64(v - 8);
          };
          size = long(size);
          packed = long(packed);
          where = long(where);
        } else if (id === 0x7075 && n > 5) name = new TextDecoder().decode(bytes.subarray(e + 9, stopAt));
        e = stopAt;
      }
      const safe = safeEntryName(name);
      if (!safe) leftOut += 1;
      else if (!safe.endsWith('/')) entries.push({ name: safe, size, packed, method: u16(at + 10), locked: (flags & 1) !== 0, at: where + shift, time: u16(at + 12), date: u16(at + 14) });
      at = next;
    }
    return { entries, leftOut };
  };

  const { entries, leftOut } = readEntries();
  const byName = new Map<string, Entry>();
  const byLowerName = new Map<string, Entry>();
  // Deflate cannot do better than 1,032 to 1: a larger claim is a lie, and past the cap it is a trap.
  const trap = (e: Entry): boolean => e.size > e.packed * 1032 + 64 || (e.size > caps.ratioFrom && e.size > e.packed * caps.ratio);
  let total = 0;
  let packedTotal = 0;
  for (const e of entries) {
    // The first of two files with one name counts, as in Word: a second one cannot hide behind it.
    if (byName.has(e.name)) continue;
    byName.set(e.name, e);
    if (!byLowerName.has(e.name.toLowerCase())) byLowerName.set(e.name.toLowerCase(), e);
    total += e.size;
    packedTotal += e.packed;
    if (e.packed > bytes.length) throw damaged();
    if (!how.listing && trap(e)) throw new ReadRefusal('unsafe');
  }
  // Files that share their bytes: the way a small zip claims to hold a very large one.
  if (packedTotal > bytes.length) throw new ReadRefusal('unsafe');
  if (!how.listing && total > caps.unpackedBytes) throw new ReadRefusal('too-large');

  const find = (name: string): Entry | undefined => {
    const plain = name.replace(/^\/+/, '');
    // Names in an Office package are the same whatever their capitals.
    return byName.get(plain) ?? byLowerName.get(plain.toLowerCase());
  };
  let taken = 0;
  const packedBytes = (e: Entry, limit: number): Uint8Array => {
    if (e.locked) throw new ReadRefusal('password');
    if (trap(e)) throw new ReadRefusal('unsafe');
    if (e.size > limit) throw new ReadRefusal('too-large');
    if (how.listing && (taken += e.size) > caps.unpackedBytes) throw new ReadRefusal('too-large');
    if (e.at < 0 || e.at + 30 > bytes.length || u32(e.at) !== LOCAL) throw damaged();
    const from = e.at + 30 + u16(e.at + 26) + u16(e.at + 28);
    if (from + e.packed > bytes.length) throw damaged();
    return bytes.subarray(from, from + e.packed);
  };
  const get = (name: string): Entry => {
    const e = find(name);
    if (!e) throw damaged();
    return e;
  };
  const wrongSize = (): ReadRefusal => new ReadRefusal('unsafe');

  const zip: Zip = {
    names: [...byName.keys()],
    size: (name) => find(name)?.size ?? 0,
    has: (name) => find(name) !== undefined,
    bytes(name) {
      const e = get(name);
      const packed = packedBytes(e, caps.entryBytes);
      if (e.method === 0) {
        if (e.packed !== e.size) throw damaged();
        return packed.slice();
      }
      if (e.method !== 8) throw new ReadRefusal('unsupported');
      if (!e.size) return new Uint8Array(0);
      let out: Uint8Array;
      try {
        // One byte more than was promised: when it is written to, the directory lied.
        out = inflateSync(packed, { out: new Uint8Array(e.size + 1) });
      } catch {
        throw damaged();
      }
      if (out.length > e.size) throw wrongSize();
      if (out.length < e.size) throw damaged();
      return out;
    },
    text: (name) => decodeWords(zip.bytes(name)).text,
    pieces(name, on) {
      const e = get(name);
      if (e.method === 0 || e.size <= PIECE) return on(zip.text(name), true);
      if (e.method !== 8) throw new ReadRefusal('unsupported');
      const packed = packedBytes(e, caps.streamedBytes);
      let decoder: TextDecoder | null = null;
      let out = 0;
      const inflate = new Inflate((part, last) => {
        out += part.length;
        if (out > e.size) throw wrongSize();
        decoder ??= new TextDecoder(decodeWords(part.subarray(0, 1024)).encoding);
        on(decoder.decode(part, { stream: !last }), last);
      });
      try {
        for (let at = 0; at < packed.length; at += PACKED_PIECE) inflate.push(packed.subarray(at, at + PACKED_PIECE), at + PACKED_PIECE >= packed.length);
      } catch (error) {
        if (error instanceof Error && error.name === 'ReadRefusal') throw error;
        // fflate's own errors carry a number; anything else was thrown by whoever takes the pieces.
        if (error instanceof Error && typeof (error as Error & { code?: unknown }).code === 'number') throw damaged();
        throw error;
      }
      if (out !== e.size) throw damaged();
    },
    changed(name) {
      const e = find(name);
      if (!e?.date) return null;
      const date = new Date(1980 + (e.date >> 9), ((e.date >> 5) & 15) - 1, e.date & 31, e.time >> 11, (e.time >> 5) & 63, (e.time & 31) * 2);
      return Number.isNaN(date.getTime()) ? null : date;
    },
    locked: (name) => find(name)?.locked ?? false,
    leftOut
  };
  return zip;
};

/** A part up to this size is handed over in one go. */
const PIECE = 1024 * 1024;
const PACKED_PIECE = 64 * 1024;
