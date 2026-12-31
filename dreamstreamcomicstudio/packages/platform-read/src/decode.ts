// Words from bytes, whatever they were written in: a byte order mark, then UTF-8 when the bytes are UTF-8, then what the
// file says of itself (an XML or HTML declaration), then a guess from the letters. Shared by every reader of plain words
// (text, code, CSV, HTML) and by the parts of a package.

export interface Decoded {
  text: string;
  /** The name TextDecoder knows it by. */
  encoding: string;
  /** Nothing in the file said so and the bytes left room for doubt: worth offering the person a choice. */
  guessed: boolean;
}

/** What a person may choose from when the guess was wrong, in words. */
export const ENCODINGS: readonly { encoding: string; label: string }[] = [
  { encoding: 'utf-8', label: 'Unicode (UTF-8)' },
  { encoding: 'utf-16le', label: 'Unicode (UTF-16)' },
  { encoding: 'windows-1252', label: 'Western European' },
  { encoding: 'windows-1250', label: 'Central European' },
  { encoding: 'windows-1251', label: 'Cyrillic (Windows)' },
  { encoding: 'koi8-r', label: 'Cyrillic (KOI8)' },
  { encoding: 'windows-1253', label: 'Greek' },
  { encoding: 'windows-1254', label: 'Turkish' },
  { encoding: 'windows-1255', label: 'Hebrew' },
  { encoding: 'windows-1256', label: 'Arabic' },
  { encoding: 'shift_jis', label: 'Japanese (Shift JIS)' },
  { encoding: 'euc-jp', label: 'Japanese (EUC)' },
  { encoding: 'gb18030', label: 'Chinese (simplified)' },
  { encoding: 'big5', label: 'Chinese (traditional)' },
  { encoding: 'euc-kr', label: 'Korean' }
];

const SAMPLE = 64 * 1024;

const read = (bytes: Uint8Array, encoding: string): string => new TextDecoder(encoding).decode(bytes);
const readStrict = (bytes: Uint8Array, encoding: string, stream = false): string | null => {
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes, { stream });
  } catch {
    return null;
  }
};

/** The label a declaration names, as TextDecoder knows it; null when there is none or nobody knows it. */
const declared = (bytes: Uint8Array): string | null => {
  let head = '';
  for (let i = 0; i < Math.min(bytes.length, 1024); i += 1) head += String.fromCharCode(bytes[i]);
  const label = /^\s*<\?xml[^>]*?encoding\s*=\s*["']([\w.:-]{2,40})["']/i.exec(head)?.[1] ?? /<meta[^>]+charset\s*=\s*["']?\s*([\w.:-]{2,40})/i.exec(head)?.[1];
  if (!label) return null;
  try {
    return new TextDecoder(label).encoding;
  } catch {
    return null;
  }
};

/** UTF-16 without a mark: every second byte of ordinary words is zero. */
const bareUtf16 = (bytes: Uint8Array): string | null => {
  const n = Math.min(bytes.length, 2048) & ~1;
  if (n < 8) return null;
  let even = 0;
  let odd = 0;
  for (let i = 0; i < n; i += 2) {
    if (bytes[i] === 0) even += 1;
    if (bytes[i + 1] === 0) odd += 1;
  }
  const half = n / 2;
  if (odd > half * 0.4 && even < half * 0.05) return 'utf-16le';
  if (even > half * 0.4 && odd < half * 0.05) return 'utf-16be';
  return null;
};

/** Per script: letters it uses most, and the share of its letters they usually make up. */
const SCRIPTS: readonly { encoding: string; common: string | RegExp; share: number }[] = [
  { encoding: 'shift_jis', common: /[\u3041-\u3096\u30a1-\u30fa]/u, share: 0.45 },
  { encoding: 'euc-jp', common: /[\u3041-\u3096\u30a1-\u30fa]/u, share: 0.45 },
  { encoding: 'euc-kr', common: '이다는의에을가하고를지은한로기사어리나도서시', share: 0.4 },
  { encoding: 'gb18030', common: '的一是不了在人有我他这中大来上个国到说们为子和你地出道也时年得就那要下以生会自着去之过家学对可里后小么心多天而能好都然没日于起还发成事只作当想看文无开手十用主行方又如前所本见经头面公同三已老从动两长', share: 0.4 },
  { encoding: 'big5', common: '的一是不了在人有我他這中大來上個國到說們為子和你地出道也時年得就那要下以生會自著去之過家學對可里後小麼心多天而能好都然沒日於起還發成事只作當想看文無開手十用主行方又如前所本見經頭面公同三已老從動兩長', share: 0.4 },
  { encoding: 'windows-1251', common: 'оеаинтсрвл', share: 0.62 },
  { encoding: 'koi8-r', common: 'оеаинтсрвл', share: 0.62 },
  { encoding: 'windows-1253', common: 'αοιετνσςηρ', share: 0.62 },
  { encoding: 'windows-1255', common: 'יוהלארתבשמ', share: 0.68 },
  { encoding: 'windows-1256', common: 'اليمنروتبة', share: 0.62 }
];

/** Bytes over 127 come in long runs where a whole script lives there, and one or two at a time among Latin letters. */
const highRuns = (bytes: Uint8Array): number => {
  let high = 0;
  let runs = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    if (bytes[i] < 0x80) continue;
    high += 1;
    if (i === 0 || bytes[i - 1] < 0x80) runs += 1;
  }
  return runs ? high / runs : 0;
};

const guess = (sample: Uint8Array): string => {
  if (highRuns(sample) >= 2.2) {
    let best = { encoding: '', score: 0 };
    for (const { encoding, common, share } of SCRIPTS) {
      const text = readStrict(sample, encoding, true);
      if (text === null) continue;
      let letters = 0;
      let hits = 0;
      for (const c of text) {
        if (c <= '\u007f') continue;
        letters += 1;
        if (typeof common === 'string' ? common.includes(c) : common.test(c)) hits += 1;
      }
      const score = letters ? hits / letters / share : 0;
      if (score > best.score) best = { encoding, score };
    }
    if (best.score >= 0.45) return best.encoding;
  }
  // Central European: letters that are signs in the Western table, standing inside words; or Czech's own pair.
  let central = 0;
  let signs = 0;
  const letter = (b: number | undefined): boolean => b !== undefined && ((b >= 0x41 && b <= 0x5a) || (b >= 0x61 && b <= 0x7a) || b >= 0xc0);
  for (let i = 0; i < sample.length; i += 1) {
    const b = sample[i];
    if ((b === 0xb3 || b === 0xb9 || b === 0xbf || b === 0x9c || b === 0x9f || b === 0x9d) && letter(sample[i - 1]) && (letter(sample[i + 1]) || b === 0xb9)) central += 1;
    if (b === 0x9a || b === 0x9e) signs += 1;
    if (b === 0xf8 || b === 0xec) central += signs ? 0.5 : 0;
  }
  return central >= 2 ? 'windows-1250' : 'windows-1252';
};

/** `encoding`: read it as this and ask no questions (the person chose it). */
export const decodeWords = (bytes: Uint8Array, encoding?: string): Decoded => {
  if (encoding) {
    try {
      return { text: read(bytes, encoding), encoding: new TextDecoder(encoding).encoding, guessed: false };
    } catch {
      // A name nobody knows: find out for ourselves.
    }
  }
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return { text: read(bytes, 'utf-8'), encoding: 'utf-8', guessed: false };
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return { text: read(bytes, 'utf-16le'), encoding: 'utf-16le', guessed: false };
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return { text: read(bytes, 'utf-16be'), encoding: 'utf-16be', guessed: false };
  const wide = bareUtf16(bytes);
  if (wide) return { text: read(bytes, wide), encoding: wide, guessed: false };

  const said = declared(bytes);
  if (said === 'iso-2022-jp') return { text: read(bytes, said), encoding: said, guessed: false };
  const plain = readStrict(bytes, 'utf-8');
  if (plain !== null) return { text: plain, encoding: 'utf-8', guessed: false };
  if (said && said !== 'utf-8') return { text: read(bytes, said), encoding: said, guessed: false };

  // Unicode with a few broken bytes (a cut end, one bad paste) is still Unicode.
  const loose = read(bytes, 'utf-8');
  let high = 0;
  let broken = 0;
  for (let i = 0; i < Math.min(loose.length, SAMPLE); i += 1) {
    const c = loose.charCodeAt(i);
    if (c > 0x7f) high += 1;
    if (c === 0xfffd) broken += 1;
  }
  if (broken <= Math.max(high * 0.1, said === 'utf-8' ? high : 0)) return { text: loose, encoding: 'utf-8', guessed: false };

  // The bytes over 127 say which script it is: start the sample where they start.
  let first = 0;
  while (first < bytes.length && bytes[first] < 0x80) first += 1;
  const from = Math.max(0, first - 256);
  const found = guess(bytes.subarray(from, from + SAMPLE));
  return { text: read(bytes, found), encoding: found, guessed: true };
};
