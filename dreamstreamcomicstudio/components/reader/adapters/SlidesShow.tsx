// Presenting a file of slides: the slide as large as the screen lets it be, and for the speaker the next slide, the notes
// and a clock. With the notes put away only the slide is left, and the controls come back when the mouse or a finger moves.
// Hidden slides are left out, as they are in the program the file was made with.
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, RADIUS_CONTROL, WIDGET_BODY, WIDGET_FIGURE, WIDGET_LABEL } from '../../chat/studioDesign';
import { announce, Dialog, DialogContent, DialogTitle, IconButton, SWIPE_MIN_PX } from '../../ds';
import { Icon } from '../../icons';
import type { SlideBook } from './slidesBook';
import { drawSlide, type DrawnSlide, type Follow } from './slidesDraw';
import { putFilms } from './slidesFilms';

/* ------------------------------------------------------------------------------------------------ one slide */

/** After this a slide is shown with the pictures it has. */
const SWAP_MS = 700;

/** A drawn slide that fills its box. The one before stays until the next is there, so nothing flashes between them. */
const Live: React.FC<{ book: SlideBook; number: number; label: string; films?: boolean; onLink?: (to: Follow) => void }> = ({ book, number, label, films = false, onLink }) => {
  const box = useRef<HTMLDivElement>(null);
  const shown = useRef<{ layer: HTMLElement; drawn: DrawnSlide } | null>(null);
  const follow = useRef(onLink);
  follow.current = onLink;
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    // As it is laid out, to a part of a pixel, whatever movement the window opens with.
    const fit = (): void => el.style.setProperty('--slide-scale', String(Number.parseFloat(getComputedStyle(el).width) / book.deck.width || 0.01));
    fit();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, [book]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const own = new AbortController();
    const layer = document.createElement('div');
    layer.className = 'absolute inset-0 opacity-0';
    const paper = document.createElement('div');
    paper.className = 'absolute left-0 top-0 origin-top-left [transform:scale(var(--slide-scale))]';
    paper.style.width = `${book.deck.width}px`;
    paper.style.height = `${book.deck.height}px`;
    paper.dir = 'ltr';
    const over = document.createElement('div');
    over.className = 'pointer-events-none absolute inset-0';
    layer.append(paper, over);
    el.append(layer);
    void (async () => {
      const drawn = await drawSlide(book, number, paper, (to) => follow.current?.(to), own.signal);
      if (own.signal.aborted) return drawn.end();
      await Promise.race([drawn.ready, new Promise((resolve) => setTimeout(resolve, SWAP_MS))]);
      if (own.signal.aborted) return drawn.end();
      if (drawn.plain && drawn.el.offsetHeight > book.deck.height) paper.style.transform = `scale(calc(var(--slide-scale) * ${book.deck.height / drawn.el.offsetHeight}))`;
      if (films && !drawn.plain) putFilms(book, number, over);
      layer.classList.remove('opacity-0');
      shown.current?.drawn.end();
      shown.current?.layer.remove();
      shown.current = { layer, drawn };
    })().catch(() => undefined);
    return () => {
      own.abort();
      if (shown.current?.layer !== layer) layer.remove();
    };
  }, [book, number, films]);
  useEffect(
    () => () => {
      shown.current?.drawn.end();
      shown.current = null;
    },
    []
  );
  return <div ref={box} role={label ? 'group' : undefined} aria-label={label || undefined} aria-hidden={label ? undefined : true} inert={label ? undefined : true} className="relative w-full overflow-hidden" style={{ aspectRatio: `${book.deck.width} / ${book.deck.height}` }} />;
};

/* ------------------------------------------------------------------------------------------------ the clock */

const two = (n: number): string => String(n).padStart(2, '0');
export const clockWords = (seconds: number): string => {
  const s = Math.max(0, Math.floor(seconds));
  return s >= 3_600 ? `${Math.floor(s / 3_600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
};
/** Seconds since the show began, with a pause. Counted from the time, so a sleeping tab does not lose any. */
const useClock = (): { seconds: number; running: boolean; toggle: () => void; reset: () => void } => {
  const [running, setRunning] = useState(true);
  const [seconds, setSeconds] = useState(0);
  const from = useRef({ at: Date.now(), before: 0 });
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setSeconds(from.current.before + (Date.now() - from.current.at) / 1000), 500);
    return () => window.clearInterval(timer);
  }, [running]);
  return {
    seconds,
    running,
    toggle: () => {
      if (running) from.current.before += (Date.now() - from.current.at) / 1000;
      else from.current.at = Date.now();
      setSeconds(from.current.before);
      setRunning(!running);
    },
    reset: () => {
      from.current = { at: Date.now(), before: 0 };
      setSeconds(0);
    }
  };
};

/* ------------------------------------------------------------------------------------------------ the show */

/** With only the slide on the screen the controls go after this long without a movement. */
const QUIET_MS = 2_600;
/** How the last show was: with the notes, or only the slide. */
let withNotes = true;

const WINDOW = 'dark flex h-[var(--app-h,100dvh)] max-h-none max-w-none flex-col gap-0 overflow-hidden rounded-none border-0 bg-[var(--ds-canvas)] p-0 shadow-none pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]';

export interface SlidesShowProps {
  book: SlideBook;
  /** The slide to start on, from 1. */
  start: number;
  /** It ended on this slide. */
  onClose: (at: number) => void;
  /** An address on a slide was pressed. */
  onAddress: (url: string) => void;
}

export const SlidesShow: React.FC<SlidesShowProps> = ({ book, start, onClose, onAddress }) => {
  const shown = React.useMemo(() => {
    const seen = book.deck.slides.filter((s) => !s.hidden);
    return seen.length ? seen : book.deck.slides;
  }, [book]);
  const last = shown.length - 1;
  const [at, setAt] = useState(() => {
    const first = shown.findIndex((s) => s.number >= start);
    return first < 0 ? last : first;
  });
  const [speaker, setSpeaker] = useState(withNotes);
  const [blank, setBlank] = useState<'' | 'black' | 'white'>('');
  const [full, setFull] = useState(() => typeof document !== 'undefined' && Boolean(document.fullscreenElement));
  const [still, setStill] = useState(false);
  const time = useClock();
  const stage = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const typed = useRef('');
  const touch = useRef<{ x: number; y: number } | null>(null);
  /** Full screen that was there before stays when the show ends. */
  const entered = useRef(false);
  const here = shown[at];
  const next = shown[at + 1];
  const nameOf = useCallback((i: number): string => `Slide ${i + 1} of ${shown.length}${shown[i].title ? `: ${shown[i].title}` : ''}`, [shown]);

  const go = useCallback(
    (to: number): void => {
      setBlank('');
      const n = Math.max(0, Math.min(last, to));
      if (n !== at) announce(nameOf(n));
      setAt(n);
    },
    [at, last, nameOf]
  );
  const close = (): void => {
    if (entered.current && document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    onClose(here.number);
  };
  const follow = (to: Follow): void => {
    if ('url' in to) return onAddress(to.url);
    const i = shown.findIndex((s) => s.number >= to.slide);
    go(i < 0 ? last : i);
  };

  const canFull = typeof document !== 'undefined' && Boolean(document.fullscreenEnabled);
  const enter = (): void => {
    entered.current = true;
    // The whole page: a question about a link stands beside the show and must be seen as well.
    void document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => (entered.current = false));
  };
  useEffect(() => {
    const changed = (): void => setFull(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', changed);
    if (canFull && !document.fullscreenElement) enter();
    return () => document.removeEventListener('fullscreenchange', changed);
    // Once, as the show begins: the press that opened it is what allows it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // The screen does not go dark while somebody speaks.
  useEffect(() => {
    let lock: { release(): Promise<void> } | null = null;
    let over = false;
    const ask = (): void => {
      if (document.visibilityState !== 'visible') return;
      void (navigator as Navigator & { wakeLock?: { request(kind: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen').then((got) => (over ? void got.release() : void (lock = got)), () => undefined);
    };
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => {
      over = true;
      document.removeEventListener('visibilitychange', ask);
      void lock?.release().catch(() => undefined);
    };
  }, []);

  const resting = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const stir = useCallback((): void => {
    setStill(false);
    clearTimeout(resting.current);
    resting.current = setTimeout(() => setStill(true), QUIET_MS);
  }, []);
  useEffect(() => {
    stir();
    return () => clearTimeout(resting.current);
  }, [stir, speaker]);

  const setMode = (on: boolean): void => {
    withNotes = on;
    setSpeaker(on);
  };
  const onKey = (e: React.KeyboardEvent): void => {
    if (e.key === 'Escape') return e.nativeEvent.stopPropagation();
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const pressed = (e.target as HTMLElement).closest('button,[role="link"]') !== null;
    let done = true;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'PageDown') go(at + 1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'PageUp' || e.key === 'Backspace') go(at - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(last);
    else if ((e.key === ' ' || e.key === 'Enter') && !pressed) {
      if (e.key === 'Enter' && typed.current) go(Number(typed.current) - 1);
      else go(at + (e.shiftKey ? -1 : 1));
    } else if (/^\d$/.test(e.key)) typed.current = (typed.current + e.key).slice(-3);
    else if (/^[bB.]$/.test(e.key)) setBlank((b) => (b === 'black' ? '' : 'black'));
    else if (/^[wW,]$/.test(e.key)) setBlank((b) => (b === 'white' ? '' : 'white'));
    else if (/^[nN]$/.test(e.key)) setMode(!speaker);
    else if (/^[fF]$/.test(e.key) && canFull) {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
      else enter();
    } else done = false;
    if (!/^\d$/.test(e.key)) typed.current = '';
    if (done) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const away = !speaker && still;
  return (
    <Dialog open onOpenChange={(open) => { if (!open) close(); }}>
      <DialogContent
        hideClose
        aria-describedby={undefined}
        data-ds-skin="atlas"
        scrimClassName="p-0"
        className={cn(WINDOW, !speaker && 'bg-[black]', away && 'cursor-none')}
        onKeyDown={onKey}
        onPointerMove={speaker ? undefined : stir}
        onPointerDown={speaker ? undefined : stir}
        onFocus={speaker ? undefined : stir}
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
        <DialogTitle className="sr-only">{`${book.file.name}, presented`}</DialogTitle>
        <div className={cn('flex min-h-0 flex-1 flex-col', speaker && 'gap-4 px-3 pt-3 landscape:flex-row lg:landscape:gap-6 lg:landscape:px-5 lg:landscape:pt-5')}>
          <div
            ref={stage}
            tabIndex={-1}
            // Upright, the slide takes the height it needs and the notes get the rest.
            style={speaker ? ({ '--show-high': `calc((100vw - 1.5rem) * ${book.deck.height / book.deck.width})` } as React.CSSProperties) : undefined}
            className={cn('grid min-h-0 min-w-0 flex-1 cursor-[inherit] touch-pan-y place-items-center outline-none [container-type:size]', speaker && 'portrait:flex-[0_0_min(var(--show-high),60%)]')}
            onClick={(e) => {
              if (e.defaultPrevented || (e.target as HTMLElement).closest('button,video,audio,[role="link"]') || window.getSelection()?.isCollapsed === false) return;
              const box = e.currentTarget.getBoundingClientRect();
              go(at + ((e.clientX - box.left) / box.width < 0.25 ? -1 : 1));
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
              go(at + (dx < 0 ? 1 : -1));
            }}
          >
            <div className={cn('select-none', blank && 'invisible')} style={{ width: `min(100cqw, calc(100cqh * ${book.deck.width / book.deck.height}))` }}>
              <Live book={book} number={here.number} label={nameOf(at)} films onLink={follow} />
            </div>
            {blank ? <div role="status" className={cn('absolute inset-0', blank === 'white' ? 'bg-[white]' : 'bg-[black]')}><span className="sr-only">{blank === 'white' ? 'The screen is white' : 'The screen is dark'}</span></div> : null}
          </div>
          {speaker ? (
            <aside aria-label="For the speaker" className="flex min-h-0 gap-4 portrait:flex-1 landscape:flex-[0_0_38%] landscape:flex-col lg:landscape:flex-[0_0_20rem] 2xl:landscape:flex-[0_0_26rem]">
              <section className="min-w-0 portrait:flex-[0_0_36%] landscape:w-40 landscape:max-w-full landscape:flex-[0_0_auto] lg:landscape:w-auto">
                <h2 className={cn('m-0 mb-1.5', WIDGET_LABEL)}>{next ? 'Next' : 'This is the last slide'}</h2>
                {next ? (
                  <button type="button" aria-label={`Next${next.title ? `, ${next.title}` : ' slide'}`} onClick={() => go(at + 1)} className={cn('block w-full cursor-pointer overflow-hidden rounded-[var(--ds-radius-sm)]', FOCUS_RING)}>
                    <Live book={book} number={next.number} label="" />
                  </button>
                ) : null}
              </section>
              <section className="flex min-h-0 min-w-0 flex-1 flex-col">
                <h2 className={cn('m-0 mb-1.5', WIDGET_LABEL)}>Notes</h2>
                {here.notes.length ? (
                  <div key={here.number} tabIndex={0} className={cn('min-h-0 overflow-y-auto overscroll-contain rounded-[var(--ds-radius-sm)] pe-2 text-[length:var(--ds-text-lg)] leading-relaxed text-[var(--ds-ink)]', FOCUS_RING)}>
                    {here.notes.map((line, i) => <p key={i} dir={line.direction ?? 'auto'} className="m-0 whitespace-pre-wrap [&+p]:mt-2" style={line.level ? { paddingInlineStart: `${line.level * 1.25}em` } : undefined}>{line.mark ? `${line.mark} ` : ''}{line.text}</p>)}
                  </div>
                ) : <p className={cn('m-0', WIDGET_LABEL)}>No notes for this slide.</p>}
              </section>
            </aside>
          ) : null}
        </div>
        <div
          inert={away}
          className={cn(
            'flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 transition-opacity duration-[var(--ds-motion-medium)] motion-reduce:transition-none',
            !speaker && 'absolute inset-x-0 bottom-0 bg-[color:color-mix(in_srgb,black_72%,transparent)] pb-[calc(0.5rem+env(safe-area-inset-bottom))]',
            away && 'opacity-0'
          )}
        >
          <span className="flex items-center gap-1">
            <IconButton label="Slide before" disabled={at === 0} onClick={() => go(at - 1)}><Icon name="chevron-left" size={20} /></IconButton>
            <bdi dir="ltr" className={cn(WIDGET_BODY, 'min-w-16 text-center tabular-nums')}>{`${at + 1} of ${shown.length}`}</bdi>
            <IconButton label="Next slide" disabled={at === last} onClick={() => go(at + 1)}><Icon name="chevron-right" size={20} /></IconButton>
          </span>
          <span className="flex items-center gap-1">
            <span role="timer" aria-label={`${clockWords(time.seconds)} since the start`} className={cn('contents', !time.running && 'opacity-60')}>
              <button type="button" tabIndex={-1} title={time.running ? 'Pause the clock' : 'Start the clock'} onClick={time.toggle} className={cn(WIDGET_FIGURE, 'min-w-16 cursor-pointer text-center coarse:min-h-11', RADIUS_CONTROL, FOCUS_RING, !time.running && 'opacity-60')}>{clockWords(time.seconds)}</button>
            </span>
            <IconButton label={time.running ? 'Pause the clock' : 'Start the clock'} onClick={time.toggle} className="hidden sm:inline-flex"><Icon name={time.running ? 'pause' : 'play'} size={18} /></IconButton>
            <IconButton label="Set the clock back to zero" onClick={time.reset} className="hidden sm:inline-flex"><Icon name="refresh" size={18} /></IconButton>
          </span>
          <span className="ms-auto flex items-center gap-1">
            <IconButton label={speaker ? 'Show only the slide' : 'Show the notes and the next slide'} aria-pressed={speaker} onClick={() => setMode(!speaker)} className="aria-pressed:bg-[var(--ds-well-strong)]"><Icon name="note" size={18} /></IconButton>
            {canFull ? <IconButton label={full ? 'Leave full screen' : 'Full screen'} onClick={() => (full ? void document.exitFullscreen().catch(() => undefined) : enter())} className="hidden sm:inline-flex"><Icon name={full ? 'shrink' : 'expand'} size={18} /></IconButton> : null}
            <IconButton label="Stop presenting" onClick={close}><Icon name="close" size={20} /></IconButton>
          </span>
        </div>
      </DialogContent>
    </Dialog>
  );
};
