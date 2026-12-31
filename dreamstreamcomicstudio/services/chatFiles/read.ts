// From a file somebody attached to its words: what it is, how much there is of it, and what stands in it. Runs while the
// person writes. The words come through the library's one door (services/library/text.ts extractFrom), so a format whose
// reader has registered there works here too. Loaded with the first file.
import type { ChatFileSteps, ChatFileTrouble } from '../../shared/files/chatFiles';
import type { LibraryFileKind } from '../../shared/library/types';
import type { PassageSection } from '../library/passages';
import { canExtractText, extractFrom, type DocText, type OutlineEntry } from '../library/text';
import { toOpenFile } from '../reader/identify';
import { readAsOf } from '../reader/readAs';
import { ReaderError, type FileKey, type OpenFile, type ReaderKind, type ReaderTrouble } from '../reader/types';
import type { AttachedReading } from './types';
import { scannedOf, wholeOf } from './whole';
import type { FileWords } from './words';

export interface ReadAttached {
  key: FileKey;
  kind: ReaderKind;
  format?: LibraryFileKind;
  mime: string;
  read: AttachedReading;
  /** Null when there are none; `read.why` or `read.state` says what is the matter. */
  words: FileWords | null;
  outline: OutlineEntry[];
  title?: string;
  author?: string;
}

/** Taking the words out of one file is given up after this long. */
const READ_MS = 120_000;
const LINES = 120;

const TROUBLE: Partial<Record<ReaderTrouble, ChatFileTrouble>> = {
  password: 'password',
  'wrong-password': 'password',
  damaged: 'damaged',
  'too-large': 'too-large',
  unsupported: 'unsupported',
  unsafe: 'unsupported',
  empty: 'empty'
};
const REFUSED: Record<string, ChatFileTrouble> = { password: 'password', damaged: 'damaged', 'too-large': 'too-large', unsupported: 'unsupported', unsafe: 'unsupported', empty: 'empty' };

export const troubleOf = (error: unknown): ChatFileTrouble => {
  if (error instanceof ReaderError) return TROUBLE[error.trouble] ?? 'failed';
  const code = (error as { name?: string; code?: string } | null)?.name === 'ReadRefusal' ? (error as { code: string }).code : '';
  return REFUSED[code] ?? 'failed';
};

/** Word, Excel and PowerPoint from before 2007: "doc", "xls", "ppt", or an Office container nobody can tell more of. */
const OLD_OFFICE = new Set(['doc', 'xls', 'ppt', 'dot', 'xlt', 'pps', 'pot', 'ole']);

const whyWordless = (file: OpenFile): ChatFileTrouble => {
  if (file.exact === 'locked') return 'password';
  if (file.exact && OLD_OFFICE.has(file.exact)) return 'old-office';
  return ['image', 'audio', 'video', 'zip'].includes(file.kind) ? 'no-words' : 'unsupported';
};

/** Code is cited by its lines, and its reader opens at one. */
const linesOf = async (file: Blob, encoding?: string): Promise<DocText> => {
  const { decodeWords } = await import('../../packages/platform-read/src/decode');
  const lines = decodeWords(new Uint8Array(await file.arrayBuffer()), encoding).text.replace(/(?:\r\n?|\n)$/, '').split(/\r\n?|\n/);
  const sections = [];
  for (let at = 0; at < lines.length; at += LINES) {
    const text = lines.slice(at, at + LINES).join('\n');
    if (text.trim()) sections.push({ index: sections.length, label: `Lines ${at + 1} to ${Math.min(lines.length, at + LINES)}`, at: `l:${at + 1}`, text });
  }
  return { sections, total: sections.length, outline: [] };
};

const steps = (count: number, one: string, many = `${one}s`): ChatFileSteps | undefined => (count > 0 ? { count, one, many } : undefined);
const wordCount = (sections: readonly PassageSection[]): number => sections.reduce((n, s) => n + (s.text.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}'’-]*/gu)?.length ?? 0), 0);
const lineCount = (sections: readonly PassageSection[]): number => sections.reduce((n, s) => n + (s.text.trim() ? s.text.trim().split('\n').length : 0), 0);

/** How much of it there is, as a person would say it: pages, slides, sheets, rows, lines, words. */
const stepsOf = (kind: ReaderKind, exact: string | undefined, text: DocText): ChatFileSteps | undefined => {
  switch (kind) {
    case 'pdf':
      return steps(text.pageCount ?? text.total, 'page');
    case 'slides':
      return steps(text.pageCount ?? text.total, 'slide');
    case 'sheet': {
      const names = new Set(text.sections.map((s) => /^x:(.*)!/.exec(s.at)?.[1]).filter(Boolean));
      return exact === 'csv' || exact === 'tsv' ? steps(text.rowCount ?? lineCount(text.sections), 'row') : steps(names.size, 'sheet');
    }
    case 'code':
      return steps(lineCount(text.sections), 'line');
    default:
      return text.pageCount ? steps(text.pageCount, 'page') : steps(wordCount(text.sections), 'word');
  }
};

const extract = async (file: OpenFile, signal: AbortSignal, progress?: (share: number) => void): Promise<DocText | null> => {
  if (file.kind === 'code') return linesOf(file.blob, readAsOf(file.key)?.encoding);
  // An OpenDocument sheet is no kind of the library's own, but it is read by the reader of workbooks.
  const format = file.format ?? (file.exact === 'ods' ? 'xlsx' : undefined);
  if (!canExtractText(format)) return null;
  return extractFrom(file.blob, { title: file.name, kind: format, readAs: readAsOf(file.key) }, undefined, signal, progress);
};

/** Never throws, except when it is let go of (`signal`): what cannot be read is said in `read.why`. */
export const readAttached = async (blob: Blob, name: string, signal: AbortSignal, progress?: (share: number) => void): Promise<ReadAttached> => {
  let file: OpenFile;
  try {
    file = await toOpenFile(blob, { name, source: { from: 'bytes' }, ...(blob.type ? { mime: blob.type } : {}) });
  } catch (error) {
    signal.throwIfAborted();
    return { key: `unread-${crypto.randomUUID()}`, kind: 'other', mime: blob.type || 'application/octet-stream', read: { state: 'unread', why: troubleOf(error), label: 'File', size: blob.size }, words: null, outline: [] };
  }
  signal.throwIfAborted();
  const base = { key: file.key, kind: file.kind, ...(file.format ? { format: file.format } : {}), mime: file.mime };
  const about = { label: file.label ?? 'File', size: file.size };

  const clock = new AbortController();
  const stop = (): void => clock.abort(signal.reason);
  signal.addEventListener('abort', stop, { once: true });
  const late = setTimeout(() => clock.abort(new ReaderError('slow')), READ_MS);
  try {
    const text = await Promise.race([
      extract(file, clock.signal, progress),
      new Promise<never>((_, reject) => clock.signal.addEventListener('abort', () => reject(clock.signal.reason), { once: true }))
    ]);
    if (!text) return { ...base, read: { state: 'unread', why: whyWordless(file), ...about }, words: null, outline: [] };
    const sections = text.sections.filter((s) => s.text.trim()).map(({ label, at, text: words }) => ({ label, at, text: words }));
    const { scanned, wordless } = file.kind === 'pdf' ? scannedOf(text) : { scanned: [], wordless: 0 };
    const amount = stepsOf(file.kind, file.exact, text);
    const has = { ...about, ...(amount ? { steps: amount } : {}), ...(scanned.length ? { scanned } : {}), ...(wordless ? { wordless } : {}), ...(text.guessed ? { guessed: text.guessed } : {}), ...(text.left?.length ? { left: text.left.slice(0, 12) } : {}) };
    if (!sections.length) {
      const pages = file.kind === 'pdf' && wordless > 0;
      return { ...base, read: { state: pages ? 'wordless' : 'unread', ...(pages ? {} : { why: 'empty' as const }), ...has }, words: null, outline: [] };
    }
    return {
      ...base,
      read: { state: wordless ? 'partly' : 'read', ...has },
      words: { sections, total: wholeOf(file.kind === 'pdf' || file.kind === 'slides', text, sections) },
      outline: text.outline,
      ...(text.title?.trim() ? { title: text.title.trim() } : {}),
      ...(text.author?.trim() ? { author: text.author.trim() } : {})
    };
  } catch (error) {
    signal.throwIfAborted();
    return { ...base, read: { state: 'unread', why: troubleOf(error), ...about }, words: null, outline: [] };
  } finally {
    clearTimeout(late);
    signal.removeEventListener('abort', stop);
  }
};
