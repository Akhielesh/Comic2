// What a camera wrote into a photo: when it was taken, with what, and how. Only these few are looked for, and only in the
// first part of the file. Where it was taken is never read: nobody asked for that.

export interface PhotoFacts {
  /** "2031-04-02 18:20", as the camera's clock said. */
  taken?: string;
  camera?: string;
  lens?: string;
  /** "1/250 s, f/2.8, ISO 200, 35 mm". */
  how?: string;
}

const LOOKED_AT = 512 * 1024;
/** A list with more in it than this was not written by a camera. */
const MOST = 400;

const letters = (b: Uint8Array, from: number, to: number): string => {
  let s = '';
  for (let i = from; i < to && i < b.length; i += 1) s += String.fromCharCode(b[i]);
  return s;
};

/** Where the camera's own list begins: in a JPEG, a WebP or a PNG. -1 when there is none. */
const listStart = (b: Uint8Array): number => {
  if (b[0] === 0xff && b[1] === 0xd8) {
    for (let at = 2; at + 10 < b.length && b[at] === 0xff; ) {
      const kind = b[at + 1];
      if (kind === 0xda) return -1;
      if (kind === 0xe1 && letters(b, at + 4, at + 8) === 'Exif') return at + 10;
      at += 2 + ((b[at + 2] << 8) | b[at + 3]);
    }
    return -1;
  }
  if (letters(b, 0, 4) === 'RIFF' && letters(b, 8, 12) === 'WEBP') {
    for (let at = 12; at + 8 < b.length; ) {
      const size = b[at + 4] | (b[at + 5] << 8) | (b[at + 6] << 16) | (b[at + 7] * 2 ** 24);
      if (letters(b, at, at + 4) === 'EXIF') return at + 8 + (letters(b, at + 8, at + 12) === 'Exif' ? 6 : 0);
      at += 8 + size + (size & 1);
    }
    return -1;
  }
  if (b[0] === 0x89 && letters(b, 1, 4) === 'PNG') {
    for (let at = 8; at + 8 < b.length; ) {
      const size = b[at] * 2 ** 24 + ((b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]);
      if (letters(b, at + 4, at + 8) === 'eXIf') return at + 8;
      at += 12 + size;
    }
  }
  return -1;
};

export const photoFacts = (bytes: Uint8Array): PhotoFacts => {
  const b = bytes.subarray(0, LOOKED_AT);
  const base = listStart(b);
  if (base < 0) return {};
  const little = letters(b, base, base + 2) === 'II';
  if (!little && letters(b, base, base + 2) !== 'MM') return {};
  const n = (at: number, size: number): number => {
    let v = 0;
    for (let i = 0; i < size; i += 1) v = v * 256 + (b[at + (little ? size - 1 - i : i)] ?? 0);
    return v;
  };
  const found = new Map<number, string | number>();
  const read = (list: number): void => {
    const count = n(list, 2);
    if (count > MOST) return;
    for (let i = 0; i < count; i += 1) {
      const at = list + 2 + i * 12;
      if (at + 12 > b.length) return;
      const [tag, type, much] = [n(at, 2), n(at + 2, 2), n(at + 4, 4)];
      if (type === 2) {
        const from = much > 4 ? base + n(at + 8, 4) : at + 8;
        found.set(tag, letters(b, from, from + Math.min(much, 120)).replace(/\0.*$/s, '').replace(/[^\x20-\x7e]/g, '').trim());
      } else if (type === 3 || type === 4) found.set(tag, n(at + 8, type === 3 ? 2 : 4));
      else if (type === 5) {
        const from = base + n(at + 8, 4);
        const under = n(from + 4, 4);
        if (from + 8 <= b.length && under) found.set(tag, n(from, 4) / under);
      }
    }
  };
  read(base + n(base + 4, 4));
  const more = found.get(0x8769);
  if (typeof more === 'number') read(base + more);

  const words = (tag: number): string | undefined => (typeof found.get(tag) === 'string' ? (found.get(tag) as string) || undefined : undefined);
  const number = (tag: number): number | undefined => (typeof found.get(tag) === 'number' ? (found.get(tag) as number) || undefined : undefined);
  const [make, model] = [words(0x010f), words(0x0110)];
  const taken = /^(\d{4}):(\d\d):(\d\d) (\d\d:\d\d)/.exec(words(0x9003) ?? words(0x0132) ?? '');
  const open = number(0x829a);
  const how = [
    open ? `${open < 0.4 ? `1/${Math.round(1 / open)}` : Math.round(open * 10) / 10} s` : '',
    number(0x829d) ? `f/${Math.round(number(0x829d)! * 10) / 10}` : '',
    number(0x8827) ? `ISO ${number(0x8827)}` : '',
    number(0x920a) ? `${Math.round(number(0x920a)!)} mm` : ''
  ].filter(Boolean).join(', ');
  const camera = model && make && !model.toLowerCase().startsWith(make.toLowerCase().split(' ')[0]) ? `${make} ${model}` : (model ?? make);
  return {
    ...(taken && Number(taken[1]) > 1900 ? { taken: `${taken[1]}-${taken[2]}-${taken[3]} ${taken[4]}` } : {}),
    ...(camera ? { camera } : {}),
    ...(words(0xa434) ? { lens: words(0xa434) } : {}),
    ...(how ? { how } : {})
  };
};
