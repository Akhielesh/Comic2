// A file on a chat message, as its words travel with a request. They are taken out in the person's browser
// (services/chatFiles); the server unpacks them for the one answer they came with (server/src/ai/files/chatFiles.ts) and
// keeps nothing. Limits are checked on both sides.

/** Files of one chat that travel with a request: those of this message first, then the newest earlier ones. */
export const MAX_CHAT_FILES = 10;
/** The compressed words of one file, and of all files of a request, in base64 characters: about 1,000 pages in all. */
export const MAX_FILE_WORDS_CHARS = 900_000;
export const MAX_ALL_FILE_WORDS_CHARS = 1_200_000;
/** Unpacked, in bytes: measured while it unpacks, never after. */
export const MAX_FILE_WORDS_BYTES = 8 * 1024 * 1024;
export const MAX_ALL_FILE_WORDS_BYTES = 12 * 1024 * 1024;
/** Pages, headings or blocks of rows of one file: counted before they are taken apart. */
export const MAX_FILE_SECTIONS = 20_000;
export const MAX_FILE_NAME_CHARS = 120;

/**
 * What became of its words:
 *   read       all of them are here;
 *   partly     some pages are pictures, or only the first part of a very long file travels;
 *   wordless   it holds pictures of pages only (a scan);
 *   unread     they could not be taken out; `why` says so.
 */
export type ChatFileState = 'read' | 'partly' | 'wordless' | 'unread';

/** Why the words of a file are not here. Each has its own sentence for the person and for the model. */
export type ChatFileTrouble =
  | 'password'
  | 'damaged'
  | 'too-large'
  /** A Word, Excel or PowerPoint file from before 2007. */
  | 'old-office'
  /** Sound, film, an archive, a program: a kind without words to take. */
  | 'no-words'
  | 'unsupported'
  | 'empty'
  /** Taking the words out failed for a reason that may pass. */
  | 'failed'
  /** The person sent the message before they were ready. */
  | 'not-ready'
  /** An earlier file of this chat whose words are not on this device. */
  | 'not-here';

export const CHAT_FILE_TROUBLES: readonly ChatFileTrouble[] = ['password', 'damaged', 'too-large', 'old-office', 'no-words', 'unsupported', 'empty', 'failed', 'not-ready', 'not-here'];

/** How many there are, and what one is called: 24 pages, 3 sheets, 40 slides. */
export interface ChatFileSteps {
  count: number;
  one: string;
  many: string;
}
export const stepsText = (steps: ChatFileSteps): string => `${steps.count.toLocaleString('en-US')} ${steps.count === 1 ? steps.one : steps.many}`;

/** One stretch of a file in reading order: its mark ("Page 12"), its place (`ReadingPlace.at`) and its words. */
export type PackedSection = [label: string, at: string, text: string];
/** What the compressed words hold. */
export interface PackedWords {
  v: 1;
  sections: PackedSection[];
  /** How many sections the whole file has; more than `sections` when only its first part travels. */
  total: number;
}

/**
 * A name as the model reads and cites it: one line without quotes, brackets or anything that ends a fence. It is the
 * person's own file name, so it is data like the rest.
 */
export const plainFileName = (name: string): string => {
  const plain = name
    .normalize('NFC')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069"“”[\]【】`<>/\\]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (plain.length <= MAX_FILE_NAME_CHARS) return plain || 'File';
  const ending = /\.[a-z0-9]{1,8}$/i.exec(plain)?.[0] ?? '';
  return `${plain.slice(0, MAX_FILE_NAME_CHARS - ending.length - 1).trimEnd()}…${ending}`;
};

/** `name`, or "name (2).pdf" when it is taken. */
export const freeFileName = (name: string, taken: (name: string) => boolean): string => {
  if (!taken(name)) return name;
  const dot = name.lastIndexOf('.');
  const [stem, ending] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
  for (let n = 2; ; n += 1) if (!taken(`${stem} (${n})${ending}`)) return `${stem} (${n})${ending}`;
};
