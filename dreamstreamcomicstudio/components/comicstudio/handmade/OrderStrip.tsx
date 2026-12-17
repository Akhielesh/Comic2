// The story order in the Check step: Cover, then 1…n, each with a one-line reason for the join before it
// ("continues the sentence from page 2"). Drag a page to move it (a long press on touch, with a tick on Android), or
// use Move earlier / Move later and Alt+Arrow. The family's order is final. A suspected missing page sits in the strip
// as a "?" between the pages it falls between (GapCard answers it).

import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '../../ds/Button';
import { IconButton } from '../../ds/IconButton';
import { FOCUS_RING, MUTED, RADIUS_CONTROL } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';
import type { OrderItem } from './readModel';
import { feel } from '../mobile/feedback';

export interface OrderStripProps {
  items: OrderItem[];
  /** The order's keys (as the book stores them), for the move targets. */
  keys: string[];
  thumbOf(photoId: string): string | undefined;
  onMove(key: string, index: number): void;
  /** The photos of the book were removed: a page without a picture shows its number, never a question mark. */
  noPhotos?: boolean;
}

const LONG_PRESS_MS = 350;

/**
 * Where a move lands in the book's order (its full list of keys), going by what the strip shows: a step earlier or later
 * passes the next shown page (never only a dismissed gap or a photo that is not in the story), and the cover stays first.
 * null when there is nowhere to go.
 */
export const stepTarget = (items: readonly OrderItem[], keys: readonly string[], key: string, dir: -1 | 1): number | null => {
  const v = items.findIndex((it) => it.key === key);
  const next = items[v + dir];
  if (v < 0 || !next || next.isCover) return null;
  const at = keys.indexOf(next.key);
  return at < 0 ? null : at;
};

/** A drop "before `before`" (an index into the keys, keys.length = the end) as the index orderMovedTo takes, or null. */
export const dropTarget = (keys: readonly string[], key: string, before: number): number | null => {
  const from = keys.indexOf(key);
  if (from < 0) return null;
  const to = before > from ? before - 1 : before;
  return to === from ? null : to;
};

export function OrderStrip({ items, keys, thumbOf, onMove, noPhotos }: OrderStripProps) {
  const list = useRef<HTMLOListElement>(null);
  const [drag, setDrag] = useState<{ key: string; before: number } | null>(null);
  const dragging = useRef(false);
  const press = useRef<{ timer: ReturnType<typeof setTimeout> | null; key: string; id: number; el: HTMLElement } | null>(null);
  const indexOf = (key: string) => keys.indexOf(key);
  // The cover's place is first: nothing drops before it.
  const lo = items[0]?.isCover ? Math.max(0, indexOf(items[0].key) + 1) : 0;

  // While a page is held, a finger's move drags it instead of scrolling the strip (a non-passive touchmove can say so).
  useEffect(() => {
    const el = list.current;
    if (!el) return undefined;
    const onTouchMove = (e: TouchEvent) => {
      if (dragging.current && e.cancelable) e.preventDefault();
    };
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    return () => el.removeEventListener('touchmove', onTouchMove);
  }, []);

  /** The key index a drop at `x` goes before (keys.length: after the last shown page). */
  const beforeAt = (x: number): number => {
    const els = [...(list.current?.querySelectorAll<HTMLElement>('[data-order-key]') ?? [])];
    for (const el of els) {
      const r = el.getBoundingClientRect();
      if (x < r.left + r.width / 2) return Math.max(lo, indexOf(el.dataset.orderKey!));
    }
    return keys.length;
  };

  const start = (key: string, el: HTMLElement, pointerId: number) => {
    try {
      el.setPointerCapture(pointerId);
    } catch {
      /* the pointer is gone already */
    }
    dragging.current = true;
    setDrag({ key, before: indexOf(key) });
    // The lift (fn-feel): the shared tick, off under reduced motion, Save-Data or Haptics off.
    feel('lift');
  };
  const clearPress = () => {
    if (press.current?.timer) clearTimeout(press.current.timer);
    press.current = null;
  };
  const cancel = () => {
    clearPress();
    dragging.current = false;
    setDrag(null);
  };
  const drop = () => {
    clearPress();
    dragging.current = false;
    setDrag((d) => {
      const to = d ? dropTarget(keys, d.key, d.before) : null;
      if (d && to !== null) onMove(d.key, to);
      return null;
    });
  };

  return (
    <nav aria-label="Story order">
      <ol
        ref={list}
        className="m-0 flex list-none gap-2 overflow-x-auto p-0 pb-2"
        onPointerMove={(e) => {
          if (dragging.current) setDrag((d) => (d ? { ...d, before: beforeAt(e.clientX) } : d));
        }}
        onPointerUp={drop}
        onPointerCancel={cancel}
      >
        {items.map((it) => {
          const k = indexOf(it.key);
          const movable = !it.isCover;
          const held = drag?.key === it.key;
          const earlier = movable ? stepTarget(items, keys, it.key, -1) : null;
          const later = movable ? stepTarget(items, keys, it.key, 1) : null;
          return (
            <li
              key={it.key}
              data-order-key={it.key}
              className={cn('flex w-24 shrink-0 flex-col gap-1', drag && drag.before === k && !held && 'opacity-60')}
              onPointerDown={(e) => {
                if (!movable || (e.target as HTMLElement).closest('button')) return;
                const el = e.currentTarget;
                if (e.pointerType === 'mouse') {
                  start(it.key, el, e.pointerId);
                  return;
                }
                const id = e.pointerId;
                press.current = { key: it.key, id, el, timer: setTimeout(() => start(it.key, el, id), LONG_PRESS_MS) };
              }}
              onPointerLeave={() => {
                if (press.current?.timer && !dragging.current) clearPress();
              }}
              onLostPointerCapture={() => {
                if (dragging.current) cancel();
              }}
            >
              <div
                tabIndex={movable ? 0 : -1}
                role={movable ? 'button' : undefined}
                aria-roledescription={movable ? 'movable page' : undefined}
                aria-label={it.gapId ? 'A page may be missing here' : `${it.isCover ? 'Cover' : `Page ${it.label}`}${it.why ? `: ${it.why}` : ''}`}
                aria-keyshortcuts={movable ? 'Alt+ArrowLeft Alt+ArrowRight' : undefined}
                onKeyDown={(e) => {
                  if (!movable || !e.altKey) return;
                  const to = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? earlier : e.key === 'ArrowRight' || e.key === 'ArrowDown' ? later : undefined;
                  if (to === undefined) return;
                  e.preventDefault();
                  if (to !== null) onMove(it.key, to);
                }}
                className={cn(
                  'relative flex aspect-[3/4] w-full items-center justify-center overflow-hidden border bg-[var(--ds-well)] touch-manipulation select-none',
                  RADIUS_CONTROL,
                  FOCUS_RING,
                  it.gapId ? 'border-dashed border-[var(--ds-hairline)]' : 'border-[var(--ds-hairline)]',
                  held && 'border-[var(--ds-ink)] shadow-[shadow:var(--ds-shadow-lift)]'
                )}
              >
                {it.photoId && thumbOf(it.photoId) ? (
                  <img src={thumbOf(it.photoId)} alt="" draggable={false} className="absolute inset-0 size-full object-contain" />
                ) : noPhotos && it.photoId ? null : (
                  <span className={cn('text-[18px] font-semibold', MUTED)} aria-hidden>
                    ?
                  </span>
                )}
                {noPhotos && it.photoId && !thumbOf(it.photoId) ? (
                  <span className="text-[18px] font-semibold tabular-nums text-[var(--ds-ink)]">{it.label}</span>
                ) : (
                  <span className="absolute bottom-1 left-1 rounded-[var(--ds-radius-sm)] bg-[var(--ds-raised)] px-1.5 text-[11px] font-semibold tabular-nums text-[var(--ds-ink)]">{it.label}</span>
                )}
              </div>
              <p className={cn('m-0 line-clamp-2 min-h-8 text-[11px] leading-4', MUTED)}>{it.gapId ? 'a page may be missing' : it.why ?? (it.isCover ? 'always first' : '')}</p>
              {movable && (
                <div className="flex items-center justify-between">
                  <IconButton size="sm" label={`Move ${it.gapId ? 'the gap' : `page ${it.label}`} earlier`} disabled={earlier === null} onClick={() => earlier !== null && onMove(it.key, earlier)}>
                    <ChevronLeft />
                  </IconButton>
                  <IconButton size="sm" label={`Move ${it.gapId ? 'the gap' : `page ${it.label}`} later`} disabled={later === null} onClick={() => later !== null && onMove(it.key, later)}>
                    <ChevronRight />
                  </IconButton>
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** "A page may be missing between 6 and 7." with its three answers. No words are ever invented for it. */
export function GapCard({ between, onAdd, onNothing, onContinue }: { between: [number, number]; onAdd(): void; onNothing(): void; onContinue(): void }) {
  return (
    <section data-slot="handmade-gap" aria-label="A page may be missing" className={cn('flex flex-col gap-2 border border-[var(--ds-hairline)] bg-[var(--ds-surface)] p-3', RADIUS_CONTROL)}>
      <p className="m-0 text-[14px] font-medium text-[var(--ds-ink)]">
        A page may be missing between {between[0]} and {between[1]}.
      </p>
      <p className={cn('m-0 text-[13px] leading-5', MUTED)}>A sentence breaks off and no page picks it up. Nothing is added to the words.</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={onAdd}>
          Add the photo
        </Button>
        <Button size="sm" variant="ghost" onClick={onNothing}>
          Nothing’s missing
        </Button>
        <Button size="sm" variant="ghost" onClick={onContinue}>
          Continue without it
        </Button>
      </div>
    </section>
  );
}
