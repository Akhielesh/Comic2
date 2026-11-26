// The story order in the Check step: Cover, then 1…n, each with a one-line reason for the join before it
// ("continues the sentence from page 2"). Drag a page to move it (a long press on touch, with a tick on Android), or
// use Move earlier / Move later and Alt+Arrow. The family's order is final. A suspected missing page sits in the strip
// as a "?" between the pages it falls between (GapCard answers it).

import React, { useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '../../ds/Button';
import { IconButton } from '../../ds/IconButton';
import { FOCUS_RING, MUTED, RADIUS_CONTROL } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';
import type { OrderItem } from './readModel';

export interface OrderStripProps {
  items: OrderItem[];
  /** The order's keys (as the book stores them), for the move targets. */
  keys: string[];
  thumbOf(photoId: string): string | undefined;
  onMove(key: string, index: number): void;
}

const LONG_PRESS_MS = 350;

export function OrderStrip({ items, keys, thumbOf, onMove }: OrderStripProps) {
  const list = useRef<HTMLOListElement>(null);
  const [drag, setDrag] = useState<{ key: string; over: number } | null>(null);
  const press = useRef<{ timer: ReturnType<typeof setTimeout> | null; key: string; id: number } | null>(null);
  const indexOf = (key: string) => keys.indexOf(key);

  const targetAt = (x: number): number => {
    const els = [...(list.current?.querySelectorAll<HTMLElement>('[data-order-key]') ?? [])];
    for (const el of els) {
      const r = el.getBoundingClientRect();
      if (x < r.left + r.width / 2) return indexOf(el.dataset.orderKey!);
    }
    return keys.length - 1;
  };

  const start = (key: string) => {
    setDrag({ key, over: indexOf(key) });
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(8);
  };
  const end = () => {
    if (press.current?.timer) clearTimeout(press.current.timer);
    press.current = null;
    setDrag((d) => {
      if (d && d.over !== indexOf(d.key)) onMove(d.key, d.over);
      return null;
    });
  };

  return (
    <nav aria-label="Story order">
      <ol ref={list} className="m-0 flex list-none gap-2 overflow-x-auto p-0 pb-2" onPointerMove={(e) => drag && setDrag({ ...drag, over: targetAt(e.clientX) })} onPointerUp={end} onPointerCancel={end}>
        {items.map((it) => {
          const k = indexOf(it.key);
          const movable = !it.isCover;
          const dragging = drag?.key === it.key;
          return (
            <li
              key={it.key}
              data-order-key={it.key}
              className={cn('flex w-24 shrink-0 flex-col gap-1', drag && drag.over === k && !dragging && 'opacity-60')}
              onPointerDown={(e) => {
                if (!movable || (e.target as HTMLElement).closest('button')) return;
                if (e.pointerType === 'mouse') {
                  start(it.key);
                  return;
                }
                press.current = { key: it.key, id: e.pointerId, timer: setTimeout(() => start(it.key), LONG_PRESS_MS) };
              }}
              onPointerLeave={() => {
                if (press.current?.timer && !drag) {
                  clearTimeout(press.current.timer);
                  press.current = null;
                }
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
                  if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
                    e.preventDefault();
                    onMove(it.key, k - 1);
                  } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
                    e.preventDefault();
                    onMove(it.key, k + 1);
                  }
                }}
                className={cn(
                  'relative flex aspect-[3/4] w-full items-center justify-center overflow-hidden border bg-[var(--ds-well)] touch-manipulation select-none',
                  RADIUS_CONTROL,
                  FOCUS_RING,
                  it.gapId ? 'border-dashed border-[var(--ds-hairline)]' : 'border-[var(--ds-hairline)]',
                  dragging && 'border-[var(--ds-ink)] shadow-[shadow:var(--ds-shadow-lift)]'
                )}
              >
                {it.photoId && thumbOf(it.photoId) ? (
                  <img src={thumbOf(it.photoId)} alt="" draggable={false} className="absolute inset-0 size-full object-contain" />
                ) : (
                  <span className={cn('text-[18px] font-semibold', MUTED)} aria-hidden>
                    ?
                  </span>
                )}
                <span className="absolute bottom-1 left-1 rounded-[var(--ds-radius-sm)] bg-[var(--ds-raised)] px-1.5 text-[11px] font-semibold tabular-nums text-[var(--ds-ink)]">{it.label}</span>
              </div>
              <p className={cn('m-0 line-clamp-2 min-h-8 text-[11px] leading-4', MUTED)}>{it.gapId ? 'a page may be missing' : it.why ?? (it.isCover ? 'always first' : '')}</p>
              {movable && (
                <div className="flex items-center justify-between">
                  <IconButton size="sm" label={`Move ${it.gapId ? 'the gap' : `page ${it.label}`} earlier`} disabled={k <= 1} onClick={() => onMove(it.key, k - 1)}>
                    <ChevronLeft />
                  </IconButton>
                  <IconButton size="sm" label={`Move ${it.gapId ? 'the gap' : `page ${it.label}`} later`} disabled={k >= keys.length - 1} onClick={() => onMove(it.key, k + 1)}>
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
