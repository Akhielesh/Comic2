// The premiere's host (fn-premiere; docs/features/comic-reader.md § Premiere), mounted once by the board.
//
// The first time every planned page of a studio comic is drawn (shared/comic/finish.ts premiereDue: complete, never
// premiered on any device, not a handmade book, nothing of the finish still on the way (a live plan of work, a cover or
// page drawing), completed after the feature's cutoff) it shows "Your comic is ready"
// and marks the comic premiered: ONE `book` patch with premieredAt, off the undo stack, so it plays once per comic on
// any device (the server keeps the first time and never clears it). It waits while a spend approval is open or a page
// is being edited, so it never covers a decision. Read it opens the owner's reader on its cover intro, ending on the
// owner's next steps (ReaderTab); Not now just closes it (Replay premiere in the Read tab shows it again, no write).
// No timer, no request of its own beyond that one patch.

import React, { useEffect, useRef, useState } from 'react';
import type { ComicDoc } from '../../../shared/comic/doc';
import { premiereDue } from '../../../shared/comic/finish';
import type { StudioController } from '../types';

// The layer's code loads the moment a comic premieres (or is replayed), never with the board.
const PremiereLayer = React.lazy(() => import('./PremiereLayer'));

/** The premiere's Read it: the owner's immersive reader on its cover intro, ending on the owner's next steps. */
export const PREMIERE_READ = { type: 'open_reader', immersive: true, intro: true, premiere: true } as const;

/** The patch that marks a comic premiered (never undone, never sent twice by one host). */
export const premieredOps = (at: number) => [{ op: 'book' as const, patch: { premieredAt: at } }];

export const PremiereHost: React.FC<{
  studio: Pick<StudioController, 'patch' | 'runClientAction' | 'urlFor'>;
  doc: ComicDoc;
  /** Something must not be covered right now (a page editor is open). */
  hold?: boolean;
}> = ({ studio, doc, hold = false }) => {
  const [open, setOpen] = useState(false);
  // The comic this host has premiered: one write per comic, even if the doc echoes back before the patch lands.
  const done = useRef<string | null>(null);
  const due = premiereDue(doc);
  const gateOpen = doc.gate?.status === 'open';
  const { patch } = studio;

  useEffect(() => {
    if (!due || hold || gateOpen || done.current === doc.id) return;
    done.current = doc.id;
    setOpen(true);
    void patch(premieredOps(Date.now()), { undo: false });
  }, [due, hold, gateOpen, doc.id, patch]);

  // Another comic opened in the same host: whatever was showing belongs to the old one.
  useEffect(() => {
    if (done.current && done.current !== doc.id) setOpen(false);
  }, [doc.id]);

  if (!open) return null;
  return (
    <React.Suspense fallback={null}>
      <PremiereLayer
        doc={doc}
        urlFor={studio.urlFor}
        onRead={() => {
          setOpen(false);
          studio.runClientAction({ ...PREMIERE_READ });
        }}
        onClose={() => setOpen(false)}
      />
    </React.Suspense>
  );
};

export default PremiereHost;
