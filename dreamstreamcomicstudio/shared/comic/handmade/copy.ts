// The words a handmade book's text check says, shared by the server's answer and the bench's card so the two never
// drift apart. Pure. Page 0 is the book's title (its own window in the check); story pages count from 1.

/** "page 5", "pages 5, 6 and 7", "the title", "the title and page 5". */
export const pagesWords = (pages: readonly number[]): string => {
  const ns = [...new Set(pages.filter((n) => n > 0))].sort((a, b) => a - b);
  const story = !ns.length ? '' : ns.length === 1 ? `page ${ns[0]}` : `pages ${ns.slice(0, -1).join(', ')} and ${ns[ns.length - 1]}`;
  return [pages.includes(0) ? 'the title' : '', story].filter(Boolean).join(' and ');
};

/** Where the stopped words are: "on page 5", "in the title", "in the title and on page 5". */
const placeWords = (pages: readonly number[]): string => {
  const story = pagesWords(pages.filter((n) => n > 0));
  return [pages.includes(0) ? 'in the title' : '', story ? `on ${story}` : ''].filter(Boolean).join(' and ');
};

export interface BlockedWords {
  pages: readonly number[];
  /** The second look ran and agreed. */
  second: boolean;
  /** Stopped pages no second look can clear. */
  final?: readonly number[];
}

/** A second look can still help: some stopped page is not final, and the second look has not run on these words. */
export const secondLookOffered = (b: BlockedWords): boolean => !b.second && b.pages.some((n) => !(b.final ?? []).includes(n));

/** What the text check's answer says, with its next steps in words. */
export const blockedCopy = (b: BlockedWords): string => {
  const where = placeWords(b.pages);
  if (b.second) return `The second look agrees: some words ${where} can't be made into a comic here. Change those words and confirm again.`;
  if (!secondLookOffered(b)) return `Some words ${where} can't be made into a comic here. Change those words and confirm again.`;
  return `Some words ${where} can't be made into a comic here. Change those words, or ask for a second look.`;
};
