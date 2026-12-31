import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../../../lib/utils';
import { playClock, type VideoChapterMark } from '../../../shared/videoFacts';
import { Icon, type IconName } from '../../icons';
import { IconButton } from '../../ds/IconButton';
import { Select } from '../../ds/Select';
import { trackDismissable } from '../../ds/dismissStack';
import { prefersReducedMotion } from '../../ds/useReducedMotion';
import { chapterAt } from '../artifacts/videoResults.model';
import { FADE_IN, HUE_DOT, INK, MUTED, FOCUS_RING, RADIUS_CONTROL, TRANSITION, WIDGET_BODY, WIDGET_CAPTION_SIZE, WIDGET_VALUE } from '../studioDesign';
import { addSlot, canFillScreen, canFloat, DOCK_SLOT, fillScreen, getHolder, getPlayer, movePlayer, onPlayer, playPause, seekTo, setSpeed, stopVideo, toggleSound, usePlayer, type PlayerState } from './playerStore';
import './player.css';

// The parts around the one player (playerStore.ts): the place in the page where its picture is, the controls under it, the
// line of chapters, and the bars it has in the corner and in the wide view.

/** What comes before and after the video that is on. */
export interface PlayQueue {
  next?: { title: string; play: () => void };
  previous?: { title: string; play: () => void };
}

const readVideo = (s: PlayerState) => s.video;
const readNow = (s: PlayerState) => ({ phase: s.phase, answers: s.answers, muted: s.muted, speed: s.speed, speeds: s.speeds, place: s.place });
const readClock = (s: PlayerState) => ({ time: Math.floor(s.time), length: s.length });

/** Three bars that move while a video plays. The words beside them say it too. */
export const NowPlayingMark: React.FC<{ on: boolean; className?: string }> = ({ on, className }) => (
  <svg viewBox="0 0 12 12" aria-hidden="true" data-on={on || undefined} className={cn('ds-now-bars size-3 fill-current', className)}>
    <rect x="1" y="3" width="2.4" height="8" rx="0.8" />
    <rect x="4.8" y="1" width="2.4" height="10" rx="0.8" />
    <rect x="8.6" y="4.5" width="2.4" height="6.5" rx="0.8" />
  </svg>
);

const Control: React.FC<{ icon: IconName; label: string; keys?: string; onClick: () => void; pressed?: boolean; className?: string }> = ({ icon, label, keys, onClick, pressed, className }) => (
  <IconButton label={label} title={keys ? `${label} (${keys})` : label} onClick={onClick} aria-pressed={pressed} className={className}>
    <Icon name={icon} size={20} className="size-5" />
  </IconButton>
);

const SPEED_WORDS = (n: number): string => `${n}x`;

const Clock: React.FC = () => {
  const { time, length } = usePlayer(readClock);
  return (
    <span className={cn('shrink-0', WIDGET_CAPTION_SIZE, INK)}>
      {playClock(time)}
      {length ? <span className={MUTED}>{` of ${playClock(length)}`}</span> : null}
    </span>
  );
};

/** Play, the clock, the chapter that is on, speed, and where the picture is. What the player does not answer is not drawn. */
export const PlayerControls: React.FC<{ queue?: PlayQueue; chapters?: readonly VideoChapterMark[]; className?: string }> = ({ queue, chapters = [], className }) => {
  const { phase, answers, muted, speed, speeds, place } = usePlayer(readNow);
  const at = usePlayer((s) => chapterAt(chapters, s.time));
  const floats = canFloat();
  return (
    <div className={cn('glance', className)}>
      <div className="flex flex-wrap items-center gap-x-1 gap-y-1">
        {queue?.previous ? <Control icon="skip-previous" label={`Play the one before: ${queue.previous.title}`} keys="Shift P" onClick={queue.previous.play} className="player-roomy -ms-1.5" /> : null}
        {answers ? <Control icon={phase === 'playing' ? 'pause' : 'play'} label={phase === 'playing' ? 'Pause' : 'Play'} keys="K" onClick={() => playPause()} className={queue?.previous ? undefined : '-ms-1.5'} /> : null}
        {queue?.next ? <Control icon="skip-next" label={`Play the next one: ${queue.next.title}`} keys="Shift N" onClick={queue.next.play} /> : null}
        {answers ? <span className="flex items-center px-1"><Clock /></span> : null}
        {at >= 0 ? (
          <span key={at} className={cn('player-roomy min-w-0 flex-1 truncate px-1', WIDGET_CAPTION_SIZE, MUTED, FADE_IN)}>{chapters[at].title}</span>
        ) : null}
        <span className="ms-auto flex items-center gap-x-1">
          {answers && speeds.length > 1 ? (
            <Select
              aria-label="Speed"
              title="Speed (< and >)"
              size="sm"
              value={String(speed)}
              onChange={(e) => setSpeed(Number(e.target.value))}
              options={(speeds.includes(speed) ? speeds : [speed, ...speeds]).map((s) => ({ value: String(s), label: SPEED_WORDS(s) }))}
              wrapperClassName="w-[4.75rem]"
              className="border-transparent bg-transparent"
            />
          ) : null}
          {answers ? <Control icon={muted ? 'mute' : 'volume'} label={muted ? 'Sound on' : 'Sound off'} keys="M" onClick={toggleSound} className="player-roomy" /> : null}
          {floats && place === 'page' ? <Control icon="mini-player" label="Keep it in the corner" keys="I" onClick={() => movePlayer('mini')} /> : null}
          {floats ? <Control icon={place === 'wide' ? 'shrink' : 'wide-player'} label={place === 'wide' ? 'Back into the page' : 'Wide view'} keys="T" onClick={() => movePlayer(place === 'wide' ? 'page' : 'wide')} /> : null}
          {canFillScreen() ? <Control icon="expand" label="Full screen" keys="F" onClick={fillScreen} className="player-roomy" /> : null}
        </span>
      </div>
    </div>
  );
};

/**
 * The chapters of a video on its own length: each is as wide as it is long, filled as far as it has been played. Point
 * at one and its name shows; press anywhere to go there. The arrow keys move by five seconds, Page Up and Page Down by
 * a chapter.
 */
export const ChapterRail: React.FC<{
  chapters: readonly VideoChapterMark[];
  length: number;
  /** Seconds played; null while the video is not on. */
  time: number | null;
  /** The start of the chapter that holds what was asked for. */
  moment?: number;
  onSeek: (at: number) => void;
  /** The chapter pointed at, so the list below can answer. */
  onPoint?: (index: number | null) => void;
  pointed?: number | null;
}> = ({ chapters, length, time, moment, onSeek, onPoint, pointed = null }) => {
  const [hover, setHover] = useState<number | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const now = time ?? 0;
  const secondAt = (e: React.PointerEvent | React.MouseEvent): number => {
    const box = root.current!.getBoundingClientRect();
    const share = box.width ? Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)) : 0;
    return (getComputedStyle(root.current!).direction === 'rtl' ? 1 - share : share) * length;
  };
  const point = (at: number | null) => {
    setHover(at);
    onPoint?.(at === null ? null : chapterAt(chapters, at));
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const i = chapterAt(chapters, now);
    const to = { ArrowRight: now + 5, ArrowLeft: now - 5, ArrowUp: now + 5, ArrowDown: now - 5, PageUp: chapters[i + 1]?.at, PageDown: chapters[Math.max(0, now - (chapters[i]?.at ?? 0) > 3 ? i : i - 1)]?.at, Home: 0, End: chapters[chapters.length - 1].at }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    onSeek(Math.min(length, Math.max(0, to)));
  };
  const shownAt = hover ?? (pointed !== null && chapters[pointed] ? chapters[pointed].at : null);
  // Before it plays, the line names the part that was asked about.
  const rest = time === null && moment !== undefined ? moment : now;
  const shown = chapterAt(chapters, shownAt ?? rest);
  return (
    <div>
      <div
        ref={root}
        role="slider"
        tabIndex={0}
        aria-label="Chapters, by how long they are"
        aria-valuemin={0}
        aria-valuemax={Math.round(length)}
        aria-valuenow={Math.round(now)}
        aria-valuetext={`${playClock(now)}, ${chapters[chapterAt(chapters, now)]?.title ?? ''}`}
        onKeyDown={onKeyDown}
        onPointerMove={(e) => e.pointerType !== 'touch' && point(secondAt(e))}
        onPointerLeave={() => point(null)}
        onClick={(e) => onSeek(secondAt(e))}
        className={cn('group/rail flex h-6 cursor-pointer touch-manipulation items-center gap-0.5 coarse:h-11', RADIUS_CONTROL, FOCUS_RING)}
      >
        {chapters.map((c, i) => {
          const end = chapters[i + 1]?.at ?? length;
          const long = Math.max(0.0001, end - c.at);
          const played = time === null ? 0 : Math.min(1, Math.max(0, (time - c.at) / long));
          const on = shownAt !== null && shown === i;
          return (
            <span
              key={`${c.at}:${i}`}
              data-chapter={i}
              data-asked={moment === c.at || undefined}
              className={cn('relative min-w-[3px] overflow-hidden rounded-full transition-[height] duration-[var(--ds-motion-fast)] motion-reduce:transition-none', on ? 'h-2.5' : 'h-1.5', moment === c.at ? HUE_DOT[0] : on ? 'bg-[var(--ds-faint)]' : 'bg-[var(--ds-chart-5)]')}
              style={{ flex: `${long} 1 0` }}
            >
              <span className="ds-played absolute inset-0 bg-[var(--ds-ink)]" style={{ transform: `scaleX(${played})` }} />
            </span>
          );
        })}
      </div>
      <p aria-hidden="true" className={cn('m-0 flex min-w-0 gap-2', WIDGET_CAPTION_SIZE, MUTED)}>
        <span className={cn('shrink-0', INK)}>{playClock(shownAt ?? rest)}</span>
        <span className="min-w-0 truncate">{chapters[shown]?.title}</span>
      </p>
    </div>
  );
};

// ---- The corner ----

type Corner = 'tr' | 'tl' | 'br' | 'bl';
const CORNERS: readonly Corner[] = ['tr', 'br', 'bl', 'tl'];
const CORNER_KEY = 'ds.videoCorner.v1';
const WIDTH_KEY = 'ds.videoDock.width.v1';
/** 16:9 at this width is 200 px tall, the least YouTube lets its player be. */
const MIN_WIDTH = 356;
const MAX_WIDTH = 720;
const stored = (key: string): string | null => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};
const store = (key: string, value: string): void => {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* Private mode: it starts where it starts next time. */
  }
};
const savedCorner = (): Corner => CORNERS.find((c) => c === stored(CORNER_KEY)) ?? 'tr';
const savedWidth = (): number => Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Number(stored(WIDTH_KEY)) || MIN_WIDTH));

const setAt = (el: HTMLElement, corner: Corner, width: number): void => {
  const [v, h] = corner;
  el.style.setProperty('--player-top', v === 't' ? '4.5rem' : 'auto');
  el.style.setProperty('--player-bottom', v === 'b' ? '1rem' : 'auto');
  el.style.setProperty('--player-left', h === 'l' ? '0.75rem' : 'auto');
  el.style.setProperty('--player-right', h === 'r' ? '0.75rem' : 'auto');
  el.style.setProperty('--player-width', `${width}px`);
};

const Played: React.FC = () => {
  const share = usePlayer((s) => (s.length ? Math.min(1, s.time / s.length) : 0));
  return (
    <span aria-hidden="true" className="block h-0.5 bg-[var(--ds-chart-5)]">
      <span className="ds-played block h-full bg-[var(--ds-ink)] transition-transform duration-[var(--ds-motion-slow)] motion-reduce:transition-none" style={{ transform: `scaleX(${share})` }} />
    </span>
  );
};

/** The bar under the picture in the corner. Drag it to another corner, or press the arrows on it. */
const MiniBar: React.FC<{ queue?: PlayQueue; onHome?: () => void }> = ({ queue, onHome }) => {
  const video = usePlayer(readVideo);
  const { phase, answers } = usePlayer(readNow);
  const [corner, setCorner] = useState(savedCorner);
  const [width, setWidth] = useState(savedWidth);
  const held = useRef<{ x: number; y: number; id: number } | null>(null);
  const sized = useRef<{ x: number; width: number } | null>(null);
  const holder = getHolder();

  useLayoutEffect(() => {
    if (holder) setAt(holder, corner, width);
  }, [holder, corner, width]);

  const goTo = (next: Corner, from?: DOMRect) => {
    const stage = holder?.firstElementChild as HTMLElement | null;
    const before = from ?? stage?.getBoundingClientRect();
    if (holder) setAt(holder, next, width);
    setCorner(next);
    store(CORNER_KEY, next);
    if (stage && before && !prefersReducedMotion() && typeof stage.animate === 'function') {
      const now = stage.getBoundingClientRect();
      stage.animate([{ transform: `translate(${before.left - now.left}px, ${before.top - now.top}px)` }, { transform: 'none' }], { duration: 220, easing: 'cubic-bezier(0.2, 0, 0, 1)' });
    }
  };
  const letGo = () => {
    held.current = null;
    if (!holder) return;
    const box = holder.firstElementChild!.getBoundingClientRect();
    holder.style.translate = '';
    delete holder.dataset.held;
    goTo(`${box.top + box.height / 2 < window.innerHeight / 2 ? 't' : 'b'}${box.left + box.width / 2 < window.innerWidth / 2 ? 'l' : 'r'}` as Corner, box);
  };
  if (!video) return null;
  const inner = corner[1] === 'r' ? 'left-0 cursor-nesw-resize' : 'right-0 cursor-nwse-resize';
  return (
    <div className="relative">
      <Played />
      <div
        className="flex cursor-grab touch-none select-none items-center gap-0.5 py-1 pe-1 ps-3 active:cursor-grabbing"
        onPointerDown={(e) => {
          if (e.button !== 0 || (e.target as HTMLElement).closest('button, a')) return;
          held.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
          e.currentTarget.setPointerCapture?.(e.pointerId);
          if (holder) holder.dataset.held = '';
        }}
        onPointerMove={(e) => {
          if (held.current && holder) holder.style.translate = `${e.clientX - held.current.x}px ${e.clientY - held.current.y}px`;
        }}
        onPointerUp={() => held.current && letGo()}
        onPointerCancel={() => held.current && letGo()}
      >
        <button
          type="button"
          onClick={() => goTo(CORNERS[(CORNERS.indexOf(corner) + 1) % 4])}
          aria-label={`${video.title}. Move the picture to the next corner`}
          title="Drag it, or press to move it to the next corner"
          className={cn('min-w-0 flex-1 py-1 text-start', RADIUS_CONTROL, FOCUS_RING)}
        >
          <span className={cn('block truncate', WIDGET_VALUE)}>{video.title}</span>
          {answers ? <Clock /> : null}
        </button>
        {answers ? <Control icon={phase === 'playing' ? 'pause' : 'play'} label={phase === 'playing' ? 'Pause' : 'Play'} onClick={() => playPause()} /> : null}
        {queue?.next ? <Control icon="skip-next" label={`Play the next one: ${queue.next.title}`} onClick={queue.next.play} /> : null}
        {onHome ? <Control icon="shrink" label="Back into the answer" onClick={onHome} /> : null}
        <Control icon="close" label="Stop the video" onClick={stopVideo} />
      </div>
      <div
        aria-hidden="true"
        className={cn('absolute bottom-0 size-4 touch-none coarse:hidden', inner)}
        onPointerDown={(e) => {
          sized.current = { x: e.clientX, width };
          e.currentTarget.setPointerCapture?.(e.pointerId);
          if (holder) holder.dataset.held = '';
        }}
        onPointerMove={(e) => {
          if (!sized.current) return;
          const by = (e.clientX - sized.current.x) * (corner[1] === 'r' ? -1 : 1);
          setWidth(Math.min(MAX_WIDTH, window.innerWidth - 24, Math.max(MIN_WIDTH, sized.current.width + by)));
        }}
        onPointerUp={() => {
          sized.current = null;
          if (holder) delete holder.dataset.held;
          store(WIDTH_KEY, String(Math.round(width)));
        }}
        onDoubleClick={() => {
          setWidth(MIN_WIDTH);
          store(WIDTH_KEY, String(MIN_WIDTH));
        }}
      />
    </div>
  );
};

// ---- The wide view ----

/** The wide view is over the page: Escape and a press beside the picture leave it, and the keyboard stays in it. */
const WideBar: React.FC<{ queue?: PlayQueue; chapters?: readonly VideoChapterMark[]; moment?: number }> = ({ queue, chapters = [], moment }) => {
  const video = usePlayer(readVideo);
  const time = usePlayer((s) => Math.floor(s.time));
  const length = usePlayer((s) => s.length);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const holder = getHolder();
    if (!holder) return;
    const leave = () => movePlayer('page');
    const before = document.activeElement as HTMLElement | null;
    const first = () => root.current?.querySelector<HTMLElement>('button, select, [tabindex="0"]')?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.fullscreenElement) return;
      e.preventDefault();
      e.stopPropagation();
      leave();
    };
    const press = (e: PointerEvent) => {
      if (e.target === holder) leave();
    };
    const focus = (e: FocusEvent) => {
      if (e.target instanceof Node && !holder.contains(e.target)) first();
    };
    const forget = trackDismissable({ kind: 'overlay', close: leave });
    const scroll = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    holder.setAttribute('role', 'dialog');
    holder.setAttribute('aria-modal', 'true');
    holder.setAttribute('aria-label', getPlayer().video?.title ?? 'Video');
    window.addEventListener('keydown', key, true);
    holder.addEventListener('pointerdown', press);
    document.addEventListener('focusin', focus);
    first();
    return () => {
      forget();
      document.body.style.overflow = scroll;
      for (const name of ['role', 'aria-modal', 'aria-label']) holder.removeAttribute(name);
      window.removeEventListener('keydown', key, true);
      holder.removeEventListener('pointerdown', press);
      document.removeEventListener('focusin', focus);
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
  }, []);
  if (!video) return null;
  return (
    <div ref={root} className="grid gap-2 px-4 pb-3 pt-3">
      <p className={cn('m-0 truncate font-semibold', WIDGET_BODY)}>{video.title}</p>
      {chapters.length && length ? <ChapterRail chapters={chapters} length={length} time={time} moment={moment} onSeek={seekTo} /> : null}
      <PlayerControls queue={queue} />
    </div>
  );
};

// ---- The place in the page ----

/** How much of the place must be in sight before the picture comes back to it, and how little before it goes to the corner. */
const [LEAVES, RETURNS] = [0.3, 0.6];

/**
 * Where a video plays. The picture itself is not in here for React: it is the one holder of playerStore.ts, which is put into
 * the inner box. While the video plays and its place scrolls out of sight, the picture goes on in a corner and comes
 * back when its place does.
 */
export const PlayerSlot: React.FC<{
  id: string;
  queue?: PlayQueue;
  chapters?: readonly VideoChapterMark[];
  moment?: number;
  className?: string;
  /** Shown in the place while the picture is elsewhere. */
  children?: React.ReactNode;
}> = ({ id, queue, chapters, moment, className, children }) => {
  const root = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const mine = usePlayer((s) => s.slot === id && Boolean(s.video));
  const place = usePlayer((s) => (s.slot === id && s.video ? s.place : 'page'));
  /** It went to the corner by itself, so it comes back by itself. */
  const went = useRef(false);

  useLayoutEffect(() => addSlot(id, host.current!), [id]);

  useEffect(() => {
    const el = root.current;
    if (!mine || !el || id === DOCK_SLOT || typeof IntersectionObserver === 'undefined') return;
    let seen = 1;
    const look = () => {
      const s = getPlayer();
      if (s.slot !== id) return;
      if (s.place === 'page' && s.phase === 'playing' && seen < LEAVES && !document.fullscreenElement) {
        went.current = true;
        movePlayer('mini');
      } else if (s.place === 'mini' && went.current && seen > RETURNS) {
        went.current = false;
        movePlayer('page');
      }
    };
    const watch = new IntersectionObserver((entries) => {
      seen = entries[entries.length - 1].intersectionRatio;
      look();
    }, { threshold: [0, LEAVES, 0.45, RETURNS + 0.02, 1] });
    watch.observe(el);
    const stop = onPlayer(look);
    return () => {
      watch.disconnect();
      stop();
    };
  }, [mine, id]);

  const home = () => {
    went.current = false;
    movePlayer('page');
    root.current?.scrollIntoView?.({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  };
  const bar = mine && place !== 'page' ? getHolder()?.querySelector('.ds-player-bar') : null;
  return (
    <div ref={root} data-player-slot="" className={cn('relative', className)}>
      <div ref={host} className="absolute inset-0" />
      {mine && place !== 'page' ? children : null}
      {bar ? createPortal(place === 'mini' ? <MiniBar queue={queue} onHome={id === DOCK_SLOT ? undefined : home} /> : <WideBar queue={queue} chapters={chapters} moment={moment} />, bar) : null}
    </div>
  );
};

/**
 * The keys of the player, for the part of the page the video and its controls are in. They work only while the focus is
 * in there, so typing in the chat is never taken for a command.
 */
export const playerKeys = (queue?: PlayQueue) => (e: React.KeyboardEvent): void => {
  const target = e.target as HTMLElement;
  if (e.ctrlKey || e.metaKey || e.altKey || target.closest('input, textarea, select, [contenteditable="true"]')) return;
  const { time, speed, speeds, length, place, video } = getPlayer();
  if (!video) return;
  const step = (by: number) => {
    const next = speeds[speeds.indexOf(speed) + by];
    if (next) setSpeed(next);
  };
  const pressable = Boolean(target.closest('button, a, [role="slider"]'));
  const act: Record<string, () => void> = {
    k: () => playPause(),
    j: () => seekTo(time - 10),
    l: () => seekTo(time + 10),
    m: toggleSound,
    f: fillScreen,
    t: () => movePlayer(place === 'wide' ? 'page' : 'wide'),
    i: () => movePlayer(place === 'mini' ? 'page' : 'mini'),
    N: () => queue?.next?.play(),
    P: () => queue?.previous?.play(),
    '<': () => step(-1),
    '>': () => step(1),
    ...(pressable ? {} : { ' ': () => playPause(), ArrowLeft: () => seekTo(time - 5), ArrowRight: () => seekTo(time + 5) })
  };
  if (/^[0-9]$/.test(e.key) && length) act[e.key] = () => seekTo((length * Number(e.key)) / 10);
  const run = act[e.key] ?? (e.shiftKey ? undefined : act[e.key.toLowerCase()]);
  if (!run) return;
  e.preventDefault();
  run();
};
