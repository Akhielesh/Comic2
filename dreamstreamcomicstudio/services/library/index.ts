// The library's front door for the rest of the app. Contract and examples: docs/features/library.md.
export { library, LibraryError, LIBRARY_STALE_MS, saidWhy, type LibraryEvent, type LibraryState } from './store';
export { useLibrary } from './useLibrary';
export { requestOpenItem, OPEN_ITEM_EVENT, type OpenItemRequest } from './openItem';
export {
  moreFromReferences,
  noteAsked,
  quoteReference,
  referenceBlock,
  referenceFor,
  referenceHint,
  referencesForSend,
  warmReferences,
  type LibraryAttachment,
  type LibraryRef,
  type Quote
} from './reference';
export { canExtractText, extractFrom, extractText, registerTextExtractor, type DocText, type OutlineEntry, type TextExtractor, type TextRange, type TextSection } from './text';
export type * from '../../shared/library/types';
