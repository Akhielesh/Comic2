// `window.dsReader.next()`: one forward page turn for the iOS app's fold gesture (docs/ios/README.md § 3.2 "Duo page
// turns"; docs/features/ios-app-bridge.md).
//
// On an embedded public reader (`/c/<slug>` inside the DreamStream app's web view, known by its `dsBridge` handler),
// the app runs `return await window.dsReader.next()` when a reader completes a fold. Web runs the reader's own Next
// action, the same one a swipe, a key or the arrow runs (spread order, reading direction, the edition on screen), and
// resolves exactly once:
//   {status:"success", page, pages, lang, atEnd}   once the reader has settled on the new view
//   {status:"unavailable", reason}                 the view stays where it is:
//       "busy"     a picker, sheet, menu or dialog is open, a turn is animating, or another next() is still running
//       "end"      the reader is on its last view (the End card, or a final spread that shares its view with End)
//       "loading"  there is nothing to turn yet
// `page` is the reader's settled public locator, the one `?p=` writes: the 1-based number of the first item in the
// view, 0 for the cover or an unnumbered plate such as Meet the cast, and the last page number on the End card.
// `pages` is the numbered page total the reader shows; `lang` the edition on screen; `atEnd` true exactly when a further
// next() would answer "end".
//
// Each reader view registers a surface while it is on screen (the cover card, the inline reader, the full-screen reader
// over them); the newest answers. Outside the app nothing is defined on window, and nothing here sets a timer until a
// next() call is running.

import { useEffect, useRef } from 'react';

export type ReaderNextResult =
  | { status: 'success'; page: number; pages: number; lang: string; atEnd: boolean }
  | { status: 'unavailable'; reason: 'busy' | 'end' | 'loading' };

/** Where a reader surface is settled now. */
export interface ReaderSpot {
  /** The settled view's identity (it changes exactly when a turn lands). */
  key: string;
  page: number;
  pages: number;
  lang: string;
  /** The last view: a further Next would go nowhere. */
  atEnd: boolean;
}

export interface ReaderSurface {
  /** The settled view, or null while there is nothing to turn yet. */
  spot(): ReaderSpot | null;
  /** A turn animating, or one of the surface's own sheets or pickers open. */
  busy(): boolean;
  /** Run the surface's existing Next action (one view forward). */
  next(): void;
  /**
   * A scrolling reader (Scroll, a webtoon): Next scrolls on by a screen, which may not reach the next page. It answers
   * from where the scroll comes to rest (after CONTINUOUS_SETTLE_MS), never "busy" for a move that happened.
   */
  continuous?: boolean;
}

/** How long a running next() waits for the reader to settle before it answers from where the reader is. */
export const READER_NEXT_DEADLINE_MS = 5_000;
/** How long a scrolling reader's Next has to come to rest. */
export const CONTINUOUS_SETTLE_MS = 700;

const BUSY: ReaderNextResult = Object.freeze({ status: 'unavailable', reason: 'busy' }) as ReaderNextResult;
const END: ReaderNextResult = Object.freeze({ status: 'unavailable', reason: 'end' }) as ReaderNextResult;
const LOADING: ReaderNextResult = Object.freeze({ status: 'unavailable', reason: 'loading' }) as ReaderNextResult;

const surfaces: ReaderSurface[] = [];
let pending: { from: string; resolve: (result: ReaderNextResult) => void; timer: ReturnType<typeof setTimeout> } | null = null;

const top = (): ReaderSurface | null => surfaces[surfaces.length - 1] ?? null;

const success = (spot: ReaderSpot): ReaderNextResult => ({ status: 'success', page: spot.page, pages: spot.pages, lang: spot.lang, atEnd: spot.atEnd });

const finish = (result: ReaderNextResult): void => {
  const p = pending;
  if (!p) return;
  pending = null;
  clearTimeout(p.timer);
  p.resolve(result);
};

/** The newest surface's settled view, when it has moved off the view a running next() started from. */
const movedSpot = (): ReaderSpot | null => {
  // Nothing is asked of a reader unless a next() is running (every settle of every reader comes through here).
  if (!pending) return null;
  const spot = top()?.spot() ?? null;
  return spot && spot.key !== pending.from ? spot : null;
};

/**
 * A reader surface settled on a view (call it where the reader reports its settled page). A running next() answers as
 * soon as the newest surface has moved off the view it started from. A turn still finishing its swing on the new page
 * does not hold the answer: the page is settled; a next() during the swing answers "busy".
 */
export const readerSettled = (): void => {
  const spot = movedSpot();
  if (spot) finish(success(spot));
};

/** A reader view on screen: newest first. Returns its removal. */
export const registerReaderSurface = (surface: ReaderSurface): (() => void) => {
  surfaces.push(surface);
  return () => {
    const i = surfaces.lastIndexOf(surface);
    if (i >= 0) surfaces.splice(i, 1);
    // The surface underneath may already be on a new view (the full-screen reader closing after a turn).
    readerSettled();
  };
};

/** Pickers, sheets, menus and dialogs that hold a turn: anything open on the page but the full-screen reader itself. */
const OVERLAY_SELECTOR = '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],dialog[open],[aria-modal="true"]';

/** True while a picker, sheet, menu or dialog is open on the page (the full-screen reader's own frame excepted). */
export const overlayOpen = (root: ParentNode | null = typeof document === 'undefined' ? null : document): boolean => {
  if (!root) return false;
  for (const el of Array.from(root.querySelectorAll(OVERLAY_SELECTOR))) {
    if (el.getAttribute('data-testid') === 'immersive-reader') continue;
    if (el.closest('[hidden],[inert],[aria-hidden="true"]')) continue;
    // Something mounted but not shown (display: none up the tree) holds nothing; where the browser can say so.
    const visible = (el as Element & { checkVisibility?: () => boolean }).checkVisibility;
    if (typeof visible === 'function' && !visible.call(el)) continue;
    return true;
  }
  return false;
};

/** One forward turn of the reader on screen. Resolves exactly once. */
export const readerNext = (): Promise<ReaderNextResult> =>
  new Promise<ReaderNextResult>((resolve) => {
    if (pending) return resolve(BUSY);
    const surface = top();
    const spot = surface?.spot() ?? null;
    if (!surface || !spot) return resolve(LOADING);
    if (surface.busy() || overlayOpen()) return resolve(BUSY);
    if (spot.atEnd) return resolve(END);
    const continuous = !!surface.continuous;
    pending = {
      from: spot.key,
      resolve,
      timer: setTimeout(
        () => {
          const now = top()?.spot() ?? null;
          const moved = movedSpot();
          finish(moved ? success(moved) : continuous && now ? success(now) : BUSY);
        },
        continuous ? CONTINUOUS_SETTLE_MS : READER_NEXT_DEADLINE_MS
      )
    };
    try {
      surface.next();
    } catch {
      finish(BUSY);
      return;
    }
    // A turn that lands at once (reduced motion, a hidden stage) may already have settled.
    readerSettled();
  });

/**
 * Register a reader view while it is on screen and `active`, and tell a running next() each time its settled view
 * changes (`settledKey`). The surface's functions are read fresh on every call, so they always see the latest render.
 */
export const useReaderSurface = (surface: ReaderSurface, settledKey: unknown, active = true): void => {
  const ref = useRef(surface);
  ref.current = surface;
  useEffect(() => {
    if (!active) return undefined;
    return registerReaderSurface({
      spot: () => ref.current.spot(),
      busy: () => ref.current.busy(),
      next: () => ref.current.next(),
      get continuous() {
        return ref.current.continuous;
      }
    });
  }, [active]);
  useEffect(() => {
    if (active) readerSettled();
  }, [settledKey, active]);
};

/** The global the app calls. */
export interface DsReaderCommand {
  next(): Promise<ReaderNextResult>;
}

/**
 * Define `window.dsReader` for the embedded public reader. The caller decides where (the `/c/<slug>` reader, inside the
 * app); the removal deletes it again, and only if it is still this one.
 */
export const installReaderCommand = (win: Window | undefined = typeof window === 'undefined' ? undefined : window): (() => void) => {
  if (!win) return () => undefined;
  const command: DsReaderCommand = Object.freeze({ next: () => readerNext() });
  const holder = win as unknown as { dsReader?: DsReaderCommand };
  holder.dsReader = command;
  return () => {
    if (holder.dsReader === command) delete holder.dsReader;
  };
};

/** Tests only. */
export const resetReaderCommandForTests = (): void => {
  if (pending) clearTimeout(pending.timer);
  pending = null;
  surfaces.length = 0;
};
