// How much a reader takes on, in one table. Every limit is checked before the work it guards: sizes a file declares are
// read from its directory first, and what comes out is measured against them while it comes.

const MB = 1024 * 1024;

export interface ReadCaps {
  /** The file as it arrived. */
  fileBytes: number;
  /** Everything in a package, unpacked. */
  unpackedBytes: number;
  /** One part of a package, unpacked. */
  entryBytes: number;
  /** One part that is read piece by piece and never held whole (`Zip.pieces`): a large sheet. */
  streamedBytes: number;
  entries: number;
  /** Files in a zip that is only listed. */
  listedEntries: number;
  /** A part larger than `ratioFrom` may not be more than this many times its packed size. */
  ratio: number;
  ratioFrom: number;
  /** Files inside files: a zip in a zip is opened this many levels down. */
  zipDepth: number;
  xmlDepth: number;
  xmlNodes: number;
  /** One paragraph, one cell. */
  textRun: number;
  /** Blocks of a document or a book. */
  blocks: number;
  tableCells: number;
  /** All pictures of a file together, and one of them; and the largest canvas or picture in pixels. */
  pictures: number;
  pictureBytes: number;
  picturePixels: number;
  /** Cells of a workbook held at once; the rows a sheet can say it has. */
  cells: number;
  sheets: number;
  slides: number;
  pages: number;
  /** Words given to the assistant and to find. */
  textCharacters: number;
  /** To the first thing on the screen, in milliseconds; after it the reading is stopped and said to be slow. */
  firstContentMs: number;
  /** Pages of a PDF drawn at once, and one canvas in pixels. */
  drawnPages: number;
  canvasPixels: number;
}

/** A computer. */
export const READ_CAPS: Readonly<ReadCaps> = {
  fileBytes: 100 * MB,
  unpackedBytes: 256 * MB,
  entryBytes: 64 * MB,
  streamedBytes: 256 * MB,
  entries: 4000,
  listedEntries: 20_000,
  ratio: 400,
  ratioFrom: 8 * MB,
  zipDepth: 2,
  xmlDepth: 256,
  xmlNodes: 8_000_000,
  textRun: 1_000_000,
  blocks: 200_000,
  tableCells: 200_000,
  pictures: 4000,
  pictureBytes: 32 * MB,
  picturePixels: 100_000_000,
  cells: 2_000_000,
  sheets: 500,
  slides: 2000,
  pages: 20_000,
  textCharacters: 20_000_000,
  firstContentMs: 20_000,
  drawnPages: 8,
  canvasPixels: 24_000_000
};

/** A phone, or any device with little memory. */
export const READ_CAPS_SMALL: Readonly<ReadCaps> = {
  ...READ_CAPS,
  fileBytes: 30 * MB,
  unpackedBytes: 120 * MB,
  entryBytes: 32 * MB,
  streamedBytes: 120 * MB,
  xmlNodes: 3_000_000,
  blocks: 80_000,
  tableCells: 80_000,
  pictureBytes: 12 * MB,
  picturePixels: 40_000_000,
  cells: 300_000,
  textCharacters: 8_000_000,
  drawnPages: 3,
  canvasPixels: 12_000_000
};
