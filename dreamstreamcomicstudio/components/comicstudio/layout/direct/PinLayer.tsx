// Point and say: the pins on the art (VIS-3; docs/features/direct.md § Point and say). Lazy: the page editor loads it
// only for a drawn page.
//
// Ways to drop a pin, all through the one onDrop:
//   - Point & say on (the editor's mode): a tap drops a numbered pin; dragging outward from the tap widens its circle.
//     One finger draws it; a second finger cancels it and pinches (TouchCanvas preempts it too). A tap on a balloon is
//     the balloon's (onBalloonAt opens its editor: its words, size and place change for free), never a pin.
//   - anywhere on the art, Point & say off: a 500 ms hold (fn-feel's lift: the tick, where vibration is allowed) that
//     neither moves nor loses the gesture to a pan or a pinch — never on a balloon, whose own hold opens its menu, nor on
//     a selected effect's box or corners, nor while the Pro Hand or Shapes tool is out (their presses are theirs); a
//     hold stops when the page hides or the window loses focus;
//   - right-click on the art: "Pin a change here";
//   - the editor's "Pin a spot" button (no gesture at all), then the arrow keys.
// Each pin is a button: "Pin 1, panel 2: make the hat red". Selected, the arrow keys move it (Shift: further), + and −
// resize it, Delete removes it, Enter opens its words. Pins are the owner's own notes: never in a reader. A pin left on
// an earlier drawing of the page shows dashed until it is kept or moved. On a full page every way in still reaches
// onDrop, so the editor says why no pin came.
//
// Chrome on the art uses ink and paper with the accent for the ring (no hue, no spark): a pin is not the comic's colour.

import React, { useEffect, useRef, useState } from 'react';
import { cn } from '../../../../lib/utils';
import type { Page, PagePin } from '../../../../shared/comic/doc';
import { PIN_LIMITS, pageArtAspect, pinBox, pinLabel, pinOnDrawing, pinRadius, pinsOf } from '../../../../shared/comic/direct/pins';
import { FOCUS_RING, OVERLAY, RADIUS_CONTROL, Z } from '../../../chat/studioDesign';
import { useGestureArbiter } from '../../mobile/touch/GestureArbiter';
import { useZoom } from '../../mobile/touch/TouchCanvas';
import { feel } from '../../mobile/feedback';
import { onPageHidden } from '../../../../services/resume';

/** How long a hold on the art takes to drop a pin. */
export const PIN_HOLD_MS = 500;
/** How far a hold may wander (px) and still be a hold. */
const HOLD_SLOP_PX = 10;
/** A drag shorter than this (px) is a tap: the pin takes the default size. */
const WIDEN_MIN_PX = 12;
const NUDGE = 0.01;
const RESIZE = 0.01;

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

/**
 * Things on the art that keep their own gestures: balloons, buttons, fields, and the editor's other layers on the page —
 * a selected effect's box, corners and bar (fn-effects' OverlayHandles, under [data-no-canvas-gesture]), the Pro Shapes
 * tool's placing layer, and any other layer that keeps the stage's own gestures off itself. Read only inside the page
 * this layer covers.
 */
const OWN_GESTURE =
  '[data-testid="balloon-hit"], [data-line-id], button, [role="button"], input, textarea, select, a, [data-no-pin], [data-no-canvas-gesture], [data-handle], [data-testid="overlay-move"], [data-testid="shape-place-layer"]';

export interface PinLayerProps {
  page: Page;
  /** Point & say is on: a tap or a drag drops a pin. */
  active: boolean;
  /** A hold or a right-click on the art may drop a pin (a drawn, servable page that isn't drawing). */
  enabled: boolean;
  selectedId: string | null;
  onSelect(id: string | null): void;
  /** Drop a pin here (page fractions; `r`: a widened circle). */
  onDrop(x: number, y: number, r?: number): void;
  /** Move or resize a pin (keyboard). */
  onChange(id: string, patch: { x?: number; y?: number; r?: number }): void;
  onRemove(id: string): void;
  /** Open the pin's words (Enter, or a tap on a selected pin). */
  onOpen(id: string): void;
  /** A tap in Point & say landed on a balloon: true when the host opened that balloon instead (no pin drops). */
  onBalloonAt?(x: number, y: number): boolean;
}

interface Draft {
  x: number;
  y: number;
  r?: number;
}

export const PinLayer: React.FC<PinLayerProps> = ({ page, active, enabled, selectedId, onSelect, onDrop, onChange, onRemove, onOpen, onBalloonAt }) => {
  const ref = useRef<HTMLDivElement>(null);
  const arbiter = useGestureArbiter();
  const zoom = useZoom();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const menuRef = useRef<HTMLButtonElement>(null);
  const cleanup = useRef<(() => void) | null>(null);
  const pins = pinsOf(page);
  const aspect = pageArtAspect(page);
  const full = pins.length >= PIN_LIMITS.perPage;
  const latest = useRef({ enabled, active, onDrop });
  latest.current = { enabled, active, onDrop };
  useEffect(() => () => cleanup.current?.(), []);

  const pointOf = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect || !rect.width || !rect.height) return null;
    return { x: clamp01((clientX - rect.left) / rect.width), y: clamp01((clientY - rect.top) / rect.height) };
  };
  /** A screen distance as a fraction of the page's longer side. */
  const radiusOf = (dx: number, dy: number): number => {
    const rect = ref.current?.getBoundingClientRect();
    const long = rect ? Math.max(rect.width, rect.height) : 1;
    return Math.hypot(dx, dy) / (long || 1);
  };

  // A hold on the art (Point & say off), and right-click: listened for on the page the layer covers, so balloons and
  // handles above it keep their own gestures (a hold that starts on one of them is theirs).
  useEffect(() => {
    const host = ref.current?.parentElement;
    if (!host) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let start: { id: number; x: number; y: number } | null = null;
    // A touch hold also raises the browser's context menu on some phones: the hold is the pin, never a second one.
    let touchedAt = 0;
    const stop = () => {
      if (timer) clearTimeout(timer);
      timer = null;
      start = null;
    };
    // Only what sits on this page counts (a match on an ancestor of the page would turn every hold off).
    const ownGesture = (t: EventTarget | null) => {
      const hit = (t as Element | null)?.closest?.(OWN_GESTURE);
      return !!hit && hit !== host && hit !== ref.current && host.contains(hit);
    };
    const onDown = (e: PointerEvent) => {
      const l = latest.current;
      if (e.pointerType === 'touch') touchedAt = Date.now();
      // A second finger makes it a pinch: the first finger's hold is over.
      if (e.pointerType === 'touch' && e.isPrimary === false) {
        stop();
        return;
      }
      if (!l.enabled || l.active || (e.pointerType === 'mouse' && e.button !== 0) || ownGesture(e.target)) return;
      stop();
      start = { id: e.pointerId, x: e.clientX, y: e.clientY };
      timer = setTimeout(() => {
        const s = start;
        stop();
        // A pan or a pinch took the gesture meanwhile: it was never a hold.
        if (!s || arbiter.current()) return;
        const p = pointOf(s.x, s.y);
        if (!p) return;
        feel('lift');
        latest.current.onDrop(p.x, p.y);
      }, PIN_HOLD_MS);
    };
    const onMove = (e: PointerEvent) => {
      if (start && e.pointerId === start.id && Math.hypot(e.clientX - start.x, e.clientY - start.y) > HOLD_SLOP_PX) stop();
    };
    const onUp = (e: PointerEvent) => {
      if (start && e.pointerId === start.id) stop();
    };
    const onContext = (e: MouseEvent) => {
      const l = latest.current;
      if (!l.enabled || ownGesture(e.target)) return;
      if (Date.now() - touchedAt < 1500) {
        e.preventDefault();
        return;
      }
      const p = pointOf(e.clientX, e.clientY);
      if (!p) return;
      e.preventDefault();
      setMenu(p);
    };
    host.addEventListener('pointerdown', onDown);
    host.addEventListener('pointermove', onMove);
    host.addEventListener('pointerup', onUp);
    host.addEventListener('pointercancel', onUp);
    host.addEventListener('contextmenu', onContext);
    // A press the page never sees the end of (the tab hidden, the phone locked, Alt-Tab to another window) is no hold:
    // the timer stops rather than drop a pin in the background.
    const offHidden = onPageHidden(stop);
    window.addEventListener('blur', stop);
    return () => {
      stop();
      offHidden();
      window.removeEventListener('blur', stop);
      host.removeEventListener('pointerdown', onDown);
      host.removeEventListener('pointermove', onMove);
      host.removeEventListener('pointerup', onUp);
      host.removeEventListener('pointercancel', onUp);
      host.removeEventListener('contextmenu', onContext);
    };
  }, [arbiter]); // eslint-disable-line react-hooks/exhaustive-deps

  // The menu takes the focus, and Esc or a press elsewhere closes it.
  useEffect(() => {
    if (!menu) return;
    menuRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      setMenu(null);
    };
    const onDown = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenu(null);
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onDown, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onDown, true);
    };
  }, [menu]);

  /** Point & say: a tap drops a pin; a drag outward widens it. A balloon takes its own tap; a full page says so. */
  const onPointerDown = (e: React.PointerEvent) => {
    if (!active || !ref.current) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if ((e.target as Element).closest?.('[data-pin]')) return;
    if (e.pointerType === 'touch' && e.isPrimary === false) {
      // A second finger is a pinch: the pin in progress goes.
      cleanup.current?.();
      setDraft(null);
      return;
    }
    const at = pointOf(e.clientX, e.clientY);
    if (!at) return;
    e.preventDefault();
    e.stopPropagation();
    cleanup.current?.();
    if (onBalloonAt?.(at.x, at.y)) return;
    if (full) {
      // No fourth pin: the drop is refused with the words why (the editor shows and announces them).
      onDrop(at.x, at.y);
      return;
    }
    const sx = e.clientX;
    const sy = e.clientY;
    let widened = false;
    let r: number | undefined;
    let claimed = true;
    const token = arbiter.claim('pin', () => {
      claimed = false;
      cleanup.current?.();
      setDraft(null);
    });
    setDraft({ ...at });
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      const dist = Math.hypot(ev.clientX - sx, ev.clientY - sy);
      if (dist >= WIDEN_MIN_PX) widened = true;
      if (!widened) return;
      r = Math.min(PIN_LIMITS.maxR, Math.max(PIN_LIMITS.minR, radiusOf(ev.clientX - sx, ev.clientY - sy)));
      setDraft({ ...at, r });
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      cleanup.current?.();
      setDraft(null);
      onDrop(at.x, at.y, widened ? r : undefined);
    };
    const cancel = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      cleanup.current?.();
      setDraft(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    cleanup.current = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      if (claimed) arbiter.release(token);
      claimed = false;
      cleanup.current = null;
    };
  };

  const onPinKey = (e: React.KeyboardEvent, pin: PagePin) => {
    const step = e.shiftKey ? NUDGE * 5 : NUDGE;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const m = moves[e.key];
    if (m) {
      e.preventDefault();
      e.stopPropagation();
      onChange(pin.id, { x: clamp01(pin.x + m[0] * step), y: clamp01(pin.y + m[1] * step) });
      return;
    }
    if (e.key === '+' || e.key === '=' || e.key === '-' || e.key === '_') {
      e.preventDefault();
      e.stopPropagation();
      const grow = e.key === '+' || e.key === '=' ? RESIZE : -RESIZE;
      onChange(pin.id, { r: Math.min(PIN_LIMITS.maxR, Math.max(PIN_LIMITS.minR, pinRadius(pin) + grow)) });
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      e.stopPropagation();
      onRemove(pin.id);
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      onSelect(pin.id);
      onOpen(pin.id);
    }
  };

  const scale = zoom.scale > 0 ? zoom.scale : 1;
  const ring = (box: { x: number; y: number; w: number; h: number }) => ({ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` });
  const shown = draft ? pinBox({ x: draft.x, y: draft.y, ...(draft.r !== undefined ? { r: draft.r } : {}) }, aspect) : null;

  return (
    <div
      ref={ref}
      data-testid="pin-layer"
      data-active={active || undefined}
      data-no-canvas-gesture={active || undefined}
      onPointerDown={onPointerDown}
      className={cn('absolute inset-0', active ? 'cursor-crosshair touch-none' : 'pointer-events-none')}
    >
      {active && !pins.length && !draft && (
        <div className="pointer-events-none absolute inset-x-0 top-3 flex justify-center px-2">
          <span className={cn('max-w-full truncate px-3 py-1 text-[12px] font-medium shadow-[shadow:var(--ds-shadow-soft)]', OVERLAY, RADIUS_CONTROL)}>
            Tap where something should change
          </span>
        </div>
      )}
      {pins.map((pin, i) => {
        const box = pinBox(pin, aspect);
        const selected = pin.id === selectedId;
        // On an earlier drawing of the page: dashed and faint, until it is kept here or moved.
        const earlier = !pinOnDrawing(page, pin);
        return (
          <React.Fragment key={pin.id}>
            <span
              aria-hidden
              data-testid="pin-ring"
              className={cn(
                'pointer-events-none absolute rounded-full border-2 border-[var(--ds-accent)] shadow-[0_0_0_1px_var(--ds-on-accent)]',
                earlier && 'border-dashed opacity-60',
                selected ? 'bg-[var(--ds-accent-soft)]' : ''
              )}
              style={ring(box)}
            />
            <button
              type="button"
              data-pin={pin.id}
              data-testid="pin"
              data-earlier={earlier || undefined}
              aria-label={pinLabel(page, pin)}
              aria-pressed={selected}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                if (selected) onOpen(pin.id);
                else onSelect(pin.id);
              }}
              onKeyDown={(e) => onPinKey(e, pin)}
              className={cn(
                'pointer-events-auto absolute grid -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-[var(--ds-on-accent)] bg-[var(--ds-accent)] text-[12px] font-semibold tabular-nums text-[var(--ds-on-accent)] shadow-[shadow:var(--ds-shadow-soft)]',
                FOCUS_RING,
                earlier && 'opacity-70',
                selected && 'ring-2 ring-[var(--ds-ring)]'
              )}
              style={{ left: `${pin.x * 100}%`, top: `${pin.y * 100}%`, width: 26 / scale, height: 26 / scale, fontSize: 12 / scale }}
            >
              {i + 1}
              {/* A 44 px target on touch, whatever the zoom. */}
              <span aria-hidden className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ width: 44 / scale, height: 44 / scale }} />
            </button>
          </React.Fragment>
        );
      })}
      {shown && <span aria-hidden data-testid="pin-draft" className="pointer-events-none absolute rounded-full border-2 border-dashed border-[var(--ds-accent)]" style={ring(shown)} />}
      {menu && (
        <div className={cn('absolute', Z.popover)} style={{ left: `${menu.x * 100}%`, top: `${menu.y * 100}%` }} role="menu" aria-label="On the art">
          <button
            ref={menuRef}
            type="button"
            role="menuitem"
            data-no-pin
            onClick={(e) => {
              e.stopPropagation();
              const at = menu;
              setMenu(null);
              onDrop(at.x, at.y);
            }}
            className={cn('pointer-events-auto max-w-[14rem] truncate px-3 py-2 text-[13px] text-[var(--ds-ink)] shadow-[shadow:var(--ds-shadow-overlay)] coarse:min-h-11', OVERLAY, RADIUS_CONTROL, FOCUS_RING)}
          >
            Pin a change here
          </button>
        </div>
      )}
    </div>
  );
};

export default PinLayer;
