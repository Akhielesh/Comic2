// The files that are open to read, for the whole page: the one on top is on the screen, the ones under it are where Back
// goes. Small on purpose, because the chat loads it with the page; the reader itself (ReaderWindow.tsx) loads with the
// first file.
import { useState, useSyncExternalStore } from 'react';
import { claimLibraryItems, OPEN_FILE_EVENT, OPENING_FILE_EVENT, type FileOpening, type OpeningState } from '../../services/reader/openFile';
import type { FileSource, OpenFile } from '../../services/reader/types';

export interface ReaderNow {
  /** Oldest first; the last one is on the screen. */
  trail: readonly FileOpening[];
  /** Put aside: the reader is still open behind the chat. */
  aside: boolean;
}

const NOTHING: ReaderNow = { trail: [], aside: false };
/** Earlier files are let go of past this many: each holds its bytes. */
const MOST = 6;

let now: ReaderNow = NOTHING;
const watchers = new Set<() => void>();
const set = (next: ReaderNow): void => {
  now = next;
  watchers.forEach((w) => w());
};

export const sourceKey = (source: FileSource): string => JSON.stringify(source);
const same = (a: FileOpening, b: FileOpening): boolean => a.request.source.from !== 'bytes' && sourceKey(a.request.source) === sourceKey(b.request.source);

const show = (opening: FileOpening): void => {
  const top = now.trail[now.trail.length - 1];
  // The same file again, at another place: the reader goes there instead of opening it twice.
  const under = top && same(top, opening) ? now.trail.slice(0, -1) : now.trail;
  set({ trail: [...under, opening].slice(-MOST), aside: false });
  // A press on another file lets one that was still on its way go: Back must not lead to it.
  const watch = opening.subscribe(() => {
    if (opening.state().at !== 'stopped') return;
    watch();
    if (now.trail.includes(opening)) set({ ...now, trail: now.trail.filter((o) => o !== opening) });
  });
};

/** A file that was handed over ready, by something that did not say it was opening one. */
const ready = (file: OpenFile): FileOpening => {
  const state: OpeningState = { at: 'opened', file };
  return { id: `ready-${file.key.slice(0, 12)}-${Date.now()}`, request: file.request, state: () => state, subscribe: () => () => undefined, stop: () => undefined, again: () => undefined };
};

export const readerStore = {
  now: (): ReaderNow => now,
  subscribe: (watcher: () => void): (() => void) => {
    watchers.add(watcher);
    return () => void watchers.delete(watcher);
  },
  /** To the file before this one; out of the reader from the last. `from` names the file it is meant for, if that is still on top. */
  back(from?: string): void {
    const top = now.trail[now.trail.length - 1];
    if (!top || (from && top.id !== from)) return;
    top.stop();
    const trail = now.trail.slice(0, -1);
    set(trail.length ? { ...now, trail } : NOTHING);
  },
  close(): void {
    if (!now.trail.length) return;
    now.trail[now.trail.length - 1].stop();
    set(NOTHING);
  },
  /** Behind the chat, or in front of it again. */
  putAside(aside: boolean): void {
    if (now.trail.length && now.aside !== aside) set({ ...now, aside });
  },
  /** Take every file the app opens, for as long as the page that shows them is there. */
  listen(): () => void {
    const onOpening = (event: Event): void => {
      event.preventDefault();
      show((event as CustomEvent<FileOpening>).detail);
    };
    const onReady = (event: Event): void => {
      const file = (event as CustomEvent<OpenFile>).detail;
      const known = now.trail.some((o) => {
        const s = o.state();
        return s.at === 'opened' && s.file === file;
      });
      if (!known) show(ready(file));
      event.preventDefault();
    };
    window.addEventListener(OPENING_FILE_EVENT, onOpening);
    window.addEventListener(OPEN_FILE_EVENT, onReady);
    const unclaim = claimLibraryItems();
    return () => {
      window.removeEventListener(OPENING_FILE_EVENT, onOpening);
      window.removeEventListener(OPEN_FILE_EVENT, onReady);
      unclaim();
      readerStore.close();
    };
  }
};

export const useReaderNow = (): ReaderNow => useSyncExternalStore(readerStore.subscribe, readerStore.now, readerStore.now);
/**
 * For a dialog that shows cards: true while a file that was opened from it is being read. A dialog lies over the reader,
 * and a file opened behind it looks like a button that does nothing, so the dialog makes room. `subject` is what the
 * dialog shows now.
 */
export const useMakesRoom = (subject = ''): boolean => {
  const { trail } = useReaderNow();
  const top = trail[trail.length - 1]?.id;
  const [before, setBefore] = useState({ subject, top });
  if (before.subject !== subject) setBefore({ subject, top });
  return before.subject === subject && top !== undefined && top !== before.top;
};
export const useOpening = (opening: FileOpening): OpeningState => useSyncExternalStore(opening.subscribe, opening.state, opening.state);
