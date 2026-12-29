// Picking a tile up and putting it down: by pointer from its header, by long press on a touch screen, by keyboard
// from its handle. The held tile follows the finger through its own style, so moving it renders nothing; the board
// is laid out again only when the place it would land in changes.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type React from 'react';
import { announce, motionEase, motionMs, prefersReducedMotion } from '../../ds';

export interface DropPlace {
  /** Where it goes in the board's own order, counted without the held tile. */
  index: number;
  sectionId: string | null;
}

export interface Held {
  id: string;
  by: 'pointer' | 'keyboard';
  place: DropPlace;
}

export interface DragBoard {
  /** The board's order as saved. */
  tiles: readonly { id: string; sectionId?: string }[];
  nameOf: (id: string) => string;
  sectionName: (id: string | null) => string | undefined;
}

export interface UseTileDragOptions {
  root: RefObject<HTMLElement | null>;
  scroller: RefObject<HTMLElement | null>;
  board: DragBoard;
  onDrop: (id: string, place: DropPlace) => void;
}

const LONG_PRESS_MS = 250;
const SLOP_PX = 5;
/** A finger that travels this far before the long press is scrolling, not picking up. */
const TOUCH_SLOP_PX = 8;
const EDGE_PX = 72;
const MAX_SCROLL_PX = 16;

const find = (root: HTMLElement | null, id: string) => root?.querySelector<HTMLElement>(`[data-flip="${CSS.escape(id)}"]`) ?? null;

export const useTileDrag = ({ root, scroller, board, onDrop }: UseTileDragOptions) => {
  const [held, setHeld] = useState<Held | null>(null);
  const live = useRef({ held: null as Held | null, board, onDrop });
  live.current.board = board;
  live.current.onDrop = onDrop;

  const hold = useCallback((next: Held | null) => {
    live.current.held = next;
    setHeld(next);
  }, []);

  /** Pointer state that must not render. */
  const pointer = useRef<{ x: number; y: number; grabX: number; grabY: number; last: string } | null>(null);
  const stop = useRef<(() => void) | null>(null);

  /** Keep the held tile under the pointer, whatever the layout does beneath it. */
  const follow = useCallback(() => {
    const p = pointer.current;
    const h = live.current.held;
    if (!p || !h) return;
    const el = find(root.current, h.id);
    const parent = el?.offsetParent as HTMLElement | null;
    if (!el || !parent) return;
    const box = parent.getBoundingClientRect();
    el.style.transform = `translate(${p.x - p.grabX - box.left - el.offsetLeft}px, ${p.y - p.grabY - box.top - el.offsetTop}px)`;
  }, [root]);

  const home = useRef<DropPlace>({ index: 0, sectionId: null });
  const placeOf = (id: string): DropPlace => {
    const { tiles } = live.current.board;
    return { index: Math.max(0, tiles.findIndex((t) => t.id === id)), sectionId: tiles.find((t) => t.id === id)?.sectionId ?? null };
  };

  /** Which place the pointer is over, or null when it is over the held tile's own space. */
  const placeUnder = useCallback((): DropPlace | null => {
    const p = pointer.current;
    const h = live.current.held;
    const el = root.current;
    if (!p || !h || !el) return null;
    const others = live.current.board.tiles.filter((t) => t.id !== h.id);
    for (const tile of el.querySelectorAll<HTMLElement>('[data-flip]')) {
      const id = tile.dataset.flip ?? '';
      const parent = tile.offsetParent as HTMLElement | null;
      if (!parent) continue;
      const base = parent.getBoundingClientRect();
      const left = base.left + tile.offsetLeft;
      const top = base.top + tile.offsetTop;
      if (p.x < left || p.x > left + tile.offsetWidth || p.y < top || p.y > top + tile.offsetHeight) continue;
      if (id === h.id) {
        p.last = '';
        return null;
      }
      // Once a tile has made room, it does so again only after the pointer has been somewhere else.
      // Without this, tiles of different sizes swap back and forth under a resting pointer.
      if (p.last === id) return null;
      p.last = id;
      const at = others.findIndex((t) => t.id === id);
      if (at < 0) return null;
      const sectionId = others[at].sectionId ?? null;
      return { index: h.place.sectionId === sectionId && h.place.index <= at ? at + 1 : at, sectionId };
    }
    for (const zone of el.querySelectorAll<HTMLElement>('[data-drop-zone]')) {
      const area = zone.getBoundingClientRect();
      if (p.y < area.top || p.y > area.bottom) continue;
      const sectionId = zone.dataset.dropZone || null;
      if (h.place.sectionId === sectionId) return null;
      // The space of another section, not over a tile: the end of it.
      p.last = '';
      const lastInside = others.map((t) => (t.sectionId ?? null) === sectionId).lastIndexOf(true);
      return { index: lastInside < 0 ? others.length : lastInside + 1, sectionId };
    }
    return null;
  }, [root]);

  const say = (id: string, place: DropPlace) => {
    const { tiles, sectionName } = live.current.board;
    const inside = tiles.filter((t) => t.id !== id && (t.sectionId ?? null) === place.sectionId);
    const before = tiles.filter((t) => t.id !== id).slice(0, place.index).filter((t) => (t.sectionId ?? null) === place.sectionId).length;
    const section = sectionName(place.sectionId);
    return `Position ${before + 1} of ${inside.length + 1}${section ? ` in ${section}` : ''}`;
  };

  const settle = useCallback(
    (id: string) => {
      const el = find(root.current, id);
      if (!el) return;
      const from = el.style.transform;
      el.style.transform = '';
      if (from && !prefersReducedMotion() && typeof el.animate === 'function')
        el.animate([{ transform: from }, { transform: 'none' }], { duration: motionMs(el, '--ds-motion-medium', 200), easing: motionEase(el, '--ds-ease', 'ease-out') });
    },
    [root]
  );

  const finish = useCallback(
    (drop: boolean) => {
      const h = live.current.held;
      stop.current?.();
      stop.current = null;
      pointer.current = null;
      if (!h) return;
      settle(h.id);
      const moved = h.place.index !== home.current.index || h.place.sectionId !== home.current.sectionId;
      const name = live.current.board.nameOf(h.id);
      if (drop && moved) {
        announce(`Dropped ${name}. ${say(h.id, h.place)}.`);
        live.current.onDrop(h.id, h.place);
      } else announce(drop ? `${name} stays where it was.` : `Cancelled. ${name} is back where it was.`);
      hold(null);
      // The page puts the tile in its new place in the reading order, which drops the focus. Give it back.
      if (h.by === 'keyboard') window.requestAnimationFrame(() => find(root.current, h.id)?.querySelector<HTMLElement>('[data-drag-handle]')?.focus({ preventScroll: true }));
    },
    [hold, root, settle]
  );

  const beginPointer = useCallback(
    (id: string, x: number, y: number) => {
      const el = find(root.current, id);
      if (!el) return false;
      const box = el.getBoundingClientRect();
      pointer.current = { x, y, grabX: x - box.left, grabY: y - box.top, last: '' };
      home.current = placeOf(id);
      hold({ id, by: 'pointer', place: home.current });
      announce(`Picked up ${live.current.board.nameOf(id)}.`);
      return true;
    },
    [hold, root]
  );

  const grab = useCallback(
    (event: React.PointerEvent, id: string) => {
      if (event.button !== 0 || live.current.held || (event.target as Element).closest('[data-no-drag]')) return;
      const touch = event.pointerType === 'touch';
      const start = { x: event.clientX, y: event.clientY, id: event.pointerId };
      let active = false;
      let frame = 0;
      let timer = 0;

      const autoscroll = () => {
        const s = scroller.current;
        const p = pointer.current;
        if (s && p && active) {
          const box = s.getBoundingClientRect();
          const up = Math.max(0, EDGE_PX - (p.y - box.top)) / EDGE_PX;
          const down = Math.max(0, EDGE_PX - (box.bottom - p.y)) / EDGE_PX;
          const by = Math.round((Math.min(1, down) - Math.min(1, up)) * MAX_SCROLL_PX);
          if (by) {
            s.scrollTop += by;
            follow();
          }
        }
        frame = window.requestAnimationFrame(autoscroll);
      };
      const begin = () => {
        active = beginPointer(id, start.x, start.y);
        if (active) frame = window.requestAnimationFrame(autoscroll);
        else cleanUp();
      };
      const onMove = (e: PointerEvent) => {
        if (e.pointerId !== start.id) return;
        const travelled = Math.hypot(e.clientX - start.x, e.clientY - start.y);
        if (!active) {
          if (touch) {
            if (travelled > TOUCH_SLOP_PX) cleanUp();
            return;
          }
          if (travelled < SLOP_PX) return;
          begin();
          if (!active) return;
        }
        e.preventDefault();
        const p = pointer.current;
        const h = live.current.held;
        if (!p || !h) return;
        p.x = e.clientX;
        p.y = e.clientY;
        follow();
        const place = placeUnder();
        if (place && (place.index !== h.place.index || place.sectionId !== h.place.sectionId)) hold({ ...h, place });
      };
      const onUp = (e: PointerEvent) => {
        if (e.pointerId !== start.id) return;
        if (active) finish(true);
        else cleanUp();
      };
      const onCancel = (e: PointerEvent) => {
        if (e.pointerId !== start.id) return;
        if (active) finish(false);
        else cleanUp();
      };
      const onKey = (e: KeyboardEvent) => {
        if (e.key !== 'Escape' || !active) return;
        e.preventDefault();
        e.stopPropagation();
        finish(false);
      };
      // Once a tile is in hand, the page must not scroll with the finger.
      const onTouchMove = (e: TouchEvent) => {
        if (active && e.cancelable) e.preventDefault();
      };
      // The click that ends a drag is not a press on whatever is under it.
      const onClick = (e: MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
      };
      const cleanUp = () => {
        window.clearTimeout(timer);
        window.cancelAnimationFrame(frame);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
        window.removeEventListener('keydown', onKey, true);
        window.removeEventListener('touchmove', onTouchMove);
        if (active) {
          window.addEventListener('click', onClick, { capture: true, once: true });
          window.setTimeout(() => window.removeEventListener('click', onClick, true), 0);
        }
        active = false;
      };
      stop.current?.();
      stop.current = cleanUp;
      window.addEventListener('pointermove', onMove, { passive: false });
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
      window.addEventListener('keydown', onKey, true);
      window.addEventListener('touchmove', onTouchMove, { passive: false });
      if (touch) timer = window.setTimeout(begin, LONG_PRESS_MS);
    },
    [beginPointer, finish, follow, hold, placeUnder, scroller]
  );

  const grabKey = useCallback(
    (event: React.KeyboardEvent, id: string) => {
      const h = live.current.held;
      if (!h) {
        if (event.key !== ' ' && event.key !== 'Enter') return;
        event.preventDefault();
        home.current = placeOf(id);
        hold({ id, by: 'keyboard', place: home.current });
        announce(`Picked up ${live.current.board.nameOf(id)}. ${say(id, home.current)}. Use the arrow keys to move it, Space to drop, Escape to cancel.`);
        return;
      }
      if (h.by !== 'keyboard' || h.id !== id) return;
      if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        return finish(true);
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        return finish(false);
      }
      const step = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : 0;
      if (!step) return;
      event.preventDefault();
      // Tiles are saved in one list, sections interleaved, so a step goes to the next tile of the same section.
      const others = live.current.board.tiles.filter((t) => t.id !== id);
      const mates = others.map((t, i) => ({ i, own: (t.sectionId ?? null) === h.place.sectionId })).filter((t) => t.own).map((t) => t.i);
      const target = step < 0 ? mates.filter((i) => i < h.place.index).pop() : mates.find((i) => i >= h.place.index);
      if (target === undefined) return announce(step < 0 ? 'Already first.' : 'Already last.');
      const place = { ...h.place, index: step < 0 ? target : target + 1 };
      hold({ ...h, place });
      announce(say(id, place));
    },
    [finish, hold]
  );

  // The layout changed under a held tile: put it back under the pointer, and keep the keyboard on its handle.
  useLayoutEffect(() => {
    if (!held) return;
    if (held.by === 'pointer') return follow();
    const el = find(root.current, held.id);
    el?.querySelector<HTMLElement>('[data-drag-handle]')?.focus({ preventScroll: true });
    el?.scrollIntoView?.({ block: 'nearest' });
  }, [follow, held, root]);

  // Leaving the handle while holding a tile puts it back: nothing stays picked up out of sight.
  const byKeyboard = held?.by === 'keyboard' ? held.id : null;
  useEffect(() => {
    if (!byKeyboard) return;
    const onFocus = (event: FocusEvent) => {
      if (!(event.target instanceof Node) || !find(root.current, byKeyboard)?.querySelector('[data-drag-handle]')?.contains(event.target)) finish(false);
    };
    document.addEventListener('focusin', onFocus);
    return () => document.removeEventListener('focusin', onFocus);
  }, [byKeyboard, finish, root]);
  useEffect(() => () => stop.current?.(), []);

  return { held, grab, grabKey, cancel: useCallback(() => finish(false), [finish]) };
};
