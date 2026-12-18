// Draw my own layout (VIS-4; docs/features/page-compositions.md § Draw it): Layout mode's "Draw it" tool. Lazy.
//
// A sketch layer over the page (page coordinates, the same layer Layout mode uses). It starts from the page's frames as
// they are, faint, and reads each stroke as it lands (shared/comic/direct/sketch/strokes.ts):
//   a rough box     a new frame, snapped inside the margins and to its neighbours (one gutter between)
//   a line across   splits the frame it crosses
//   a scribble      deletes the frame under it
// Undo takes back the last stroke; Start over starts from a blank page. One finger, a pen or the mouse draws; once a pen
// has been seen fingers don't (palm rejection); a second finger cancels the stroke in progress. fn-feel's moments: a
// stroke that made, split or removed a frame snaps; one the sketch couldn't read (or a refused layout) is a refuse; Use
// this layout commits.
//
// "Use this layout" puts the frames on the page as one Layout mode edit (direct/sketch/layout.ts: LAY's page_frames and
// its page_composition {id: 'custom', by: 'person'}; VIS adds no layout op), with the editor's one Undo. Every panel
// stays in its own frame: each frame shows the number of the panel it keeps (a new one says New). When panels come or
// go the same button says what it will do ("Add a panel", "Remove panel 2"). "Same as page 2" shows softly; the person
// always wins. The strokes stay on this device. Prefer buttons? Layout mode's Split and the panel's numbers do the same.

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Eraser, Undo2, X } from 'lucide-react';
import { cn } from '../../../../lib/utils';
import type { ComicDoc, Page } from '../../../../shared/comic/doc';
import type { EditResult } from '../../../../shared/comic/editor/scene';
import { framesFromSketch, tidyStroke, type Stroke, type StrokePoint } from '../../../../shared/comic/direct/sketch/strokes';
import { sameAsPage, sketchBaseOf, sketchFitOf, sketchLayoutEdit, sketchPageOf, sketchPlanOf } from '../../../../shared/comic/direct/sketch/layout';
import { pageArtAspect } from '../../../../shared/comic/direct/pins';
import { MUTED, OVERLAY, OVERLINE, RADIUS_PANEL } from '../../../chat/studioDesign';
import { announce } from '../../../ds/announce';
import { GhostButton, PrimaryButton } from '../../board/ui';
import { feel } from '../../mobile/feedback';
import type { LayoutPresentation } from '../layoutModeModel';

export interface LayoutSketchProps {
  doc: ComicDoc;
  page: Page;
  /** Layout mode's compose (the page becomes the person's own 'custom' composition). */
  compose: boolean;
  presentation: LayoutPresentation;
  /** Where the sketch's controls go (Layout mode's bar host); null: under the page. */
  barHost: HTMLElement | null;
  /** Layout mode's one commit (an Undo toast names it). */
  onCommit(r: EditResult): void;
  onDone(): void;
  /** The page is drawing: the sketch can't be used yet. */
  waiting?: string;
}

const pct = (n: number) => `${n * 100}%`;
/** A text field keeps its own Ctrl/Cmd+Z (typing is undone there, never a stroke). */
const typingIn = (t: EventTarget | null): boolean => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

export const LayoutSketch: React.FC<LayoutSketchProps> = ({ doc, page, compose, presentation, barHost, onCommit, onDone, waiting }) => {
  const layerRef = useRef<HTMLDivElement>(null);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [blank, setBlank] = useState(false);
  const [aspect, setAspect] = useState(() => pageArtAspect(page));
  const [live, setLive] = useState<Stroke | null>(null);
  const liveRef = useRef<{ id: number; stroke: Stroke } | null>(null);
  const penSeen = useRef(false);
  const touches = useRef(new Set<number>());

  useLayoutEffect(() => {
    const el = layerRef.current;
    if (!el) return;
    const fit = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) setAspect(r.width / r.height);
    };
    fit();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, []);

  const base = useMemo(() => (blank ? [] : sketchBaseOf(doc, page)), [blank, doc, page]);
  const sketchPage = useMemo(() => sketchPageOf(doc, page, aspect), [doc, page, aspect]);
  const result = useMemo(() => framesFromSketch(strokes, sketchPage, base), [strokes, sketchPage, base]);
  const fit = sketchFitOf(page, result.frames);
  // Each frame wears the number of the panel that stays in it (a new frame says New), so "Remove panel 2" reads true.
  const plan = useMemo(() => sketchPlanOf(page, result.frames), [page, result.frames]);
  const tagOf = (i: number): string => {
    const id = plan.ids[i];
    const n = id ? page.panels.find((p) => p.id === id)?.n : undefined;
    return n ? String(n) : 'New';
  };
  const same = useMemo(() => sameAsPage(doc, page, result.frames), [doc, page, result.frames]);
  const changed = strokes.length > 0 || blank;

  // Esc leaves the sketch (not Layout mode); Ctrl/Cmd+Z takes back the last stroke.
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        doneRef.current();
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !typingIn(e.target)) {
        e.preventDefault();
        e.stopPropagation();
        setStrokes((s) => s.slice(0, -1));
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const pointOf = (e: React.PointerEvent): StrokePoint => {
    const r = layerRef.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / (r.width || 1))), y: Math.min(1, Math.max(0, (e.clientY - r.top) / (r.height || 1))) };
  };
  const onDown = (e: React.PointerEvent) => {
    if (waiting) return;
    if (e.pointerType === 'pen') penSeen.current = true;
    if (e.pointerType === 'touch') {
      touches.current.add(e.pointerId);
      if (penSeen.current) return;
      if (touches.current.size > 1) {
        liveRef.current = null;
        setLive(null);
        return;
      }
    }
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    layerRef.current?.setPointerCapture?.(e.pointerId);
    liveRef.current = { id: e.pointerId, stroke: { points: [pointOf(e)], ...(e.pointerType === 'pen' ? { pen: true } : {}) } };
    setLive(liveRef.current.stroke);
  };
  const onMove = (e: React.PointerEvent) => {
    const l = liveRef.current;
    if (!l || l.id !== e.pointerId) return;
    l.stroke = { ...l.stroke, points: [...l.stroke.points, pointOf(e)] };
    setLive(l.stroke);
  };
  const onUp = (e: React.PointerEvent) => {
    touches.current.delete(e.pointerId);
    const l = liveRef.current;
    if (!l || l.id !== e.pointerId) return;
    liveRef.current = null;
    setLive(null);
    if (e.type === 'pointercancel') return;
    const stroke = tidyStroke(l.stroke);
    if (stroke.points.length) setStrokes((s) => [...s, stroke]);
  };

  // Each stroke that did something is said (politely), with the count. fn-feel: a new stroke that became, split or
  // removed a frame catches into place (snap); one the sketch could not read is a refuse (a nudge, nothing changed).
  const said = useRef({ used: 0, strokes: 0 });
  useEffect(() => {
    const was = said.current;
    said.current = { used: result.used.length, strokes: strokes.length };
    if (strokes.length > was.strokes) feel(result.used.length > was.used ? 'snap' : 'refuse', layerRef.current);
    if (result.used.length === was.used) return;
    const n = result.frames.length;
    announce(`${n} ${n === 1 ? 'panel' : 'panels'} drawn.${result.notes.length ? ` ${result.notes.join(' ')}` : ''}`);
  }, [result]); // eslint-disable-line react-hooks/exhaustive-deps

  // A refused layout (a panel's lines would pass the cap, a locked frame) says why here: the sketch stays open.
  const [refused, setRefused] = useState('');
  useEffect(() => setRefused(''), [strokes, blank]);
  const use = useCallback(() => {
    const r = sketchLayoutEdit(doc, page, result.frames, { fit: true, compose });
    if (r.ok === false) {
      setRefused(r.reason);
      announce(r.reason);
      feel('refuse', layerRef.current);
      return;
    }
    onCommit(r);
    // A free edit saved: the page settles under its new frames (the stage the editor's undo and redo settle too).
    feel('commit', layerRef.current?.closest('[data-moment-stage]') ?? layerRef.current?.parentElement);
    onDone();
  }, [doc, page, result.frames, compose, onCommit, onDone]);

  const n = result.frames.length;
  const useLabel = !n ? 'Draw a panel first' : fit.kind === 'same' ? 'Use this layout · free' : `${fit.label} · free`;
  const bar = (
    <div
      className={cn('pointer-events-auto flex min-w-0 flex-col gap-2 p-3', OVERLAY, RADIUS_PANEL, presentation === 'popover' ? 'absolute right-2 top-2 w-[min(20rem,calc(100%-16px))]' : 'w-full')}
      data-testid="layout-sketch-bar"
      role="group"
      aria-label="Draw your layout"
    >
      <div className="flex min-w-0 items-center gap-2">
        <h3 className={cn('m-0 min-w-0 flex-1 truncate', OVERLINE)}>Draw it · page {page.n}</h3>
        <button type="button" aria-label="Stop drawing (keep the layout as it was)" onClick={onDone} className="tap-target grid h-7 w-7 shrink-0 place-items-center rounded-full text-[var(--ds-muted)] hover:bg-[var(--ds-hover)] coarse:h-11 coarse:w-11">
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
      <p className={cn('m-0 text-[12px] leading-snug', MUTED)}>Draw rough boxes for panels. A line across a panel splits it; a scribble removes it.</p>
      <p className="m-0 text-[12px] leading-snug text-[var(--ds-ink)]" data-testid="layout-sketch-count">
        {n} {n === 1 ? 'panel' : 'panels'}
        {n && fit.kind !== 'same' && n !== page.panels.length ? ` · page ${page.n} has ${page.panels.length}` : ''}
        {same !== null && changed ? ` · Same as page ${same}` : ''}
      </p>
      {(result.notes.length > 0 || waiting || refused) && (
        <p role="status" className={cn('m-0 text-[12px] leading-snug [overflow-wrap:anywhere]', refused ? 'text-[var(--ds-ink)]' : MUTED)} data-testid="layout-sketch-note">
          {waiting ?? (refused || result.notes.join(' '))}
        </p>
      )}
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <GhostButton size="sm" className="coarse:min-h-11" disabled={!strokes.length} onClick={() => setStrokes((s) => s.slice(0, -1))} data-testid="layout-sketch-undo">
          <Undo2 className="h-3.5 w-3.5" aria-hidden /> Undo
        </GhostButton>
        <GhostButton
          size="sm"
          className="coarse:min-h-11"
          disabled={blank && !strokes.length}
          onClick={() => {
            setStrokes([]);
            setBlank(true);
            announce('A blank page: draw your panels.');
          }}
          data-testid="layout-sketch-clear"
        >
          <Eraser className="h-3.5 w-3.5" aria-hidden /> Start over
        </GhostButton>
        <span className="flex-1" />
        <PrimaryButton size="sm" className="coarse:min-h-11" disabled={!n || !changed || !!waiting} onClick={use} data-testid="layout-sketch-use">
          {useLabel}
        </PrimaryButton>
      </div>
      <p className={cn('m-0 text-[11.5px] leading-snug', MUTED)}>Prefer buttons? Leave the sketch and use Split and the panel’s numbers.</p>
    </div>
  );

  const shown = live ? [...strokes, live] : strokes;
  return (
    <>
      <div
        ref={layerRef}
        className="absolute inset-0 touch-none"
        style={{ cursor: 'crosshair' }}
        role="img"
        aria-label={`Layout sketch for page ${page.n}: ${n} ${n === 1 ? 'panel' : 'panels'}. Draw with a finger, a pen or the mouse.`}
        data-testid="layout-sketch"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      >
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-[var(--ds-surface)] opacity-60" />
        {result.frames.map((f, i) => (
          <div
            key={i}
            aria-hidden
            className="pointer-events-none absolute border-2 border-[var(--ds-ink)] bg-[var(--ds-surface)]"
            style={{ left: pct(f.x), top: pct(f.y), width: pct(f.w), height: pct(f.h), opacity: 0.85 }}
            data-testid="layout-sketch-frame"
          >
            <span className="absolute left-1 top-1 text-[11px] font-semibold tabular-nums text-[var(--ds-ink)]">{tagOf(i)}</span>
          </div>
        ))}
        <svg aria-hidden className="pointer-events-none absolute inset-0 h-full w-full text-[var(--ds-ink)]" viewBox="0 0 1 1" preserveAspectRatio="none">
          {shown.map((s, i) => (
            <polyline
              key={i}
              points={s.points.map((p) => `${p.x},${p.y}`).join(' ')}
              fill="none"
              stroke="currentColor"
              strokeWidth={2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
              opacity={s === live ? 0.9 : 0.45}
            />
          ))}
        </svg>
      </div>
      {barHost ? createPortal(<div className={cn(presentation === 'popover' ? 'pointer-events-none absolute inset-0' : 'flex min-h-0 min-w-0 flex-col')}>{bar}</div>, barHost) : <div className="pointer-events-none absolute inset-x-0 top-full mt-2 flex justify-center">{bar}</div>}
    </>
  );
};

export default LayoutSketch;
