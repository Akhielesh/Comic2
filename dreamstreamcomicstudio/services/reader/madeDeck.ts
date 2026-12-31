/** How the file of a deck in an answer is called there: by the deck, because its title can change. See source.ts. */
export const deckPath = (draftId: string, fileName: string): string => `${draftId.replace(/[\\/]/g, '-')}/${fileName}`;
export const isDeckPath = (path: string, draftId: string): boolean => path.startsWith(deckPath(draftId, ''));
