/**
 * Lightbox — one picture at a time, big, with its neighbours a key or a swipe away (redesign plan §4; styles.md
 * §7.3 M8). `Lightbox` is the CONTENT of a viewer: a screen puts it in its own dialog, sheet or panel and keeps its
 * actions beside it. `LightboxDialog` is that content in a full-window ds Dialog, for a screen that has none.
 *
 * Moving between pictures
 *   - ← / → (and Home / End) while the picture fits; Left and Right follow the reading direction;
 *   - on touch the picture follows the finger and the next one comes in beside it; 48 px, or a flick, is a turn;
 *   - the counter ("3 of 12") is a polite live region; the buttons say where they go and stop at the ends;
 *   - the pictures on either side load once this one has arrived, so the next turn shows a picture, not a wait.
 *
 * Looking closer (components/ds/panZoom.ts holds the maths)
 *   - pinch, a wheel at the cursor, a double tap (1x and 2x), + / − / 0, or the buttons of the `immersive` bar;
 *   - zoomed in, a drag or the arrow keys move the picture, never past its own edge. A new picture starts at 1x.
 *   - Outside `immersive` a plain wheel still scrolls the page: only a wheel with ctrl held (a trackpad pinch) zooms.
 *
 * Loading: `thumb` (a small copy the page already has) shows at once and the full picture is revealed over it on
 * decode. A full picture that will not load leaves the small one up and says so; with neither, the stage says so.
 *
 * Moves are written straight to the element (transform only), so a drag costs no React render. Under reduced motion
 * nothing glides: pictures swap, and a zoom lands at once.
 */
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ImageOff, X, ZoomIn, ZoomOut } from 'lucide-react';
import { cn } from '../../lib/utils';
import { RevealImage } from './CoverImage';
import { Dialog, DialogContent, DialogTitle } from './Dialog';
import { IconButton } from './IconButton';
import { clampView, DOUBLE_TAP_SCALE, FIT_VIEW, MAX_UPSCALE, maxScaleFor, wheelFactor, ZOOM_STEP, zoomAbout, zoomAt, type Point, type Size, type ZoomView } from './panZoom';
import { CHIP, CHIP_VARIANT, FOCUS_RING, RADIUS_CONTROL, RADIUS_PANEL, SHADOW_SOFT } from './recipes';
import { isRtl } from './roving';
import { motionEase, motionMs, playEntrance, revealTokenFallbacks } from './useImageReveal';
import { useReducedMotion } from './useReducedMotion';

export interface LightboxItem {
  /** Stable identity (the stored path). */
  key: string;
  src?: string | null;
  /** A small copy already on the page: shown at once while `src` arrives, and kept if `src` never does. */
  thumb?: string | null;
  alt: string;
  /** The picture's own size in px, when known: a small picture is not blown up while it loads. */
  width?: number;
  height?: number;
  /** Under the picture ("Page 3 · Version 2"). */
  caption?: React.ReactNode;
  /** Replaces the default picture (a procedural tile, the blocked tile). It does not zoom. */
  content?: React.ReactNode;
}

export interface LightboxProps {
  items: readonly LightboxItem[];
  index: number;
  onIndexChange: (index: number) => void;
  /** The viewer's accessible name ("Assets viewer"). */
  label: string;
  /** A second view beside the picture (compare with an earlier version). */
  compare?: React.ReactNode;
  /** The viewer fills its dialog or panel: a bar with zoom, a wheel that zooms, a strip of the other pictures. */
  immersive?: boolean;
  /** Controls for the picture on show, in the bar after the zoom buttons. */
  actions?: (item: LightboxItem, index: number) => React.ReactNode;
  /** Adds Close to the bar; dragging the picture down on touch asks for the same. */
  onClose?: () => void;
  /** `no-referrer` for pictures on other people's sites. */
  referrerPolicy?: React.HTMLAttributeReferrerPolicy;
  className?: string;
}

/** A swipe moves when it travels this far sideways (and more sideways than up or down). */
export const SWIPE_MIN_PX = 48;
/** The gap between two pictures while one follows the other. */
const SLIDE_GAP_PX = 24;
/** Colour and opacity settle at the chrome's own pace. */
const SETTLE = 'transition-[color,background-color,opacity] duration-[var(--ds-motion-medium)] ease-[var(--ds-ease)]';
/** Below this a press is a tap, not a drag. */
const DRAG_START_PX = 8;
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_PX = 30;
/** Dragging down this far on touch closes a viewer that has `onClose`. */
const DISMISS_PX = 110;
/** A flick: this fast (px per ms) turns the page before 48 px. */
const FLICK = 0.5;
const PAN_KEY_PX = 80;

const naturalOf = (item: LightboxItem): Size | null =>
  item.width && item.height && item.width > 0 && item.height > 0 ? { width: item.width, height: item.height } : null;

const saveData = (): boolean =>
  typeof navigator !== 'undefined' && !!(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;

type Settled = 'ready' | 'failed';

/** One picture on its slide: the small copy first, the full one revealed over it. */
function Picture({
  item,
  loadFull,
  onSize,
  onSettled,
  referrerPolicy
}: {
  item: LightboxItem;
  loadFull: boolean;
  onSize: (key: string, size: Size) => void;
  onSettled: (key: string, state: Settled) => void;
  referrerPolicy?: React.HTMLAttributeReferrerPolicy;
}) {
  const [size, setSize] = useState<Size | null>(() => naturalOf(item));
  const [thumbFailed, setThumbFailed] = useState(false);
  const thumb = item.thumb && item.thumb !== item.src && !thumbFailed ? item.thumb : null;
  const isFull = (img: EventTarget) => (img as HTMLElement).dataset.lightboxThumb === undefined;
  return (
    <div
      className="absolute inset-0 m-auto h-full w-full"
      style={size ? { maxWidth: size.width * MAX_UPSCALE, maxHeight: size.height * MAX_UPSCALE } : undefined}
      onLoadCapture={(e) => {
        if (!isFull(e.target)) return;
        const img = e.target as HTMLImageElement;
        if (img.naturalWidth && img.naturalHeight) {
          const own = { width: img.naturalWidth, height: img.naturalHeight };
          setSize(own);
          onSize(item.key, own);
        }
        onSettled(item.key, 'ready');
      }}
      onErrorCapture={(e) => (isFull(e.target) ? onSettled(item.key, 'failed') : setThumbFailed(true))}
    >
      {thumb ? <img src={thumb} alt="" aria-hidden="true" data-lightbox-thumb="" referrerPolicy={referrerPolicy} draggable={false} className="absolute inset-0 h-full w-full object-contain" /> : null}
      {loadFull && item.src ? (
        <RevealImage
          src={item.src}
          alt={item.alt}
          revealKey={item.key}
          priority
          fit="contain"
          referrerPolicy={referrerPolicy}
          fallback={
            thumb ? null : (
              <span className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center text-[13px] text-[var(--ds-muted)]">
                <ImageOff aria-hidden="true" className="size-5" />
                This picture did not load
              </span>
            )
          }
        />
      ) : null}
    </div>
  );
}

/** One picture of the strip; an icon stands in when neither copy loads. */
function StripPicture({ item, referrerPolicy }: { item: LightboxItem; referrerPolicy?: React.HTMLAttributeReferrerPolicy }) {
  const tries = [item.thumb, item.src].filter((s): s is string => !!s);
  const [attempt, setAttempt] = useState(0);
  const src = tries[attempt];
  if (!src) return <ImageOff aria-hidden="true" className="absolute inset-0 m-auto size-4 text-[var(--ds-muted)]" />;
  return <img key={src} src={src} alt="" loading="lazy" decoding="async" draggable={false} referrerPolicy={referrerPolicy} onError={() => setAttempt((n) => n + 1)} className="h-full w-full object-cover" />;
}

export const Lightbox = /* @__PURE__ */ React.forwardRef<HTMLDivElement, LightboxProps>(function Lightbox(
  { items, index, onIndexChange, label, compare, immersive = false, actions, onClose, referrerPolicy, className },
  forwarded
) {
  const root = useRef<HTMLDivElement | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  /** The element of the picture on show: the one a zoom moves. */
  const picture = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const count = items.length;
  const at = count ? Math.min(Math.max(0, index), count - 1) : 0;
  const item = count ? items[at] : null;

  // ── What has arrived ─────────────────────────────────────────────────────────────────────────────
  const sizes = useRef(new Map<string, Size>());
  const [settled, setSettled] = useState<Record<string, Settled>>({});
  const here = item ? settled[item.key] : undefined;
  /** There is a picture to look closer at (not a tile of someone's own, nor one that never came). */
  const canZoom = !!item?.src && !item.content && (here !== 'failed' || !!item.thumb);
  const onSettled = useCallback((key: string, state: Settled) => setSettled((s) => (s[key] === state ? s : { ...s, [key]: state })), []);
  const onSize = useCallback((key: string, size: Size) => void sizes.current.set(key, size), []);

  // ── The zoom ─────────────────────────────────────────────────────────────────────────────────────
  const view = useRef<ZoomView>({ ...FIT_VIEW });
  const gliding = useRef(false);
  const [scale, setScale] = useState(1);
  const zoomed = scale > 1.001;

  const stageSize = (): Size => ({ width: stage.current?.clientWidth ?? 0, height: stage.current?.clientHeight ?? 0 });
  const pictureSize = (): Size | null => (item ? sizes.current.get(item.key) ?? naturalOf(item) : null);
  const pointOf = (e: { clientX: number; clientY: number }): Point => {
    const r = stage.current?.getBoundingClientRect();
    return r ? { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 } : { x: 0, y: 0 };
  };

  const show = (next: ZoomView, glide = false) => {
    view.current = next;
    const el = picture.current;
    if (el) {
      gliding.current = glide && !reduced;
      el.style.transition = gliding.current ? 'transform var(--ds-motion-slow) var(--ds-ease-enter)' : 'none';
      el.style.transform = next.scale === 1 && !next.x && !next.y ? '' : `translate(${next.x}px, ${next.y}px) scale(${next.scale})`;
    }
    setScale(next.scale);
  };
  /** A finger that lands while the picture is still gliding catches it where it is. */
  const catchGlide = () => {
    const el = picture.current;
    if (!gliding.current || !el || typeof DOMMatrixReadOnly === 'undefined') return;
    const m = new DOMMatrixReadOnly(window.getComputedStyle(el).transform);
    if (m.a > 0) show({ scale: m.a, x: m.e, y: m.f });
  };
  const zoomTo = (next: number, point: Point = { x: 0, y: 0 }, glide = true) => {
    if (canZoom) show(zoomAt(view.current, next, point, stageSize(), pictureSize()), glide);
  };
  const latest = useRef({ zoomTo, show, stageSize, pictureSize, pointOf });
  latest.current = { zoomTo, show, stageSize, pictureSize, pointOf };

  // A wheel must be stopped from scrolling the page, which React's passive listener cannot do.
  useEffect(() => {
    const el = stage.current;
    if (!el || !canZoom) return;
    const onWheel = (e: WheelEvent) => {
      if (!immersive && !e.ctrlKey && view.current.scale === 1) return;
      e.preventDefault();
      const l = latest.current;
      const v = view.current;
      // A sideways trackpad swipe on a zoomed picture moves it; anything else zooms at the cursor.
      if (!e.ctrlKey && v.scale > 1 && Math.abs(e.deltaX) > Math.abs(e.deltaY)) l.show(clampView({ ...v, x: v.x - e.deltaX }, l.stageSize(), l.pictureSize()));
      else l.zoomTo(v.scale * wheelFactor(e), l.pointOf(e), false);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [canZoom, immersive]);

  // The stage changed size (a turned phone, a dragged panel): hold the picture to its new edges.
  useEffect(() => {
    const el = stage.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(() => {
      if (view.current.scale !== 1) latest.current.show(clampView(view.current, latest.current.stageSize(), latest.current.pictureSize()));
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, [!item]);

  // ── From one picture to the next ─────────────────────────────────────────────────────────────────
  /** Where the new picture starts from after a swipe (px, on screen); null: it fades in. */
  const slideFrom = useRef<number | null>(null);
  const first = useRef(true);

  const go = (to: number): boolean => {
    if (!count) return false;
    const next = Math.min(Math.max(0, to), count - 1);
    if (next === at) return false;
    onIndexChange(next);
    return true;
  };

  useLayoutEffect(() => {
    const el = picture.current;
    view.current = { ...FIT_VIEW };
    setScale(1);
    // The element outlives its turn as a neighbour: it goes back to fitting when another picture takes the stage.
    return () => {
      if (!el) return;
      el.style.transition = '';
      el.style.transform = '';
    };
  }, [item?.key]);

  useLayoutEffect(() => {
    const from = slideFrom.current;
    slideFrom.current = null;
    if (first.current) {
      first.current = false;
      return;
    }
    if (reduced) return;
    const el = from === null ? stage.current : track.current;
    const animation =
      from === null
        ? playEntrance(el, [{ opacity: 0 }, { opacity: 1 }], { duration: motionMs(el, '--ds-motion-exit', 160), easing: 'ease-out' })
        : playEntrance(el, [{ transform: `translateX(${from}px)` }, { transform: 'none' }], {
            duration: motionMs(el, '--ds-motion-slow', revealTokenFallbacks['--ds-motion-slow']),
            easing: motionEase(el, '--ds-ease-enter', revealTokenFallbacks['--ds-ease-enter'])
          });
    return () => animation?.cancel();
  }, [item?.key]);

  // The strip keeps the picture on show in its middle, and keyboard focus with it.
  useEffect(() => {
    const row = strip.current;
    const cell = row?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!row || !cell) return;
    row.scrollTo?.({ left: cell.offsetLeft - (row.clientWidth - cell.offsetWidth) / 2, behavior: reduced ? 'auto' : 'smooth' });
    if (row.contains(document.activeElement)) cell.focus({ preventScroll: true });
  }, [at, count]);

  // ── Fingers and the mouse ────────────────────────────────────────────────────────────────────────
  const pointers = useRef(new Map<number, Point>());
  const drag = useRef<{ id: number; start: Point; from: ZoomView; moved: boolean; axis: 'x' | 'y' | null; last: Point & { t: number }; vx: number; vy: number } | null>(null);
  const pinch = useRef<{ distance: number; middle: Point; from: ZoomView } | null>(null);
  const lastTap = useRef<(Point & { t: number }) | null>(null);

  const moveTrack = (transform: string, opacity = 1, glide = false) => {
    const el = track.current;
    if (!el) return;
    el.style.transition = glide && !reduced ? 'transform var(--ds-motion-medium) var(--ds-ease), opacity var(--ds-motion-medium) var(--ds-ease)' : 'none';
    el.style.transform = transform;
    el.style.opacity = opacity === 1 ? '' : String(opacity);
  };
  const startDrag = (id: number, start: Point, t: number) => {
    drag.current = { id, start, from: view.current, moved: false, axis: null, last: { ...start, t }, vx: 0, vy: 0 };
  };
  const letGo = () => {
    pointers.current.clear();
    if (drag.current?.moved && !zoomed) moveTrack('', 1, true);
    drag.current = null;
    pinch.current = null;
  };
  const letGoRef = useRef(letGo);
  letGoRef.current = letGo;
  useEffect(() => {
    // The browser took the gesture over (a scroll), or it ended outside the viewer: nothing of it carries on.
    const reset = () => letGoRef.current();
    window.addEventListener('pointercancel', reset);
    return () => window.removeEventListener('pointercancel', reset);
  }, []);

  const twoFingers = (): { distance: number; middle: Point } => {
    const [a, b] = [...pointers.current.values()];
    return { distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.pointerType === 'mouse' && e.button > 0) || (e.target as Element).closest?.('button, a, input, select')) return;
    const point = pointOf(e);
    pointers.current.set(e.pointerId, point);
    catchGlide();
    if (pointers.current.size === 2 && canZoom) {
      if (drag.current?.moved && !zoomed) moveTrack('');
      drag.current = null;
      pinch.current = { ...twoFingers(), from: view.current };
    } else if (pointers.current.size === 1) startDrag(e.pointerId, point, e.timeStamp);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    const point = pointOf(e);
    pointers.current.set(e.pointerId, point);
    if (pinch.current && pointers.current.size === 2) {
      const now = twoFingers();
      const { from, distance, middle } = pinch.current;
      // A little give past both ends, so the limit is felt; it settles when the fingers lift.
      const wanted = Math.min(maxScaleFor(stageSize(), pictureSize()) * 1.15, Math.max(0.75, (from.scale * now.distance) / distance));
      show(zoomAbout(from, wanted, middle, now.middle));
      return;
    }
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = point.x - d.start.x;
    const dy = point.y - d.start.y;
    if (!d.moved) {
      if (Math.hypot(dx, dy) < DRAG_START_PX) return;
      d.moved = true;
      d.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      try {
        stage.current?.setPointerCapture?.(e.pointerId);
      } catch {
        // The pointer is already gone; the drag simply ends where it is.
      }
    }
    const dt = Math.max(1, e.timeStamp - d.last.t);
    d.vx = 0.7 * ((point.x - d.last.x) / dt) + 0.3 * d.vx;
    d.vy = 0.7 * ((point.y - d.last.y) / dt) + 0.3 * d.vy;
    d.last = { ...point, t: e.timeStamp };
    if (view.current.scale > 1) {
      show(clampView({ ...d.from, x: d.from.x + dx, y: d.from.y + dy }, stageSize(), pictureSize()));
      return;
    }
    if (e.pointerType === 'mouse' || reduced) return;
    if (d.axis === 'x') {
      const step = (dx < 0) !== isRtl(root.current) ? 1 : -1;
      const more = step > 0 ? at < count - 1 : at > 0;
      moveTrack(`translateX(${more ? dx : dx / 4}px)`);
    } else if (onClose && dy > 0) moveTrack(`translateY(${dy}px)`, Math.max(0.3, 1 - dy / 500));
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const point = pointOf(e);
    pointers.current.delete(e.pointerId);
    if (pinch.current) {
      pinch.current = null;
      const v = view.current;
      const stageNow = stageSize();
      show(v.scale < 1.05 ? { ...FIT_VIEW } : clampView(zoomAbout(v, Math.min(v.scale, maxScaleFor(stageNow, pictureSize())), { x: 0, y: 0 }), stageNow, pictureSize()), true);
      // The finger that stays down goes on moving the picture.
      const rest = [...pointers.current.entries()][0];
      if (rest) startDrag(rest[0], rest[1], e.timeStamp);
      if (drag.current) (drag.current as { moved: boolean }).moved = true;
      return;
    }
    const d = drag.current;
    drag.current = null;
    if (!d || d.id !== e.pointerId) return;
    const dx = point.x - d.start.x;
    const dy = point.y - d.start.y;
    if (Math.hypot(dx, dy) < DRAG_START_PX && !d.moved) {
      const tap = lastTap.current;
      lastTap.current = { ...point, t: e.timeStamp };
      if (tap && e.timeStamp - tap.t < DOUBLE_TAP_MS && Math.hypot(point.x - tap.x, point.y - tap.y) < DOUBLE_TAP_PX) {
        lastTap.current = null;
        zoomTo(view.current.scale > 1.05 ? 1 : DOUBLE_TAP_SCALE, point);
      }
      return;
    }
    if (view.current.scale > 1) {
      // A fling keeps going a little way, and stops at the picture's edge. A finger that rested first does not.
      if (e.timeStamp - d.last.t < 60 && Math.hypot(d.vx, d.vy) > 0.2) show(clampView({ ...view.current, x: view.current.x + d.vx * 160, y: view.current.y + d.vy * 160 }, stageSize(), pictureSize()), true);
      return;
    }
    if (e.pointerType === 'mouse') return;
    const sideways = Math.abs(dx) > Math.abs(dy) && d.axis !== 'y';
    const flick = Math.abs(d.vx) > FLICK && Math.abs(dx) > SWIPE_MIN_PX / 2 && Math.sign(d.vx) === Math.sign(dx);
    if (sideways && (Math.abs(dx) >= SWIPE_MIN_PX || flick)) {
      // Swiping left brings the picture on the right (the content follows the finger).
      const from = dx + (dx < 0 ? 1 : -1) * ((stage.current?.clientWidth ?? 0) + SLIDE_GAP_PX);
      slideFrom.current = from;
      if (go(at + ((dx < 0) !== isRtl(root.current) ? 1 : -1))) return moveTrack('');
      slideFrom.current = null;
    } else if (onClose && d.axis === 'y' && dy > DISMISS_PX) return onClose();
    moveTrack('', 1, true);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const rtl = isRtl(root.current);
    const pan = (x: number, y: number) => show(clampView({ ...view.current, x: view.current.x + x, y: view.current.y + y }, stageSize(), pictureSize()), true);
    if (canZoom && (e.key === '+' || e.key === '=')) zoomTo(view.current.scale * ZOOM_STEP);
    else if (canZoom && (e.key === '-' || e.key === '_')) zoomTo(view.current.scale / ZOOM_STEP);
    else if (canZoom && e.key === '0') zoomTo(1);
    else if (view.current.scale > 1 && e.key.startsWith('Arrow')) {
      if (e.key === 'ArrowRight') pan(-PAN_KEY_PX, 0);
      else if (e.key === 'ArrowLeft') pan(PAN_KEY_PX, 0);
      else if (e.key === 'ArrowDown') pan(0, -PAN_KEY_PX);
      else pan(0, PAN_KEY_PX);
    } else if (e.key === 'ArrowRight') go(at + (rtl ? -1 : 1));
    else if (e.key === 'ArrowLeft') go(at + (rtl ? 1 : -1));
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(count - 1);
    else return;
    e.preventDefault();
  };

  const setRoot = (el: HTMLDivElement | null) => {
    root.current = el;
    if (typeof forwarded === 'function') forwarded(el);
    else if (forwarded) forwarded.current = el;
  };

  if (!item) {
    return (
      <div ref={setRoot} role="group" aria-roledescription="viewer" aria-label={label} className={cn('flex min-h-40 items-center justify-center p-6 text-[var(--ds-muted)]', className)}>
        Nothing to show yet
      </div>
    );
  }

  // The neighbours are on their slides from the start; their full pictures wait until this one has arrived.
  const slides = [at - 1, at, at + 1].filter((i) => i >= 0 && i < count);
  const slideAt = (i: number) => {
    const side = (i - at) * (isRtl(root.current) ? -1 : 1);
    return side ? { transform: `translateX(calc(${side * 100}% + ${side * SLIDE_GAP_PX}px))` } : undefined;
  };
  const zoomText = `${Math.round(scale * 10) / 10}x`;
  const counter = (
    <span role="status" aria-live="polite" aria-atomic="true" data-slot="lightbox-counter" className="whitespace-nowrap text-[13px] tabular-nums text-[var(--ds-muted)]">
      {`${at + 1} of ${count}`}
    </span>
  );
  const sideButton = immersive ? `medium:absolute medium:top-1/2 medium:-translate-y-1/2 ${SHADOW_SOFT}` : '';

  return (
    <div
      ref={setRoot}
      role="group"
      aria-roledescription="viewer"
      aria-label={label}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      data-slot="lightbox"
      data-zoomed={zoomed || undefined}
      className={`${cn('group/lightbox relative flex min-h-0 min-w-0 flex-col', immersive ? 'h-full gap-0' : 'ds-scale-in gap-3', className)} ${immersive ? 'outline-none' : FOCUS_RING}`}
    >
      {immersive ? (
        <div data-slot="lightbox-bar" className="flex min-w-0 shrink-0 items-center gap-0.5 px-2 py-1.5">
          <div className="min-w-0 flex-1 truncate pl-1.5">{count > 1 ? counter : null}</div>
          {canZoom ? (
            <>
              <IconButton label="Zoom out" disabled={!zoomed} onClick={() => zoomTo(view.current.scale / ZOOM_STEP)}>
                <ZoomOut />
              </IconButton>
              <button
                type="button"
                aria-label={`Back to full view, now ${zoomText}`}
                title="Back to full view"
                disabled={!zoomed}
                onClick={() => zoomTo(1)}
                className={`${cn('hidden h-8 w-10 items-center justify-center text-[12px] tabular-nums text-[var(--ds-muted)] enabled:hover:bg-[var(--ds-hover)] enabled:hover:text-[var(--ds-ink)] coarse:min-h-11 medium:inline-flex', RADIUS_CONTROL, SETTLE)} ${FOCUS_RING}`}
              >
                {zoomText}
              </button>
              <IconButton label="Zoom in" onClick={() => zoomTo(view.current.scale * ZOOM_STEP)}>
                <ZoomIn />
              </IconButton>
            </>
          ) : null}
          {actions?.(item, at)}
          {onClose ? (
            <IconButton label="Close" onClick={onClose} data-lightbox="close">
              <X />
            </IconButton>
          ) : null}
        </div>
      ) : null}
      <div className={cn('grid min-h-0 min-w-0 flex-1 gap-3', compare ? 'grid-rows-2 sm:grid-cols-2 sm:grid-rows-1' : 'grid-cols-1')}>
        <figure className={cn('relative m-0 flex min-h-0 min-w-0 flex-col', immersive ? 'gap-0' : 'gap-2')}>
          <div
            ref={stage}
            data-slot="lightbox-stage"
            className={cn(
              'relative min-h-48 w-full flex-1 select-none overflow-hidden bg-[var(--ds-well)]',
              // The viewer fills its window there, so an outline around it would be cut off: the stage shows the focus.
              immersive ? "after:pointer-events-none after:absolute after:inset-0 after:ring-inset after:ring-[color:var(--ds-focus)] after:content-[''] group-focus-visible/lightbox:after:ring-2" : RADIUS_PANEL,
              // A page that scrolls keeps its up-and-down swipe; a viewer that owns its space takes every gesture.
              immersive || zoomed ? 'touch-none' : 'touch-pan-y',
              zoomed ? 'cursor-grab active:cursor-grabbing' : ''
            )}
          >
            <div ref={track} className="absolute inset-0">
              {slides.map((i) => {
                const it = items[i];
                const current = i === at;
                return (
                  <div key={it.key} aria-hidden={current ? undefined : true} data-lightbox-slide={current ? 'current' : 'next'} className="absolute inset-0" style={slideAt(i)}>
                    <div ref={current ? picture : undefined} className="absolute inset-0">
                      {it.content ??
                        (it.src || it.thumb ? (
                          <Picture item={it} loadFull={current || (!!here && !saveData()) || !!settled[it.key]} onSize={onSize} onSettled={onSettled} referrerPolicy={referrerPolicy} />
                        ) : current ? (
                          <span className="absolute inset-0 flex items-center justify-center p-6 text-center text-[13px] text-[var(--ds-muted)]">{it.alt}</span>
                        ) : null)}
                    </div>
                  </div>
                );
              })}
            </div>
            {here === 'failed' && item.thumb ? (
              <span className={cn(CHIP, CHIP_VARIANT.outline, 'absolute bottom-3 left-1/2 -translate-x-1/2 whitespace-normal bg-[var(--ds-raised)] text-center text-[var(--ds-ink)]')}>Small preview only. The full picture did not load.</span>
            ) : null}
          </div>
          {item.caption ? <figcaption className={cn('min-w-0 text-[13px] leading-5 text-[var(--ds-muted)]', immersive ? 'px-4 pb-1 pt-2.5 medium:text-center' : 'truncate')}>{item.caption}</figcaption> : null}
        </figure>
        {compare ? <div className="relative min-h-0 min-w-0">{compare}</div> : null}
      </div>
      {immersive && count < 2 ? null : (
        <div className={cn('flex min-w-0 shrink-0 items-center justify-between gap-2', immersive ? 'px-3 pb-3 pt-1.5 medium:justify-center' : '')}>
          <IconButton label="Previous picture" variant="outline" disabled={at <= 0} onClick={() => go(at - 1)} data-lightbox="prev" className={cn(sideButton, immersive && 'medium:start-3')}>
            <ChevronLeft className="rtl:rotate-180" />
          </IconButton>
          {immersive ? (
            <div ref={strip} role="group" aria-label="All pictures" className="hidden min-w-0 gap-1.5 overflow-x-auto p-1 [scrollbar-width:none] medium:flex">
              {items.map((it, i) => (
                <button
                  key={it.key}
                  type="button"
                  aria-label={`Picture ${i + 1}: ${it.alt}`}
                  aria-current={i === at ? 'true' : undefined}
                  tabIndex={i === at ? 0 : -1}
                  onClick={() => go(i)}
                  className={`${cn('relative size-12 shrink-0 overflow-hidden bg-[var(--ds-well)]', RADIUS_CONTROL, SETTLE, i === at ? 'ring-2 ring-[var(--ds-ink)]' : 'opacity-60 hover:opacity-100')} ${FOCUS_RING}`}
                >
                  <StripPicture item={it} referrerPolicy={referrerPolicy} />
                </button>
              ))}
            </div>
          ) : (
            counter
          )}
          <IconButton label="Next picture" variant="outline" disabled={at >= count - 1} onClick={() => go(at + 1)} data-lightbox="next" className={cn(sideButton, immersive && 'medium:end-3')}>
            <ChevronRight className="rtl:rotate-180" />
          </IconButton>
        </div>
      )}
    </div>
  );
});

export interface LightboxDialogProps extends Omit<LightboxProps, 'immersive' | 'onClose' | 'compare'> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Where focus goes on close (the tile of the picture last looked at). By default, back to what opened it. */
  returnFocus?: () => HTMLElement | null | undefined;
}

/** The Lightbox in its own window: edge to edge on a phone, inset over the dimmed page above. */
export function LightboxDialog({ open, onOpenChange, returnFocus, className, ...viewer }: LightboxDialogProps) {
  const root = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        hideClose
        aria-describedby={undefined}
        scrimClassName="p-0 medium:p-6"
        className={cn(
          'flex h-[var(--app-h,100dvh)] max-h-none max-w-none flex-col gap-0 overflow-hidden rounded-none border-0 p-0 pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]',
          'medium:h-[calc(var(--app-h,100dvh)-3rem)] medium:rounded-[var(--ds-radius-panel)] medium:border medium:p-0',
          className
        )}
        onKeyDown={(e) => {
          // Escape closes the viewer only, not also the expanded card or panel it was opened from.
          if (e.key === 'Escape') e.nativeEvent.stopPropagation();
        }}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          opener.current = document.activeElement as HTMLElement | null;
          root.current?.focus({ preventScroll: true });
        }}
        onCloseAutoFocus={(e) => {
          // Without a trigger Radix would drop focus on the page body.
          e.preventDefault();
          (returnFocus?.() ?? opener.current)?.focus();
        }}
      >
        <DialogTitle className="sr-only">{viewer.label}</DialogTitle>
        <Lightbox ref={root} {...viewer} immersive onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}
