// Every honest way to get a book, built from the numbers a catalogue has for it. A link here opens the real page of the
// place it names; what is behind it (a waiting list, a price) is never claimed.
import type { BookDetails, BookEdition, FoundBook } from '../../apiTypes.js';
import { freeFileFor, freeSourceOf } from '../library/licence.js';
import type { LibraryResource } from '../library/types.js';
import { languageName } from './language.js';

export type WayKind = 'read' | 'listen' | 'borrow' | 'library' | 'buy';
export interface BookWay {
  kind: WayKind;
  /** What a press does: "Read it free". */
  label: string;
  /** Where it goes: "Project Gutenberg". */
  at: string;
  /** What to know before: one short line. */
  note: string;
  url: string;
  /** A free text that can be read in the app and kept, with the licence it was found under. */
  file?: LibraryResource;
}

export const COVERS = 'https://covers.openlibrary.org';
/** A cover picture by its number. "No picture" is a failed load, not a grey page. */
export const coverUrl = (cover: number | undefined, size: 'S' | 'M' | 'L' = 'M'): string | undefined => (cover && cover > 0 ? `${COVERS}/b/id/${cover}-${size}.jpg?default=false` : undefined);
export const workUrl = (id: string): string => `https://openlibrary.org/works/${encodeURIComponent(id)}`;
export const editionUrl = (id: string): string => `https://openlibrary.org/books/${encodeURIComponent(id)}`;
export const subjectUrl = (subject: string): string => `https://openlibrary.org/search?subject=${encodeURIComponent(subject)}`;

const STANDARD_ID = /^[a-z0-9-]+(?:[/_][a-z0-9-]+)+$/;
const standardPath = (id: string): string | null => (STANDARD_ID.test(id) ? id.replace(/_/g, '/') : null);

type TextOf = Pick<FoundBook, 'title' | 'by' | 'pages' | 'cover' | 'gutenberg' | 'standardEbooks' | 'textIn' | 'languages'>;
export interface FreeText { file: LibraryResource; page: string; at: string; /** Undefined when the catalogue does not say it. */ language?: string }

/** The language a text is wanted in when nobody named one. */
export const USUAL_LANGUAGE = 'en';
/**
 * The book with the free text of the wanted language in front. A work has texts in several languages, and the first one
 * listed is any of them; the editions say which is which.
 */
export const inLanguage = <T extends FoundBook>(b: T, texts: BookDetails['texts'], want = USUAL_LANGUAGE): T => {
  const said = texts?.find((t) => t.language === want) ?? texts?.find((t) => t.gutenberg === b.gutenberg && t.language);
  const { standardEbooks, textIn: _was, ...rest } = b;
  return {
    ...rest,
    ...(said ? { gutenberg: said.gutenberg, textIn: said.language } : b.textIn ? { textIn: b.textIn } : {}),
    // Standard Ebooks publishes in English only.
    ...(standardEbooks && !(want !== USUAL_LANGUAGE && said?.language === want) ? { standardEbooks } : {})
  } as T;
};

/** The free text that can be opened and kept: Standard Ebooks where there is one (it is set with care), else Project Gutenberg. */
export const freeText = (b: TextOf): FreeText | null => {
  const about = { title: b.title, ...(b.by[0] ? { author: b.by.slice(0, 2).join(', ') } : {}), shelf: 'book' as const, kind: 'epub' as const, ...(coverUrl(b.cover) ? { coverUrl: coverUrl(b.cover)! } : {}) };
  const path = b.standardEbooks ? standardPath(b.standardEbooks) : null;
  const candidates = [
    path ? { url: `https://standardebooks.org/ebooks/${path}/downloads/${path.replace(/\//g, '_')}.epub`, page: `https://standardebooks.org/ebooks/${path}` } : null,
    b.gutenberg ? { url: freeFileFor(`https://www.gutenberg.org/ebooks/${b.gutenberg}`)?.url ?? '', page: `https://www.gutenberg.org/ebooks/${b.gutenberg}` } : null
  ];
  for (const c of candidates) {
    const source = c?.url ? freeSourceOf(c.url) : null;
    const language = path && c === candidates[0] ? USUAL_LANGUAGE : (b.textIn ?? (b.languages?.length === 1 ? b.languages[0] : undefined));
    if (c && source) return { file: { ...about, url: c.url, pageUrl: c.page, licence: source.licence }, page: c.page, at: source.name, ...(language ? { language } : {}) };
  }
  return null;
};

const ELSEWHERE = 'Elsewhere, check your own country\u2019s rules.';
/**
 * `edition` is the one picked, for the links that need its number. `want`: the language asked for, when one was. A text in
 * another language says so and does not lead; one whose language is not stated is a link to its page and no file to keep.
 */
export const waysToGet = (b: FoundBook, edition?: BookEdition, want?: string): BookWay[] => {
  const ways: BookWay[] = [];
  const late: BookWay[] = [];
  const text = freeText(b);
  if (text) {
    const other = text.language && text.language !== (want ?? USUAL_LANGUAGE) ? ` in ${languageName(text.language)}` : '';
    (other && want ? late : ways).push({ kind: 'read', label: `Read it free${other}`, at: text.at, note: `${text.language ? '' : 'Its language is not stated here: check it there. '}${text.file.licence!.words}. ${ELSEWHERE}`, url: text.page, ...(text.language ? { file: text.file } : {}) });
  } else if (b.access === 'free') ways.push({ kind: 'read', label: 'Read it free', at: 'Open Library', note: `A scan of a printed copy, on their page${(b.languages?.length ?? 0) > 1 ? '. Check its language there' : ''}. Free in the USA. ${ELSEWHERE}`, url: workUrl(b.id) });
  if (b.librivox) ways.push({ kind: 'listen', label: 'Listen free', at: 'LibriVox', note: `The catalogue lists a recording read by volunteers${(b.languages?.length ?? 0) > 1 ? ', its language not stated' : ''}. Public domain in the USA. ${ELSEWHERE}`, url: `https://librivox.org/search?q=${encodeURIComponent(b.title)}&search_form=advanced` });
  if (b.access === 'borrow') ways.push({ kind: 'borrow', label: 'Borrow a scan', at: 'Open Library', note: 'Free with an account there. It may be lent out when you ask.', url: workUrl(b.id) });
  if (b.access === 'print-disabled') ways.push({ kind: 'borrow', label: 'Borrow for print disability', at: 'Open Library', note: 'Open to readers who cannot use printed books, after signing up there.', url: workUrl(b.id) });
  ways.push(...late);
  const isbn = edition?.isbn;
  const named = encodeURIComponent([b.title, b.by[0]].filter(Boolean).join(' '));
  ways.push({
    kind: 'library', label: 'Find it in a library', at: 'WorldCat', note: isbn ? 'Libraries near you that list this edition. Whether it is on the shelf, they can say.' : 'Libraries near you that list it. Whether it is on the shelf, they can say.',
    url: isbn ? `https://search.worldcat.org/isbn/${isbn}` : `https://search.worldcat.org/search?q=${named}`
  });
  ways.push({ kind: 'buy', label: 'Buy a copy', at: 'Bookshop.org', note: 'A plain link: we earn nothing from it. It serves the USA and the UK.', url: `https://bookshop.org/search?keywords=${isbn ?? named}` });
  return ways;
};

const MAIN: Record<WayKind, string> = { read: 'Read', borrow: 'Borrow', listen: 'Listen', library: 'Find', buy: 'Buy' };
/** The one action a glance offers, and its one word. */
export const mainWay = (b: FoundBook, want?: string): { way: BookWay; word: string } => {
  const way = waysToGet(b, undefined, want)[0];
  return { way, word: MAIN[way.kind] };
};
/** How to get it, for a line under a cover: "Free in the USA", "Free to borrow". What the sources promise is the law of the USA, so the words name it. */
export const accessWords = (b: FoundBook, want?: string): string => {
  const text = freeText(b);
  if (text?.language && want && text.language !== want) return `Free in the USA in ${languageName(text.language)}`;
  if (text || b.access === 'free') return want && !text?.language ? 'Free in the USA, language not stated' : 'Free in the USA';
  return b.librivox ? 'Free to hear in the USA' : b.access === 'borrow' ? 'Free to borrow' : 'In libraries and shops';
};
