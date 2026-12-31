// The sentences of the book cards, from the catalogue's facts alone.
import type { BookAsk, BookDetails, BookEdition, FoundBook } from '../../../../apiTypes';
import { languageName } from '../../../../shared/books/language';
import { fitWords, hoursWords, readingMinutes } from '../../../../shared/books/match';
import { accessWords } from '../../../../shared/books/ways';

export const names = (by: readonly string[]): string => (by.length < 2 ? by.join('') : by.length === 2 ? by.join(' and ') : `${by[0]} and others`);
/** "The Example by Ann Author, 1890". */
export const bookName = (b: Pick<FoundBook, 'title' | 'by' | 'year'>): string => `${b.title}${b.by.length ? ` by ${names(b.by)}` : ''}${b.year ? `, ${b.year}` : ''}`;

export const lengthWords = (pages: number | undefined): string => (pages ? `${pages} pages, about ${hoursWords(readingMinutes(pages))} to read` : 'Its length is not listed');
const ratingWords = (b: FoundBook): string => (b.rating ? `Rated ${b.rating.value.toFixed(1)} of 5 by ${b.rating.count.toLocaleString()} ${b.rating.count === 1 ? 'reader' : 'readers'}` : '');

/** What a cover says when it is pointed at. */
export const peekWords = (b: FoundBook): string => `${b.title}: ${[b.pages ? `${b.pages} pages` : 'length not listed', b.rating ? `${b.rating.value.toFixed(1)} of 5` : '', accessWords(b).toLowerCase()].filter(Boolean).join(', ')}`;

/** The most useful sentence about one book. For a remembered line the passage says more than a rating does. */
export const bookSentence = (b: FoundBook, ask: BookAsk): string => {
  const said = `${lengthWords(b.pages)}.`;
  const why = fitWords(b, ask).filter((w) => !/^(?:Under|Over|Rated|Free)/.test(w));
  return [ask.line && why[0] ? `${why.shift()}.` : '', said, ratingWords(b) && !ask.line ? `${ratingWords(b)}.` : '', why[0] ? `${why[0]}.` : ''].filter(Boolean).join(' ');
};

/** The heading of a list: what was asked, as a person would say it. */
export const askTitle = (a: BookAsk): string => {
  if (a.line) return 'Books with that line';
  const base = a.like ? `Books like ${a.like}` : a.subject ? `Books about ${a.subject}` : a.author && !a.title ? `Books by ${a.author}` : a.title ? `Books called ${a.title}` : a.words ? `Books for ${a.words}` : 'Books';
  return base;
};
/** What was asked beside the topic: "up to 300 pages, in French". */
export const askLimits = (a: BookAsk): string[] => [
  a.maxPages && a.minPages ? `${a.minPages} to ${a.maxPages} pages` : a.maxPages ? `up to ${a.maxPages} pages` : a.minPages ? `${a.minPages} pages or more` : '',
  a.language ? `in ${languageName(a.language)}` : '',
  a.from && a.to ? `${a.from} to ${a.to}` : a.from ? `since ${a.from}` : a.to ? `up to ${a.to}` : '',
  a.free ? 'free to read' : ''
].filter(Boolean);

/** Why this list says what it says. */
export const listSentence = (books: readonly FoundBook[], ask: BookAsk, shared?: string): string => {
  const b = books[0];
  if (!b) return 'None of these books fits that.';
  if (ask.line) return books.length === 1 ? 'One scanned book has it.' : `${books.length} scanned books have it. The oldest is most likely where it is from.`;
  if (shared) return `They share a subject with it: ${shared.toLowerCase()}.`;
  return `Start with ${b.title}${b.by.length ? ` by ${names(b.by)}` : ''}${b.pages ? `, ${b.pages} pages` : ''}.`;
};

export const editionWords = (e: BookEdition): string => [e.title, e.publisher, e.year, e.pages ? `${e.pages} pages` : '', e.translator ? `translated by ${e.translator}` : ''].filter(Boolean).join(', ');

const PART: Record<BookDetails['missing'][number]['part'], string> = { about: 'what it is about', editions: 'the editions', audio: 'a free recording', like: 'books like it' };
/** "Open Library did not answer, so the editions could not be checked." Never "there are none". */
export const missingWords = (missing: BookDetails['missing']): string => {
  const by = new Map<string, string[]>();
  for (const m of missing) by.set(m.source, [...new Set([...(by.get(m.source) ?? []), PART[m.part]])]);
  const and = (w: string[]): string => (w.length < 2 ? w.join('') : `${w.slice(0, -1).join(', ')} and ${w[w.length - 1]}`);
  return [...by].map(([source, parts]) => `${source} did not answer just now, so ${and(parts)} could not be checked.`).join(' ');
};

/** A passage in pieces, the matching words marked. */
export const passagePieces = (passage: string): { text: string; hit: boolean }[] =>
  passage.split('**').map((text, i) => ({ text, hit: i % 2 === 1 })).filter((p) => p.text);
