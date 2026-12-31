// What the reader's worker can do with a file: one line per job, each loading its parser only when it is asked for. A
// parser is a pure function of packages/platform-read; it gets the bytes and these limits, and gives plain data back
// (no functions, no DOM), because the answer crosses from the worker to the page.
//
// To add one, add a line here. Its options, its answer and the parts it hands over on the way are known to
// `ReaderClient.run` (readerClient.ts) from its types.
import type { ReadCaps } from '../../packages/platform-read/src/caps';
import type { SheetPart } from '../../packages/platform-read/src/cells';
import type { TableOptions } from '../../packages/platform-read/src/readTables';
import type { ReadAs } from './readAs';

export interface ParserIo<Options = Record<string, never>, Part = never> {
  caps: ReadCaps;
  options: Options;
  /** Hand over something to show while the rest is read: the first rows, the first chapter. */
  part(part: Part): void;
  /** 0 to 1. */
  progress(done: number): void;
}
export type Parser<Options, Part, Result> = (bytes: Uint8Array, io: ParserIo<Options, Part>) => Result | Promise<Result>;

/** What is inside a zip, for its list. */
export interface ZipListing {
  files: { path: string; size: number; changed?: number; locked?: true }[];
  /** Files whose names lead out of the zip: left out, and counted. */
  leftOut: number;
}

const job = <Options, Part, Result>(load: () => Promise<Parser<Options, Part, Result>>): (() => Promise<Parser<Options, Part, Result>>) => load;

export const PARSERS = {
  /** The words of a plain file, whatever they are written in. `encoding`: the one the person chose. */
  words: job(async () => {
    const { decodeWords } = await import('../../packages/platform-read/src/decode');
    return (bytes: Uint8Array, { options }: ParserIo<{ encoding?: string }>) => decodeWords(bytes, options.encoding);
  }),
  /** What the words of a file of code are, for their colours. `text`: the file's words as the page shows them. */
  colours: job(async () => {
    const { colourCode } = await import('./codeColours');
    return (_bytes: Uint8Array, { options }: ParserIo<{ text: string; language: string }>) => colourCode(options.text, options.language);
  }),
  /** A drawing (SVG) as it is shown, once it is known that the browser can draw it. */
  drawing: job(async () => {
    const { drawingWords } = await import('../../packages/platform-read/src/svgPicture');
    return (bytes: Uint8Array, { caps }: ParserIo) => drawingWords(bytes, caps);
  }),
  'zip-list': job(async () => {
    const { openZip } = await import('../../packages/platform-read/src/zip');
    return (bytes: Uint8Array, { caps }: ParserIo): ZipListing => {
      const zip = openZip(bytes, caps, { listing: true });
      return {
        files: zip.names.map((path) => {
          const changed = zip.changed(path)?.getTime();
          return { path, size: zip.size(path), ...(changed === undefined ? {} : { changed }), ...(zip.locked(path) ? { locked: true as const } : {}) };
        }),
        leftOut: zip.leftOut
      };
    };
  }),
  /** One file out of a zip. */
  'zip-file': job(async () => {
    const { openZip } = await import('../../packages/platform-read/src/zip');
    return (bytes: Uint8Array, { caps, options }: ParserIo<{ path: string }>): Uint8Array => openZip(bytes, caps, { listing: true }).bytes(options.path);
  }),
  // Documents and books, as blocks (contract `Pages`).
  docx: job(async () => {
    const { readDocx } = await import('../../packages/platform-read/src/docx');
    return (bytes: Uint8Array, { caps }: ParserIo) => readDocx(bytes, caps);
  }),
  odt: job(async () => {
    const { readOdt } = await import('../../packages/platform-read/src/odt');
    return (bytes: Uint8Array, { caps }: ParserIo) => readOdt(bytes, caps);
  }),
  rtf: job(async () => {
    const { readRtf } = await import('../../packages/platform-read/src/rtf');
    return (bytes: Uint8Array, { caps }: ParserIo) => readRtf(bytes, caps);
  }),
  epub: job(async () => {
    const { readEpub } = await import('../../packages/platform-read/src/epub');
    return (bytes: Uint8Array, { caps, progress }: ParserIo) => readEpub(bytes, caps, progress);
  }),
  html: job(async () => {
    const { readHtml } = await import('../../packages/platform-read/src/html');
    return (bytes: Uint8Array, { caps }: ParserIo) => readHtml(bytes, caps);
  }),
  /** Blocks too, with the addresses of pictures it only points at. */
  markdown: job(async () => {
    const { loadMarkdown } = await import('./markdownParser');
    const { markdownBlocks } = await loadMarkdown(() => import('./markdownBlocks'));
    return (bytes: Uint8Array, { caps }: ParserIo) => markdownBlocks(bytes, caps);
  }),
  // Slides: the words of all of them at once, what is needed to draw one of them when it is near.
  slides: job(async () => {
    const { openDeck } = await import('../../packages/platform-read/src/pptxParts');
    return (bytes: Uint8Array, { caps, progress }: ParserIo) => openDeck(bytes, caps, progress);
  }),
  'slide-parts': job(async () => {
    const { slideParts } = await import('../../packages/platform-read/src/pptxParts');
    return (bytes: Uint8Array, { caps, options }: ParserIo<{ slide: number; have: string[] }>) => slideParts(bytes, caps, options.slide, options.have);
  }),
  'slide-picture': job(async () => {
    const { deckPicture } = await import('../../packages/platform-read/src/pptxParts');
    return (bytes: Uint8Array, { caps, options }: ParserIo<{ part: string }>) => deckPicture(bytes, caps, options.part);
  }),
  'slide-media': job(async () => {
    const { deckMedia } = await import('../../packages/platform-read/src/pptxParts');
    return (bytes: Uint8Array, { caps, options }: ParserIo<{ part: string }>) => deckMedia(bytes, caps, options.part);
  }),
  'slides-text': job(async () => {
    const { deckText, readPptx } = await import('../../packages/platform-read/src/pptxText');
    return (bytes: Uint8Array, { caps, progress }: ParserIo) => deckText(readPptx(bytes, caps, progress), caps);
  }),
  // Workbooks, CSV and TSV. The parts are the answer (cells.ts `SheetPart`, for `BookCells`): the first rows come at once.
  tables: job(async () => {
    const { streamTables } = await import('../../packages/platform-read/src/readTables');
    return (bytes: Uint8Array, { caps, options, part, progress }: ParserIo<Omit<TableOptions, 'progress'>, SheetPart>) => streamTables(bytes, caps, part, { ...options, progress });
  }),
  /** The same as words, for the assistant and the library. */
  'tables-text': job(async () => {
    const [{ readTables }, { tablesText }] = await Promise.all([import('../../packages/platform-read/src/readTables'), import('../../packages/platform-read/src/sheetText')]);
    return (bytes: Uint8Array, { caps, options, progress }: ParserIo<ReadAs>) => {
      const { book, facts } = readTables(bytes, caps, { ...options, progress: (done) => progress(done * 0.8) });
      return tablesText(book, caps, { csv: facts.format === 'csv', left: facts.left });
    };
  }),
  /** One of the pictures that lie on a sheet. */
  'table-picture': job(async () => {
    const { sheetPicture } = await import('../../packages/platform-read/src/sheetPicture');
    return (bytes: Uint8Array, { caps, options }: ParserIo<{ part: string }>) => sheetPicture(bytes, caps, options.part);
  }),
  /** The first rows of a table, for a preview. */
  'tables-glance': job(async () => {
    const { readTable } = await import('../../packages/platform-read/src/readTables');
    return (bytes: Uint8Array, { caps, options }: ParserIo<{ name: string; rows?: number; columns?: number; sheet?: string; locale?: string }>) => readTable(bytes, options.name, { ...options, caps });
  }),
  /** JSON and JSON Lines, as a list of values beside the text (json.ts). A fault is an answer, not a refusal. */
  json: job(async () => {
    const [{ readJson }, { decodeWords }] = await Promise.all([import('../../packages/platform-read/src/json'), import('../../packages/platform-read/src/decode')]);
    return (bytes: Uint8Array, { caps, options }: ParserIo<{ lines?: boolean }>) => readJson(decodeWords(bytes).text, caps.cells * 2, options.lines);
  }),
  /** One of its lists of alike objects, as a sheet. */
  'json-table': job(async () => {
    const [{ readJson, nodeAt, jsonTable }, { decodeWords }] = await Promise.all([import('../../packages/platform-read/src/json'), import('../../packages/platform-read/src/decode')]);
    return (bytes: Uint8Array, { caps, options, part }: ParserIo<{ lines?: boolean; path: string; name: string }, SheetPart>) => {
      const { tape } = readJson(decodeWords(bytes).text, caps.cells * 2, options.lines);
      const node = tape ? nodeAt(tape, options.path) : null;
      if (tape && node !== null) jsonTable(tape, node, options.name, part, caps.cells);
    };
  })
};

export type JobName = keyof typeof PARSERS;
type ParserOf<J extends JobName> = Awaited<ReturnType<(typeof PARSERS)[J]>>;
type IoOf<J extends JobName> = Parameters<ParserOf<J>>[1];
export type JobOptions<J extends JobName> = IoOf<J>['options'];
export type JobPart<J extends JobName> = Parameters<IoOf<J>['part']>[0];
export type JobResult<J extends JobName> = Awaited<ReturnType<ParserOf<J>>>;
