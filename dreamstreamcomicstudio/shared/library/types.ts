// The library's books and documents: the one contract the server (server/src/library, routes/library.ts), the browser
// (services/library) and the reader share. A `LibraryDoc` is a book, a paper or a file a person keeps; the pictures and
// files that only passed through a chat stay what they were (services/chatLibrary.ts).

/** What the file is, decided from its bytes (fileKinds.ts), never from its name. */
export type LibraryFileKind = 'pdf' | 'epub' | 'docx' | 'odt' | 'pptx' | 'xlsx' | 'rtf' | 'md' | 'html' | 'txt' | 'csv' | 'json';

/** Which shelf it stands on. */
export type LibraryShelf = 'book' | 'document';

/**
 * Where the file itself is:
 *   account  kept with the account, readable on every device;
 *   device   only on this device (nobody is signed in, or the account's library is not set up yet);
 *   link     no file is kept, only where it can be read.
 */
export type LibraryPlaceKept = 'account' | 'device' | 'link';

/** Lossless only: the bytes that come back are the bytes that were saved. */
export type LibraryCompression = 'none' | 'gzip';

/** How it came in: found in an answer and saved by itself, from an address, from the person's own files, from a chat file. */
export type LibraryAddedBy = 'auto' | 'address' | 'upload' | 'chat';

/**
 * Why a file from the web may be kept. Nothing is kept from an address without it; the item stays a link.
 *   public-domain   nobody holds the rights;
 *   open-licence    the licence lets anyone copy it (Creative Commons and the like), named in `words`;
 *   publisher-free  the publisher gives this file away itself, from its own site.
 */
export type LicenceBasis = 'public-domain' | 'open-licence' | 'publisher-free';

export interface LicenceEvidence {
  basis: LicenceBasis;
  /** The licence as a person would read it: "Public domain in the USA", "CC BY 4.0". */
  words: string;
  /** Where the licence is stated. */
  url?: string;
  /** Who says so: "Project Gutenberg", "arXiv". */
  source?: string;
}

/** Where the person stopped. `at` belongs to the format (a page, a chapter, a character) and only its reader reads it. */
export interface ReadingPlace {
  at: string;
  /** How far through the whole, 0 to 100. */
  percent: number;
  /** The place in words: "Page 12 of 240", "Chapter 3". */
  label?: string;
  /** When the person was there (ms). The newest place wins between devices. */
  when: number;
}

/** A chat and the turn in it where a highlight was asked about. */
export interface HighlightAsk {
  chatId: string;
  turnId: string;
  when: number;
}

export interface LibraryHighlight {
  id: string;
  /** Where it is, in the same terms as `ReadingPlace.at`. */
  at: string;
  /** The words that were marked. */
  text: string;
  note?: string;
  /** A colour slot of the design system, 1 to 7. */
  hue: number;
  /** The place in words, for a list: "Page 12". */
  label?: string;
  /** The chats and turns it was asked about in, oldest first. */
  asked: HighlightAsk[];
  createdAt: number;
  updatedAt: number;
}

export interface LibraryDoc {
  id: string;
  shelf: LibraryShelf;
  /** Unknown for a link that was never opened. */
  kind?: LibraryFileKind;
  title: string;
  author?: string;
  /** A language tag ("en", "pt-BR"). */
  language?: string;
  pageCount?: number;
  /** The cover to draw: a short-lived address from the server or an on-device one. None: a cover is set in type. */
  cover?: string;
  kept: LibraryPlaceKept;
  mimeType?: string;
  /** The file as it arrived, and as it is stored. */
  originalBytes?: number;
  storedBytes?: number;
  compression: LibraryCompression;
  /** SHA-256 of the file as it arrived. */
  hash?: string;
  /** The page it was found on, and the file's own address. */
  pageUrl?: string;
  fileUrl?: string;
  licence?: LicenceEvidence;
  addedBy: LibraryAddedBy;
  /** The chat and turn it came from. */
  chatId?: string;
  turnId?: string;
  /** It came out of a connected account (mail, drive): it never reaches a free model. */
  connected?: true;
  place?: ReadingPlace;
  highlights: LibraryHighlight[];
  tags: string[];
  createdAt: number;
  updatedAt: number;
  /** Last opened to read (ms). */
  openedAt?: number;
}

export interface LibraryUsage {
  usedBytes: number;
  /** Set aside for saves that are still running. */
  heldBytes: number;
  limitBytes: number;
  /** The largest single file. */
  maxFileBytes: number;
  /** Files and links together. */
  count: number;
}

/**
 * Reading material found by a tool or in an answer, with what is known about it. A tool that finds a free download puts
 * these in its card's data as `resources` (services/library/candidates.ts reads them); no licence, no saving.
 */
export interface LibraryResource {
  /** The file itself. */
  url: string;
  /** The page a person would open. */
  pageUrl?: string;
  title: string;
  author?: string;
  shelf?: LibraryShelf;
  kind?: LibraryFileKind;
  language?: string;
  sizeBytes?: number;
  pageCount?: number;
  /** A small picture of the cover, over https. */
  coverUrl?: string;
  licence?: LicenceEvidence;
}

/** Why a file was not kept. Each has its sentence in words.ts. */
export type NotKeptReason =
  | 'no-licence' // nothing says it may be kept
  | 'too-big' // over the largest file
  | 'full' // the person's room is used up
  | 'too-many' // the most items a library holds
  | 'refused' // the site does not let the app fetch it
  | 'not-a-file' // the address opens a page (a sign-in, a paywall), not the file
  | 'unsupported' // a kind of file the library cannot hold
  | 'unreachable' // the site did not answer
  | 'busy'; // too many saves at once: try again

export type SaveOutcome =
  | { outcome: 'kept'; doc: LibraryDoc; usage?: LibraryUsage }
  /** The same file was here already. */
  | { outcome: 'already'; doc: LibraryDoc; usage?: LibraryUsage }
  /** Only the link was kept, and why; no reason when a link was all the person asked for. */
  | { outcome: 'link'; doc: LibraryDoc; why?: NotKeptReason; usage?: LibraryUsage };

/** What a person may change by hand (the reader sets the page count and language it learns). */
export interface LibraryDocPatch {
  title?: string;
  author?: string | null;
  tags?: string[];
  shelf?: LibraryShelf;
  pageCount?: number;
  language?: string;
}

/** A short-lived way to read the stored file. */
export interface LibraryFileLink {
  url: string;
  /** When the link stops working (ms). */
  expiresAt: number;
  compression: LibraryCompression;
  mimeType: string;
}
