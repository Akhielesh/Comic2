// A picture on the screen: whole at first, then as close as somebody wants to look. A pinch or a wheel makes it larger
// where the fingers or the pointer are, a drag moves it, a double tap goes in and out. Moves are written straight to the
// element, so a drag costs no drawing of the page.
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cn } from '../../../lib/utils';
import type { ReaderHandle, ReaderViewProps, ReaderZoom } from '../../../services/reader/types';
import { sizeWords } from '../../../shared/library/words';
import { INK, MUTED, WIDGET_LABEL, WRAP_TEXT } from '../../chat/studioDesign';
import { announce } from '../../ds/announce';
import { Button } from '../../ds/Button';
import { IconButton } from '../../ds/IconButton';
import { wheelFactor, type Point, type Size } from '../../ds/panZoom';
import { Popover, PopoverContent, PopoverTrigger } from '../../ds/Popover';
import { storedBoolean, useStoredState } from '../../ds/storage';
import { useReducedMotion } from '../../ds/useReducedMotion';
import { Icon } from '../../icons';
import { FOOT_LINE, useBox } from '../foot';
import type { PictureFile } from './pictureFile';
import { fitAcross, fitWhole, holdIn, isStrip, resize, scaleLimits, turned, type PictureSpot, type Quarter } from './pictureSums';

/** Below this a press is a tap, not a drag. */
const DRAG_FROM = 6;
const DOUBLE_TAP_MS = 320;
const DOUBLE_TAP_PX = 30;
const KEY_PX = 80;
/** From here on each pixel of the picture is a square of its own, which is what somebody this close wants to see. */
const SQUARES = 5;
/** The most a copy of the picture may have, for asking about it. */
const COPY_PIXELS = 4_000_000;

export const PictureView: React.FC<ReaderViewProps<PictureFile>> = (props) => {
  const { doc, file } = props;
  const calls = useRef(props);
  calls.current = props;
  const still = useReducedMotion();
  const stage = useRef<HTMLDivElement>(null);
  const picture = useRef<HTMLDivElement>(null);
  const box = useBox(stage);
  const small = box.width > 0 && box.width < 560;

  const [quarter, setQuarter] = useState<Quarter>(0);
  /** How far it was turned in all: the way back from three quarters is one more, not three. */
  const [turns, setTurns] = useState(0);
  const [behind, setBehind] = useStoredState('ds.reader.behind.v1', false, { parse: storedBoolean });
  const [playing, setPlaying] = useState(!still);
  const [scale, setScale] = useState(1);

  const spot = useRef<PictureSpot>({ scale: 1, x: 0, y: 0 });
  const zoom = useRef<ReaderZoom>(props.zoom);
  const now = useRef({ size: { width: doc.width, height: doc.height } as Size, stage: { width: 0, height: 0 } as Size, inner: { width: 0, height: 0 } as Size, turns });
  now.current.size = turned({ width: doc.width, height: doc.height }, quarter);
  now.current.stage = box;
  // A little air around a whole picture; none on a phone, where the screen is small enough.
  now.current.inner = small ? box : { width: Math.max(1, box.width - 32), height: Math.max(1, box.height - 32) };
  now.current.turns = turns;

  const show = useCallback(
    (next: PictureSpot, glide = false) => {
      spot.current = next;
      const el = picture.current;
      if (el) {
        el.style.transition = glide && !still ? 'transform var(--ds-motion-medium) var(--ds-ease)' : 'none';
        el.style.transform = `translate(${next.x}px, ${next.y}px) rotate(${now.current.turns * 90}deg) scale(${next.scale})`;
        el.style.imageRendering = !doc.drawing && next.scale * (window.devicePixelRatio || 1) >= SQUARES ? 'pixelated' : '';
      }
      stage.current?.parentElement?.setAttribute('data-scale', next.scale.toFixed(4));
      setScale(next.scale);
    },
    [doc, still]
  );
  /** Where a size that says how it fits puts the picture. */
  const spotFor = useCallback(
    (want: ReaderZoom, from: PictureSpot): PictureSpot => {
      const { size, stage: all, inner } = now.current;
      if (want === 'page') return { scale: fitWhole(inner, size, doc.drawing), x: 0, y: 0 };
      if (want === 'width') {
        const k = fitAcross(inner, size, doc.drawing);
        return holdIn({ scale: k, x: 0, y: Math.max(0, (size.height * k - all.height) / 2) }, all, size);
      }
      const [low, high] = scaleLimits(inner, size, doc.drawing);
      return holdIn(resize(from, Math.min(high, Math.max(low, want))), all, size);
    },
    [doc]
  );
  const say = useCallback((next: ReaderZoom) => {
    if (zoom.current === next) return;
    zoom.current = next;
    calls.current.onZoom(next);
  }, []);
  /** Another size at a point, held to the limits of the picture. At its smallest it is the whole picture again. */
  const closer = useCallback(
    (want: number, at: Point, glide = false) => {
      const { size, stage: all, inner } = now.current;
      const [low, high] = scaleLimits(inner, size, doc.drawing);
      const whole = fitWhole(inner, size, doc.drawing);
      const next = Math.min(high, Math.max(low, want));
      if (Math.abs(next - whole) < 0.002) {
        show(spotFor('page', spot.current), glide);
        return say('page');
      }
      show(holdIn(resize(spot.current, next, at), all, size), glide);
      say(Math.round(next * 1000) / 1000);
    },
    [doc, say, show, spotFor]
  );
  const move = useCallback((dx: number, dy: number, glide = false): boolean => {
    const was = spot.current;
    const next = holdIn({ ...was, x: was.x + dx, y: was.y + dy }, now.current.stage, now.current.size);
    if (Math.abs(next.x - was.x) < 0.5 && Math.abs(next.y - was.y) < 0.5) return false;
    show(next, glide);
    return true;
  }, [show]);

  // The first drawing, a turned phone, a dragged edge, a turned picture.
  const placed = useRef(false);
  useLayoutEffect(() => {
    if (!box.width || !box.height) return;
    if (!placed.current) {
      placed.current = true;
      if (zoom.current === 'page' && isStrip(box, now.current.size)) say('width');
      show(spotFor(zoom.current, { scale: fitWhole(now.current.inner, now.current.size, doc.drawing), x: 0, y: 0 }));
      return;
    }
    show(typeof zoom.current === 'number' ? holdIn(spot.current, box, now.current.size) : spotFor(zoom.current, spot.current));
  }, [box, doc, say, show, spotFor]);
  const lastTurns = useRef(0);
  useLayoutEffect(() => {
    if (turns === lastTurns.current) return;
    lastTurns.current = turns;
    say('page');
    show(spotFor('page', spot.current), true);
  }, [turns, say, show, spotFor]);
  const turn = useCallback((by: 1 | -1) => {
    setTurns((t) => t + by);
    setQuarter((q) => ((q + by + 4) % 4) as Quarter);
    announce(by > 0 ? 'Turned right' : 'Turned left');
  }, []);

  // ── Fingers, the mouse and the wheel ───────────────────────────────────────────────────────────────────────────────
  const pointOf = (e: { clientX: number; clientY: number }): Point => {
    const r = stage.current?.getBoundingClientRect();
    return r ? { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 } : { x: 0, y: 0 };
  };
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    // A wheel must be kept from the page, which React's own listener cannot do.
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault();
      const sideways = Math.abs(e.deltaX) > Math.abs(e.deltaY);
      const step = e.deltaMode === 1 ? 16 : 1;
      if (!e.ctrlKey && (sideways || e.shiftKey || zoom.current === 'width')) return void move(-(e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * step, e.shiftKey ? 0 : -e.deltaY * step);
      closer(spot.current.scale * wheelFactor(e), pointOf(e));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [closer, move]);

  const fingers = useRef(new Map<number, Point>());
  const drag = useRef<{ id: number; start: Point; from: PictureSpot; moved: boolean; last: Point; t: number; vx: number; vy: number } | null>(null);
  const pinch = useRef<{ apart: number; middle: Point; from: PictureSpot } | null>(null);
  const tap = useRef<(Point & { t: number }) | null>(null);
  /** A press that moved or enlarged something is not also a tap on the page. */
  const used = useRef(false);
  const slide = useRef(0);
  const stopSlide = (): void => cancelAnimationFrame(slide.current);
  useEffect(() => stopSlide, []);
  const two = (): { apart: number; middle: Point } => {
    const [a, b] = [...fingers.current.values()];
    return { apart: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  };
  const begin = (id: number, at: Point, t: number): void => {
    drag.current = { id, start: at, from: spot.current, moved: false, last: at, t, vx: 0, vy: 0 };
  };
  const onPointerDown = (e: React.PointerEvent): void => {
    if (e.pointerType === 'mouse' && e.button > 0) return;
    stopSlide();
    const at = pointOf(e);
    if (!fingers.current.size) used.current = false;
    fingers.current.set(e.pointerId, at);
    if (fingers.current.size === 2) {
      drag.current = null;
      used.current = true;
      pinch.current = { ...two(), from: spot.current };
    } else if (fingers.current.size === 1) begin(e.pointerId, at, e.timeStamp);
  };
  const onPointerMove = (e: React.PointerEvent): void => {
    if (!fingers.current.has(e.pointerId)) return;
    const at = pointOf(e);
    fingers.current.set(e.pointerId, at);
    if (pinch.current && fingers.current.size === 2) {
      const next = two();
      const { from, apart, middle } = pinch.current;
      const [low, high] = scaleLimits(now.current.inner, now.current.size, doc.drawing);
      // A little give past both ends, so the end is felt.
      return show(resize(from, Math.min(high * 1.15, Math.max(low * 0.8, (from.scale * next.apart) / apart)), middle, next.middle));
    }
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const [dx, dy] = [at.x - d.start.x, at.y - d.start.y];
    if (!d.moved) {
      if (Math.hypot(dx, dy) < DRAG_FROM) return;
      d.moved = true;
      used.current = true;
      try {
        stage.current?.setPointerCapture?.(e.pointerId);
      } catch {
        // The finger is already gone.
      }
      stage.current?.setAttribute('data-held', '');
    }
    const dt = Math.max(1, e.timeStamp - d.t);
    d.vx = 0.7 * ((at.x - d.last.x) / dt) + 0.3 * d.vx;
    d.vy = 0.7 * ((at.y - d.last.y) / dt) + 0.3 * d.vy;
    d.last = at;
    d.t = e.timeStamp;
    show(holdIn({ ...d.from, x: d.from.x + dx, y: d.from.y + dy }, now.current.stage, now.current.size));
  };
  const onPointerUp = (e: React.PointerEvent): void => {
    if (!fingers.current.delete(e.pointerId)) return;
    stage.current?.removeAttribute('data-held');
    if (pinch.current) {
      pinch.current = null;
      closer(spot.current.scale, { x: 0, y: 0 }, true);
      const rest = [...fingers.current.entries()][0];
      if (rest) begin(rest[0], rest[1], e.timeStamp);
      return;
    }
    const d = drag.current;
    drag.current = null;
    if (!d || d.id !== e.pointerId || e.type === 'pointercancel') return;
    if (!d.moved) {
      const at = pointOf(e);
      const before = tap.current;
      tap.current = { ...at, t: e.timeStamp };
      if (before && e.timeStamp - before.t < DOUBLE_TAP_MS && Math.hypot(at.x - before.x, at.y - before.y) < DOUBLE_TAP_PX) {
        tap.current = null;
        used.current = true;
        const whole = fitWhole(now.current.inner, now.current.size, doc.drawing);
        if (spot.current.scale > whole * 1.05) closer(whole, at, true);
        else closer(Math.max(whole * 2, Math.min(1, whole * 4)), at, true);
      }
      return;
    }
    // A flick goes on a little way. A finger that rested first does not.
    if (still || e.timeStamp - d.t > 60 || Math.hypot(d.vx, d.vy) < 0.25) return;
    let { vx, vy } = d;
    let t = performance.now();
    const go = (next: number): void => {
      const dt = Math.min(40, next - t);
      t = next;
      const slower = Math.exp(-dt / 220);
      vx *= slower;
      vy *= slower;
      if (Math.hypot(vx, vy) > 0.02 && move(vx * dt, vy * dt)) slide.current = requestAnimationFrame(go);
    };
    slide.current = requestAnimationFrame(go);
  };

  // ── The reader's hold on it ────────────────────────────────────────────────────────────────────────────────────────
  const act = useRef({ quarter, turn, closer, move, spotFor, show });
  act.current = { quarter, turn, closer, move, spotFor, show };
  const handle = useMemo<ReaderHandle>(() => {
    const across = (): number => now.current.stage.height * 0.9;
    return {
      capabilities: { find: false, outline: false, thumbs: false, zoom: true, type: false, select: false, highlight: false, print: true, night: false, listen: false, turn: true },
      goTo: () => undefined,
      // eslint-disable-next-line require-yield
      find: async function* () {
        return;
      },
      outline: async () => [],
      selection: () => null,
      selectionBox: () => null,
      setMarks: () => undefined,
      wordsAt: async () => '',
      setZoom(want) {
        const a = act.current;
        if (typeof want === 'number') {
          a.closer(want, { x: 0, y: 0 }, true);
          return;
        }
        zoom.current = want;
        a.show(a.spotFor(want, spot.current), true);
      },
      turn: (by) => act.current.turn(by),
      key(key, shift) {
        const a = act.current;
        switch (key) {
          case 'ArrowLeft':
            return a.move(KEY_PX, 0, true);
          case 'ArrowRight':
            return a.move(-KEY_PX, 0, true);
          case 'ArrowUp':
            return a.move(0, KEY_PX, true);
          case 'ArrowDown':
            return a.move(0, -KEY_PX, true);
          case 'PageUp':
            return a.move(0, across(), true);
          case 'PageDown':
            return a.move(0, -across(), true);
          case ' ':
            return a.move(0, shift ? across() : -across(), true);
          case 'Home':
            return a.move(0, 1e6, true) || true;
          case 'End':
            return a.move(0, -1e6, true) || true;
          case 'r':
          case 'R':
            a.turn(shift ? -1 : 1);
            return true;
          case '1':
            a.closer(1, { x: 0, y: 0 }, true);
            return true;
          default:
            return false;
        }
      },
      async thumb(_index, into, signal) {
        signal.throwIfAborted();
        const size = turned({ width: doc.width, height: doc.height }, act.current.quarter);
        let width = doc.drawing ? into.width : Math.min(into.width, size.width);
        const height = (width * size.height) / size.width;
        if (width * height > COPY_PIXELS) width *= Math.sqrt(COPY_PIXELS / (width * height));
        into.width = Math.max(1, Math.round(width));
        into.height = Math.max(1, Math.round((width * size.height) / size.width));
        const pen = into.getContext('2d');
        if (!pen) return;
        // What shows through is white in a copy: a picture without a ground is made for paper.
        pen.fillStyle = 'white';
        pen.fillRect(0, 0, into.width, into.height);
        pen.translate(into.width / 2, into.height / 2);
        pen.rotate((act.current.quarter * Math.PI) / 2);
        const k = into.width / size.width;
        pen.drawImage(doc.image, (-doc.width * k) / 2, (-doc.height * k) / 2, doc.width * k, doc.height * k);
      },
      async print() {
        const { printPicture } = await import('./printPicture');
        await printPicture(doc.url, calls.current.file.name);
      }
    };
  }, [doc]);
  useEffect(() => {
    calls.current.onReady(handle);
    calls.current.onMove({ place: { in: 'page', page: 1 }, percent: 100, label: '' });
  }, [handle]);

  const firstFrame = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = firstFrame.current;
    if (!canvas || playing) return;
    canvas.width = doc.width;
    canvas.height = doc.height;
    canvas.getContext('2d')?.drawImage(doc.image, 0, 0);
  }, [playing, doc]);

  const { facts } = doc;
  const rows: [string, string][] = [
    ['Kind', file.label ?? 'Picture'],
    ['Pixels', doc.drawing ? 'Made of shapes, sharp at any size' : `${doc.width.toLocaleString()} × ${doc.height.toLocaleString()}`],
    ['Size', sizeWords(file.size)],
    ...(facts.taken ? [['Taken', facts.taken] as [string, string]] : []),
    ...(facts.camera ? [['Camera', facts.camera] as [string, string]] : []),
    ...(facts.lens ? [['Lens', facts.lens] as [string, string]] : []),
    ...(facts.how ? [['Settings', facts.how] as [string, string]] : [])
  ];
  const large = box.width > 0 && (now.current.size.width * scale > box.width + 1 || now.current.size.height * scale > box.height + 1);

  return (
    <div className="absolute inset-0 flex flex-col bg-[var(--ds-canvas)] text-[var(--ds-ink)]">
      <div
        data-reader-scroll=""
        tabIndex={0}
        role="group"
        aria-label={large ? `${file.name}. Move it with the arrow keys.` : file.name}
        className="group/picture relative min-h-0 flex-1 overflow-hidden bg-[var(--ds-well)] outline-none"
      >
        <div
          ref={stage}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onClickCapture={(e) => {
            if (used.current) e.preventDefault();
          }}
          className={cn('relative h-full w-full touch-none select-none overflow-hidden', large && 'cursor-grab data-[held]:cursor-grabbing')}
        >
          <div
            ref={picture}
            className={cn('absolute left-1/2 top-1/2 origin-center', doc.clear && (behind ? 'bg-black' : 'bg-white'))}
            style={{ width: doc.width, height: doc.height, marginLeft: -doc.width / 2, marginTop: -doc.height / 2 }}
          >
            {doc.moves && !playing ? (
              <canvas ref={firstFrame} role="img" aria-label={file.name} className="block h-full w-full" />
            ) : (
              <img src={doc.url} alt={file.name} draggable={false} className="block h-full w-full max-w-none" />
            )}
          </div>
        </div>
        {/* Over the picture, which would cover a ring drawn by the box itself. */}
        <span aria-hidden="true" className="pointer-events-none absolute inset-0 hidden border-2 border-[var(--ds-focus)] group-focus-visible/picture:block" />
      </div>
      <div data-reader-foot="" className={FOOT_LINE}>
        <span className="min-w-0 truncate py-1.5">
          {doc.drawing ? 'Drawing' : `${doc.width.toLocaleString()} × ${doc.height.toLocaleString()}`}
          {small ? '' : ` · ${sizeWords(file.size)}`}
          {` · ${Math.round(scale * 100)}%`}
          {doc.cut ? ' · Part of it is missing' : ''}
        </span>
        <span className="flex-1" />
        {doc.moves ? (
          <Button variant="ghost" size="sm" onClick={() => setPlaying((p) => !p)}>
            <Icon name={playing ? 'pause' : 'play'} className="size-4" />
            {playing ? 'Pause' : 'Play'}
          </Button>
        ) : null}
        {doc.clear ? (
          <Button variant="ghost" size="sm" title="Parts of this picture are see-through" onClick={() => setBehind(!behind)}>{behind ? 'White behind it' : 'Black behind it'}</Button>
        ) : null}
        <IconButton label="Turn right (R)" size="sm" onClick={() => turn(1)}><Icon name="redo" className="size-4" /></IconButton>
        <Popover>
          <PopoverTrigger asChild>
            <IconButton label="About this picture" size="sm"><Icon name="info" className="size-4" /></IconButton>
          </PopoverTrigger>
          <PopoverContent align="end" aria-label="About this picture" className="w-72 p-4">
            <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-2">
              {rows.map(([name, value]) => (
                <React.Fragment key={name}>
                  <dt className={cn(WIDGET_LABEL, MUTED)}>{name}</dt>
                  <dd className={cn('m-0 text-[length:var(--ds-text-sm)] leading-[1.125rem] tabular-nums', INK, WRAP_TEXT)}>{value}</dd>
                </React.Fragment>
              ))}
            </dl>
          </PopoverContent>
        </Popover>
      </div>
    </div>
  );
};
