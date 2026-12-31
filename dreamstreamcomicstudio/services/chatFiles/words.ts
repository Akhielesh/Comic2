// The words of a file as they travel and as they are kept with a chat: sections as JSON, compressed, in base64
// (shared/files/chatFiles.ts PackedWords). About 3 to 4 times smaller than the text itself.
import { MAX_FILE_SECTIONS, type PackedSection, type PackedWords } from '../../shared/files/chatFiles';
import type { PassageSection } from '../library/passages';

export interface FileWords {
  sections: PassageSection[];
  /** How many sections the whole file has; more than are here when only its first part is. */
  total: number;
}

const inTurns = async (bytes: Uint8Array<ArrayBuffer>, through: ReadableWritablePair<Uint8Array<ArrayBuffer>, BufferSource>): Promise<Uint8Array<ArrayBuffer>> =>
  new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(through)).arrayBuffer());
const squeeze = async (bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array> =>
  typeof CompressionStream === 'function' ? inTurns(bytes, new CompressionStream('gzip')) : (await import('fflate')).gzipSync(bytes);
const unsqueeze = async (bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array> =>
  typeof DecompressionStream === 'function' ? inTurns(bytes, new DecompressionStream('gzip')) : (await import('fflate')).gunzipSync(bytes);

const toBase64 = (bytes: Uint8Array): string => {
  let latin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) latin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(latin);
};
const fromBase64 = (words: string): Uint8Array<ArrayBuffer> => {
  const latin = atob(words);
  const bytes = new Uint8Array(latin.length);
  for (let i = 0; i < latin.length; i += 1) bytes[i] = latin.charCodeAt(i);
  return bytes;
};

/** The file inside a `data:` address, or null when it holds none. */
export const bytesOfDataUrl = (address: string): Blob | null => {
  const comma = address.indexOf(',');
  if (!address.startsWith('data:') || !/;base64$/i.test(address.slice(0, comma))) return null;
  try {
    return new Blob([fromBase64(address.slice(comma + 1))], { type: address.slice(5, comma).split(';')[0] });
  } catch {
    return null;
  }
};

/** Packed within `maxChars` of base64 and `maxBytes` unpacked. What does not fit is left off at the end, and `total` says so. */
export const packWords = async ({ sections, total }: FileWords, maxChars: number, maxBytes = Infinity): Promise<string> => {
  let take = Math.min(sections.length, MAX_FILE_SECTIONS);
  for (;;) {
    const packed: PackedWords = { v: 1, sections: sections.slice(0, take).map(({ label, at, text }): PackedSection => [label, at, text]), total };
    const bytes = new TextEncoder().encode(JSON.stringify(packed));
    const words = bytes.length > maxBytes ? '' : toBase64(await squeeze(bytes));
    if (words && words.length <= maxChars) return words;
    if (take <= 1) return '';
    // By how much it was over, and a little more, so two tries are usually enough.
    const share = words ? maxChars / words.length : maxBytes / bytes.length;
    take = Math.max(1, Math.min(take - 1, Math.floor(take * share * 0.96)));
  }
};

/** How many bytes packed words are once unpacked: gzip writes it in the last four. */
export const bytesOfWords = (words: string): number => {
  const end = fromBase64(words.slice(-8));
  return end.length < 4 ? 0 : new DataView(end.buffer, end.length - 4).getUint32(0, true);
};

/** Null for words that were not packed here. */
export const unpackWords = async (words: string): Promise<FileWords | null> => {
  try {
    const packed = JSON.parse(new TextDecoder().decode(await unsqueeze(fromBase64(words)))) as PackedWords;
    if (packed.v !== 1 || !Array.isArray(packed.sections)) return null;
    return { sections: packed.sections.map(([label, at, text]) => ({ label, at, text })), total: packed.total };
  } catch {
    return null;
  }
};
