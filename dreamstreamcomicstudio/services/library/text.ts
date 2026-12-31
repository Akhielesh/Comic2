// The words inside a kept file, for finding a passage and for giving a chat the part that matters. A format joins by
// registering its extractor; the readers bring theirs (PDF, EPUB, Word), plain words are here already.
//
//   registerTextExtractor(['pdf'], () => import('../reader/pdfText').then((m) => m.extractPdfText));
//
// `extractText(doc, range)` then works for it everywhere: "Use in chat", search in a book, asking about a passage.
import type { LibraryDoc, LibraryFileKind } from '../../shared/library/types';
import type { ReadAs } from '../reader/readAs';
import { library } from './store';

/** One stretch of the document in reading order: a page, a chapter, a heading's text. */
export interface TextSection {
  index: number;
  /** For a person: "Page 12", "Chapter 3". */
  label: string;
  /** Where it starts, in the same terms as a reading place (`ReadingPlace.at`), so a reader can go there. */
  at: string;
  text: string;
}
export interface OutlineEntry {
  title: string;
  at: string;
  /** 0 for the top level. */
  depth: number;
}
export interface DocText {
  sections: TextSection[];
  /** How many sections the whole document has, whatever range was asked for. */
  total: number;
  outline: OutlineEntry[];
  title?: string;
  author?: string;
  language?: string;
  pageCount?: number;
  /** Pages that hold only a picture, how many and which ones: their words could not be taken. */
  wordless?: number;
  wordlessPages?: number[];
  /** The file does not say which letters it is written with, and these were taken: "Cyrillic (Windows)". */
  guessed?: string;
  /** What the words are without, in plain words: "3 comments". */
  left?: string[];
  /** Rows of a file with one table, its headings counted: the sections leave rows out when there are very many. */
  rowCount?: number;
}
/** Sections to read, first to last, both included. Everything when left out. */
export interface TextRange {
  from?: number;
  to?: number;
}
/** What is known of the file. `readAs`: how somebody told the reader to read it. */
export type DocToRead = Pick<LibraryDoc, 'title' | 'kind' | 'language'> & { readAs?: ReadAs };
export type TextExtractor = (file: Blob, doc: DocToRead, range?: TextRange, signal?: AbortSignal, progress?: (share: number) => void) => Promise<DocText>;

const extractors = new Map<LibraryFileKind, () => Promise<TextExtractor>>();

/** Teach the library to read a format. The loader runs the first time a file of that kind is read. Returns an undo. */
export const registerTextExtractor = (kinds: readonly LibraryFileKind[], load: () => Promise<TextExtractor>): (() => void) => {
  const before = kinds.map((k) => [k, extractors.get(k)] as const);
  for (const kind of kinds) extractors.set(kind, load);
  return () => {
    for (const [kind, was] of before) {
      if (extractors.get(kind) !== load) continue;
      if (was) extractors.set(kind, was);
      else extractors.delete(kind);
    }
  };
};

export const canExtractText = (kind: LibraryFileKind | undefined): boolean => Boolean(kind && extractors.has(kind));

/** Read the words of a file that is already open. `progress` is told how much is done, 0 to 1, by a format that can say. */
export const extractFrom = async (file: Blob, doc: DocToRead, range?: TextRange, signal?: AbortSignal, progress?: (share: number) => void): Promise<DocText> => {
  const load = doc.kind && extractors.get(doc.kind);
  if (!load) throw new Error('The words in this kind of file cannot be read yet.');
  return (await load())(file, doc, range, signal, progress);
};

/** Read the words of an item, opening it first (from this device when it is here). */
export const extractText = async (item: Pick<LibraryDoc, 'id' | 'title' | 'kind' | 'language'>, range?: TextRange, signal?: AbortSignal): Promise<DocText> =>
  extractFrom(await library.open(item.id, { signal }), item, range, signal);

const plain = () => import('./extractors/words').then((m) => m.extractWords);
registerTextExtractor(['txt', 'md', 'json'], plain);
// With their own headings, tables and notes; a place is `b:<block>`.
registerTextExtractor(['docx', 'odt', 'rtf', 'html', 'epub'], () => import('../reader/flowFile').then((m) => m.extractFlowText));
registerTextExtractor(['pdf'], () => import('../reader/pdfText').then((m) => m.extractPdfText));
// Titles, words in reading order, tables, notes; a place is `s:<slide>`.
registerTextExtractor(['pptx'], () => import('../reader/slidesText').then((m) => m.extractSlidesText));
// Sheet by sheet, each block of rows under the names of its columns; a place is `x:<sheet>!<cells>`.
registerTextExtractor(['xlsx', 'csv'], () => import('../reader/sheetFile').then((m) => m.extractSheetText));
