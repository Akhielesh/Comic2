// @dreamstream/platform-read: files to plain data. Never import this barrel from the app's first load: the reader's worker
// loads each parser on its own (services/reader/parsers.ts). README.md has the rules.
export * from './contract.js';
export { READ_CAPS, READ_CAPS_SMALL, type ReadCaps } from './caps.js';
export { openZip, safeEntryName, type Zip } from './zip.js';
export { childOf, childrenOf, findNode, readXml, textOf, xmlReader, xmlTree, type XmlAttrs, type XmlEvents, type XmlNode, type XmlOptions, type XmlReader } from './xml.js';
export { HTML_ENTITIES } from './entities.js';
export { decodeWords, ENCODINGS, type Decoded } from './decode.js';
export { detectFile, endingOf, isKnownEnding, isOldOffice, READER_ACCEPT, type Detected, type DetectedKind, type PackageLook } from './detect.js';
export { readDocx, docxText } from './docx.js';
export { readOdt, odtText } from './odt.js';
export { readRtf, rtfText } from './rtf.js';
export { readEpub, epubText } from './epub.js';
export { readHtml, htmlText } from './html.js';
export { readPptx, pptxText, slideSays, type Deck, type SlidePiece, type SlideText } from './pptxText.js';
export { deckMedia, deckPicture, openDeck, slideParts, type DrawnPart, type OpenedDeck } from './pptxParts.js';
export { officeWash, washOffice, type OfficeWash, type WashedOffice } from './wash.js';
export { blockSays, pagesText } from './blocks.js';
export { readTable, readTables, readWorkbook, streamTables, tableFormat, type TableFacts, type TableFormat, type TableGlance, type TableOptions } from './readTables.js';
export { readXlsx } from './xlsx.js';
export { readOds } from './ods.js';
export { CSV_SHEET, DELIMITERS, type CsvFacts, type DecimalSign, type Delimiter } from './csv.js';
export { areaName, areaOf, BookCells, cellName, columnLetters, KIND, SheetCells, type Area, type SheetPart } from './cells.js';
export { columnFacts, shapeOf, type ColumnFacts, type SheetShape } from './sheetShape.js';
export { cellsContext, sheetWords, tablesText } from './sheetText.js';
export { sheetPicture } from './sheetPicture.js';
export { numberFormat, writeWith } from './numberFormat.js';
export { jsonTable, JSON_KIND, nodeAt, pathOf, readJson, tableFields, type JsonFault, type JsonRead, type JsonTape } from './json.js';
