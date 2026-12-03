// A box on a page photo, adjusted by touch, pointer or keys: four corner handles (44 px targets on coarse pointers), the
// box itself drags to move it, arrows move it, Shift + arrows resize it (Alt for a finer step). The box is per-mille of
// the image. `onChange` follows every move (the drawn box), `onCommit` runs once on release: when the pointer lifts, or
// when the arrow keys stop (on key up, a moment after the last press, or when the box loses focus), never on every
// press, so holding an arrow makes one patch and one build. `frameRef` is the box's own element (where a FLIP starts).

import React, { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { Box1000 } from '../../../shared/comic/handmade/types';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, RADIUS_CONTROL } from '../../chat/studioDesign';
import { dragCorner, nudgeBox } from './castModel';

export interface BoxEditorProps {
  box: Box1000;
  /** What the box holds, for its label ("Pip", "Person 1"). */
  label: string;
  /** The box's tint (a hueChip class), so it matches its card. */
  tint?: string;
  coarse?: boolean;
  onChange?(box: Box1000): void;
  onCommit(box: Box1000): void;
  className?: string;
  /** Focus the box when it appears (a figure just chosen with the keyboard keeps its place). */
  autoFocus?: boolean;
  /** The box's frame element. */
  frameRef?: React.Ref<HTMLDivElement | null>;
}

/** Keys pressed this long apart are one gesture (an auto-repeat runs at about 30 ms). */
const KEY_SETTLE_MS = 400;

const CORNERS = [0, 1, 2, 3] as const;
const CORNER_NAMES = ['top left', 'top right', 'bottom right', 'bottom left'];

/** The box over its image (the parent is the positioned image frame). */
export function BoxEditor({ box, label, tint, coarse, onChange, onCommit, className, autoFocus, frameRef }: BoxEditorProps) {
  const [live, setLive] = useState<Box1000>(box);
  const liveRef = useRef(live);
  liveRef.current = live;
  const frame = useRef<HTMLDivElement>(null);
  useImperativeHandle(frameRef, () => frame.current, []);
  const moveButton = useRef<HTMLButtonElement>(null);
  const drag = useRef<{ kind: 'move' | (typeof CORNERS)[number]; start: [number, number]; from: Box1000 } | null>(null);
  const [announce, setAnnounce] = useState('');
  useEffect(() => setLive(box), [box]);
  useEffect(() => {
    if (autoFocus) moveButton.current?.focus({ preventScroll: true });
  }, [autoFocus]);

  // Keys: the box follows every press; the commit waits until the presses stop.
  const keyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const keyed = useRef(false);
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;
  const settleKeys = useCallback(() => {
    if (keyTimer.current) clearTimeout(keyTimer.current);
    keyTimer.current = null;
    if (!keyed.current) return;
    keyed.current = false;
    onCommitRef.current(liveRef.current);
  }, []);
  useEffect(() => () => settleKeys(), [settleKeys]);

  const toMille = (e: React.PointerEvent): [number, number] => {
    const parent = frame.current?.parentElement?.getBoundingClientRect();
    if (!parent || !parent.width || !parent.height) return [0, 0];
    return [((e.clientX - parent.left) / parent.width) * 1000, ((e.clientY - parent.top) / parent.height) * 1000];
  };
  const set = useCallback(
    (b: Box1000) => {
      setLive(b);
      onChange?.(b);
    },
    [onChange]
  );

  const down = (kind: 'move' | (typeof CORNERS)[number]) => (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    drag.current = { kind, start: toMille(e), from: liveRef.current };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const [px, py] = toMille(e);
    if (d.kind === 'move') set(nudgeBox(d.from, { dx: px - d.start[0], dy: py - d.start[1] }));
    else set(dragCorner(d.from, d.kind, px, py));
  };
  const up = () => {
    if (!drag.current) return;
    drag.current = null;
    onCommit(liveRef.current);
  };

  const onKey = (e: React.KeyboardEvent) => {
    const step = e.altKey ? 4 : e.ctrlKey || e.metaKey ? 50 : 15;
    const k = e.key;
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(k)) return;
    e.preventDefault();
    const dx = k === 'ArrowLeft' ? -step : k === 'ArrowRight' ? step : 0;
    const dy = k === 'ArrowUp' ? -step : k === 'ArrowDown' ? step : 0;
    const next = e.shiftKey ? nudgeBox(liveRef.current, { dw: dx, dh: dy }) : nudgeBox(liveRef.current, { dx, dy });
    set(next);
    keyed.current = true;
    if (keyTimer.current) clearTimeout(keyTimer.current);
    keyTimer.current = setTimeout(settleKeys, KEY_SETTLE_MS);
    setAnnounce(e.shiftKey ? `${label}: ${Math.round(next[2] / 10)} by ${Math.round(next[3] / 10)} percent of the page` : `${label} moved`);
  };
  const onKeyUp = (e: React.KeyboardEvent) => {
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) settleKeys();
  };

  const [x, y, w, h] = live;
  const handle = coarse ? 'size-11' : 'size-6';
  return (
    <div
      ref={frame}
      className={cn('absolute touch-none', className)}
      style={{ left: `${x / 10}%`, top: `${y / 10}%`, width: `${w / 10}%`, height: `${h / 10}%` }}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
    >
      <button
        ref={moveButton}
        type="button"
        aria-label={`${label}: drag to move, arrows to move, Shift and arrows to resize`}
        className={cn('absolute inset-0 cursor-move border-2 border-[var(--ds-ink)] bg-transparent', RADIUS_CONTROL, FOCUS_RING)}
        onPointerDown={down('move')}
        onKeyDown={onKey}
        onKeyUp={onKeyUp}
        onBlur={settleKeys}
      >
        {tint && <span aria-hidden className={cn('absolute inset-0 opacity-40', RADIUS_CONTROL, tint)} />}
      </button>
      {CORNERS.map((c) => (
        <span
          key={c}
          role="presentation"
          aria-hidden
          data-corner={CORNER_NAMES[c]}
          onPointerDown={down(c)}
          className={cn(
            'absolute flex items-center justify-center',
            handle,
            c === 0 && '-left-3 -top-3',
            c === 1 && '-right-3 -top-3',
            c === 2 && '-bottom-3 -right-3',
            c === 3 && '-bottom-3 -left-3',
            coarse && c === 0 && '-left-5 -top-5',
            coarse && c === 1 && '-right-5 -top-5',
            coarse && c === 2 && '-bottom-5 -right-5',
            coarse && c === 3 && '-bottom-5 -left-5'
          )}
        >
          <span className="size-3 rounded-full border-2 border-[var(--ds-ink)] bg-[var(--ds-surface)]" />
        </span>
      ))}
      <span className="sr-only" aria-live="polite">
        {announce}
      </span>
    </div>
  );
}
