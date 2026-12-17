// The selected overlay's handles on the page (fn-effects; docs/features/pro-edit.md § Effects for everyone; the first
// piece of PE-STAGE): its box, a move area and four corner handles (44 px targets on touch), with a small bar naming it
// (Remove, Done). A drag previews live (the stage draws the preview doc) and lands as ONE `layer` op on release through
// the B9 transform engine (setBoxEdit: clamped to the page, a locked overlay refused), so one gesture is one Undo. A tap
// that doesn't move (inside a few pixels of slop) lets go, so the next tap reaches the balloons under it. The arrows
// nudge (the page editor's overlay nudge), Delete removes (from anywhere in the editor, not only the focused box), and
// Escape lets go (the page editor's step-back, before the editor closes). The bar sits above the box, else below it,
// else (a box as tall as the page) inside its top corner, so Remove and Done are always on the page.
//
// LAZY: the page editor loads this the first time an overlay is selected, so the transform engine (transform.ts →
// scene.ts) stays out of its first load. Free software only: never editActionFor, never studio.act.

import React, { useEffect, useRef, useState } from 'react';
import { Check, Lock, Trash2 } from 'lucide-react';
import { cn } from '../../../../lib/utils';
import { FOCUS_RING, RADIUS_CONTROL, Z } from '../../../chat/studioDesign';
import { knownLayersOf, type Box, type ComicDoc, type Page } from '../../../../shared/comic/doc';
import { applyOps, type DocOp } from '../../../../shared/comic/ops';
import { PRO_PAGE_LIMITS } from '../../../../shared/comic/limits';
import { moveBox, resizeBox, setBoxEdit, type Handle } from '../../../../shared/comic/editor/transform';
import { layerWord } from '../../../../shared/comic/editor/scene';
import { fromOtherDialog, isEditableTarget } from '../keys';

export interface OverlayHandlesProps {
  /** The stored doc and page. */
  doc: ComicDoc;
  page: Page;
  layerId: string;
  /** The doc as the gesture leaves it (the stage draws it); null when the gesture ends. */
  onPreview: (doc: ComicDoc | null) => void;
  /** One gesture's edit, with its Undo label ("Move rain"). */
  onCommit: (ops: DocOp[], label: string) => void;
  /** Remove the overlay (free; Undo puts it back). */
  onRemove: (id: string, name: string) => void;
  /** Let go of the selection. */
  onDone: () => void;
  /** A refusal in words (a locked overlay). */
  onNotice?: (text: string) => void;
}

const CORNERS: readonly Handle[] = ['nw', 'ne', 'se', 'sw'];
const CORNER_POS: Record<string, string> = { nw: 'left-0 top-0', ne: 'left-full top-0', se: 'left-full top-full', sw: 'left-0 top-full' };
const CORNER_CURSOR: Record<string, string> = { nw: 'cursor-nwse-resize', se: 'cursor-nwse-resize', ne: 'cursor-nesw-resize', sw: 'cursor-nesw-resize' };
const CORNER_WORD: Record<string, string> = { nw: 'top left', ne: 'top right', se: 'bottom right', sw: 'bottom left' };

/** How far (px) a press may wander and still be a tap: a finger's jitter is never a move (nor an Undo entry). */
export const TAP_SLOP_PX = 5;

/** Where the bar goes: above the box, else below it, else inside its top corner (a box as tall as the page, whose
 *  outside edges the stage would clip). */
export const overlayBarPlace = (box: Pick<Box, 'y' | 'h'>): 'above' | 'below' | 'inside' => (box.y >= 0.09 ? 'above' : box.y + box.h <= 0.91 ? 'below' : 'inside');
const BAR_PLACE = { above: 'left-0 bottom-full mb-2', below: 'left-0 top-full mt-2', inside: 'left-2 top-2' } as const;

type Drag = { kind: 'move' | Handle; x: number; y: number; w: number; h: number; from: Box; pointer: number; moved: boolean };

export const OverlayHandles: React.FC<OverlayHandlesProps> = ({ doc, page, layerId, onPreview, onCommit, onRemove, onDone, onNotice }) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [live, setLiveState] = useState<Box | null>(null);
  // The box the gesture is at now (a ref too, so the release reads it even before React re-renders).
  const liveRef = useRef<Box | null>(null);
  const setLive = (b: Box | null) => {
    liveRef.current = b;
    setLiveState(b);
  };
  const layer = knownLayersOf(page).find((l) => l.id === layerId);
  // A gesture in flight ends cleanly if the overlay goes away (Undo, another device).
  useEffect(() => {
    if (!layer && drag.current) {
      drag.current = null;
      setLive(null);
      onPreview(null);
    }
  }, [layer, onPreview]);
  useEffect(() => () => onPreview(null), [onPreview]);
  // Delete or Backspace anywhere in the editor removes the selected overlay (the box itself rarely has focus: a tap on it
  // keeps focus where it was, and the drawer's tiles select without moving focus). Typing, a sheet's own keys and a key
  // the box or a balloon already took are left alone.
  const removeRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== 'Delete' && e.key !== 'Backspace') || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableTarget(e.target) || fromOtherDialog(e.target, rootRef.current)) return;
      const remove = removeRef.current;
      if (!remove) return;
      e.preventDefault();
      remove();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  if (!layer) {
    removeRef.current = null;
    return null;
  }
  const name = layerWord(layer);
  const box = live ?? layer.box;
  const locked = layer.locked === true;
  const lockedNote = (verb: string) => `${name} is locked. Unlock it in Layers to ${verb} it.`;
  removeRef.current = () => (locked ? onNotice?.(lockedNote('remove')) : onRemove(layer.id, name));

  const begin = (kind: Drag['kind']) => (e: React.PointerEvent) => {
    // A locked overlay has no corners; its box still takes a tap (to let go) or says why it won't move.
    if (e.button > 0 || (locked && kind !== 'move')) return;
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    drag.current = { kind, x: e.clientX, y: e.clientY, w: rect.width, h: rect.height, from: layer.box, pointer: e.pointerId, moved: false };
  };
  const moveTo = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointer) return;
    e.preventDefault();
    if (!d.moved) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < TAP_SLOP_PX) return;
      d.moved = true;
    }
    if (locked) return;
    const dx = (e.clientX - d.x) / d.w;
    const dy = (e.clientY - d.y) / d.h;
    const next =
      d.kind === 'move' ? moveBox(d.from, dx, dy) : resizeBox(d.from, d.kind, dx, dy, { minW: PRO_PAGE_LIMITS.boxMin * 4, minH: PRO_PAGE_LIMITS.boxMin * 4, keepAspect: e.shiftKey });
    setLive(next);
    onPreview(applyOps(doc, [{ op: 'layer', pageId: page.id, id: layer.id, patch: { box: next } }]));
  };
  const end = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointer) return;
    drag.current = null;
    const to = liveRef.current;
    setLive(null);
    onPreview(null);
    // A tap on the box lets go of it: the next tap reaches what is under it (a balloon, the art).
    if (!d.moved) {
      if (d.kind === 'move') onDone();
      return;
    }
    if (locked) {
      onNotice?.(lockedNote('move'));
      return;
    }
    if (!to) return;
    const r = setBoxEdit(doc, page, { kind: 'overlay', id: layer.id }, to);
    if (r.ok) onCommit(r.ops, r.label);
  };
  const cancel = () => {
    drag.current = null;
    setLive(null);
    onPreview(null);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onDone();
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      e.stopPropagation();
      removeRef.current?.();
    }
  };

  const pct = (v: number) => `${v * 100}%`;
  const barPlace = overlayBarPlace(box);
  return (
    // data-no-canvas-gesture: a drag on the box or a handle is the overlay's, never the stage's pan or pinch (TouchCanvas).
    <div ref={rootRef} className={cn('pointer-events-none absolute inset-0', Z.chrome)} data-testid="overlay-handles" data-layer={layer.id} data-no-canvas-gesture="">
      <div
        className="absolute"
        style={{ left: pct(box.x), top: pct(box.y), width: pct(box.w), height: pct(box.h), ...(layer.rot ? { transform: `rotate(${layer.rot}deg)` } : {}) }}
      >
        <div
          role="group"
          tabIndex={0}
          aria-label={locked ? `${name}, locked` : `${name}: drag to move, drag a corner to resize. Arrow keys nudge, Delete removes, Escape lets go.`}
          className={cn(
            'pointer-events-auto absolute inset-0 touch-none outline-dashed outline-2 outline-offset-0 outline-[var(--ds-ink)]',
            locked ? 'cursor-default' : 'cursor-move',
            FOCUS_RING
          )}
          onPointerDown={begin('move')}
          onPointerMove={moveTo}
          onPointerUp={end}
          onPointerCancel={cancel}
          onLostPointerCapture={(e) => {
            if (drag.current && e.pointerId === drag.current.pointer) end(e);
          }}
          onKeyDown={onKey}
          data-testid="overlay-move"
        />
        {!locked &&
          CORNERS.map((h) => (
            <span
              key={h}
              role="presentation"
              aria-hidden
              className={cn('pointer-events-auto absolute grid h-6 w-6 -translate-x-1/2 -translate-y-1/2 touch-none place-items-center coarse:h-11 coarse:w-11', CORNER_POS[h], CORNER_CURSOR[h])}
              onPointerDown={begin(h)}
              onPointerMove={moveTo}
              onPointerUp={end}
              onPointerCancel={cancel}
              onLostPointerCapture={(e) => {
                if (drag.current && e.pointerId === drag.current.pointer) end(e);
              }}
              title={`Resize from the ${CORNER_WORD[h]}`}
              data-handle={h}
            >
              <span className="block h-3 w-3 rounded-full border-2 border-[var(--ds-ink)] bg-[var(--ds-surface)] shadow-[shadow:var(--ds-shadow-soft)]" />
            </span>
          ))}
        <div
          className={cn(
            'pointer-events-auto absolute flex max-w-[min(100%,260px)] min-w-max items-center gap-0.5 border border-[var(--ds-hairline)] bg-[var(--ds-surface)] p-0.5 text-[12px] text-[var(--ds-ink)] shadow-[shadow:var(--ds-shadow-soft)]',
            RADIUS_CONTROL,
            BAR_PLACE[barPlace]
          )}
          data-testid="overlay-bar"
          data-place={barPlace}
        >
          {locked && <Lock className="ml-1 h-3.5 w-3.5 shrink-0" aria-hidden />}
          <span className="truncate px-1.5 font-medium">{name}</span>
          {!locked && (
            <button
              type="button"
              className={cn('grid h-8 w-8 place-items-center hover:bg-[var(--ds-hover)] coarse:h-11 coarse:w-11', RADIUS_CONTROL, FOCUS_RING)}
              aria-label={`Remove ${name.toLowerCase()}`}
              onClick={() => onRemove(layer.id, name)}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden />
            </button>
          )}
          <button
            type="button"
            className={cn('grid h-8 w-8 place-items-center hover:bg-[var(--ds-hover)] coarse:h-11 coarse:w-11', RADIUS_CONTROL, FOCUS_RING)}
            aria-label="Done"
            onClick={() => {
              if (locked) onNotice?.(`${name} is locked. Unlock it in Layers to move it.`);
              onDone();
            }}
          >
            <Check className="h-3.5 w-3.5" aria-hidden />
          </button>
        </div>
      </div>
    </div>
  );
};

export default OverlayHandles;
