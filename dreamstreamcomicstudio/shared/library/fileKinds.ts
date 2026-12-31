// What a file is, from its bytes. A name or a declared type only ever chooses between kinds the bytes cannot tell apart
// (Markdown, CSV and plain text are all just words).
import type { LibraryFileKind } from './types.js';

export interface FileKindFacts {
  /** For a person: "PDF", "Word document". */
  label: string;
  ext: string;
  mime: string;
  /** Words that shrink well. A zip container (EPUB, Word) is compressed already. */
  shrinks: 'words' | 'maybe' | 'never';
}

export const FILE_KINDS: Record<LibraryFileKind, FileKindFacts> = {
  pdf: { label: 'PDF', ext: 'pdf', mime: 'application/pdf', shrinks: 'maybe' },
  epub: { label: 'EPUB book', ext: 'epub', mime: 'application/epub+zip', shrinks: 'never' },
  docx: { label: 'Word document', ext: 'docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', shrinks: 'never' },
  odt: { label: 'OpenDocument text', ext: 'odt', mime: 'application/vnd.oasis.opendocument.text', shrinks: 'never' },
  pptx: { label: 'Slides', ext: 'pptx', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', shrinks: 'never' },
  xlsx: { label: 'Spreadsheet', ext: 'xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', shrinks: 'never' },
  rtf: { label: 'Rich text', ext: 'rtf', mime: 'application/rtf', shrinks: 'words' },
  md: { label: 'Notes', ext: 'md', mime: 'text/markdown', shrinks: 'words' },
  html: { label: 'Web page', ext: 'html', mime: 'text/html', shrinks: 'words' },
  txt: { label: 'Text', ext: 'txt', mime: 'text/plain', shrinks: 'words' },
  csv: { label: 'Table', ext: 'csv', mime: 'text/csv', shrinks: 'words' },
  json: { label: 'Data', ext: 'json', mime: 'application/json', shrinks: 'words' }
};

export const isFileKind = (v: unknown): v is LibraryFileKind => typeof v === 'string' && Object.prototype.hasOwnProperty.call(FILE_KINDS, v);

/** What the file picker offers. */
export const LIBRARY_ACCEPT = Object.values(FILE_KINDS).flatMap((k) => [`.${k.ext}`, k.mime]).concat('.htm', '.markdown', '.tsv').join(',');

/** How many first bytes `sniffKind` wants. */
export const SNIFF_BYTES = 4096;

const ascii = (b: Uint8Array, from: number, to: number): string => {
  let s = '';
  for (let i = from; i < Math.min(to, b.length); i += 1) s += String.fromCharCode(b[i]);
  return s;
};

const hasBom16 = (b: Uint8Array): boolean => (b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff);

/** Words, not a program or a picture: no zero bytes and almost no control characters in the first few thousand. */
const looksLikeWords = (b: Uint8Array): boolean => {
  if (!b.length) return false;
  if (hasBom16(b)) return true;
  let odd = 0;
  const n = Math.min(b.length, SNIFF_BYTES);
  for (let i = 0; i < n; i += 1) {
    const c = b[i];
    if (c === 0) return false;
    if (c < 32 && c !== 9 && c !== 10 && c !== 13 && c !== 12 && c !== 27) odd += 1;
  }
  return odd / n < 0.01;
};

const HTML_START = /^<(?:!doctype\s+html|html|head|body)\b/i;
/** A web page, past an XML line and any comments before it. Taken off one by one: a pattern for them all can take forever. */
const startsAsPage = (words: string): boolean => {
  let rest = words.trimStart().replace(/^<\?xml[^>]*>/i, '').trimStart();
  while (rest.startsWith('<!--')) {
    const end = rest.indexOf('-->', 4);
    if (end < 0) return false;
    rest = rest.slice(end + 3).trimStart();
  }
  return HTML_START.test(rest);
};

export const isZip = (b: Uint8Array): boolean => b[0] === 0x50 && b[1] === 0x4b && (b[2] === 3 || b[2] === 5) && (b[3] === 4 || b[3] === 6);

/** A zip's kind, from what is inside it. `mimetype` is the text of the entry of that name (EPUB and OpenDocument carry one). */
export const zipKind = (names: ReadonlySet<string>, mimetype: string | null): LibraryFileKind | null => {
  const mt = (mimetype ?? '').trim();
  if (mt === FILE_KINDS.epub.mime || names.has('META-INF/container.xml')) return 'epub';
  if (mt === FILE_KINDS.odt.mime) return 'odt';
  if (names.has('word/document.xml')) return 'docx';
  if (names.has('ppt/presentation.xml')) return 'pptx';
  if (names.has('xl/workbook.xml')) return 'xlsx';
  return null;
};

/**
 * The kind from a file's first bytes; 'zip' when only its contents can say (zipKind), null when the library cannot
 * hold it. `name` and `declared` only choose among kinds of plain words.
 */
export const sniffKind = (head: Uint8Array, name = '', declared = ''): LibraryFileKind | 'zip' | null => {
  if (isZip(head)) return 'zip';
  // A PDF's mark may sit a little way in, after stray bytes a server put before it.
  if (ascii(head, 0, 1024).includes('%PDF-')) return 'pdf';
  if (ascii(head, 0, 5) === '{\\rtf') return 'rtf';
  if (!looksLikeWords(head)) return null;
  const start = hasBom16(head) ? new TextDecoder(head[0] === 0xff ? 'utf-16le' : 'utf-16be').decode(head.slice(0, SNIFF_BYTES)) : ascii(head, head[0] === 0xef ? 3 : 0, SNIFF_BYTES);
  if (startsAsPage(start)) return 'html';
  const ext = /\.([a-z0-9]{1,10})$/i.exec(name)?.[1]?.toLowerCase() ?? '';
  if (ext === 'md' || ext === 'markdown' || /markdown/i.test(declared)) return 'md';
  if (ext === 'csv' || ext === 'tsv' || /\bcsv\b|tab-separated/i.test(declared)) return 'csv';
  if (ext === 'json' || (/\bjson\b/i.test(declared) && /^\s*[[{]/.test(start))) return 'json';
  return 'txt';
};

/** A stored file's name on a person's disk: its title, made safe, and the right ending. */
export const downloadName = (title: string, kind: LibraryFileKind | undefined): string => {
  const base = title
    .normalize('NFC')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, 120);
  const name = base || 'Document';
  if (!kind) return name;
  const ext = `.${FILE_KINDS[kind].ext}`;
  return name.toLowerCase().endsWith(ext) ? name : `${name}${ext}`;
};
