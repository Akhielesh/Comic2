# @dreamstream/platform-read

Files to plain data: the parsers behind the reader (`services/reader`, `components/reader`). They run in the reader's
worker, in the page where a worker cannot start, and in tests, so the shipped sources use the language and `TextDecoder`
and nothing else.

A file is somebody else's. Its content is rebuilt as the records of `src/contract.ts`; its markup is never kept, and
nothing in it runs or is fetched.

## The base

| File | What it gives |
|---|---|
| `contract.ts` | What the parsers return, and `ReadRefusal`: why a file cannot be read |
| `caps.ts` | Every limit, for a computer (`READ_CAPS`) and for a small device (`READ_CAPS_SMALL`) |
| `zip.ts` | `openZip(bytes, caps)`: the directory first, then one part at a time |
| `xml.ts` | `readXml` (events), `xmlReader` (fed in pieces), `xmlTree` (small parts only) |
| `decode.ts` | `decodeWords(bytes)`: words from bytes, whatever they are written in |
| `detect.ts` | `detectFile(head, name, type, zip?)`: what a file is, by its bytes, then its name |

## Documents and books

Each gives `Pages`: chapters of blocks, the contents, the notes, the pictures, and in `left` what is not shown, in words.
The same file always gives the same block ids.

| File | What it reads |
|---|---|
| `docx.ts` | Word: styles, lists counted as Word counts them, tables, notes, text boxes, equations, tracked changes as the final text |
| `odt.ts` | OpenDocument text |
| `rtf.ts` | Rich text, in any of its code pages |
| `html.ts` | A web page kept as a file; `htmlTree.ts` is its forgiving parser, which closes what was left open as a browser does |
| `epub.ts` | EPUB 2 and 3, chapter by chapter through `html.ts`; a protected book is refused, and says so |
| `blocks.ts` | What they share: runs, alt text, contents, and `pagesText`: a document as words with places, with headings that come back told apart (`namesApart`) and what is left out (`left`) |
| `svgPicture.ts` | Drawings (svg): one inside a page or a book built again from its shapes alone, one opened by itself measured before it is drawn |
| `raised.ts` | Raised and lowered figures, kept apart from the word they follow |
| `mathText.ts` | An equation as a line |

## Slides

| File | What it gives |
|---|---|
| `pptxText.ts` | Titles, text in reading order, tables, charts, notes, alt text, which slides are hidden; `pptxText`: the same as words with places |
| `pptxParts.ts` | What the drawing of one slide needs, washed; pictures, films and sounds one at a time |
| `chartPlain.ts` | A chart made plain for a renderer that knows less of number formats and names than Office does |
| `wash.ts` | Any Office package rebuilt from allowed parts only: no macro, embedded file, control, outside address or remote picture. Everything of ours that hands an Office file to a renderer hands over what this gives |

## Sheets and data

A sheet comes in parts (`RowsPart`: typed arrays, ten thousand cells cost a few hundred kilobytes), so the first rows are
there while the last ones are read. `SheetCells` finds a cell in them. Formulas are shown and never worked out: the
results are the ones the file was saved with.

| File | What it gives |
|---|---|
| `readTables.ts` | The way in: `streamTables` (parts as they come), `readTables` (all of it), `readWorkbook` (the contract's `Workbook`), `readTable` (a few rows for a card) |
| `xlsx.ts`, `xlsxStyles.ts` | Excel: values, formats, looks, merged cells, held rows, links, comments, tables, charts, pictures |
| `ods.ts` | OpenDocument sheets, the same |
| `csv.ts` | Plain tables: the separator, the letters and the way numbers are written are found, dates and codes stay as written |
| `cells.ts` | How cells are kept, and their addresses |
| `numberFormat.ts` | A number as its format writes it |
| `sheetShape.ts` | Where the data of a sheet begins, its heading and total; what each column holds |
| `sheetText.ts` | Sheets as words with real addresses, for search and for questions; figures where rows are left out |
| `sheetRules.ts`, `sheetCharts.ts`, `sheetPicture.ts` | Colours by rule, charts as names and numbers, one picture at a time |
| `quickXml.ts` | A faster reader for the two parts that hold a million cells; `xml.ts` reads everything else |
| `json.ts` | JSON and JSON lines as a flat list of values (`JsonTape`), the place of a fault, and a list of alike objects as a sheet |

## Rules

- **Limits before work.** A size is read from the directory before anything is unpacked, and the bytes are counted again
  while they come, so a part that says it is small and is not stops there. A new limit goes into `caps.ts`, not into a
  parser.
- **Names never lead anywhere.** A package's names are keys in memory. One that climbs out, starts at a root, or hides a
  control character is left out and counted (`leftOut`).
- **XML has no document type.** No entity is expanded but the five of XML and, where asked for, the named letters of web
  pages. Depth and the number of nodes are limited. `forgive` reads a broken web page to its end; everything else is
  `damaged` at the first error.
- **Links are `https:`, `http:` or `mailto:`.** Anything else keeps its words and loses its address.
- **Pictures come from the file**, with a type decided from their bytes. An address to one on the web is dropped.
- **One error.** Throw `ReadRefusal(code, sentence?)`. The codes have sentences of their own in
  `components/reader/words.ts`; give one only when you know more. An error a parser did not mean becomes `damaged`.
- **Steady ids.** The same file gives the same block ids, because places and highlights are written down with them.
- Imports: `fflate`, `saxes`, each other, and `shared/library/fileKinds` for the kinds the library keeps.
  `src/purity.test.ts` holds this.

## Adding a parser

1. Write it here as a pure function: `(bytes, caps, …) => data`. Read parts with `openZip` and `readXml`; for a part that
   can be very large use `zip.pieces` with `xmlReader`, so it is never held whole.
2. Add one line to `services/reader/parsers.ts`. That is the worker's list of jobs; `ReaderClient.run` takes its types
   from there.
3. Export it from `src/index.ts`, and never import that file from the app's first load.
4. Test it with files made in the test (`src/zip.testkit.ts` builds packages, also broken and hostile ones). No file of a
   real person goes into this repository.

```bash
npx vitest run packages/platform-read
npx tsc -p packages/platform-read/tsconfig.json
```
