// From bytes to an `OpenFile`: how large it may be, its key, and what it is.
import { detectFile, endingOf, isKnownEnding, type Detected } from '../../packages/platform-read/src/detect';
import { openZip } from '../../packages/platform-read/src/zip';
import { isZip } from '../../shared/library/fileKinds';
import { sizeWords } from '../../shared/library/words';
import { readerCaps } from './device';
import { troubleOf } from './jobs';
import { ReaderError, type FileKey, type OpenFile, type OpenRequest } from './types';

const hex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

export const keyOf = async (bytes: Uint8Array<ArrayBuffer>): Promise<FileKey> => {
  if (globalThis.crypto?.subtle) return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
  // Only a page that is not served securely has no `subtle` (a phone on the developer's own network): good enough there.
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (const byte of bytes) {
    a = Math.imul(a ^ byte, 2654435761);
    b = Math.imul(b ^ byte, 1597334677);
  }
  return `plain-${bytes.length}-${(a >>> 0).toString(16)}${(b >>> 0).toString(16)}`;
};

export const tooLarge = (size: number): ReaderError => {
  const { fileBytes } = readerCaps();
  return new ReaderError('too-large', `This file is ${sizeWords(size)}. Files up to ${sizeWords(fileBytes)} can be opened on this device.`);
};

/** What the bytes are, looking inside a package. */
export const detect = (bytes: Uint8Array, name: string, declared = ''): Detected => {
  if (!isZip(bytes)) return detectFile(bytes, name, declared);
  try {
    // Only its list is read here. A zip is judged file by file as they are taken out; a document, a book or a workbook is
    // taken out whole, so it is measured whole.
    const what = detectFile(bytes, name, declared, openZip(bytes, readerCaps(), { listing: true }));
    if (what.kind !== 'zip') openZip(bytes, readerCaps());
    return what;
  } catch (error) {
    const { trouble, say } = troubleOf(error);
    throw new ReaderError(trouble, say);
  }
};

/**
 * The type a blob may carry in the page. A blob's address belongs to our own origin, so nothing a browser could run as a
 * page of ours may have one of these: web pages, drawings (SVG, shown by picture/pictureFile.ts) and other XML. A picture,
 * a sound and a film need their own type to be shown.
 */
const blobType = ({ mime }: Detected): string => (/^text\/(?:html|xml)$|[/+]xml$/i.test(mime) ? 'text/plain' : mime);

/** A name we made from a title or an address: the bytes cannot contradict it, so it gets the ending they ask for. */
const withEnding = (name: string, what: Detected): string => {
  const ending = endingOf(name);
  if (isKnownEnding(ending)) return what.odd ? `${name.slice(0, -ending.length)}${what.exact}` : name;
  return isKnownEnding(what.exact) ? `${name}.${what.exact}` : name;
};

export const toOpenFile = async (blob: Blob, request: OpenRequest, names: { ours?: boolean } = {}): Promise<OpenFile> => {
  if (blob.size > readerCaps().fileBytes) throw tooLarge(blob.size);
  if (!blob.size) throw new ReaderError('empty');
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = new Uint8Array(await blob.arrayBuffer());
  } catch {
    // It was moved or changed on the person's disk after it was chosen.
    throw new ReaderError('gone');
  }
  const what = detect(bytes, request.name, request.mime ?? blob.type);
  const name = names.ours ? withEnding(request.name, what) : request.name;
  return {
    key: await keyOf(bytes),
    name,
    mime: what.mime,
    size: blob.size,
    blob: blob.slice(0, blob.size, blobType(what)),
    kind: what.kind,
    ...(what.format ? { format: what.format } : {}),
    ...(what.language ? { language: what.language } : {}),
    source: request.source,
    request,
    ...(what.odd && !names.ours ? { odd: what.odd } : {}),
    exact: what.exact,
    label: what.label,
    ...(what.say ? { say: what.say } : {})
  };
};
