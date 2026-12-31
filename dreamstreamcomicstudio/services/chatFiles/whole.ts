// How much of a file its words are: whether they stop before the file does, and which of its pages are pictures. The same
// for a file on a message (read.ts) and for a book from the library (request.ts), so both are told the same way.
import { READ_CAPS } from '../../packages/platform-read/src/caps';
import type { DocText } from '../library/text';

interface Words {
  text: string;
}

/** Pages without words that are remembered by number. */
const MAX_SCANNED = 200;

const stoppedEarly = (sections: readonly Words[]): boolean => sections.reduce((n, s) => n + s.text.length, 0) >= READ_CAPS.textCharacters;

/**
 * How many sections the whole file has. Pages and slides without words are no sections, so fewer sections than pages does
 * not say that the end is missing; only a file longer than a reader takes ends early.
 */
export const wholeOf = (paged: boolean, text: DocText, sections: readonly Words[]): number => {
  if (paged && !stoppedEarly(sections)) return sections.length;
  return Math.max(sections.length, text.total - (text.sections.length - sections.length));
};

/** Pages of a PDF that hold no words, by number, and how many there are. */
export const scannedOf = (text: DocText): { scanned: number[]; wordless: number } => {
  // The extractor knows a page that is a picture from one that is blank.
  if (text.wordless !== undefined && text.wordlessPages) return { scanned: text.wordless ? text.wordlessPages.slice(0, MAX_SCANNED) : [], wordless: text.wordless };
  const withWords = new Set(text.sections.filter((s) => s.text.trim()).map((s) => Number(/^p:(\d+)/.exec(s.at)?.[1])));
  // Nobody looked at the pages after the place where reading stopped.
  const pages = stoppedEarly(text.sections) ? Math.max(...withWords) : (text.pageCount ?? text.total);
  const missing: number[] = [];
  for (let n = 1; n <= pages && missing.length < MAX_SCANNED; n += 1) if (!withWords.has(n)) missing.push(n);
  return { scanned: text.wordless === 0 ? [] : missing, wordless: text.wordless ?? pages - withWords.size };
};
