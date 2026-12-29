// Layout mode's handles on the page (LAY-3; docs/features/pro-edit.md § Layout mode): the lines between pictures as grab
// pills (sliders: "Line between pictures 1 and 2, 48% from the left"), a round tilt handle on the chosen line (a slant),
// corner handles on the chosen panel, one named button per panel ("Panel 2, tall, right side") and drawing a new panel on
// empty paper, snapped (shared editor/snap.ts).
//
// Every gesture previews live (onPreview) and lands as ONE edit on release (onCommit: one Undo). Keys: Tab walks the
// lines, then the panels; arrows move 1 % (Shift 5 %); Enter on a line switches its arrows to the tilt, on a panel cycles
// its corner handles (none = arrows move the panel); Esc steps back, then leaves Layout mode. Pointer events only (one
// finger, a pen or a mouse); a gesture never pans the page (the stage's one-finger pan is off in Layout mode).
//
// Stacking is DOM order only (no z-index): the panels' bodies, then the lines, then the panel buttons and the chosen
// panel's corners — so Tab reaches the lines before the panels, as the brief asks.
//
// Handles keep their screen size under a pinch: each one is scaled by 1 / the stage's zoom (useZoom, as BalloonLayer
// does), so a 44 px pill (56 px for kids) stays 44 px on screen and its hit area with it.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '../../../lib/utils';
import type { Box, ComicDoc, Page } from '../../../shared/comic/doc';
import { EDITOR_LIMITS } from '../../../shared/comic/limits';
import { addFrameEdit, GUTTER_DETENTS, moveFrameEdit, resizeFrameEdit } from '../../../shared/comic/editor/frames';
import { frameSpeech, gutterSpeech, gutterValue, handEdit, handGutterDragEdit, slantGutterEdit, type HandGutter } from '../../../shared/comic/editor/handLayout';
import type { EditResult } from '../../../shared/comic/editor/scene';
import { buildScene } from '../../../shared/comic/editor/scene';
import { snapBox, snapTargets, snapThreshold } from '../../../shared/comic/editor/snap';
import type { Handle } from '../../../shared/comic/editor/transform';
import { FOCUS_RING } from '../../chat/studioDesign';
import { useZoom } from '../mobile/touch/TouchCanvas';
import { arrowDelta, gutterKeyDelta, handlePx, handleWord, keyStep, nextFrameHandle, pillSpots } from './layoutModeModel';

export interface FrameHandlesProps {
  doc: ComicDoc;
  page: Page;
  /** Each panel's straight frame (page panel order). */
  boxes: Box[];
  gutters: HandGutter[];
  kids: boolean;
  rtl: boolean;
  /** Mark a page without a layout as the person's own when its frames change (cells pages on). */
  compose: boolean;
  selectedId: string | null;
  onSelect(id: string | null): void;
  handle: Handle | undefined;
  onHandle(h: Handle | undefined): void;
  /** One gesture or key press: one edit (refusals come here too, to be said). */
  onCommit(r: EditResult): void;
  /** The page as a gesture would leave it, live; null when the gesture ends. */
  onPreview(r: EditResult | null, panelId?: string): void;
  onLeave(): void;
  /** The page is drawing: the handles show but wait. */
  waiting?: string;
  /** The page under this already numbers its panels (the plan's sketch): the panel buttons keep their place, unseen. */
  numbered?: boolean;
}

const pct = (v: number) => `${(v * 100).toFixed(3)}%`;
const gutterKey = (g: Pick<HandGutter, 'axis' | 'before' | 'after'>) => `${g.axis}:${g.before.join(',')}|${g.after.join(',')}`;
/** Where a line sits at cross position s (its slant pivots at the page's middle). */
const lineAt = (g: HandGutter, s: number) => g.at + g.k * (s - 0.5);

type Drag =
  | { kind: 'gutter'; key: string; g: HandGutter; x0: number; y0: number; last: EditResult | null }
  | { kind: 'tilt'; key: string; g: HandGutter; last: EditResult | null }
  | { kind: 'corner'; id: string; h: Handle; x0: number; y0: number; last: EditResult | null }
  | { kind: 'draw'; x0: number; y0: number; box: Box | null };

export const FrameHandles: React.FC<FrameHandlesProps> = ({
  doc,
  page,
  boxes,
  gutters,
  kids,
  rtl,
  compose,
  selectedId,
  onSelect,
  handle,
  onHandle,
  onCommit,
  onPreview,
  onLeave,
  waiting,
  numbered
}) => {
  const layerRef = useRef<HTMLDivElement>(null);
  const buttons = useRef<Record<string, HTMLButtonElement | null>>({});
  const drag = useRef<Drag | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [drawBox, setDrawBox] = useState<Box | null>(null);
  const [tiltKey, setTiltKey] = useState<string | null>(null);
  const [activeGutter, setActiveGutter] = useState<string | null>(null);
  const size = handlePx(kids);
  const half = size / 2;
  // The stage's pinch zoom: handles divide it back out so they stay the same size on screen.
  const zoom = useZoom().scale;
  const zs = zoom > 0 ? zoom : 1;
  const unzoom: React.CSSProperties | undefined = zs !== 1 ? { transform: `scale(${1 / zs})` } : undefined;
  // A panel's button sits just inside its top-left corner, clear of the corner handles (they reach `half` px past a
  // corner on screen) and of the line pills on its top and left edges, so a tap on the button never grabs a corner.
  const frameInset = (half + 2) / zs;
  // In a panel too small for that (a phone's), the button sits in its middle, as far from every line as it can be.
  const place = (b: Box) =>
    ({
      '--x': `calc(${pct(b.x)} + ${frameInset}px)`,
      '--y': `calc(${pct(b.y)} + ${frameInset}px)`,
      '--mid-x': `calc(${pct(b.x + b.w / 2)} - ${half / zs}px)`,
      '--mid-y': `calc(${pct(b.y + b.h / 2)} - ${half / zs}px)`
    }) as React.CSSProperties;
  // The page's own size (a pinch scales it without changing it), for keeping the lines' pills apart on a small one.
  const [paper, setPaper] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = layerRef.current;
    if (!el) return;
    const measure = () => setPaper((was) => (was.width === el.clientWidth && was.height === el.clientHeight ? was : { width: el.clientWidth, height: el.clientHeight }));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  // Settled between gestures: while a line is dragged no pill moves along its line under the finger.
  const settled = useRef<Record<string, number>>({});
  const spots = useMemo(() => {
    if (dragging) return settled.current;
    const at = pillSpots(gutters, { width: paper.width * zs, height: paper.height * zs }, size);
    return Object.fromEntries(gutters.map((g, i) => [gutterKey(g), at[i]]));
  }, [gutters, paper, zs, size, dragging]);
  useEffect(() => {
    settled.current = spots;
  }, [spots]);
  const opts = { compose };
  const ids = page.panels.map((p) => p.id);
  const selIndex = selectedId ? ids.indexOf(selectedId) : -1;
  const selBox = selIndex >= 0 ? boxes[selIndex] : undefined;

  const at = (e: { clientX: number; clientY: number }) => {
    const r = layerRef.current?.getBoundingClientRect();
    if (!r || r.width <= 0 || r.height <= 0) return { x: 0, y: 0, w: 1, h: 1 };
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, w: r.width, h: r.height };
  };

  // Snapping a new frame's corners (frames snap to margins, gutters and other frames).
  const targets = useMemo(() => {
    try {
      return snapTargets(buildScene(doc, page), page, { kind: 'frame', id: '__new_frame' });
    } catch {
      return null;
    }
  }, [doc, page]);
  const snapPoint = (x: number, y: number, w: number, h: number) => {
    if (!targets) return { x, y };
    const s = snapBox({ x, y, w: 0, h: 0 }, targets, snapThreshold(w, h));
    return { x: x + s.dx, y: y + s.dy };
  };

  const gutterEdit = (g: HandGutter, delta: number, detents: boolean) => handGutterDragEdit(doc, page, g, delta, { ...opts, detents });
  const tiltEdit = (g: HandGutter, tilt: number) => slantGutterEdit(doc, page, g, tilt, opts);
  const cornerEdit = (id: string, h: Handle, dx: number, dy: number) => handEdit(doc, page, (d, p) => resizeFrameEdit(d, p, id, h, dx, dy), opts);
  const moveEdit = (id: string, to: Box) => handEdit(doc, page, (d, p) => moveFrameEdit(d, p, id, to), opts);

  const start = (e: React.PointerEvent, d: Drag) => {
    if (waiting) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    } catch {
      /* capture is a nicety */
    }
    drag.current = d;
    setDragging(d.kind === 'gutter' || d.kind === 'tilt' ? d.key : d.kind === 'corner' ? `corner:${d.h}` : 'draw');
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = at(e);
    if (d.kind === 'gutter') {
      const delta = d.g.axis === 'x' ? p.x - d.x0 : p.y - d.y0;
      d.last = gutterEdit(d.g, delta, true);
      onPreview(d.last.ok ? d.last : null);
    } else if (d.kind === 'tilt') {
      const g = d.g;
      const s = g.axis === 'x' ? p.y : p.x;
      const along = g.axis === 'x' ? p.x : p.y;
      const lever = s - 0.5;
      if (Math.abs(lever) < 0.05) return;
      const k = (along - g.at) / lever;
      d.last = tiltEdit(g, k * (g.to - g.from));
      onPreview(d.last.ok ? d.last : null);
    } else if (d.kind === 'corner') {
      d.last = cornerEdit(d.id, d.h, p.x - d.x0, p.y - d.y0);
      onPreview(d.last.ok ? d.last : null, d.id);
    } else {
      const a = snapPoint(d.x0, d.y0, p.w, p.h);
      const b = snapPoint(Math.min(1, Math.max(0, p.x)), Math.min(1, Math.max(0, p.y)), p.w, p.h);
      const box = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
      d.box = box;
      setDrawBox(box);
    }
  };
  const end = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    setDragging(null);
    onPreview(null);
    try {
      (e.currentTarget as Element).releasePointerCapture?.(e.pointerId);
    } catch {
      /* already released */
    }
    if (d.kind === 'draw') {
      setDrawBox(null);
      const box = d.box;
      // A tap on empty paper only clears the pick; a drawn rectangle big enough becomes a panel.
      if (!box || box.w < EDITOR_LIMITS.frameMin || box.h < EDITOR_LIMITS.frameMin) {
        if (!box || (box.w < 0.01 && box.h < 0.01)) onSelect(null);
        return;
      }
      onCommit(handEdit(doc, page, (dd, pp) => addFrameEdit(dd, pp, box), opts));
      return;
    }
    if (d.last) onCommit(d.last);
  };
  const cancel = () => {
    drag.current = null;
    setDragging(null);
    setDrawBox(null);
    onPreview(null);
  };
  const pointer = { onPointerMove: move, onPointerUp: end, onPointerCancel: cancel, onLostPointerCapture: () => drag.current && cancel() };

  const gutterKeys = (g: HandGutter, key: string) => (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (tiltKey === key) setTiltKey(null);
      else onLeave();
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setTiltKey((t) => (t === key ? null : key));
      return;
    }
    if (waiting) return;
    if (tiltKey === key) {
      const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      if (!dir) return;
      e.preventDefault();
      e.stopPropagation();
      onCommit(tiltEdit(g, g.tilt + dir * keyStep(e.shiftKey)));
      return;
    }
    const delta = gutterKeyDelta(e.key, e.shiftKey, g.axis);
    if (delta === null) return;
    e.preventDefault();
    e.stopPropagation();
    onCommit(gutterEdit(g, delta, false));
  };

  const frameKeys = (id: string, box: Box) => (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (selectedId === id && handle) onHandle(undefined);
      else onLeave();
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (selectedId !== id) {
        onSelect(id);
        onHandle(undefined);
      } else onHandle(nextFrameHandle(handle));
      return;
    }
    const d = arrowDelta(e.key, e.shiftKey);
    if (!d || waiting) return;
    e.preventDefault();
    e.stopPropagation();
    if (selectedId !== id) onSelect(id);
    if (selectedId === id && handle) onCommit(cornerEdit(id, handle, d.dx, d.dy));
    else onCommit(moveEdit(id, { ...box, x: box.x + d.dx, y: box.y + d.dy }));
  };

  const ticksFor = (g: HandGutter): number[] => {
    // Where the detents sit for this line (⅓, ½, ⅔ of the room its pictures share), page units along its axis.
    const span = (b: Box) => (g.axis === 'x' ? { s: b.x, e: b.x + b.w } : { s: b.y, e: b.y + b.h });
    const before = g.before.map((id) => boxes[ids.indexOf(id)]).filter(Boolean);
    const after = g.after.map((id) => boxes[ids.indexOf(id)]).filter(Boolean);
    if (!before.length || !after.length) return [];
    const s0 = Math.min(...before.map((b) => span(b).s));
    const e1 = Math.max(...after.map((b) => span(b).e));
    const content = e1 - s0 - g.gap;
    return content > 0 ? GUTTER_DETENTS.map((t) => s0 + t * content + g.gap / 2) : [];
  };

  const knob = cn('pointer-events-none block border border-[var(--ds-ink)] bg-[var(--ds-raised)] shadow-[shadow:var(--ds-shadow-soft)]');

  return (
    <div
      ref={layerRef}
      className={cn('absolute inset-0 touch-none select-none', waiting && 'cursor-wait')}
      data-testid="layout-handles"
      data-kids={kids || undefined}
      // A quick second tap on a panel picks it again, never zooms the page (two fingers still pinch).
      data-no-canvas-gesture=""
      // Empty paper: draw a new panel (a tap clears the pick).
      onPointerDown={(e) => {
        if (e.target !== e.currentTarget || e.button > 0) return;
        const p = at(e);
        start(e, { kind: 'draw', x0: p.x, y0: p.y, box: null });
      }}
      {...pointer}
    >
      {/* The panels' bodies: a tap picks one (no tab stop; its button comes after the lines). */}
      {boxes.map((b, i) => (
        <div
          key={`body-${ids[i]}`}
          aria-hidden
          data-testid="layout-frame"
          data-panel={ids[i]}
          data-selected={ids[i] === selectedId || undefined}
          className={cn('absolute cursor-pointer', ids[i] === selectedId ? 'outline outline-2 outline-[var(--ds-accent)]' : 'hover:outline hover:outline-1 hover:outline-[var(--ds-ink)]')}
          style={{ left: pct(b.x), top: pct(b.y), width: pct(b.w), height: pct(b.h) }}
          onPointerDown={(e) => {
            e.stopPropagation();
            onSelect(ids[i]);
            if (ids[i] !== selectedId) onHandle(undefined);
          }}
          // The arrow keys then move the panel just picked.
          onClick={() => buttons.current[ids[i]]?.focus({ preventScroll: true })}
        />
      ))}

      {/* The lines (hairlines; a detent's tick while one is dragged). */}
      <svg aria-hidden className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none">
        {gutters.map((g) => {
          const key = gutterKey(g);
          const on = dragging === key || activeGutter === key || tiltKey === key;
          const [x1, y1, x2, y2] = g.axis === 'x' ? [lineAt(g, g.from), g.from, lineAt(g, g.to), g.to] : [g.from, lineAt(g, g.from), g.to, lineAt(g, g.to)];
          return (
            <g key={key} data-gutter-line={key}>
              <line
                x1={x1 * 100}
                y1={y1 * 100}
                x2={x2 * 100}
                y2={y2 * 100}
                vectorEffect="non-scaling-stroke"
                strokeWidth={on ? 2 : 1}
                className={on ? 'stroke-[var(--ds-accent)]' : 'stroke-none'}
              />
              {dragging === key &&
                ticksFor(g).map((t) => {
                  const m = (g.from + g.to) / 2;
                  const [tx, ty] = g.axis === 'x' ? [t + g.k * (m - 0.5), m] : [m, t + g.k * (m - 0.5)];
                  return g.axis === 'x' ? (
                    <line key={t} x1={tx * 100} y1={(ty - 0.02) * 100} x2={tx * 100} y2={(ty + 0.02) * 100} vectorEffect="non-scaling-stroke" strokeWidth={1} className="stroke-[var(--ds-ink)]" data-testid="layout-detent" />
                  ) : (
                    <line key={t} x1={(tx - 0.02) * 100} y1={ty * 100} x2={(tx + 0.02) * 100} y2={ty * 100} vectorEffect="non-scaling-stroke" strokeWidth={1} className="stroke-[var(--ds-ink)]" data-testid="layout-detent" />
                  );
                })}
            </g>
          );
        })}
        {drawBox && (
          <rect x={drawBox.x * 100} y={drawBox.y * 100} width={drawBox.w * 100} height={drawBox.h * 100} vectorEffect="non-scaling-stroke" strokeWidth={1.5} strokeDasharray="4 3" className="fill-none stroke-[var(--ds-accent)]" data-testid="layout-draw-box" />
        )}
      </svg>

      {/* The lines' grab pills: sliders, first in the tab order. */}
      {gutters.map((g) => {
        const key = gutterKey(g);
        const s = spots[key] ?? (g.from + g.to) / 2;
        const cx = g.axis === 'x' ? lineAt(g, s) : s;
        const cy = g.axis === 'x' ? s : lineAt(g, s);
        const speech = gutterSpeech(page, g, { rtl, kids });
        const tilting = tiltKey === key;
        return (
          <div
            key={`pill-${key}`}
            role="slider"
            tabIndex={0}
            aria-label={tilting ? `${speech}. Tilt` : speech}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={gutterValue(g, rtl)}
            aria-valuetext={speech}
            aria-orientation={g.axis === 'x' ? 'horizontal' : 'vertical'}
            aria-disabled={waiting ? true : undefined}
            title={waiting}
            data-testid="layout-gutter"
            data-gutter={key}
            data-tilting={tilting || undefined}
            className={cn('absolute flex items-center justify-center rounded-full', FOCUS_RING, g.axis === 'x' ? 'cursor-ew-resize' : 'cursor-ns-resize')}
            style={{ left: `calc(${pct(cx)} - ${half}px)`, top: `calc(${pct(cy)} - ${half}px)`, width: size, height: size, ...unzoom }}
            onFocus={() => setActiveGutter(key)}
            onBlur={() => setActiveGutter((k) => (k === key ? null : k))}
            onMouseEnter={() => setActiveGutter(key)}
            onMouseLeave={() => setActiveGutter((k) => (k === key && document.activeElement?.getAttribute('data-gutter') !== key ? null : k))}
            onPointerDown={(e) => {
              const p = at(e);
              setActiveGutter(key);
              start(e, { kind: 'gutter', key, g, x0: p.x, y0: p.y, last: null });
            }}
            onKeyDown={gutterKeys(g, key)}
          >
            <span
              aria-hidden
              className={cn(knob, 'rounded-full', kids ? 'h-7 w-7' : g.axis === 'x' ? 'h-8 w-2.5' : 'h-2.5 w-8', tilting && 'outline outline-2 outline-[var(--ds-accent)]')}
              style={!kids && g.k ? { transform: `rotate(${(Math.atan(g.k) * 180) / Math.PI * (g.axis === 'x' ? -1 : 1)}deg)` } : undefined}
            />
          </div>
        );
      })}

      {/* The chosen line's tilt handle (a slant): round, at the line's far end. */}
      {gutters
        .filter((g) => gutterKey(g) === activeGutter || gutterKey(g) === tiltKey || dragging === gutterKey(g))
        .slice(0, 1)
        .map((g) => {
          const key = gutterKey(g);
          const s = g.to - Math.min(0.06, (g.to - g.from) / 4);
          const cx = g.axis === 'x' ? lineAt(g, s) : s;
          const cy = g.axis === 'x' ? s : lineAt(g, s);
          return (
            <div
              key={`tilt-${key}`}
              aria-hidden
              data-testid="layout-tilt"
              className="absolute flex cursor-grab items-center justify-center rounded-full"
              style={{ left: `calc(${pct(cx)} - ${half}px)`, top: `calc(${pct(cy)} - ${half}px)`, width: size, height: size, ...unzoom }}
              onMouseEnter={() => setActiveGutter(key)}
              onPointerDown={(e) => start(e, { kind: 'tilt', key, g, last: null })}
            >
              <span aria-hidden className={cn(knob, 'h-4 w-4 rounded-full', kids && 'h-6 w-6')} />
            </div>
          );
        })}

      {/* One named button per panel (after the lines in the tab order), for the keyboard and screen readers. A tap goes
          through it to the panel or the line below, so in a small panel it never covers a line's pill. */}
      {boxes.map((b, i) => {
        const id = ids[i];
        const speech = frameSpeech(doc, page, id, b, { kids });
        const sel = id === selectedId;
        return (
          <button
            key={`frame-${id}`}
            ref={(el) => {
              buttons.current[id] = el;
            }}
            type="button"
            aria-label={sel && handle ? `${speech}. ${handleWord(handle)}` : speech}
            aria-pressed={sel}
            aria-disabled={waiting ? true : undefined}
            title={waiting}
            data-testid="layout-frame-button"
            data-panel={id}
            data-hit-exempt="the panel under it takes the tap, all of it"
            className={cn(
              'absolute left-[min(var(--x),var(--mid-x))] top-[min(var(--y),var(--mid-y))] pointer-events-none flex items-center justify-center rounded-full',
              FOCUS_RING
            )}
            style={{ ...place(b), width: size, height: size, ...(unzoom ? { ...unzoom, transformOrigin: 'top left' } : {}) }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => {
              onSelect(id);
              if (!sel) onHandle(undefined);
            }}
            onFocus={() => {
              if (!sel) {
                onSelect(id);
                onHandle(undefined);
              }
            }}
            onKeyDown={frameKeys(id, b)}
          >
            {/* The target keeps its size; what shows is small, so it doesn't sit on the picture or its words. */}
            {!numbered && (
              <span
                className={cn(
                  'flex items-center justify-center rounded-full border bg-[var(--ds-raised)] font-semibold tabular-nums text-[var(--ds-ink)]',
                  kids ? 'h-9 w-9 text-[15px]' : 'h-6 w-6 text-[12px]',
                  sel ? 'border-[var(--ds-accent)]' : 'border-[var(--ds-hairline)]'
                )}
              >
                {page.panels[i]?.n}
              </span>
            )}
          </button>
        );
      })}

      {/* The chosen panel's corners. */}
      {selBox &&
        (['nw', 'ne', 'se', 'sw'] as const).map((h) => {
          const x = h.includes('w') ? selBox.x : selBox.x + selBox.w;
          const y = h.includes('n') ? selBox.y : selBox.y + selBox.h;
          return (
            <div
              key={`corner-${h}`}
              aria-hidden
              data-testid="layout-corner"
              data-handle={h}
              data-active={handle === h || undefined}
              className={cn('absolute flex items-center justify-center', h === 'nw' || h === 'se' ? 'cursor-nwse-resize' : 'cursor-nesw-resize', kids && 'rounded-full')}
              style={{ left: `calc(${pct(x)} - ${half}px)`, top: `calc(${pct(y)} - ${half}px)`, width: size, height: size, ...unzoom }}
              onPointerDown={(e) => {
                const p = at(e);
                onHandle(h);
                start(e, { kind: 'corner', id: selectedId!, h, x0: p.x, y0: p.y, last: null });
              }}
            >
              <span aria-hidden className={cn(knob, kids ? 'h-6 w-6 rounded-full' : 'h-3 w-3', handle === h && 'bg-[var(--ds-accent)]')} />
            </div>
          );
        })}
    </div>
  );
};

export default FrameHandles;
