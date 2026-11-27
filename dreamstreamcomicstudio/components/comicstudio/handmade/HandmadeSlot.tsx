// The Book bench's header slot (registered by ./index.ts): it shows "Handmade book" once the comic is one, opens the
// bench from anywhere through `openHandmadeBench()` (New comic's third start, the empty conversation's "Bring a handmade book", the composer's
// "Use these photos"), and opens it on arrival while the book has no photos yet. The bench, the shared cleanup and its
// worker load on demand: a comic that is not a handmade book never downloads them.
//
// The bench outlives its sheet: once opened for a comic it stays mounted (hidden) after Done, so photos still being
// prepared or sent go on and the pages are straightened, the cover first; and it is mounted hidden whenever the book
// still has pages without their flat (photos sent before the tab closed, or from another device), so the child's
// cover becomes the comic's cover without the bench being opened. It asks for one flat at a time, on events only.
//
// Phone headers narrower than HANDMADE_HEADER_ICON_MIN_WIDTH show no icon (one more 44 px control than History's
// measured budget); there "Handmade book" is a row in the ⋯ menu (ComicStudio.tsx) and this slot still hosts the bench.

import React, { useEffect, useRef, useState } from 'react';
import { BookOpen } from 'lucide-react';
import { currentFlat } from '../../../shared/comic/handmade/book';
import { handmadeStartProblem } from '../../../shared/comic/handmade/start';
import type { StudioController } from '../types';
import { FOCUS_RING, RADIUS_CONTROL, TRANSITION } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';
import { HISTORY_HEADER_ICON_MIN_WIDTH } from '../history/index';
import { useFormFactor } from '../mobile/useFormFactor';
import type { HandmadeBenchProps } from './HandmadeBench';

export const OPEN_HANDMADE_EVENT = 'ds:open-handmade';

/**
 * A compact header shows the "Handmade book" icon only from this width. History's icon was measured to fit from 480 px
 * (HistoryButton.tsx); this one is a second 44 px control on the same header, so it needs 44 px more.
 */
export const HANDMADE_HEADER_ICON_MIN_WIDTH = HISTORY_HEADER_ICON_MIN_WIDTH + 44;

/** Open the Book bench from anywhere (a start, a starter, the composer nudge). */
export const openHandmadeBench = (): void => {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(OPEN_HANDMADE_EVENT));
};

type BenchView = React.ComponentType<HandmadeBenchProps>;
let benchView: BenchView | null = null;
let benchLoad: Promise<BenchView> | null = null;
/** The bench's chunk, fetched once; a failed fetch clears so the next open tries again (never the error boundary). */
const loadBench = (): Promise<BenchView> =>
  (benchLoad ??= import('./HandmadeBench')
    .then((m) => (benchView = m.HandmadeBench))
    .catch((err: unknown) => {
      benchLoad = null;
      throw err;
    }));

/** Comics whose empty book already opened on arrival in this tab. */
const openedOnArrival = new Set<string>();

export const HandmadeSlot: React.FC<{ studio: StudioController; compact: boolean }> = ({ studio, compact }) => {
  const doc = studio.doc;
  const ff = useFormFactor();
  const [open, setOpen] = useState(false);
  const [View, setView] = useState<BenchView | null>(() => benchView);
  /** The comic whose bench was opened in this tab (it stays mounted, hidden, after Done). */
  const [keptFor, setKeptFor] = useState<string | null>(null);
  const canOpen = useRef(false);
  canOpen.current = !!doc && !handmadeStartProblem(doc);

  useEffect(() => {
    const onOpen = (event: Event) => {
      if (!canOpen.current) return;
      event.preventDefault();
      setOpen(true);
    };
    window.addEventListener(OPEN_HANDMADE_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_HANDMADE_EVENT, onOpen);
  }, []);

  // A new handmade book opens straight onto its Photos step (once per comic per tab).
  const id = doc?.id;
  const empty = !!doc?.handmade && doc.handmade.photos.length === 0 && doc.pages.length === 0;
  useEffect(() => {
    if (!id || !empty || openedOnArrival.has(id)) return;
    openedOnArrival.add(id);
    setOpen(true);
  }, [id, empty]);

  useEffect(() => {
    if (open && id) setKeptFor(id);
  }, [open, id]);
  // Pages still waiting for their flat: the bench works for them with its sheet closed.
  const waiting = !!doc?.handmade?.photos.some((p) => !!p.ref && !currentFlat(p));
  const mounted = open || (!!id && keptFor === id) || waiting;

  useEffect(() => {
    if (!mounted || View) return;
    let live = true;
    loadBench().then(
      (loaded) => live && setView(() => loaded),
      () => live && setOpen(false)
    );
    return () => {
      live = false;
    };
  }, [mounted, View]);

  if (!doc) return null;
  const showIcon = !compact || ff.width >= HANDMADE_HEADER_ICON_MIN_WIDTH;
  return (
    <>
      {doc.handmade && showIcon && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label={compact ? 'Handmade book' : undefined}
          title="Handmade book"
          className={cn(
            'inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 text-[13px] font-medium text-[var(--ds-ink)] hover:bg-[var(--ds-hover)] touch-manipulation',
            RADIUS_CONTROL,
            FOCUS_RING,
            TRANSITION,
            compact ? 'w-11' : 'px-3'
          )}
        >
          <BookOpen className="h-[18px] w-[18px]" aria-hidden />
          {!compact && <span className="hidden md:inline">Handmade book</span>}
          {!compact && <span className="sr-only md:hidden">Handmade book</span>}
        </button>
      )}
      {View && mounted && <View key={doc.id} studio={studio} open={open} onClose={() => setOpen(false)} />}
    </>
  );
};

export default HandmadeSlot;
