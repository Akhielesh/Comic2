// "Review my comic" (dr-eye; docs/features/comic-studio-v4.md § Review my comic): a free, full-screen review of the
// whole comic, opened from the Read tab and the Library confirm. No model call: the notes come from what the studio
// already stored (QC, the cast cards, the continuity ledger, each edition, the phone proof), and the real reader shows
// the comic read-only in a phone, a tablet and a desktop frame. Side by side on a wide screen; on a phone the frames
// swipe and the notes follow them.
//
// Close: the X, Escape or the system Back (one Back layer). Focus is held inside while open and goes back to what
// opened it. Nothing here spends: Set aside is a free patch, a fix is a free studio action or a tab, and "Look closer"
// sends the person's own message to the Director, whose reply states its small cost.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { cn } from '../../../lib/utils';
import type { ComicDoc } from '../../../shared/comic/doc';
import type { DeviceId } from '../../../shared/comic/deviceProof';
import { directorNotes, type DirectorNote } from '../../../shared/comic/directorNotes';
import { CANVAS_BG, FOCUS_RING, HEADING, INK, MUTED, OVERLINE, STICKY_HEADER, Z } from '../../chat/studioDesign';
import { IconButton, useFocusTrap } from '../board/ui';
import { useBackLayer } from '../mobile/backStack';
import { useFormFactor } from '../mobile/useFormFactor';
import type { StudioController } from '../types';
import { DeviceFrames } from './DeviceFrames';
import { DirectorNotesCard } from './DirectorNotesCard';
import { dismissOps, fixRunOf, lookCloserText } from './reviewModel';

export interface ReviewScreenProps {
  studio: Pick<StudioController, 'patch' | 'act' | 'send' | 'runClientAction' | 'urlFor'>;
  doc: ComicDoc;
  onClose(): void;
  /** Where the frames open (0 = the cover; default the first page with a note, else the cover). */
  initialPage?: number;
  /** Notes computed elsewhere (the gallery, a QA scene); default directorNotes(doc). */
  notes?: readonly DirectorNote[];
}

export const ReviewScreen: React.FC<ReviewScreenProps> = ({ studio, doc, onClose, initialPage, notes: given }) => {
  const notes = useMemo(() => given ?? directorNotes(doc), [given, doc]);
  const firstNoted = notes.find((n) => !n.dismissed && n.target.page)?.target.page;
  const [page, setPage] = useState<number>(initialPage ?? firstNoted ?? 0);
  const [marked, setMarked] = useState<readonly DeviceId[]>([]);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const framesRef = useRef<HTMLDivElement>(null);
  const ff = useFormFactor();
  const wide = ff.widthClass === 'large';
  const swipe = ff.widthClass === 'compact' || ff.widthClass === 'medium';

  useBackLayer(true, onClose, 'review-my-comic');
  useFocusTrap(rootRef, true);
  useEffect(() => {
    const opener = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
    titleRef.current?.focus();
    return () => {
      if (opener && opener.isConnected) opener.focus();
    };
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const run = async (note: DirectorNote, work: () => Promise<unknown> | unknown, done?: string) => {
    setBusyKey(note.key);
    setNotice('');
    try {
      await work();
      if (done) setNotice(done);
    } catch {
      setNotice('That could not be done just now. Nothing changed; try again in a moment.');
    } finally {
      setBusyKey(null);
    }
  };

  const onDismiss = (note: DirectorNote, dismissed: boolean) => {
    const ops = dismissOps(doc, note, dismissed);
    if (!ops.length) return;
    return run(note, () => studio.patch(ops, { label: dismissed ? 'Set a note aside' : 'Bring a note back' }), dismissed ? 'Set aside. It comes back if that changes.' : 'Brought back.');
  };
  const onShow = (note: DirectorNote) => {
    setPage(note.target.page ?? 0);
    setMarked(note.devices ?? []);
    framesRef.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
  };
  const onFix = (note: DirectorNote) => {
    const fix = fixRunOf(note);
    if (!fix) return;
    if (fix.kind === 'client') {
      onClose();
      studio.runClientAction(fix.action);
      return;
    }
    return run(note, () => studio.act(fix.action), 'Done. Undo is in the studio.');
  };
  const onLook = (n: number) => {
    onClose();
    void studio.send(lookCloserText(n));
  };

  const notesCard = <DirectorNotesCard notes={notes} onDismiss={onDismiss} onShow={onShow} onFix={onFix} onLook={onLook} busyKey={busyKey} />;

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="review-my-comic-title"
      className={cn('fixed inset-0 flex min-w-0 flex-col overflow-y-auto overscroll-contain', Z.dialog, CANVAS_BG, INK)}
      data-testid="review-screen"
    >
      <header className={cn(STICKY_HEADER, 'flex min-w-0 items-start gap-3 border-b border-[var(--ds-hairline-soft)] bg-[var(--ds-canvas)] px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-6')}>
        <div className="grid min-w-0 flex-1 gap-0.5">
          <p className={cn('m-0', OVERLINE)}>{(doc.brief?.title || 'Your comic').trim()}</p>
          <h2 id="review-my-comic-title" ref={titleRef} tabIndex={-1} className={cn('m-0 text-[length:var(--ds-text-lg)] outline-none', HEADING, FOCUS_RING)}>
            Review my comic
          </h2>
          <p className={cn('m-0 text-[12px]', MUTED)}>Free: the studio’s own checks, and the comic as a phone, a tablet and a desktop show it.</p>
        </div>
        <IconButton label="Close the review" onClick={onClose}>
          <X className="h-4 w-4" aria-hidden />
        </IconButton>
      </header>
      <div
        className={cn(
          'mx-auto grid w-full min-w-0 max-w-[2200px] gap-6 px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-4 sm:px-6',
          wide ? 'grid-cols-[minmax(0,1fr)_minmax(320px,380px)] items-start' : 'grid-cols-1'
        )}
      >
        <div ref={framesRef} className="min-w-0 scroll-mt-24">
          <DeviceFrames doc={doc} urlFor={studio.urlFor} page={page} marked={marked} swipe={swipe} />
        </div>
        <div className={cn('min-w-0', wide ? 'sticky top-24' : '')}>
          {notesCard}
          <p className={cn('m-0 mt-2 min-h-5 text-[12px]', MUTED)} role="status" aria-live="polite">
            {notice}
          </p>
        </div>
      </div>
    </div>
  );
};

export default ReviewScreen;
