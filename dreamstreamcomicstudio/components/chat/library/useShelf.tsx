// What the Library page does with books and documents: the live shelf, every action on an item, and the dialogs they
// need. The page draws the items (Shelf.tsx, and its own wall) and calls these.
import React, { useMemo, useRef, useState } from 'react';
import type { LibraryDoc, LibraryShelf } from '../../../shared/library/types';
import { downloadName } from '../../../shared/library/fileKinds';
import { referenceFor, type LibraryAttachment } from '../../../services/library/reference';
import { library, LIBRARY_STALE_MS, saidWhy, type LibraryState } from '../../../services/library/store';
import { useLibrary } from '../../../services/library/useLibrary';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '../../ds/AlertDialog';
import { useRefreshWhenStale } from '../../ds/useRefreshWhenStale';
import { AddDialog } from './AddDialog';
import { addFilesToLibrary } from './addFiles';
import { ItemDialog, type ItemDoings } from './ItemDialog';
import { StorageDialog } from './StorageDialog';
import { useOpenItem } from './useOpenItem';

export interface ShelfHandle {
  state: LibraryState;
  doings: ItemDoings;
  /** A press on an item: read it, or see about it when only its link is kept. */
  open: (doc: LibraryDoc) => void;
  details: (doc: LibraryDoc) => void;
  storage: () => void;
  add: (shelf?: LibraryShelf) => void;
  /** Files let go over the page (and how many folders, which cannot be added). */
  addDropped: (files: File[], folders: number, shelf?: LibraryShelf) => void;
  /** Take what was kept here before signing in. */
  bringIn: () => void;
  busy: boolean;
  /** What just happened, or why something did not. */
  note: string;
  dialogs: React.ReactNode;
}

const wordsOf = (err: unknown): string => saidWhy(err, 'That did not work. Try again in a moment.');

export const useShelf = (page: React.RefObject<HTMLElement | null>, on: { use: (file: LibraryAttachment) => void; openChat: (chatId: string) => void }): ShelfHandle => {
  const state = useLibrary();
  useRefreshWhenStale(page, { lastAt: state.readAt, staleAfterMs: LIBRARY_STALE_MS, refresh: () => void library.refresh() });
  const [openItem, viewer] = useOpenItem();
  const [detailsOf, setDetailsOf] = useState<string | null>(null);
  const [removing, setRemoving] = useState<LibraryDoc | null>(null);
  const [showing, setShowing] = useState<{ what: 'storage' } | { what: 'add'; shelf?: LibraryShelf } | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const link = useRef<HTMLAnchorElement | null>(null);

  const run = async (work: () => Promise<string | void>) => {
    setBusy(true);
    setNote('');
    try {
      const said = await work();
      setNote(typeof said === 'string' ? said : '');
    } catch (err) {
      setNote(wordsOf(err));
    }
    setBusy(false);
  };
  // One drop after another, so a second one does not write over what is said about the first while it is saved.
  const dropped = useRef<Promise<void>>(Promise.resolve());
  const use = useRef(on);
  use.current = on;

  const doings = useMemo<ItemDoings>(
    () => ({
      read: (doc, at) => {
        setDetailsOf(null);
        openItem({ id: doc.id, title: doc.title, ...at });
      },
      use: (doc) =>
        void run(async () => {
          const file = await referenceFor(doc);
          setDetailsOf(null);
          use.current.use(file);
        }),
      download: (doc) =>
        void run(async () => {
          const { url, release } = await library.openUrl(doc.id);
          link.current ??= document.createElement('a');
          Object.assign(link.current, { href: url, download: downloadName(doc.title, doc.kind) }).click();
          // The browser has taken the file by the time this page is asked to do anything else.
          window.addEventListener('pointerdown', release, { once: true });
        }),
      remove: setRemoving,
      keepLink: (doc) =>
        void run(async () => {
          await library.keepAsLink(doc.id);
          return `Only the link to "${doc.title}" is kept now. Your highlights are still here.`;
        }),
      toAccount: (doc) =>
        void run(async () => {
          const out = await library.moveToAccount(doc.id);
          setDetailsOf(out.doc.id);
          return 'It is in your account now, on every device you sign in on.';
        }),
      openChat: (id) => {
        setDetailsOf(null);
        use.current.openChat(id);
      }
    }),
    [openItem]
  );
  const details = (doc: LibraryDoc) => {
    setNote('');
    setDetailsOf(doc.id);
  };
  const shown = detailsOf ? state.docs.find((d) => d.id === detailsOf) : undefined;

  return {
    state,
    doings,
    open: (doc) => (doc.kept === 'link' ? details(doc) : doings.read(doc)),
    details,
    storage: () => {
      setNote('');
      setShowing({ what: 'storage' });
    },
    add: (shelf) => setShowing({ what: 'add', shelf }),
    addDropped: (files, folders, shelf) => {
      const whose = library.state().owner;
      dropped.current = dropped.current.then(() =>
        run(async () => {
          if (files.length) setNote(files.length === 1 ? 'Saving' : `Saving ${files.length} files`);
          const folderWords = folders ? 'A folder cannot be added. Open it and drop the files inside.' : '';
          return [files.length ? await addFilesToLibrary(files, shelf, whose) : '', folderWords].filter(Boolean).join('\n');
        })
      );
    },
    bringIn: () =>
      void run(async () => {
        const { moved, stayed } = await library.bringIn();
        const came = moved === 1 ? 'It is in your library now.' : moved ? `${moved} items are in your library now.` : '';
        const left = stayed
          ? `${stayed === 1 ? '1 item stays here, because this browser no longer has its file' : `${stayed} items stay here, because this browser no longer has their files`}. Add the same file to your library, then add it from here again to bring its highlights.`
          : '';
        return [came, left].filter(Boolean).join(' ');
      }),
    busy,
    note: shown || showing ? '' : note,
    dialogs: (
      <>
        {shown ? <ItemDialog key={shown.id} doc={shown} doings={doings} busy={busy} note={note} accountKeeps={state.where === 'account'} onClose={() => setDetailsOf(null)} /> : null}
        {showing?.what === 'storage' ? <StorageDialog state={state} doings={doings} busy={busy} note={note} onClose={() => setShowing(null)} /> : null}
        {showing?.what === 'add' ? <AddDialog state={state} shelf={showing.shelf} onClose={() => setShowing(null)} /> : null}
        {viewer}
        <AlertDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null); }}>
          <AlertDialogContent size="sm">
            <AlertDialogHeader>
              <AlertDialogTitle>Remove "{removing?.title}"?</AlertDialogTitle>
              <AlertDialogDescription>
                {removing?.kept === 'device' ? 'It is kept on this device only, so it goes for good' : 'It goes from every device you use'}{removing?.highlights.length ? ', with its highlights and your place in it.' : '.'}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep it</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                onClick={() => {
                  const doc = removing;
                  if (doc) void run(async () => {
                    await library.remove(doc.id);
                    setDetailsOf(null);
                    return `"${doc.title}" is removed.`;
                  });
                }}
              >
                Remove
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </>
    )
  };
};
