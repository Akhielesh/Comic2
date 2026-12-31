// What a person is told about a file on a message: how much there is of it, or in one sentence why it could not be read
// and what to do.
import type { AttachedReading } from '../../../services/chatFiles/types';
import { stepsText, type ChatFileTrouble } from '../../../shared/files/chatFiles';
import { sizeWords } from '../../../shared/library/words';

const SHORT: Record<ChatFileTrouble, string> = {
  password: 'Locked with a password',
  damaged: 'Damaged',
  'too-large': 'Too large to read',
  'old-office': 'Old Office format',
  'no-words': 'No words in it',
  unsupported: 'Cannot be read here',
  empty: 'Empty',
  failed: 'Could not be read',
  'not-ready': 'Not read yet',
  'not-here': 'Not on this device'
};

/** Under the file's name: "24 pages", "3 sheets", "A scan, 24 pages". */
export const amountOf = (read: AttachedReading): string => {
  const amount = read.steps ? stepsText(read.steps) : '';
  if (read.state === 'wordless') return amount ? `A scan, ${amount}` : 'A scan';
  if (read.state === 'unread') return SHORT[read.why ?? 'failed'];
  if (read.wordless) return `${amount}, ${read.wordless} without words`;
  return amount || read.label;
};

const LONG: Partial<Record<ChatFileTrouble, (name: string) => string>> = {
  password: (n) => `${n} is locked with a password, so it cannot be read. Save a copy without the password and attach that.`,
  damaged: (n) => `${n} is damaged and cannot be read. Try another copy of it.`,
  'too-large': (n) => `${n} is too large to read on this device. Attach the part you need.`,
  'old-office': (n) => `${n} is in an Office format from before 2007. Save it as docx, xlsx, pptx or PDF and attach that.`,
  unsupported: (n) => `${n} cannot be read here. Attach it as a PDF, a Word file or plain text.`,
  empty: (n) => `There is nothing in ${n}.`,
  failed: (n) => `The words in ${n} could not be read this time. Attach it again to try once more.`
};

/** What the person can do about pages that are pictures: the button after the sentence, or its last words without one. */
export const CHOOSE_ONE = 'Choose one that can';

/** One sentence and a next step, or null when nothing is wrong. `blind`: another model could look at it (CHOOSE_ONE). */
export const troubleOf = (name: string, read: AttachedReading, seesPictures: boolean): { words: string; blind?: true } | null => {
  if (read.state === 'unread') {
    const words = LONG[read.why ?? 'failed']?.(name);
    return words ? { words } : null;
  }
  if (!read.wordless || seesPictures) return null;
  const words = read.state === 'wordless' ? `${name} is a scan, and this model cannot look at pictures.` : `${read.wordless} of the pages in ${name} ${read.wordless === 1 ? 'is a picture, and this model cannot look at it' : 'are pictures, and this model cannot look at them'}.`;
  return { words, blind: true };
};

/** For files too large for a message: their words go, the file stays. */
export const staysLine = (files: readonly { name: string; size: number }[], inLibrary: boolean): string => {
  const where = inLibrary ? 'in your library' : 'on this device';
  if (files.length === 1) return `${files[0].name} is ${sizeWords(files[0].size)}, too large for a message. Its words go with the message, and the file stays ${where}.`;
  return `${files.length} files are too large for a message. Their words go with it, and the files stay ${where}.`;
};
