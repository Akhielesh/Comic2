// The one way anything in the app opens a file to read: `openInReader(request)`. It finds the bytes wherever they are
// (a message, a made file, the library, a mail, an address, inside a zip), works out what they are, and tells the reader
// on the page with two window events that can be claimed with `preventDefault()`:
//
//   dreamstream:opening-file   at once, before anything is fetched, with a `FileOpening`: show "Opening", progress, a way
//                              to stop, and the plain sentence when it cannot be opened;
//   dreamstream:open-file      with the `OpenFile`, when it is ready.
//
// Kept small on purpose: what fetches, unpacks and looks into files (source.ts, identify.ts) loads with the first file.
import type { LibraryFileKind, LicenceEvidence } from '../../shared/library/types';
import { OPEN_ITEM_EVENT, type OpenItemRequest } from '../library/openItem';
import { ReaderError, type OpenFile, type OpenRequest } from './types';

export const OPEN_FILE_EVENT = 'dreamstream:open-file';
export const OPENING_FILE_EVENT = 'dreamstream:opening-file';

export type OpeningState =
  /** `done` 0 to 1; null while nobody knows how much there is. */
  | { at: 'fetching'; done: number | null }
  | { at: 'opened'; file: OpenFile }
  | { at: 'failed'; error: ReaderError }
  /** The person closed it before it was open. */
  | { at: 'stopped' };

/** A file on its way. `subscribe` and `state` fit useSyncExternalStore. */
export interface FileOpening {
  readonly id: string;
  readonly request: OpenRequest;
  state(): OpeningState;
  subscribe(watcher: () => void): () => void;
  stop(): void;
  /** Try once more after a failure. */
  again(): void;
}

let count = 0;
/** The file being opened now. Pressing another one lets it go, so a slow first file never covers the second. */
let current: FileOpening | null = null;

const begin = (request: OpenRequest): { claimed: boolean; done: Promise<boolean> } => {
  let state: OpeningState = { at: 'fetching', done: null };
  const watchers = new Set<() => void>();
  const become = (next: OpeningState): void => {
    state = next;
    watchers.forEach((w) => w());
  };
  let stop = new AbortController();
  const run = async (): Promise<boolean> => {
    stop = new AbortController();
    const { signal } = stop;
    let tick = 0;
    try {
      const { readyFile } = await import('./source');
      const file = await readyFile(request, {
        signal,
        progress: (done) => {
          // A few times a second is all an eye can use.
          const now = Date.now();
          if (signal.aborted || (now - tick < 120 && done < 1)) return;
          tick = now;
          become({ at: 'fetching', done });
        }
      });
      if (signal.aborted) return claimed;
      become({ at: 'opened', file });
      return !window.dispatchEvent(new CustomEvent<OpenFile>(OPEN_FILE_EVENT, { detail: file, cancelable: true })) || claimed;
    } catch (error) {
      if (!signal.aborted) become({ at: 'failed', error: error instanceof ReaderError ? error : new ReaderError(navigator.onLine === false ? 'offline' : 'failed') });
      return claimed;
    }
  };
  const opening: FileOpening = {
    id: `open-${(count += 1)}`,
    request,
    state: () => state,
    subscribe: (watcher) => {
      watchers.add(watcher);
      return () => void watchers.delete(watcher);
    },
    stop: () => {
      stop.abort();
      if (state.at === 'fetching') become({ at: 'stopped' });
    },
    again: () => {
      if (state.at !== 'failed') return;
      become({ at: 'fetching', done: null });
      void run();
    }
  };
  current?.stop();
  current = opening;
  const claimed = !window.dispatchEvent(new CustomEvent<FileOpening>(OPENING_FILE_EVENT, { detail: opening, cancelable: true }));
  return { claimed, done: run() };
};

/**
 * Open a file in the reader. True when the reader took it (it then also says what went wrong, if anything does); false
 * when there is no reader on this page or, with nobody showing the opening, when the file could not be opened: offer the
 * download then. Never throws.
 */
export const openInReader = (request: OpenRequest): Promise<boolean> => begin(request).done;

/** A text from the web that a card offers (services/books.ts). */
export interface BookToOpen {
  /** The file itself. */
  url: string;
  title: string;
  author?: string;
  /** Its own name, when it has one that says what it is ("tides.pdf"). */
  name?: string;
  format?: LibraryFileKind;
  /** Why it may be read and kept. */
  licence?: LicenceEvidence;
  /** The place that offers it, and its page there. */
  source?: { name: string; url: string };
  coverUrl?: string;
  chatId?: string;
}

/** Open it here. With no reader on the page its own page opens in a new tab instead, so call this from the press itself. */
export const openBookInReader = ({ url, title, author, name, format, licence, source, coverUrl, chatId }: BookToOpen): void => {
  const { claimed } = begin({
    name: name ?? (format ? `${title}.${format}` : title),
    source: { from: 'link', url },
    ...(chatId ? { chatId } : {}),
    about: { title, ...(author ? { author } : {}), ...(source?.url ? { pageUrl: source.url } : {}), ...(licence ? { licence } : {}), ...(coverUrl ? { coverUrl } : {}) }
  });
  if (!claimed) window.open(source?.url || url, '_blank', 'noopener,noreferrer');
};

/**
 * Items of the library open in the reader for as long as it is on the page: ReaderShell's host calls this when it mounts
 * and the answer when it goes. Without it the library's own small viewer opens them.
 */
export const claimLibraryItems = (): (() => void) => {
  const take = (event: Event): void => {
    const { id, title, at, highlightId, chatId } = (event as CustomEvent<OpenItemRequest>).detail;
    event.preventDefault();
    void openInReader({ name: '', source: { from: 'library', itemId: id }, ...(title ? { about: { title } } : {}), ...(at ? { at } : {}), ...(highlightId ? { highlightId } : {}), ...(chatId ? { chatId } : {}) });
  };
  window.addEventListener(OPEN_ITEM_EVENT, take);
  return () => window.removeEventListener(OPEN_ITEM_EVENT, take);
};
