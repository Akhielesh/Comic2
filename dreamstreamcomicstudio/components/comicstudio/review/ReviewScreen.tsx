// "Review my comic" (dr-eye; docs/features/comic-studio-v4.md § Review my comic): a free, full-screen review of the
// whole comic, opened from the Read tab and the Library confirm. No model call: the notes come from what the studio
// already stored (QC, the cast cards, the continuity ledger, each edition, the phone proof), and the real reader shows
// the comic read-only in a phone, a tablet and a desktop frame. Side by side on a wide screen; on a phone the frames
// swipe and the notes follow them.
//
// Close: the X, Escape or the system Back (one Back layer). Focus is held inside while open and goes back to what
// opened it. It is one of the studio's sheets, on their layer and on their stack: a sheet under it (the phone's Ask
// sheet) leaves the keyboard alone, and what opens from it (a page's versions) stands over it.
//
// The screen spends nothing on its own: Set aside is a free patch, a fix is a free studio action, free ops or a tab,
// "Fix panel N" opens that panel's Panel sheet on its Fix tab under its note (VIS-1's one way into a panel: the quick
// fixes, the "Changed since drawn" bar and Redraw panel N, each with its price, and a paid fix starts only on the
// person's tap, as on the board; the big-picture sheet has no such tab, so there it is "Open page N"), and "Look
// closer" sends the person's own message to the Director, whose reply states its small cost. Look closer, "Open page N"
// and a fix that opens a tab hand over to the studio: the review closes (and its host with it, onLeave), the chat comes
// forward for Look closer, and a message the studio could not take right now waits in the message box.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { cn } from '../../../lib/utils';
import type { ComicDoc } from '../../../shared/comic/doc';
import type { DeviceId } from '../../../shared/comic/deviceProof';
import { kidsControlsOf } from '../../../shared/comic/direct/profile';
import { directorNotes, type DirectorNote } from '../../../shared/comic/directorNotes';
import { CANVAS_BG, FOCUS_RING, HEADING, INK, MUTED, OVERLINE, STICKY_HEADER, Z } from '../../chat/studioDesign';
import { IconButton, useFocusTrap } from '../board/ui';
import { useBackLayer } from '../mobile/backStack';
import { useFormFactor } from '../mobile/useFormFactor';
import type { DirectPanel } from '../layout/direct/DirectPanel';
import type { StudioController } from '../types';
import { actOutcomeOf } from '../actOutcome';
import { composeInStudio, keepRefusedInComposer } from '../conversation/composerBus';
import { useSheetBehaviour } from '../conversation/PopSheet';
import { DeviceFrames } from './DeviceFrames';
import { DirectorNotesCard } from './DirectorNotesCard';
import { dismissOps, fixRunOf, lookCloserText, REVIEW_FAILED } from './reviewModel';

/**
 * The note's panel, its Panel sheet opened on the Fix tab under the note (it may step to the page's other panels): the
 * same sheet the board and the editor open (VIS-1), loaded when a "Fix panel N" opens. If it cannot load, that is said
 * here, and the review stays.
 */
const ReviewPanelSheet: React.FC<{ studio: StudioController; pageId: string; panelId: string; onClose: () => void }> = ({ studio, pageId, panelId, onClose }) => {
  const [current, setCurrent] = useState(panelId);
  const [loaded, setLoaded] = useState<{ Panel: typeof DirectPanel } | 'failed' | null>(null);
  useEffect(() => {
    let here = true;
    import('../layout/direct/DirectPanel').then(
      (m) => here && setLoaded({ Panel: m.DirectPanel }),
      () => here && setLoaded('failed')
    );
    return () => {
      here = false;
    };
  }, []);
  if (!loaded || loaded === 'failed') {
    return (
      <p role="status" className={cn('m-0 text-[12px]', MUTED)}>
        {loaded ? REVIEW_FAILED : 'Loading the fixes…'}
      </p>
    );
  }
  return <loaded.Panel studio={studio} pageId={pageId} panelId={current} onPanel={setCurrent} onClose={onClose} initialTab="fix" autoFocus />;
};

export interface ReviewScreenProps {
  studio: StudioController;
  doc: ComicDoc;
  onClose(): void;
  /** The review hands over to the studio (Look closer, a fix that opens a tab): the host closes too (the share sheet). */
  onLeave?(): void;
  /** Where the frames open (0 = the cover; default the first page with a note, else the cover). */
  initialPage?: number;
  /** Notes computed elsewhere (the gallery, a QA scene); default directorNotes(doc). */
  notes?: readonly DirectorNote[];
}

export const ReviewScreen: React.FC<ReviewScreenProps> = ({ studio, doc, onClose, onLeave, initialPage, notes: given }) => {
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

  useBackLayer(true, onClose, 'review-my-comic', 'route');
  // On the stack only: its Escape (below, after a field or a tool inside has had it), focus and Back stay its own.
  useSheetBehaviour(true, onClose, rootRef, undefined, { closeOnOutside: false, trapFocus: false, autoFocus: false, closeOnEscape: false, dismissable: false });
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

  /** Runs a free change; true when it was saved. A failure (a thrown error, a refused act, a save the server could not
   *  confirm) says so in the live region and never claims "Done". */
  const run = async (note: DirectorNote, work: (failed: () => void) => Promise<unknown> | unknown, done?: string): Promise<boolean> => {
    setBusyKey(note.key);
    setNotice('');
    let failed = false;
    const fail = () => {
      failed = true;
      setNotice(REVIEW_FAILED);
    };
    try {
      await work(fail);
    } catch {
      fail();
    } finally {
      setBusyKey(null);
    }
    if (!failed && done) setNotice(done);
    return !failed;
  };

  /** Hand over to the studio: the review (and its host) close, and the chat comes forward without taking focus. */
  const leave = () => {
    onClose();
    onLeave?.();
  };

  const onDismiss = (note: DirectorNote, dismissed: boolean) => {
    const ops = dismissOps(doc, note, dismissed);
    if (!ops.length) return false;
    return run(
      note,
      (fail) => studio.patch(ops, { label: dismissed ? 'Set a note aside' : 'Bring a note back', onFailed: fail }),
      dismissed ? 'Set aside. It comes back if that changes.' : 'Brought back.'
    );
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
      leave();
      studio.runClientAction(fix.action);
      return;
    }
    if (fix.kind === 'patch') return void run(note, (fail) => studio.patch(fix.ops, { label: fix.label, onFailed: fail }), 'Done. Undo is in the studio.');
    return void run(
      note,
      async (fail) => {
        const outcome = actOutcomeOf(await studio.act(fix.action));
        if (outcome && !outcome.ok) fail();
      },
      'Done. Undo is in the studio.'
    );
  };
  const onLook = (n: number) => {
    const text = lookCloserText(n);
    leave();
    // The chat comes forward (on a phone it is the other view); a message the studio can't take right now (the Director
    // is busy and Up next is off or full, the comic isn't ready) waits in the message box instead of being lost.
    composeInStudio({ focus: false });
    void keepRefusedInComposer(studio.send(text), text);
  };
  const renderPanelFix = (note: DirectorNote, close: () => void) =>
    note.panelFix ? <ReviewPanelSheet studio={studio} pageId={note.panelFix.pageId} panelId={note.panelFix.panelId} onClose={close} /> : null;
  const onOpenPage = (pageId: string) => {
    leave();
    studio.runClientAction({ type: 'open_page', pageId });
  };
  // The big-picture Panel sheet has no fixes of its own: the page does.
  const panelNote = kidsControlsOf(doc, studio.caps) ? { onOpenPage } : { renderPanelFix };

  const notesCard = <DirectorNotesCard notes={notes} onDismiss={onDismiss} onShow={onShow} onFix={onFix} onLook={onLook} {...panelNote} busyKey={busyKey} />;

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="review-my-comic-title"
      className={cn('fixed inset-0 flex min-w-0 flex-col overflow-y-auto overscroll-contain', Z.sheet, CANVAS_BG, INK)}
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
          <DeviceFrames
            doc={doc}
            urlFor={studio.urlFor}
            page={page}
            marked={marked}
            swipe={swipe}
            onPage={(n) => {
              setPage(n);
              setMarked([]);
            }}
          />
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
