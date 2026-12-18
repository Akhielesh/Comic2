// The pose figure (VIS-4; docs/features/direct.md § Show it with a drawing): a 13-joint stick figure over the panel's
// own picture, posed by hand. Lazy (inside the pose sheet).
//
//   • Drag a hand or foot: two-bone IK from the shoulder or hip keeps the limb's length. Drag an elbow or knee to turn
//     the limb, the neck to lean, the head to turn it, the hips to move the whole figure. Hover shows which joint.
//   • Two fingers on the figure twist it (adults; the big-picture variant has no twist). A pen drags joints; once a pen
//     has been seen, fingers never do (palm rejection).
//   • Keyboard: every joint is a stop (Tab / Shift+Tab cycle them); arrows nudge it 1% of the figure's square, Shift 5%.
//     Each joint says its name and what its limb is doing ("Right hand: right arm raised high").
//   • fn-feel (mobile/feedback.ts): a joint or a twist picked up is a lift; the figure put down settles (commit).
//
// The figure lives in its own square, centred in the panel at the panel's shorter side (skeleton.ts), so the SVG's
// viewBox is that square and `xMidYMid meet` places it exactly where the POSE GUIDE image will. The strokes are the same
// poseShapes the server draws; the figure is drawn in ink (currentColor) on the art, never a hue. No timers.

import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { cn } from '../../../../lib/utils';
import { J, JOINT_NAMES, LIMB_END, LIMBS, limbState, moveJoint, poseShapes, twistFigure, type Figure, type Limb, type Pt } from '../../../../shared/comic/direct/pose/skeleton';
import { feel } from '../../mobile/feedback';

/** The figure square's units (the SVG's viewBox). */
const UNITS = 1000;

export interface PoseFigureProps {
  figure: Figure;
  onChange(next: Figure): void;
  /** A drag or twist ended (the moment to remember the pose, announce it, feel it). */
  onSettle?(next: Figure): void;
  /** The big-picture variant: big handles (56 px), no twist. */
  kids?: boolean;
  /** A coarse pointer: 44 px handles. */
  coarse?: boolean;
  disabled?: boolean;
  /** The person's name (the figure's accessible name). */
  name: string;
  className?: string;
}

/** Which limb a joint moves (for its spoken state), if any. */
const LIMB_OF: Partial<Record<number, Limb>> = {
  [J.rShoulder]: 'rArm',
  [J.rElbow]: 'rArm',
  [J.rHand]: 'rArm',
  [J.lShoulder]: 'lArm',
  [J.lElbow]: 'lArm',
  [J.lHand]: 'lArm',
  [J.rKnee]: 'rLeg',
  [J.rFoot]: 'rLeg',
  [J.lKnee]: 'lLeg',
  [J.lFoot]: 'lLeg'
};

/** The order Tab walks the joints: the ends first (what people move most), then the rest. */
export const TAB_ORDER: readonly number[] = [J.rHand, J.lHand, J.rFoot, J.lFoot, J.head, J.rElbow, J.lElbow, J.rKnee, J.lKnee, J.neck, J.hips, J.rShoulder, J.lShoulder];

/** A joint's spoken label: "Right hand: right arm raised high". */
export const jointLabel = (f: Figure, joint: number): string => {
  const limb = LIMB_OF[joint];
  const state = limb ? limbState(f, limb) : '';
  const fallback = limb === 'rArm' || limb === 'lArm' ? 'down' : limb ? 'straight' : '';
  const what = limb ? `${limb[0] === 'r' ? 'right' : 'left'} ${limb.endsWith('Arm') ? 'arm' : 'leg'} ${state || fallback}` : '';
  return `${JOINT_NAMES[joint]}${what ? `: ${what}` : ''}. Drag it, or use the arrow keys.`;
};

export const PoseFigure: React.FC<PoseFigureProps> = ({ figure, onChange, onSettle, kids = false, coarse = false, disabled = false, name, className }) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const [side, setSide] = useState(320);
  const [hover, setHover] = useState<number | null>(null);
  const [active, setActive] = useState<number | null>(null);
  const drag = useRef<{ id: number; joint: number } | null>(null);
  const touches = useRef(new Map<number, Pt>());
  const twist = useRef<{ angle: number; start: Figure } | null>(null);
  const penSeen = useRef(false);
  const latest = useRef(figure);
  latest.current = figure;

  // The square's side on screen (px): handle sizes are given in px, drawn in figure units.
  useLayoutEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const fit = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) setSide(Math.min(r.width, r.height));
    };
    fit();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, []);
  const perPx = UNITS / Math.max(1, side);
  const target = kids ? 56 : coarse ? 44 : 28;
  const hit = (target / 2) * perPx;
  const dot = (kids ? 11 : coarse ? 9 : 7) * perPx;

  /** A pointer's place in figure space (the square centred in the SVG, `meet`). */
  const toFigure = useCallback((clientX: number, clientY: number): Pt => {
    const el = svgRef.current;
    if (!el) return { x: 0.5, y: 0.5 };
    const r = el.getBoundingClientRect();
    const s = Math.min(r.width, r.height) || 1;
    return { x: (clientX - r.left - (r.width - s) / 2) / s, y: (clientY - r.top - (r.height - s) / 2) / s };
  }, []);

  /**
   * The joint a press takes: the nearest one to the finger. On a small stage a figure's joints sit closer than a
   * 44 px finger (neck and shoulders, an elbow by the hip), so their hit circles overlap and the circle painted last
   * would win; the nearest joint is what the person meant.
   */
  const nearestJoint = (clientX: number, clientY: number, fallback: number): number => {
    const at = toFigure(clientX, clientY);
    let best = fallback;
    let bestD = Infinity;
    for (const j of TAB_ORDER) {
      const p = latest.current.pts[j];
      const d = Math.hypot(p.x - at.x, p.y - at.y);
      if (d < bestD) {
        bestD = d;
        best = j;
      }
    }
    return best;
  };

  const onJointDown = (circle: number) => (e: React.PointerEvent) => {
    if (disabled) return;
    const joint = nearestJoint(e.clientX, e.clientY, circle);
    if (e.pointerType === 'pen') penSeen.current = true;
    if (e.pointerType === 'touch') {
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      // Palm rejection, and a second finger means a twist, never a drag.
      if (penSeen.current || touches.current.size > 1) return;
    }
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    drag.current = { id: e.pointerId, joint };
    setActive(joint);
    // fn-feel: a joint picked up is a lift (the tick where vibration is allowed).
    feel('lift');
  };

  const onDown = (e: React.PointerEvent) => {
    if (disabled || e.pointerType !== 'touch') return;
    touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.current.size === 2) {
      // Two fingers: whatever one finger was dragging lets go; adults twist the figure.
      drag.current = null;
      setActive(null);
      if (!kids) {
        const [a, b] = [...touches.current.values()];
        twist.current = { angle: Math.atan2(b.y - a.y, b.x - a.x), start: latest.current };
        feel('lift');
      }
    }
  };

  const onMove = (e: React.PointerEvent) => {
    if (e.pointerType === 'touch' && touches.current.has(e.pointerId)) touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (twist.current && touches.current.size >= 2) {
      const [a, b] = [...touches.current.values()];
      const now = Math.atan2(b.y - a.y, b.x - a.x);
      // Screen angles turn clockwise as they grow; the figure's "dir" angles turn the other way.
      const deg = -((now - twist.current.angle) * 180) / Math.PI;
      onChange(twistFigure(twist.current.start, deg));
      return;
    }
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    onChange(moveJoint(latest.current, d.joint, toFigure(e.clientX, e.clientY)));
  };

  const onUp = (e: React.PointerEvent) => {
    touches.current.delete(e.pointerId);
    if (twist.current && touches.current.size < 2) {
      twist.current = null;
      feel('commit', svgRef.current);
      onSettle?.(latest.current);
      return;
    }
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    setActive(null);
    if (e.type === 'pointercancel') return;
    // The figure settles where it was put down (on screen everywhere, a tick where vibration is allowed).
    feel('commit', svgRef.current);
    onSettle?.(latest.current);
  };

  const onKeyDown = (joint: number) => (e: React.KeyboardEvent) => {
    if (disabled) return;
    const step = e.shiftKey ? 0.05 : 0.01;
    const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
    const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
    if (!dx && !dy) return;
    e.preventDefault();
    e.stopPropagation();
    const p = latest.current.pts[joint];
    const next = moveJoint(latest.current, joint, { x: p.x + dx, y: p.y + dy });
    onChange(next);
    onSettle?.(next);
  };

  const shapes = poseShapes(figure, { x: 0, y: 0, w: UNITS, h: UNITS });
  const ends = new Set(LIMBS.map((l) => LIMB_END[l]));
  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${UNITS} ${UNITS}`}
      preserveAspectRatio="xMidYMid meet"
      role="group"
      aria-label={`${name}’s pose figure: ${TAB_ORDER.length} joints. Tab to a joint, then use the arrow keys.`}
      data-testid="pose-figure"
      className={cn('absolute inset-0 h-full w-full touch-none select-none text-[var(--ds-ink)]', disabled && 'opacity-50', className)}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
    >
      {/* A soft paper ring under the strokes keeps the figure readable on dark art (no hue). */}
      <g fill="none" stroke="var(--ds-surface)" strokeWidth={shapes.stroke * 2.2} strokeLinecap="round" opacity={0.85} aria-hidden>
        {shapes.lines.map(([x1, y1, x2, y2], i) => (
          <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} />
        ))}
        <circle cx={shapes.head.cx} cy={shapes.head.cy} r={shapes.head.r} />
      </g>
      <g fill="none" stroke="currentColor" strokeWidth={shapes.stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {shapes.lines.map(([x1, y1, x2, y2], i) => (
          <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} />
        ))}
        <circle cx={shapes.head.cx} cy={shapes.head.cy} r={shapes.head.r} />
        {shapes.marks.nose && <line x1={shapes.marks.nose[0]} y1={shapes.marks.nose[1]} x2={shapes.marks.nose[2]} y2={shapes.marks.nose[3]} />}
      </g>
      {shapes.marks.dots && (
        <g fill="currentColor" aria-hidden>
          {shapes.marks.dots.map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r={Math.max(6, shapes.stroke * 0.6)} />
          ))}
        </g>
      )}
      {TAB_ORDER.map((joint) => {
        const p = figure.pts[joint];
        const on = hover === joint || active === joint;
        const end = ends.has(joint);
        return (
          <g
            key={joint}
            role="button"
            tabIndex={disabled ? -1 : 0}
            aria-label={jointLabel(figure, joint)}
            aria-disabled={disabled || undefined}
            data-joint={joint}
            data-testid={`pose-joint-${joint}`}
            className={cn('cursor-grab outline-none focus-visible:[&>circle:last-child]:stroke-[var(--ds-focus)] focus-visible:[&>circle:last-child]:[stroke-width:14px]', active === joint && 'cursor-grabbing')}
            onPointerDown={onJointDown(joint)}
            onPointerEnter={() => setHover(joint)}
            onPointerLeave={() => setHover((h) => (h === joint ? null : h))}
            onKeyDown={onKeyDown(joint)}
          >
            <circle cx={p.x * UNITS} cy={p.y * UNITS} r={hit} fill="transparent" />
            <circle
              cx={p.x * UNITS}
              cy={p.y * UNITS}
              r={on ? dot * 1.35 : end ? dot : dot * 0.8}
              fill={on || end ? 'currentColor' : 'var(--ds-surface)'}
              stroke="currentColor"
              strokeWidth={Math.max(3, 2 * perPx)}
            />
          </g>
        );
      })}
    </svg>
  );
};

export default PoseFigure;
