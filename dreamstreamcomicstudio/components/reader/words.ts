// Every sentence the reader says when a file cannot be shown: what is so, and the next step. One place, so all formats say
// the same thing the same way.
import { FILE_KINDS } from '../../shared/library/fileKinds';
import { sizeWords } from '../../shared/library/words';
import type { OpenFile, OpenRequest, ReaderKind, ReaderTrouble } from '../../services/reader/types';

/** What can be done about it, in the order the buttons stand. */
export type TroubleStep = 'password' | 'again' | 'download' | 'page' | 'close';

export interface TroubleWords {
  title: string;
  say: string;
  steps: readonly TroubleStep[];
}

type Facts = {
  name?: string;
  size?: number;
  most?: number;
  /** False while the file itself is not here: then no sentence may speak of a download. */
  download?: boolean;
  /** Its web page can be opened. */
  page?: boolean;
  /** It came with a mail. */
  mail?: boolean;
};

const onDevice = ({ download, page, mail }: Facts): string =>
  download !== false ? 'Download it and open it on your device.' : page ? 'Open its web page and download it there.' : mail ? 'Open the mail and download it there.' : 'Download it where it came from, and open it on your device.';
const againOr = ({ download, page, mail }: Facts): string =>
  download !== false ? 'Try again, or download it and open it on your device.' : page ? 'Try again, or open its web page instead.' : mail ? 'Try again in a moment, or open it from the mail itself.' : 'Try again in a moment.';

const OLD_KINDS: readonly [RegExp, string][] = [
  [/\.doc$/i, 'Save it as .docx, then open it here.'],
  [/\.ppt$/i, 'Save it as .pptx, then open it here.'],
  [/\.xls$/i, 'Save it as .xlsx, then open it here.'],
  [/\.(mobi|azw3?|kfx)$/i, 'Save it as EPUB, then open it here.'],
  [/\.(pages|numbers|key)$/i, 'Export it as PDF, then open it here.']
];

const WORDS: Record<ReaderTrouble, (facts: Facts) => TroubleWords> = {
  password: () => ({ title: 'This file has a password', say: 'Type it to open the file. It stays on this device.', steps: ['password'] }),
  'wrong-password': () => ({ title: 'That is not the password', say: 'Check it and try again.', steps: ['password'] }),
  damaged: () => ({ title: 'This file is damaged', say: 'Part of it is missing, so it cannot be shown. Get a fresh copy and open that.', steps: ['download', 'page'] }),
  'too-large': (facts) => ({
    title: 'This file is too large to show here',
    // A small file can hold more than fits: rows, pages or pictures packed very tightly.
    say: `${!facts.size || !facts.most ? '' : facts.size > facts.most ? `It is ${sizeWords(facts.size)}, and up to ${sizeWords(facts.most)} can be shown on this device. ` : 'There is more in it than this device can show. '}${onDevice(facts)}`,
    steps: ['download', 'page']
  }),
  unsupported: (facts) => ({
    title: 'This kind of file cannot be shown here',
    say: OLD_KINDS.find(([ends]) => ends.test(facts.name ?? ''))?.[1] ?? onDevice(facts),
    steps: ['download', 'page']
  }),
  unsafe: () => ({ title: 'This file was not opened', say: 'It is built in a way that can harm a device. Only open it if you know who made it.', steps: ['close'] }),
  empty: () => ({ title: 'This file is empty', say: 'There is nothing in it to read. Ask for it again, or open another copy.', steps: ['page', 'close'] }),
  gone: () => ({ title: 'This file is no longer there', say: 'It was removed, or its link has run out. Open it again from where it came from.', steps: ['page', 'close'] }),
  // Only the browser knows that somebody is offline. A file that did not come while it says otherwise may be the site's fault.
  offline: () => ({ title: globalThis.navigator?.onLine === false ? 'You are offline' : 'The connection did not work', say: 'This file is not on this device yet. Check your connection, then try again.', steps: ['again'] }),
  refused: ({ page }) => ({ title: 'The site did not let this file be opened here', say: page === false ? 'Open it where it came from, or try again.' : 'Open its page in a new tab instead.', steps: ['page', 'again'] }),
  slow: (facts) => ({ title: 'This file is taking too long', say: againOr(facts), steps: facts.download === false ? ['again', 'page'] : ['again', 'download'] }),
  failed: (facts) => ({ title: 'This file could not be opened', say: againOr(facts), steps: ['again', 'download', 'page'] })
};

/** `say` is the sentence of an error that knows more than the general one. */
export const troubleWords = (trouble: ReaderTrouble, facts: Facts = {}, say?: string): TroubleWords => {
  const words = WORDS[trouble](facts);
  return say && say !== trouble ? { ...words, say } : words;
};

export const KIND_WORDS: Record<ReaderKind, string> = {
  pdf: 'PDF',
  doc: 'Document',
  book: 'Book',
  sheet: 'Spreadsheet',
  slides: 'Slides',
  markdown: 'Notes',
  text: 'Text',
  code: 'Code',
  json: 'Data',
  image: 'Picture',
  audio: 'Sound',
  video: 'Video',
  zip: 'Zip folder',
  other: 'File'
};
export const kindWords = (file: Pick<OpenFile, 'kind' | 'format'>): string => (file.format ? FILE_KINDS[file.format].label : KIND_WORDS[file.kind]);

/** What a reading app calls it: a title when one is known, else the file's name without its ending for a book. */
export const nameOf = (request: Pick<OpenRequest, 'name' | 'about'>, file?: Pick<OpenFile, 'name' | 'kind'>): string => request.about?.title || file?.name || request.name || 'File';

/** The page a file came from, when it is one that may be opened. */
export const pageOf = (request: OpenRequest): string | undefined => {
  const url = request.about?.pageUrl ?? (request.source.from === 'link' ? request.source.url : undefined);
  return url && /^https?:\/\//i.test(url) ? url : undefined;
};

export interface SafeLink {
  url: string;
  /** Who it leads to: a site, or the address of a mail. */
  to: string;
  mail: boolean;
  /** What the file wrote over the mail. */
  subject?: string;
  /** The link held more for the mail (other receivers, its text), which was left out. */
  less?: true;
}

/** Only these may be followed out of a file. */
export const safeLink = (url: string): SafeLink | null => {
  try {
    const at = new URL(url.trim());
    if (at.username || at.password) return null;
    if (at.protocol === 'mailto:') return mailLink(at);
    if (at.protocol !== 'https:' && at.protocol !== 'http:') return null;
    return { url: at.href, to: at.hostname.replace(/^www\./, ''), mail: false };
  } catch {
    return null;
  }
};

/** Written again from what the dialog shows, so a mail never leaves with a receiver or words nobody saw. */
const mailLink = (at: URL): SafeLink | null => {
  const people = decodeURIComponent(at.pathname).split(',').map((p) => p.trim()).filter(Boolean);
  // eslint-disable-next-line no-control-regex
  if (!people.length || people.some((p) => /[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/.test(p))) return null;
  const more = [...at.searchParams].map(([name, value]) => [name.toLowerCase(), value.replace(/\s+/g, ' ').trim()] as const);
  const subject = more.find(([name, value]) => name === 'subject' && value)?.[1].slice(0, 300);
  return {
    url: `mailto:${people.map((p) => encodeURIComponent(p).replace(/%40/g, '@')).join(',')}${subject ? `?subject=${encodeURIComponent(subject)}` : ''}`,
    to: people.join(', '),
    mail: true,
    ...(subject ? { subject } : {}),
    ...(more.some(([name, value]) => name !== 'subject' && value) ? { less: true as const } : {})
  };
};
