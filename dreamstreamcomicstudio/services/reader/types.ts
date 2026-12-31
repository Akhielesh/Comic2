// The readers' contract. A file from anywhere (a message, an answer, the library, a link, a mail, inside a zip) becomes an
// `OpenFile`; one adapter per format draws it; `ReaderShell` gives every format the same bar, find, contents, highlights,
// "Ask about this" and full screen. Only `ReaderError` runs; the rest is types.
//
//   services/reader/openFile.ts        openInReader(request)      the one way anything opens a file
//   services/reader/place.ts           placeToAt, atToPlace, placeLabel
//   services/reader/fileStore.ts       bytes kept on this device, by their hash and their owner
//   services/reader/readerClient.ts    the worker that parses, one per open file
//   components/reader/registry.ts      ReaderKind to its adapter, each loaded only when a file needs it
//   components/reader/ReaderShell.tsx  the reader itself
import type { ComponentType } from 'react';
import type { LibraryFileKind, LicenceEvidence } from '../../shared/library/types';

/** Which adapter draws it. */
export type ReaderKind = 'pdf' | 'doc' | 'book' | 'sheet' | 'slides' | 'markdown' | 'text' | 'code' | 'json' | 'image' | 'audio' | 'video' | 'zip' | 'other';

/** SHA-256 of the bytes, in hex. */
export type FileKey = string;

/** Where the bytes come from. */
export type FileSource =
  /** On a message somebody sent. */
  | { from: 'attachment'; chatId: string; turnId: string; attachmentId: string }
  /** Made by a tool in an answer; `name` is its path on the files card. */
  | { from: 'made'; chatId: string; turnId: string; name: string }
  | { from: 'library'; itemId: string }
  | { from: 'email'; connectionId: string; messageId: string; attachmentId: string }
  | { from: 'link'; url: string }
  /** A file inside a zip that is open. */
  | { from: 'zip'; parent: FileKey; path: string }
  | { from: 'bytes' };

/** What opens a file. Give the bytes when they are at hand; a link or a library item is fetched by the reader. */
export interface OpenRequest {
  name: string;
  source: FileSource;
  blob?: Blob;
  mime?: string;
  /** Where to open it, in the words of `ReadingPlace.at`. The place reading stopped when left out. */
  at?: string;
  /** Words to find and show at once: a citation's passage. */
  show?: string;
  highlightId?: string;
  /** The chat that "Ask about this" goes to. The open chat when left out. */
  chatId?: string;
  /** What is known about a file from the web, for "Keep in the library". */
  about?: { title?: string; author?: string; pageUrl?: string; licence?: LicenceEvidence; coverUrl?: string };
  /** It came out of a connected account: what is asked about it never goes to a free model. */
  connected?: true;
}

export interface OpenFile {
  key: FileKey;
  name: string;
  mime: string;
  size: number;
  blob: Blob;
  kind: ReaderKind;
  /** The finer kind, when it is one the library keeps. */
  format?: LibraryFileKind;
  /** For code: the language of the highlighter ("python"). */
  language?: string;
  source: FileSource;
  request: OpenRequest;
  /** The name says one thing and the bytes another: a plain sentence. */
  odd?: string;
  /** The exact type as a file ending, whatever the name says: "ods", "tsv", "png", "doc" (packages/platform-read/src/detect.ts). */
  exact?: string;
  /** What a person calls it: "PDF", "Excel spreadsheet", "Python". */
  label?: string;
  /** For the kind 'other': why it cannot be shown and what to do instead, one or two plain sentences. */
  say?: string;
}

/**
 * A place in a file. It is written down as the string `ReadingPlace.at` (shared/library/types.ts), and place.ts turns one
 * into the other. The written forms: `p:12` and `p:12:0.4` (page, how far down it, 0 to 1), `s:3` (slide), `x:Sheet1!B4:D9`
 * (cells; the sheet's name percent-encoded), `b:<block>` and `b:<block>:<offset>` (a block of a Word file or a book, and a
 * character in it), `c:1200` (a character of plain words), `l:120` (a line of code), `j:<path>` (inside JSON), `t:63.5` (seconds).
 */
export type ReaderPlace =
  | { in: 'page'; page: number; down?: number }
  | { in: 'slide'; slide: number }
  | { in: 'cells'; sheet: string; range: string }
  | { in: 'block'; block: string; offset?: number }
  | { in: 'words'; offset: number }
  | { in: 'line'; line: number }
  | { in: 'path'; path: string }
  | { in: 'time'; seconds: number };

/** Words with where they start and stop. `before` and `after` find them again when the layout has moved. */
export interface ReaderPassage {
  text: string;
  from: ReaderPlace;
  to?: ReaderPlace;
  before?: string;
  after?: string;
  /** Which of the same words is meant, where they stand on the page, the slide or the line more than once: 2 is the second. */
  nth?: number;
  /** In words: "Page 12", "Chapter 3", "Sheet1, B4 to D9". */
  label: string;
  /** What has to be said with the words for a question about them, from the file as well: the names of the columns of marked
      cells and their figures over every row. Not a part of the passage itself. */
  context?: string;
}

export interface OutlineItem {
  title: string;
  /** 0 for the top level. */
  depth: number;
  place: ReaderPlace;
  /** Which of the `steps` begins here, from 0, where a step is known by its name: a book's chapters. */
  step?: number;
}

export interface FindHit {
  id: string;
  place: ReaderPlace;
  before: string;
  match: string;
  after: string;
  label: string;
}

/** A mark the reader must draw: a highlight, the words an answer pointed at, or the hit find is standing on. */
export interface ReaderMark {
  id: string;
  passage: ReaderPassage;
  as: 'highlight' | 'shown' | 'hit' | 'current-hit';
  /** A colour slot of the design system, 1 to 7, for a highlight. */
  hue?: number;
  /** It has a note or was asked about: drawn with a small sign, not by colour alone. */
  noted?: boolean;
}

/** What this file can do. The shell shows a control only when the adapter says yes. */
export interface ReaderCapabilities {
  find: boolean;
  outline: boolean;
  /** Small pictures of the pages or slides. */
  thumbs: boolean;
  zoom: boolean;
  /** Text size, line width and typeface for flowing text, instead of zoom. */
  type: boolean;
  select: boolean;
  highlight: boolean;
  print: boolean;
  /** Its own dark drawing ("Night page"). Flowing text follows the theme and says no. */
  night: boolean;
  listen: boolean;
  /** Pages can be turned a quarter (`ReaderHandle.turn`), and put side by side (`ReaderHandle.setAcross`). */
  turn?: boolean;
  across?: boolean;
  /** Slides can be presented, one at a time over the whole screen (`ReaderHandle.present`). */
  present?: boolean;
  /** Its words can be read page by page instead of by scrolling (`ReaderType.flow`). */
  paged?: boolean;
  /** Pages, slides, sheets: how many, and what one is called. Left out for text that only scrolls. */
  steps?: { count: number; one: string; many: string };
}

/** How flowing text is set. Remembered for all of them. */
export interface ReaderType {
  /** Steps from the normal size, -2 to 4. */
  size: number;
  face: 'sans' | 'serif';
  width: 'narrow' | 'normal' | 'wide';
  /** `close` is the news reader's third choice (the two share one setting); draw it as `normal` if you must. */
  spacing: 'close' | 'normal' | 'open';
  /** For a format that says `paged`. Scrolling when left out. */
  flow?: 'scroll' | 'pages';
}

export type ReaderZoom = number | 'width' | 'page';

/** What the open file gives the shell to steer it with. */
export interface ReaderHandle {
  capabilities: ReaderCapabilities;
  goTo(place: ReaderPlace, how?: { smooth?: boolean }): void;
  /** Hits in reading order as they are found. */
  find(words: string, how: { signal: AbortSignal; matchCase?: boolean }): AsyncIterable<FindHit>;
  outline(): Promise<OutlineItem[]>;
  /**
   * Draw a page's or slide's picture (0 is the first) at the width the canvas already has, and set its height to match.
   * The list of pages asks for 240; a page without words that is asked about goes as a picture of 1200.
   */
  thumb?(index: number, into: HTMLCanvasElement, signal: AbortSignal): Promise<void>;
  setZoom?(zoom: ReaderZoom): void;
  /** What is marked now; null when nothing is, or when it is not in the file. */
  selection(): ReaderPassage | null;
  /** Where the marked words stand on the screen, for the menu beside them. */
  selectionBox(): DOMRect | null;
  /**
   * Take the marks of the moment, all of them each time. Every piece drawn for a mark carries `data-mark="<its id>"`: the
   * shell opens a mark's menu beside it and follows the sentence being read aloud with it.
   */
  setMarks(marks: readonly ReaderMark[]): void;
  /**
   * Every word from a place on, for reading aloud and for asking about "this page". It may stop at the end of that page,
   * slide, sheet or chapter: the shell asks for the next one when it needs it.
   */
  wordsAt(place: ReaderPlace): Promise<string>;
  /** Where the words after those of `wordsAt` begin, for a file whose places do not count up. Null at its end. */
  wordsAfter?(place: ReaderPlace): ReaderPlace | null;
  /** A key pressed in the reader, asked before the reader's own keys: turning the pages of a book. True when it was used. */
  key?(key: string, shift: boolean): boolean;
  /** Draw every page for the printer and open its dialog. */
  print?(): Promise<void>;
  /** Turn every page a quarter, clockwise for 1. */
  turn?(by: 1 | -1): void;
  /** One page or two side by side. `auto` puts two where whole pages leave room for the second; `across` says what is shown. */
  setAcross?(across: 'auto' | 'one' | 'two'): void;
  across?(): 'one' | 'two';
  /** Present from the slide in view. Called straight from a press, which is what lets it fill the screen. */
  present?(): void;
}

export interface ReaderPosition {
  place: ReaderPlace;
  /** 0 to 100. */
  percent: number;
  /** "Page 12 of 240". */
  label: string;
  /** For `steps`: which one is in view, from 0. */
  step?: number;
}

/**
 * The View fills the box it is given and scrolls inside itself. Put `data-reader-scroll` on the element that scrolls and
 * keep its paddings on an element inside it: on a phone the bar lies over the page, so the shell sets that element's
 * `padding-top` (and `scroll-padding-top`), hides the bar while reading and brings it back on scrolling up. The look of
 * flowing text is also there as CSS on an element around the View: `--read-size`, `--read-leading`, `--read-measure`.
 * Where `zoom` is "width" or "page", say on the scrolling element which scale that is (`data-scale="1.24"`), so Larger and
 * Smaller step on from it. The functions given here stay the same for as long as the file is open.
 */
export interface ReaderViewProps<Doc> {
  file: OpenFile;
  doc: Doc;
  start?: ReaderPlace;
  zoom: ReaderZoom;
  night: boolean;
  type: ReaderType;
  onReady(handle: ReaderHandle): void;
  /** The place in view. The shell keeps it; call it no more than a few times a second. */
  onMove(position: ReaderPosition): void;
  /** Something is marked, or no longer is. The shell asks the handle what. */
  onSelect(): void;
  /** A mark was pressed. */
  onMark(id: string): void;
  /** A link in the file was pressed. The adapter never follows one itself. */
  onLink(link: { url: string } | { place: ReaderPlace }): void;
  /** The zoom changed by touch or wheel. */
  onZoom(zoom: ReaderZoom): void;
  /** Open a file that is inside this one (a zip's entry). */
  onOpen(request: OpenRequest): void;
}

/** Why a file cannot be shown, each with its own sentence and way on (components/reader/words.ts). */
export type ReaderTrouble = 'password' | 'wrong-password' | 'damaged' | 'too-large' | 'unsupported' | 'unsafe' | 'empty' | 'gone' | 'offline' | 'refused' | 'slow' | 'failed';

export class ReaderError extends Error {
  constructor(
    readonly trouble: ReaderTrouble,
    /** For the person, when the general sentence is not enough. */
    readonly say?: string
  ) {
    super(say ?? trouble);
    this.name = 'ReaderError';
  }
}

export interface ReaderLoad {
  signal: AbortSignal;
  /** 0 to 1. */
  progress(done: number): void;
  password?: string;
}

/** One format. `load` gives the first page as soon as it can; the rest may follow while the person reads. */
export interface ReaderAdapter<Doc = unknown> {
  kind: ReaderKind;
  load(file: OpenFile, io: ReaderLoad): Promise<Doc>;
  View: ComponentType<ReaderViewProps<Doc>>;
  /** Let go of the worker, the canvases and the object URLs. */
  dispose(doc: Doc): void;
}
