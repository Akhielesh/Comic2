// The show: the slide as large as the window lets it, and for the speaker the next slide, the notes and a clock.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { DeckScenes } from '../../../../packages/platform-core/src/models/deck';
import { cn } from '../../../../lib/utils';
import { announce, Dialog, DialogContent, DialogTitle, IconButton, SWIPE_MIN_PX } from '../../../ds';
import { Icon } from '../../../icons';
import { FOCUS_RING, WIDGET_BODY, WIDGET_FIGURE, WIDGET_LABEL } from '../../studioDesign';
import { SlideView } from './SlideView';
import { clock } from './deckWords';

interface PresentDeckProps {
  deck: DeckScenes;
  /** The slide of the deck to start on (an index into `deck.scenes`). */
  start: number;
  /** Closes the show; it ends on this slide of the deck. */
  onClose: (at: number) => void;
  onPictureMissing?: (url: string) => void;
}

/** Seconds since the show began, with a pause. Counted from the time, so a sleeping tab does not lose any. */
const useClock = (): { seconds: number; running: boolean; toggle: () => void; reset: () => void } => {
  const [running, setRunning] = useState(true);
  const [now, setNow] = useState(0);
  const from = useRef({ at: Date.now(), before: 0 });
  useEffect(() => {
    if (!running) return;
    const tick = (): void => setNow(from.current.before + (Date.now() - from.current.at) / 1000);
    const timer = window.setInterval(tick, 500);
    return () => window.clearInterval(timer);
  }, [running]);
  const toggle = (): void => {
    if (running) from.current.before += (Date.now() - from.current.at) / 1000;
    else from.current.at = Date.now();
    setNow(from.current.before);
    setRunning(!running);
  };
  const reset = (): void => {
    from.current = { at: Date.now(), before: 0 };
    setNow(0);
  };
  return { seconds: now, running, toggle, reset };
};

const FULL_WINDOW = 'dark flex h-[var(--app-h,100dvh)] max-h-none max-w-none flex-col gap-0 overflow-hidden rounded-none border-0 bg-[var(--ds-canvas)] p-0 pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]';

export const PresentDeck: React.FC<PresentDeckProps> = ({ deck, start, onClose, onPictureMissing }) => {
  // Slides left out of the show are not in it.
  const shown = React.useMemo(() => deck.scenes.map((s, i) => ({ s, i })).filter((x) => !x.s.hidden), [deck]);
  const [at, setAt] = useState(() => Math.max(0, shown.findIndex((x) => x.i >= start)));
  const [speaker, setSpeaker] = useState(true);
  const [blank, setBlank] = useState(false);
  const [full, setFull] = useState(false);
  const time = useClock();
  const panel = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const typed = useRef('');
  const touch = useRef<{ x: number; y: number } | null>(null);
  const last = shown.length - 1;
  const here = shown[Math.min(at, last)];
  const next = shown[at + 1];
  const nameOf = (i: number): string => `Slide ${i + 1} of ${shown.length}: ${shown[i].s.title}`;

  const go = useCallback((to: number): void => {
    setBlank(false);
    setAt((was) => {
      const n = Math.max(0, Math.min(last, to));
      if (n !== was) announce(`Slide ${n + 1} of ${last + 1}: ${shown[n].s.title}`);
      return n;
    });
  }, [last, shown]);
  const close = (): void => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    onClose(here?.i ?? start);
  };

  useEffect(() => {
    const changed = (): void => setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', changed);
    return () => document.removeEventListener('fullscreenchange', changed);
  }, []);
  const toggleFull = (): void => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void panel.current?.requestFullscreen?.().catch(() => undefined);
  };
  const canFull = typeof document !== 'undefined' && !!document.fullscreenEnabled;

  const onKey = (e: React.KeyboardEvent): void => {
    // Escape ends the show only, not also the card it was opened from.
    if (e.key === 'Escape') {
      e.nativeEvent.stopPropagation();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const pressed = (e.target as HTMLElement).closest('button') !== null;
    const ahead = deck.rtl ? 'ArrowLeft' : 'ArrowRight';
    const back = deck.rtl ? 'ArrowRight' : 'ArrowLeft';
    let done = true;
    if (e.key === ahead || e.key === 'ArrowDown' || e.key === 'PageDown') go(at + 1);
    else if (e.key === back || e.key === 'ArrowUp' || e.key === 'PageUp' || e.key === 'Backspace') go(at - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(last);
    else if ((e.key === ' ' || e.key === 'Enter') && !pressed) {
      if (e.key === 'Enter' && typed.current) go(Number(typed.current) - 1);
      else go(at + (e.shiftKey ? -1 : 1));
    } else if (/^\d$/.test(e.key)) typed.current = (typed.current + e.key).slice(-3);
    else if (/^[bB.]$/.test(e.key)) setBlank((b) => !b);
    else if (/^[nN]$/.test(e.key)) setSpeaker((s) => !s);
    else if (/^[fF]$/.test(e.key)) toggleFull();
    else done = false;
    if (!/^\d$/.test(e.key)) typed.current = '';
    if (done) e.preventDefault();
  };

  if (!here) return null;
  const notes = here.s.notes.trim();
  return (
    <Dialog open onOpenChange={(open) => { if (!open) close(); }}>
      <DialogContent
        ref={panel}
        hideClose
        aria-describedby={undefined}
        data-ds-skin="atlas"
        scrimClassName="p-0"
        className={FULL_WINDOW}
        onKeyDown={onKey}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          opener.current = document.activeElement as HTMLElement | null;
          stage.current?.focus({ preventScroll: true });
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          opener.current?.focus({ preventScroll: true });
        }}
      >
        <DialogTitle className="sr-only">{`${deck.title}, the show`}</DialogTitle>
        <div className="deck-show" data-speaker={speaker || undefined} style={{ '--deck-ratio': deck.width / deck.height } as React.CSSProperties}>
          <div
            ref={stage}
            tabIndex={-1}
            className="deck-show-stage outline-none"
            onClick={(e) => {
              if ((e.target as HTMLElement).closest('a')) return;
              const box = e.currentTarget.getBoundingClientRect();
              const early = (e.clientX - box.left) / box.width < 0.25;
              go(at + (early !== deck.rtl ? -1 : 1));
            }}
            onPointerDown={(e) => { touch.current = e.pointerType === 'mouse' ? null : { x: e.clientX, y: e.clientY }; }}
            onPointerUp={(e) => {
              const was = touch.current;
              touch.current = null;
              if (!was) return;
              const dx = e.clientX - was.x;
              if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < Math.abs(e.clientY - was.y)) return;
              // The click that follows a swipe is not a press on the slide.
              e.currentTarget.addEventListener('click', (c) => { c.stopPropagation(); c.preventDefault(); }, { once: true, capture: true });
              go(at + ((dx < 0) !== deck.rtl ? 1 : -1));
            }}
          >
            <div className="deck-show-slide" data-blank={blank || undefined}>
              <SlideView key={here.s.id} scene={here.s} width={deck.width} height={deck.height} label={nameOf(at)} plays className="deck-turn" onPictureMissing={onPictureMissing} />
            </div>
          </div>
          {speaker && (
            <aside aria-label="For the speaker" className="deck-show-side">
              <section className="min-w-0">
                <h2 className={cn('m-0 mb-1.5', WIDGET_LABEL)}>{next ? 'Next' : 'This is the last slide'}</h2>
                {next && (
                  <button type="button" aria-label={`Next, ${next.s.title}`} onClick={() => go(at + 1)} className={cn('block w-full cursor-pointer overflow-hidden rounded-[var(--ds-radius-sm)]', FOCUS_RING)}>
                    <SlideView scene={next.s} width={deck.width} height={deck.height} label="" small />
                  </button>
                )}
              </section>
              <section className="flex min-h-0 min-w-0 flex-1 flex-col">
                <h2 className={cn('m-0 mb-1.5', WIDGET_LABEL)}>Notes</h2>
                {notes ? <p tabIndex={0} dir="auto" className={cn('deck-show-notes m-0 whitespace-pre-line', FOCUS_RING)}>{notes}</p> : <p className={cn('m-0', WIDGET_LABEL)}>No notes for this slide.</p>}
              </section>
            </aside>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
          <span dir={deck.rtl ? 'rtl' : undefined} className="flex items-center gap-1">
            <IconButton label="Previous slide" disabled={at === 0} onClick={() => go(at - 1)}><Icon name={deck.rtl ? 'chevron-right' : 'chevron-left'} size={20} /></IconButton>
            <bdi dir="ltr" className={cn(WIDGET_BODY, 'min-w-16 text-center tabular-nums')}>{at + 1} of {shown.length}</bdi>
            <IconButton label="Next slide" disabled={at === last} onClick={() => go(at + 1)}><Icon name={deck.rtl ? 'chevron-left' : 'chevron-right'} size={20} /></IconButton>
          </span>
          <span className="flex items-center gap-1">
            <span role="timer" aria-label={`${clock(time.seconds)} since the start`} className={cn(WIDGET_FIGURE, 'min-w-16 text-center', !time.running && 'opacity-60')}>{clock(time.seconds)}</span>
            <IconButton label={time.running ? 'Pause the clock' : 'Start the clock'} onClick={time.toggle}><Icon name={time.running ? 'pause' : 'play'} size={18} /></IconButton>
            <IconButton label="Set the clock back to zero" onClick={time.reset}><Icon name="refresh" size={18} /></IconButton>
          </span>
          <span className="ms-auto flex items-center gap-1">
            <IconButton label={speaker ? 'Show only the slide' : 'Show the notes and the next slide'} aria-pressed={speaker} onClick={() => setSpeaker((s) => !s)}><Icon name="note" size={18} /></IconButton>
            {canFull && <IconButton label={full ? 'Leave full screen' : 'Full screen'} onClick={toggleFull}><Icon name="expand" size={18} /></IconButton>}
            <IconButton label="End the show" onClick={close}><Icon name="close" size={20} /></IconButton>
          </span>
        </div>
      </DialogContent>
    </Dialog>
  );
};
