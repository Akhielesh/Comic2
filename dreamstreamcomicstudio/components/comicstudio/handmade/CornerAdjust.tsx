// Fix corners: the four corners of a page on its photo. A dialog on tablets and desktops, the whole screen on a
// phone. Handles are 48 px targets with a 2.5× loupe above the finger on touch, they snap onto the corner the
// cleanup found, and every one is a button: Tab moves between them, the arrows nudge one pixel (Shift: ten), and each
// says where it is ("Top-left corner, 12% from the left, 8% from the top"). The preview redraws as a corner moves
// (geometry only while dragging, the whole cleanup on release); the server cleans the page again once, on Done.
// "Use the photo as it is" keeps the photo untouched; "Just crop it" straightens without changing a single tone.
//
// Handles sit on the photo as it is drawn, not on the <img> box: the photo is contained (object-contain), so a tall
// page in a wide stage, or a wide one in a short stage, is drawn inside bars, and every handle, the outline, the loupe
// and the pointer are offset by the drawn rect. The editor's corners are seeded once per opening: the bench
// re-rendering (uploads ticking, the comic reloading) never moves a corner the family is placing.

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { Pt, Quad } from '../../../shared/comic/handmade/types';
import { isConvexQuad, quadArea } from '../../../shared/comic/handmade/geometry';
import { Button } from '../../ds/Button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../../ds/Dialog';
import { FOCUS_RING, MUTED, RADIUS_CONTROL } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';
import { cornerLabel, nudged, snapped } from './handmadeModel';

export type CornerChoice = { quad: Quad } | { reset: true; quad: Quad } | { asIs: true } | { geometryOnly: true; quad: Quad };

export interface CornerAdjustProps {
  open: boolean;
  onClose(): void;
  pageName: string;
  /** The photo as taken. */
  src: string | undefined;
  quad: Quad;
  /** The corners the cleanup found (snap targets, and what Reset puts back). */
  detected?: Quad;
  /** Full screen (phone). */
  fullScreen: boolean;
  /** Touch: show the loupe while dragging. */
  coarse: boolean;
  /** A preview of the page with these corners (geometry only while dragging); null when it cannot be drawn here. */
  preview?(quad: Quad, final: boolean): Promise<string | null>;
  onSave(choice: CornerChoice): void;
}

const LOUPE = 120;
const ZOOM = 2.5;

/** Where a contained image is drawn inside its box (object-contain, centred): its offset and size in px. */
export const containedRect = (boxW: number, boxH: number, naturalW: number, naturalH: number): { x: number; y: number; w: number; h: number } => {
  if (!(naturalW > 0) || !(naturalH > 0)) return { x: 0, y: 0, w: boxW, h: boxH };
  const scale = Math.min(boxW / naturalW, boxH / naturalH);
  const w = naturalW * scale;
  const h = naturalH * scale;
  return { x: (boxW - w) / 2, y: (boxH - h) / 2, w, h };
};

export function CornerAdjust({ open, onClose, pageName, src, quad: initial, detected, fullScreen, coarse, preview, onSave }: CornerAdjustProps) {
  const [quad, setQuad] = useState<Quad>(initial);
  const [dragging, setDragging] = useState<number | null>(null);
  /** The photo as drawn inside the <img> box. */
  const [rect, setRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const stage = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLImageElement>(null);
  const raf = useRef<number | null>(null);
  const descId = useId();
  const quadRef = useRef(quad);
  quadRef.current = quad;
  const initialRef = useRef(initial);
  initialRef.current = initial;

  // Seeded when the editor opens (not on every new array the bench hands over).
  useEffect(() => {
    if (open) setQuad(initialRef.current);
  }, [open]);

  // The drawn photo's place in its box (handles are placed on it).
  const measure = useCallback(() => {
    const el = img.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.width && r.height) setRect(containedRect(r.width, r.height, el.naturalWidth, el.naturalHeight));
  }, []);
  useEffect(() => {
    if (!open || typeof ResizeObserver === 'undefined' || !img.current) return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(img.current);
    return () => ro.disconnect();
  }, [open, measure]);

  const valid = isConvexQuad(quad) && quadArea(quad) >= 0.1;

  // Preview: the latest corners win; geometry only while a corner moves.
  const latestPreview = useRef(0);
  const previewRef = useRef(preview);
  previewRef.current = preview;
  const redraw = useCallback((q: Quad, final: boolean) => {
    const draw = previewRef.current;
    if (!draw || !isConvexQuad(q)) return;
    const mine = (latestPreview.current += 1);
    void draw(q, final).then((url) => {
      if (mine !== latestPreview.current) {
        if (url) URL.revokeObjectURL(url);
        return;
      }
      setPreviewUrl((old) => {
        if (old) URL.revokeObjectURL(old);
        return url;
      });
    });
  }, []);
  // Drawn when the editor opens and when its photo arrives, with the corners as they are now.
  useEffect(() => {
    if (open) redraw(quadRef.current, true);
  }, [open, src, redraw]);
  useEffect(
    () => () => {
      setPreviewUrl((old) => {
        if (old) URL.revokeObjectURL(old);
        return null;
      });
    },
    []
  );

  const place = (i: number, p: Pt, final: boolean) => {
    const next = quad.map(([x, y]) => [x, y]) as Quad;
    next[i] = snapped([Math.min(1.05, Math.max(-0.05, p[0])), Math.min(1.05, Math.max(-0.05, p[1]))], detected?.[i]);
    setQuad(next);
    setSaid(cornerLabel(i, next[i]));
    if (raf.current) cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => redraw(next, final));
  };

  const pointAt = (e: React.PointerEvent): Pt | null => {
    const el = img.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const drawn = containedRect(r.width, r.height, el.naturalWidth, el.naturalHeight);
    if (!drawn.w || !drawn.h) return null;
    return [(e.clientX - r.left - drawn.x) / drawn.w, (e.clientY - r.top - drawn.y) / drawn.h];
  };

  const handle = (i: number) => {
    const [x, y] = quad[i];
    const left = rect ? rect.x + x * rect.w : 0;
    const top = rect ? rect.y + y * rect.h : 0;
    return (
      <button
        key={i}
        type="button"
        data-corner={i}
        aria-label={cornerLabel(i, quad[i])}
        aria-describedby={descId}
        className={cn('absolute flex size-12 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full touch-none', FOCUS_RING)}
        style={{ left, top }}
        onPointerDown={(e) => {
          e.preventDefault();
          (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
          setDragging(i);
        }}
        onPointerMove={(e) => {
          if (dragging !== i) return;
          const p = pointAt(e);
          if (p) place(i, p, false);
        }}
        onPointerUp={(e) => {
          if (dragging !== i) return;
          setDragging(null);
          const p = pointAt(e);
          if (p) place(i, p, true);
        }}
        onPointerCancel={() => setDragging(null)}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 10 : 1;
          const d: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
          const move = d[e.key];
          if (!move || !rect) return;
          e.preventDefault();
          const next = nudged(quad, i, move[0], move[1], rect.w, rect.h);
          place(i, next[i], true);
        }}
      >
        <span aria-hidden className="block size-4 rounded-full border-2 border-[var(--ds-canvas)] bg-[var(--ds-ink)] shadow-[shadow:var(--ds-shadow-soft)]" />
      </button>
    );
  };

  const loupe = coarse && dragging !== null && rect && src ? (() => {
    const [x, y] = quad[dragging];
    const bgW = rect.w * ZOOM;
    const bgH = rect.h * ZOOM;
    return (
      <span
        aria-hidden
        className="pointer-events-none absolute overflow-hidden rounded-full border-2 border-[var(--ds-canvas)] shadow-[shadow:var(--ds-shadow-overlay)]"
        style={{
          width: LOUPE,
          height: LOUPE,
          left: rect.x + x * rect.w - LOUPE / 2,
          top: rect.y + y * rect.h - LOUPE - 56,
          backgroundImage: `url("${src}")`,
          backgroundSize: `${bgW}px ${bgH}px`,
          backgroundPosition: `${LOUPE / 2 - x * bgW}px ${LOUPE / 2 - y * bgH}px`,
          backgroundRepeat: 'no-repeat'
        }}
      >
        <span className="absolute left-1/2 top-1/2 block size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--ds-ink)]" />
      </span>
    );
  })() : null;

  const points = rect ? quad.map(([x, y]) => `${x * rect.w},${y * rect.h}`).join(' ') : '';

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        size="lg"
        className={cn(fullScreen && 'h-[var(--app-h,100dvh)] max-h-none w-screen max-w-none overflow-y-auto rounded-none p-4')}
        scrimClassName={fullScreen ? 'p-0' : undefined}
      >
        <DialogTitle className="m-0 text-[17px] font-semibold text-[var(--ds-ink)]">Fix corners · {pageName}</DialogTitle>
        <DialogDescription id={descId} className={cn('m-0 text-[13px] leading-5', MUTED)}>
          Drag each corner onto the page’s corner, or move it with the arrow keys (Shift moves ten).
        </DialogDescription>
        <div className={cn('flex min-h-0 flex-col gap-4', !fullScreen && 'sm:flex-row')}>
          <div ref={stage} className={cn('relative mx-auto w-full min-w-0 max-w-full flex-1 overflow-visible bg-[var(--ds-well)]', RADIUS_CONTROL)}>
            {src ? (
              <div className="relative">
                <img ref={img} src={src} alt={`${pageName}, as photographed`} onLoad={measure} draggable={false} className="block max-h-[60vh] w-full select-none overflow-hidden object-contain" />
                {rect && (
                  <svg className="pointer-events-none absolute" style={{ left: rect.x, top: rect.y }} width={rect.w} height={rect.h} aria-hidden>
                    <polygon points={points} fill="none" stroke="var(--ds-canvas)" strokeWidth="4" />
                    <polygon points={points} fill="none" stroke="var(--ds-ink)" strokeWidth="2" />
                  </svg>
                )}
                {rect && quad.map((_, i) => handle(i))}
                {loupe}
              </div>
            ) : (
              <p className={cn('m-0 p-6 text-[13px]', MUTED)}>The photo is still loading.</p>
            )}
          </div>
          <div className={cn('flex min-w-0 shrink-0 flex-col gap-2', !fullScreen && 'sm:w-40')}>
            <span className={cn('text-[12px] font-medium', MUTED)}>Preview</span>
            <div className={cn('relative aspect-[3/4] w-full max-w-[12rem] overflow-hidden border border-[var(--ds-hairline)] bg-[var(--ds-well)]', RADIUS_CONTROL)}>
              {previewUrl ? <img src={previewUrl} alt={`${pageName}, straightened`} className="absolute inset-0 size-full object-contain" /> : null}
            </div>
          </div>
        </div>
        <p aria-live="polite" className="sr-only">
          {said}
        </p>
        {!valid && <p className="m-0 text-[13px] text-[var(--ds-ink)]">Move the corners onto the page: they cross over, or the page is too small.</p>}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="ghost"
            disabled={!detected}
            onClick={() => {
              if (!detected) return;
              setQuad(detected);
              setSaid('Corners reset to the ones found on the photo.');
              redraw(detected, true);
            }}
          >
            <RotateCcw aria-hidden />
            Reset
          </Button>
          <Button size="sm" variant="ghost" onClick={() => onSave({ asIs: true })}>
            Use the photo as it is
          </Button>
          <Button size="sm" variant="ghost" disabled={!valid} onClick={() => onSave({ geometryOnly: true, quad })}>
            Just crop it
          </Button>
          <span className="ml-auto flex gap-2">
            <Button size="sm" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={!valid}
              onClick={() => onSave(detected && quad.every((p, i) => p[0] === detected[i][0] && p[1] === detected[i][1]) ? { reset: true, quad } : { quad })}
            >
              Done
            </Button>
          </span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
