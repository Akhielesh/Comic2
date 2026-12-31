# What the reader opens

Which files open in the app, what each can do, how large they may be, every place a file can be opened from, and how to
add a format. How the reader itself works (where it stands, marking and asking, the parts of the code) is in
[file-reader.md](file-reader.md). See it with sample files in Settings, Gallery, "File reader".

## What opens

A file is what its bytes say it is; its name only helps where bytes cannot tell (`packages/platform-read/src/detect.ts`).

| Kind | Endings | What it can do |
| --- | --- | --- |
| `pdf` | pdf | Pages as printed, contents, small pages, find, marks, night look, scans as pictures, print |
| `doc` | docx, odt, rtf, html | Set for reading: headings, lists, tables, notes, pictures; text settings, reading aloud |
| `book` | epub | The same, by chapters, with the time left in one |
| `sheet` | xlsx, ods, csv, tsv | Sheets, frozen rows, sort, filter, formulas, one cell in full |
| `slides` | pptx | As their maker saw them, with notes; presenting; an outline where one cannot be drawn |
| `markdown` | md | Set like a document. Pictures on the web stay there until "Show them" is pressed |
| `json` | json, jsonl | A tree that folds, find in keys and values |
| `text` | txt, log, srt and others | Paragraphs put together again where lines were broken by hand, chapters, another alphabet |
| `code` | about ninety endings | Colours, line numbers, wrap, copy, "Go to a line", marks by line |
| `image` | png, jpg, gif, webp, avif, bmp, ico, svg, heic, tiff, jxl | Zoom, move, turn, facts of the photo, ask about a part |
| `audio` | mp3, wav, flac, ogg, m4a, aac, aiff, weba | Speed, 15 seconds back and forward, the place kept, captions as a text to follow |
| `video` | mp4, mov, webm, mkv, avi, ogv | The same, with captions over the film |
| `zip` | zip | Folders with sizes, find by name, one file or all; a file in it opens here, with a way back |
| `other` | everything else | What it is, why it is not shown, what to do instead, download |

Some of these depend on the browser: HEIC and TIFF show in Safari, and a film or a sound plays when the browser knows
its format. Where it does not, the page says so and offers the download.

Code is coloured with lowlight, drawn from its tree of words and never from markup. The common languages load first and
the rest only when a file needs one (`services/reader/grammars.common.ts`, `grammars.all.ts`).

Captions are read from `.vtt` and `.srt`: from a file beside the film with the same name when both are in a zip, or
from one the person adds.

## Right words and figures

What the reader shows and what the assistant is told is what the file says. Where something is left out, joined or
guessed, that is said, to the person in the reader and to the assistant beside the words.

**PDF**
- What is printed the same at the head or foot of the pages is given once, on the first of them, and the assistant is told so.
- Filled in form fields, words typed onto a page and comments are given with their page (`services/reader/pdfFields.ts`).
- Pages without words are named, and told as a scan only when they are one. So is a page that could not be read.
- A page can be asked for by the number printed on it: "Page 52 (p. 40)" (`services/library/compose.ts` `standsAt`).
- Arabic letters that are drawn as one sign keep their order (`services/reader/pdfJoined.ts`).

**Documents and slides**
- Lists count as the program counts them, empty numbered lines too. Slides count on after a point below.
- A joined table cell keeps its column. For the assistant, a cell joined to the one above it says "(as above)".
- Ticked boxes and chosen entries of forms are read. Deleted words of tracked changes are not.
- Raised figures stay apart from the word before them, and a note is named where it stands: `[note 2]`.
- Words crossed out in the file are crossed out in the reader and marked `~~900~~` for the assistant.
- A chart is a table, with days, shares and amounts written as the chart writes them. After sixty points comes how many
  are not shown, then the last one.
- What the words of a document are without ("3 comments") goes to the assistant as well (`left`).

**Tables**
- A csv file has its separator found by which one makes even rows, and its numbers read as the file writes them: `1,000`
  is a thousand or one, by the other numbers of the file. Where both can be meant, the reader offers the choice.
- `(500.00)` and `250.00-` are below zero. Codes with leading zeros and long numbers stay as written.
- Dates without a pattern of their own follow the person's language on screen and are `2024-03-05` for the assistant.
- Lengths of time stay lengths: `30:15` is thirty hours and a quarter.
- Hidden rows and columns, joined cells, crossed out cells and formulas saved without a result are told. Rows
  the file hides are not in the figures of marked cells, and a question about those cells says how many were left out.

**The letters and numbers a person chose** in the reader are the ones the assistant gets (`services/reader/readAs.ts`).

**Places**
- A highlight keeps which of several equal words on a line it stands on, and where it ends: `p:12:0.5~2-14` is the second
  time these words stand there, up to page 14 (`services/reader/place.ts`).
- Headings that come back carry the one above them, "Summary (Costs)". A cited one opens where the quoted words stand.
- A cell is cited with its sheet, "[Budget.xlsx, Costs, B12]". Without one it leads to the only sheet that has such a row,
  or to the sheet named just before it in the same brackets; where several could be meant it stays plain words.

Not covered: words typed into the fields of a saved web page, the numbers of charts in OpenDocument text, and words crossed
out inside a table on a slide. What a slide deck leaves out is said in the reader only. Comments in Word are counted, not
quoted.

## Limits

They are in one table, `packages/platform-read/src/caps.ts`, and are looked at before the work they guard.

| | Computer | Phone, or little memory |
| --- | --- | --- |
| The file | 100 MB | 30 MB |
| All of a package, unpacked | 256 MB | 120 MB |
| One part of it | 64 MB | 32 MB |
| Files listed in a zip | 20,000 | 20,000 |
| Zips inside zips that open | 2 | 2 |
| Letters of a text | 20 million | 8 million |
| Cells held at once | 2 million | 300,000 |
| A picture | 100 megapixels | 40 megapixels |

Smaller limits of one reader: text and code show 500,000 lines and print 40,000; code past 1.5 million letters stays in
one colour; the shape of a sound is drawn up to 20 minutes and 40 MB, and not on a phone; a Markdown file loads up to
200 pictures from the web. A file fetched from a link may be 25 MB.

What is within these limits and still too much to show at once:

- Documents, books, web pages, Markdown, sheets and slides are read beside the page, in the worker, which is let go of when
  it takes too long. A web page is read by `htmlTree.ts`, never by the browser itself.
- A very long cell is drawn as far as it can be seen; the line above the sheet has all of it.
- A slide with more shapes, words or cells than a page can draw is told in words (`components/reader/adapters/slidesDraw.ts`).
- A drawing (svg) is shown as a picture made from its own words. One that repeats a shape too often is not drawn, and says so.
- A file that is small and still holds more than the device can show says that, and offers the download.

## Doors

Everything opens through `openInReader` (`services/reader/openFile.ts`), which answers whether a reader took the file. When
none did, a door does what it did before: it saves the file, or opens the address in a new tab.

| Where | What opens |
| --- | --- |
| A message | Each attached file and picture, and pasted text (shown as "Pasted text", with its lines) |
| The files card, a bundle of files | "Open" on every row that can be read |
| A document card | "Open". "PDF" prints it through the reader's own paper (`components/reader/marked/printMarkdown.ts`) |
| A deck card | "Open", as the slides file it downloads |
| The Library | Files and kept documents. Pictures keep their own viewer, which steps through them |
| An email | Each attached file, with the download beside it |
| A link in an answer or in the sources | "Read here" when the address ends in a file or leads to a free copy (`services/reader/fileLink.ts`) |
| Books and papers | The free copy the card names |
| A zip | Each file in it |

A file that came from a connected account, or from an answer that read one, carries `connected`, so questions about it
go only where that account's words may go. That holds for the picture of a page as well.

## Files from a link

`POST /api/files/open { url }` (`server/src/routes/files.ts`) fetches one https address that a person pressed and passes
its bytes on. It uses the Library's fetcher (`server/src/library/fetchFile.ts`): public addresses only, each redirect
checked again, 25 MB, the type taken from the bytes. Nothing is stored. No cookie and no referrer is sent. A web page is
refused, and so is a site that asks for a sign-in or a payment: the reader then gives one plain sentence and the link.
It needs an account: a person who is not signed in gets a sentence that says so, and the link. 20 files in a minute, 150
in an hour and 300 in a day for each person, three on their way at once.

A mail link in a file shows the address and the subject it would write to before the mail program opens. Anything else
the file put into the link is left out.

## Adding a format

1. **Say what it is.** Add its ending, type and name to `FACTS` in `detect.ts` (or to `CODE` for a language), and the first
   bytes that show it where it has some. The file picker follows by itself (`READER_ACCEPT`). A format we cannot draw goes
   to `OTHERS` with one honest sentence and a way on.
2. **Read it in the worker.** A parser is pure code in `packages/platform-read/src`, given `ReadCaps`, run as a job of
   `services/reader/parsers.ts`. It gives back words and what they mean, never markup. A file of words that can be told as
   headings, paragraphs, tables and pictures needs only that: the reader for documents draws them.
3. **Draw it.** When it needs a page of its own, write `components/reader/adapters/<kind>.tsx` as
   [file-reader.md](file-reader.md) says, and add the kind to `ReaderKind` and to `registry.ts`. Load anything heavy inside
   `load`, so nobody pays for it before opening such a file.
4. **Keep to the rules.** None of a file reaches the page as HTML; opening it asks nothing of another site; a link is told
   through `onLink`; a limit is a line in `caps.ts`.
5. **Try it.** Tests with a good file, a broken one, one that is too large and one that tries to do something
   (`components/reader/adapters/others.test.tsx` shows the short way). Add a sample to
   `components/chat/gallery/readerSamples.ts`, made in code, and a row to the table above.
