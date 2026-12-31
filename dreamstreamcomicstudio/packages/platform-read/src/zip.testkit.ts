// Zips made by hand for the tests, honest and not: every field of the directory can be made to lie.
import { deflateSync } from 'fflate';

export interface Part {
  name: string;
  data?: Uint8Array | string;
  /** 8 packed (the default), 0 as it is, or a way nobody reads. */
  method?: number;
  /** What the directory says it unpacks to, when that is a lie. */
  saysSize?: number;
  locked?: boolean;
  /** Point at another part's bytes instead of its own. */
  sameBytesAs?: string;
  /** Name bytes as they are, without the mark that says UTF-8. */
  rawName?: Uint8Array;
  extra?: Uint8Array;
}

const bytesOf = (data: Uint8Array | string = ''): Uint8Array => (typeof data === 'string' ? new TextEncoder().encode(data) : data);

export const makeZip = (parts: readonly Part[], how: { before?: Uint8Array; comment?: string; saysCount?: number } = {}): Uint8Array => {
  const out: Uint8Array[] = [];
  let at = 0;
  const add = (b: Uint8Array): void => {
    out.push(b);
    at += b.length;
  };
  if (how.before) add(how.before);
  const base = at;
  const placed = new Map<string, { at: number; packed: number; size: number }>();
  const directory: Uint8Array[] = [];
  for (const part of parts) {
    const data = bytesOf(part.data);
    const method = part.method ?? 8;
    const packed = method === 8 ? deflateSync(data, { level: 9 }) : data;
    const name = part.rawName ?? new TextEncoder().encode(part.name);
    const flags = (part.rawName ? 0 : 0x800) | (part.locked ? 1 : 0);
    const extra = part.extra ?? new Uint8Array(0);
    let where = part.sameBytesAs ? placed.get(part.sameBytesAs) : undefined;
    if (!where) {
      where = { at: at - base, packed: packed.length, size: data.length };
      const head = new DataView(new ArrayBuffer(30));
      head.setUint32(0, 0x04034b50, true);
      head.setUint16(4, 20, true);
      head.setUint16(6, flags, true);
      head.setUint16(8, method, true);
      head.setUint32(18, packed.length, true);
      head.setUint32(22, data.length, true);
      head.setUint16(26, name.length, true);
      add(new Uint8Array(head.buffer));
      add(name);
      add(packed);
    }
    placed.set(part.name, where);
    const row = new DataView(new ArrayBuffer(46));
    row.setUint32(0, 0x02014b50, true);
    row.setUint16(6, 20, true);
    row.setUint16(8, flags, true);
    row.setUint16(10, method, true);
    row.setUint16(12, (13 << 11) | (45 << 5) | 15, true);
    row.setUint16(14, ((2026 - 1980) << 9) | (12 << 5) | 30, true);
    row.setUint32(20, where.packed, true);
    row.setUint32(24, part.saysSize ?? where.size, true);
    row.setUint16(28, name.length, true);
    row.setUint16(30, extra.length, true);
    row.setUint32(42, where.at, true);
    directory.push(new Uint8Array(row.buffer), name, extra);
  }
  const start = at - base;
  directory.forEach(add);
  const comment = bytesOf(how.comment);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, how.saysCount ?? parts.length, true);
  end.setUint16(10, how.saysCount ?? parts.length, true);
  end.setUint32(12, at - base - start, true);
  end.setUint32(16, start, true);
  end.setUint16(20, comment.length, true);
  add(new Uint8Array(end.buffer));
  add(comment);
  const whole = new Uint8Array(at);
  let to = 0;
  for (const b of out) {
    whole.set(b, to);
    to += b.length;
  }
  return whole;
};
