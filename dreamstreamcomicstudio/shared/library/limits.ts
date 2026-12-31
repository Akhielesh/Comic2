// How much a library holds, and why these numbers. The server's own values come from its environment
// (server/src/library/limits.ts) and travel to the browser with the usage; these are the defaults both start from.

const MB = 1024 * 1024;

/**
 * Per person: 500 MB. Around two hundred novels, or a year of course PDFs. File storage beyond what the plan includes
 * costs the owner about two cents a gigabyte a month, so a completely full library costs about one cent a month.
 */
export const LIBRARY_LIMIT_BYTES = 500 * MB;

/**
 * Per file: 50 MB. The project's own upload ceiling in storage, larger than almost every book and paper, and small
 * enough that a phone can keep one to read offline. A larger file stays a link.
 */
export const LIBRARY_MAX_FILE_BYTES = 50 * MB;

/** Files and links together: far past anyone's shelf, and what keeps one listing to one quick answer. */
export const LIBRARY_MAX_ITEMS = 2000;

/** Highlights in one item. */
export const LIBRARY_MAX_HIGHLIGHTS = 1000;
/**
 * Everything a person marked together, with their notes: 4 MB, some ten thousand highlights. It travels with the shelf in
 * one answer, so it stays something a server and a phone can hold at once.
 */
export const LIBRARY_MAX_MARKED_BYTES = 4 * MB;
export const LIBRARY_MAX_TAGS = 20;
export const LIBRARY_TEXT_LIMITS = { title: 300, author: 300, tag: 40, highlight: 4000, note: 4000, label: 120, at: 400, language: 35, licence: 160, source: 120 } as const;

/** A cover picture as it is stored (a 320 px wide WebP is 10 to 40 KB). It does not count toward a person's room. */
export const LIBRARY_COVER_MAX_BYTES = 96 * 1024;
export const LIBRARY_COVER_WIDTH = 320;

/** A lossless pass is kept only when it takes at least this share off the file; otherwise the file stays as it is. */
export const LIBRARY_WORTH_COMPRESSING = 0.05;
/** A PDF gives up being read page by page while it downloads, so a pass has to be worth more: a tenth of the file. */
export const LIBRARY_WORTH_COMPRESSING_PDF = 0.1;
