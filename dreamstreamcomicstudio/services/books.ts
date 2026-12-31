// What the book cards do beyond the browser: look one book up again, open its free text, keep it. Only the book's number
// or the words typed to find one leave the page, never what is on a shelf.
import type { BookDetails, BookFinderArtifact, FoundBook } from '../apiTypes';
import { notKeptWords } from '../shared/library/words';
import { freeText } from '../shared/books/ways';
import { library, requestOpenItem, saidWhy } from './library';
import { sameResource } from './library/autoSave';
import { openBookInReader } from './reader/openFile';

const ask = async (args: Record<string, unknown>): Promise<BookFinderArtifact | null> => {
  const { refreshArtifact } = await import('./chatApi');
  const { artifacts } = await refreshArtifact('search_books', args);
  return (artifacts.find((a) => a.type === 'book_finder')?.data as BookFinderArtifact | undefined) ?? null;
};

const read = new Map<string, Promise<BookDetails>>();
/** Editions, recording and the rest of one book. Kept while the page is open; one that failed or came in part is asked for again. */
export const bookDetails = (id: string, again = false, language?: string): Promise<BookDetails> => {
  const key = `${id}|${language ?? ''}`;
  const kept = again ? undefined : read.get(key);
  if (kept) return kept;
  const asked = ask({ work: id, ...(language ? { language } : {}) }).then((found) => {
    if (found?.details?.id !== id) throw new Error('The book catalogue did not answer.');
    return found.details;
  });
  read.set(key, asked);
  asked.then((d) => d.missing.length && read.delete(key), () => read.delete(key));
  return asked;
};

/** Books for the words somebody typed, to pick the right one from. */
export const booksNamed = async (words: string): Promise<FoundBook[]> => {
  const [title, author] = words.split(/\s+by\s+/i);
  const found = await ask(author ? { title: title.trim(), author: author.trim() } : { query: words.trim() });
  return found?.books.slice(0, 6) ?? [];
};

type TextOf = Parameters<typeof freeText>[0];

const keptCopy = (b: TextOf) => {
  const text = freeText(b);
  return text ? library.state().docs.find((d) => sameResource(d, text.file)) : undefined;
};
/** Open the free text: the copy in the person's library when there is one, else the file from its source. */
export const readFreeText = (b: TextOf): void => {
  const text = freeText(b);
  if (!text) return;
  const kept = keptCopy(b);
  if (kept && kept.kept !== 'link' && requestOpenItem({ id: kept.id, title: kept.title })) return;
  openBookInReader({ url: text.file.url, title: text.file.title, author: text.file.author, format: text.file.kind ?? 'epub', licence: text.file.licence, source: { name: text.at, url: text.page } });
};

/** Keep the free text in the library, by its own rules. What happened comes back in words. */
export const keepFreeText = async (b: TextOf): Promise<string> => {
  const text = freeText(b);
  if (!text) return 'There is no free copy to keep.';
  try {
    const out = await library.save(text.file, { addedBy: 'address' });
    if (out.outcome === 'kept') return 'It is in your library.';
    if (out.outcome === 'already') return 'It was in your library already.';
    return out.why ? notKeptWords(out.why) : 'Its link is in your library.';
  } catch (err) {
    return saidWhy(err, 'It could not be saved just now.');
  }
};
