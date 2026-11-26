// The Book bench's header slot (registered by ./index.ts): it shows "Handmade book" once the comic is one, opens the
// bench from anywhere through `openHandmadeBench()` (New comic's third start, the empty conversation's "Bring a handmade book", the composer's
// "Use these photos"), and opens it on arrival while the book has no photos yet. The bench, the shared cleanup and its
// worker load on demand: a comic that is not a handmade book never downloads them.

import React, { useEffect, useRef, useState } from 'react';
import { BookOpen } from 'lucide-react';
import { handmadeStartProblem } from '../../../shared/comic/handmade/start';
import type { StudioController } from '../types';
import { FOCUS_RING } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';
import type { HandmadeBenchProps } from './HandmadeBench';

export const OPEN_HANDMADE_EVENT = 'ds:open-handmade';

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
  const [open, setOpen] = useState(false);
  const [View, setView] = useState<BenchView | null>(() => benchView);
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
    if (!open || View) return;
    let live = true;
    loadBench().then(
      (loaded) => live && setView(() => loaded),
      () => live && setOpen(false)
    );
    return () => {
      live = false;
    };
  }, [open, View]);

  if (!doc) return null;
  return (
    <>
      {doc.handmade && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          aria-label={compact ? 'Handmade book' : undefined}
          title="Handmade book"
          className={cn('relative inline-flex h-11 items-center justify-center gap-1.5 rounded-xl text-[13px] font-medium text-[var(--ds-ink)] hover:bg-[var(--ds-hover)] touch-manipulation', FOCUS_RING, compact ? 'w-11' : 'px-3')}
        >
          <BookOpen className="h-[18px] w-[18px]" aria-hidden />
          {!compact && <span className="hidden md:inline">Handmade book</span>}
        </button>
      )}
      {View && open && <View studio={studio} open={open} onClose={() => setOpen(false)} />}
    </>
  );
};

export default HandmadeSlot;
