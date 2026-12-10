// "Pick the picture" (PUB-1): parts of the book's own drawn pages, suggested by shared/comic/release/cropPick.ts (faces
// kept whole, sharp enough, never from the ending), as a radio group of thumbnails labelled from the panel's action. The
// chosen part can be nudged: arrow keys move it (Shift: bigger steps), Zoom in / Zoom out change its size, and a drag on
// the big view moves it. Every change keeps the shape the card (or the cover) needs. Free: it only picks. A drag moves
// the box on screen only and hands over the place it ends on once, at the pointer's release (one change, one Undo).

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import type { Box, ComicDoc } from '../../../shared/comic/doc';
import type { CropPick } from '../../../shared/comic/release/cropPick';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, OVERLINE, RADIUS_CONTROL } from '../../chat/studioDesign';
import { CropImage, sourceArt, type UrlFor } from './CardArt';

export interface CropValue {
  pageId: string;
  box: Box;
}

export interface CropPickerProps {
  doc: Pick<ComicDoc, 'cover' | 'pages' | 'format'>;
  urlFor: UrlFor;
  picks: readonly CropPick[];
  /** Width ÷ height of the part (the card's 1200:630, or the cover's page shape). */
  aspect: number;
  value?: CropValue | null;
  /** `nudge`: a step of the arrow keys or the zoom buttons (a caller may fold a run of them into one Undo). */
  onChange(value: CropValue, how?: { nudge?: boolean }): void;
  /** The group's name ("Pick the picture"). */
  label: string;
  /** Three big thumbnails, no nudging (the kids form). */
  simple?: boolean;
  disabled?: boolean;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const same = (a?: CropValue | null, b?: CropValue | null) =>
  !!a && !!b && a.pageId === b.pageId && Math.abs(a.box.x - b.box.x) < 1e-3 && Math.abs(a.box.y - b.box.y) < 1e-3 && Math.abs(a.box.w - b.box.w) < 1e-3;

/** A box moved by (dx, dy) and scaled by `scale` about its centre, kept inside the drawing and in its shape. */
export const nudgeBox = (box: Box, dx: number, dy: number, scale = 1): Box => {
  const w = clamp(box.w * scale, 0.12, 1);
  const h = clamp(box.h * (w / box.w), 0.08, 1);
  const cx = box.x + box.w / 2 + dx;
  const cy = box.y + box.h / 2 + dy;
  return { x: clamp(cx - w / 2, 0, 1 - w), y: clamp(cy - h / 2, 0, 1 - h), w, h };
};

export const CropPicker: React.FC<CropPickerProps> = ({ doc, urlFor, picks, aspect, value, onChange, label, simple, disabled }) => {
  const [live, setLive] = useState('');
  const dragRef = useRef<{ x: number; y: number; box: Box; w: number; h: number } | null>(null);
  // The box while a drag is under way (drawn at once, sent once when the drag ends).
  const [dragBox, setDragBox] = useState<Box | null>(null);
  // The same box for the release handler (a move's render may not have landed when the pointer lifts).
  const dragBoxRef = useRef<Box | null>(null);
  const chosen = value ? (dragBox ? { pageId: value.pageId, box: dragBox } : value) : null;
  const tiles = useMemo(() => picks.map((p) => ({ pick: p, art: sourceArt(doc, { kind: 'page', pageId: p.pageId, box: p.box }, urlFor, 480) })), [picks, doc, urlFor]);
  const groupRef = useRef<HTMLDivElement>(null);
  const index = tiles.findIndex((t) => same(chosen, t.pick));
  useEffect(() => setLive(''), [picks]);

  if (!tiles.length) return <p className="m-0 text-[13px] text-[var(--ds-muted)]">No drawn page has a part sharp enough yet.</p>;

  const pick = (i: number) => {
    const t = tiles[(i + tiles.length) % tiles.length];
    onChange({ pageId: t.pick.pageId, box: t.pick.box });
    setLive(`Picked ${t.pick.label}`);
  };
  const onGroupKey = (e: React.KeyboardEvent) => {
    if (!['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    const next = (index < 0 ? 0 : index) + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1);
    pick(next);
    window.setTimeout(() => groupRef.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus(), 0);
  };

  const big = chosen ? sourceArt(doc, { kind: 'page', pageId: chosen.pageId, box: chosen.box }, urlFor, 1080) : null;
  const move = (dx: number, dy: number, scale = 1, words?: string) => {
    if (!chosen) return;
    onChange({ pageId: chosen.pageId, box: nudgeBox(chosen.box, dx, dy, scale) }, { nudge: true });
    if (words) setLive(words);
  };
  const onFrameKey = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 0.1 : 0.02;
    const d: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (d[e.key]) {
      e.preventDefault();
      move(d[e.key][0], d[e.key][1], 1, 'Picture moved');
    } else if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      move(0, 0, 0.9, 'Zoomed in');
    } else if (e.key === '-') {
      e.preventDefault();
      move(0, 0, 1 / 0.9, 'Zoomed out');
    }
  };
  const viewAspect = big ? big.w / big.h : 1;

  return (
    <div className="min-w-0 space-y-2">
      <div className={OVERLINE} aria-hidden>
        {label}
      </div>
      <div ref={groupRef} role="radiogroup" aria-label={label} onKeyDown={onGroupKey} className={cn('grid gap-2', simple ? 'grid-cols-3' : 'grid-cols-3 sm:grid-cols-6')}>
        {tiles.map(({ pick: p, art }, i) => {
          const on = i === index;
          return (
            <button
              key={`${p.pageId}-${i}`}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={p.label}
              title={p.label}
              tabIndex={on || (index < 0 && i === 0) ? 0 : -1}
              disabled={disabled}
              onClick={() => pick(i)}
              className={cn(
                'relative min-h-[44px] min-w-0 overflow-hidden border bg-[var(--ds-well)] disabled:opacity-50',
                RADIUS_CONTROL,
                FOCUS_RING,
                on ? 'border-[var(--ds-ink)] ring-1 ring-[var(--ds-ink)]' : 'border-[var(--ds-hairline)] hover:border-[var(--ds-control-border-hover)]'
              )}
              style={{ aspectRatio: String(aspect) }}
            >
              <svg viewBox={`0 0 ${Math.round(aspect * 100)} 100`} className="absolute inset-0 h-full w-full" aria-hidden>
                <CropImage href={art.href} w={art.w} h={art.h} box={p.box} x={0} y={0} width={Math.round(aspect * 100)} height={100} />
              </svg>
            </button>
          );
        })}
      </div>
      {!simple && chosen && big?.href && (
        <div className="flex min-w-0 items-start gap-2">
          <div
            tabIndex={disabled ? -1 : 0}
            role="group"
            aria-label="The chosen part: arrow keys move it, Shift moves further, plus and minus zoom"
            onKeyDown={onFrameKey}
            onPointerDown={(e) => {
              if (disabled) return;
              const el = e.currentTarget.getBoundingClientRect();
              dragRef.current = { x: e.clientX, y: e.clientY, box: chosen.box, w: el.width, h: el.height };
              (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
            }}
            onPointerMove={(e) => {
              const d = dragRef.current;
              if (!d) return;
              const next = nudgeBox(d.box, (e.clientX - d.x) / d.w, (e.clientY - d.y) / d.h);
              dragBoxRef.current = next;
              setDragBox(next);
            }}
            onPointerUp={() => {
              const d = dragRef.current;
              const moved = dragBoxRef.current;
              dragRef.current = null;
              dragBoxRef.current = null;
              if (!d) return;
              if (moved) {
                onChange({ pageId: chosen.pageId, box: moved });
                setLive('Picture moved');
              }
              setDragBox(null);
            }}
            onPointerCancel={() => {
              dragRef.current = null;
              dragBoxRef.current = null;
              setDragBox(null);
            }}
            className={cn('relative w-full max-w-[220px] touch-none overflow-hidden border border-[var(--ds-hairline)] bg-[var(--ds-well)]', RADIUS_CONTROL, FOCUS_RING)}
            style={{ aspectRatio: String(viewAspect) }}
          >
            <svg viewBox={`0 0 ${big.w} ${big.h}`} className="absolute inset-0 h-full w-full" aria-hidden>
              <image href={big.href} width={big.w} height={big.h} opacity={0.45} />
              <CropImage href={big.href} w={big.w} h={big.h} box={chosen.box} x={chosen.box.x * big.w} y={chosen.box.y * big.h} width={chosen.box.w * big.w} height={chosen.box.h * big.h} />
              <rect x={chosen.box.x * big.w} y={chosen.box.y * big.h} width={chosen.box.w * big.w} height={chosen.box.h * big.h} fill="none" stroke="#ffffff" strokeWidth={big.w / 120} />
            </svg>
          </div>
          <div className="flex flex-col gap-1">
            <button type="button" disabled={disabled} onClick={() => move(0, 0, 0.9, 'Zoomed in')} aria-label="Zoom in" className={cn('inline-flex h-11 w-11 items-center justify-center text-[var(--ds-ink)] hover:bg-[var(--ds-hover)]', RADIUS_CONTROL, FOCUS_RING)}>
              <Plus className="h-4 w-4" aria-hidden />
            </button>
            <button type="button" disabled={disabled} onClick={() => move(0, 0, 1 / 0.9, 'Zoomed out')} aria-label="Zoom out" className={cn('inline-flex h-11 w-11 items-center justify-center text-[var(--ds-ink)] hover:bg-[var(--ds-hover)]', RADIUS_CONTROL, FOCUS_RING)}>
              <Minus className="h-4 w-4" aria-hidden />
            </button>
          </div>
        </div>
      )}
      <p className="sr-only" aria-live="polite">
        {live}
      </p>
    </div>
  );
};

export default CropPicker;
