// "Open this to read it", from anywhere: the Library, a chip on a message, a highlight's chat. The full-screen reader
// listens and claims the request with `preventDefault()`; until one does, the Library's own small viewer shows the item.
export const OPEN_ITEM_EVENT = 'dreamstream:library-open';

export interface OpenItemRequest {
  id: string;
  /** What it is called, for the bar over the page while the file comes. */
  title?: string;
  /** Where to open it (`ReadingPlace.at`); where the reading stopped when left out. */
  at?: string;
  /** A highlight to go to and show. */
  highlightId?: string;
  /** The chat it was opened from: what is asked while reading goes there. */
  chatId?: string;
}

/** True when somebody took it. */
export const requestOpenItem = (request: OpenItemRequest): boolean =>
  !window.dispatchEvent(new CustomEvent<OpenItemRequest>(OPEN_ITEM_EVENT, { detail: request, cancelable: true }));
