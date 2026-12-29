import React, { useLayoutEffect, useRef } from 'react';
import { cn } from '../../../../lib/utils';
import { easeOutCubic } from './scale';
import { prefersReducedMotion } from './measure';

// Shares of a whole. The slice in focus is named in the middle; a change moves every edge to its new angle.

export interface PieSlice {
  name: string;
  value: number;
  color: string;
}

const SIZE = 200;
const R = 96;
const MOVE_MS = 280;

const arc = (from: number, to: number, inner: number): string => {
  // A whole circle has no start and no end: stop a hair short of it.
  const end = Math.min(to, from + 0.99995);
  const at = (f: number, r: number) => {
    const a = f * Math.PI * 2 - Math.PI / 2;
    return `${(SIZE / 2 + r * Math.cos(a)).toFixed(2)},${(SIZE / 2 + r * Math.sin(a)).toFixed(2)}`;
  };
  const large = end - from > 0.5 ? 1 : 0;
  return inner > 0
    ? `M${at(from, R)}A${R},${R} 0 ${large} 1 ${at(end, R)}L${at(end, inner)}A${inner},${inner} 0 ${large} 0 ${at(from, inner)}Z`
    : `M${SIZE / 2},${SIZE / 2}L${at(from, R)}A${R},${R} 0 ${large} 1 ${at(end, R)}Z`;
};

const edgesOf = (shares: number[]): number[] => {
  let sum = 0;
  return shares.map((s) => (sum += s));
};

export const PiePlot: React.FC<{
  slices: PieSlice[];
  donut?: boolean;
  focus: number | null;
  onFocus: (index: number | null) => void;
  onPick: (index: number) => void;
  formatValue: (n: number) => string;
  label: string;
  /** What a donut says in the middle when no slice is in focus; the total by default. */
  hub?: { value: string; label: string };
  className?: string;
}> = ({ slices, donut = false, focus, onFocus, onPick, formatValue, label, hub, className }) => {
  const total = slices.reduce((sum, s) => sum + Math.max(0, s.value), 0);
  const shares = slices.map((s) => (total > 0 ? Math.max(0, s.value) / total : 0));
  const inner = donut ? R * 0.68 : 0;
  const edges = edgesOf(shares);
  const paths = useRef<(SVGPathElement | null)[]>([]);
  const shown = useRef<number[] | null>(null);
  const frame = useRef(0);
  const key = shares.map((s) => s.toFixed(5)).join();
  const target = useRef(shares);
  target.current = shares;

  useLayoutEffect(() => {
    const to = target.current;
    const from = shown.current;
    if (!from || prefersReducedMotion() || typeof requestAnimationFrame !== 'function') {
      shown.current = to;
      return;
    }
    const draw = (t: number) => {
      const now = to.map((s, i) => (from[i] ?? 0) + (s - (from[i] ?? 0)) * t);
      shown.current = now;
      const ends = edgesOf(now);
      ends.forEach((end, i) => paths.current[i]?.setAttribute('d', arc(end - now[i], end, inner)));
    };
    let started = 0;
    draw(0);
    const step = (time: number) => {
      started ||= time;
      const t = Math.min(1, (time - started) / MOVE_MS);
      draw(easeOutCubic(t));
      if (t < 1) frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame.current);
  }, [key, inner]);

  const read = focus !== null ? slices[focus] : undefined;
  const percent = (i: number) => `${Math.round(shares[i] * 100)}%`;
  return (
    <div className={cn('relative aspect-square', className)} onPointerLeave={(e) => e.pointerType !== 'touch' && onFocus(null)}>
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="block h-full w-full" role="img" aria-label={`${label}. ${slices.map((s, i) => `${s.name} ${formatValue(Math.max(0, s.value))}, ${percent(i)}`).join('; ')}.`}>
        {slices.map((s, i) => (
          <path
            key={i}
            ref={(el) => {
              paths.current[i] = el;
            }}
            d={arc(edges[i] - shares[i], edges[i], inner)}
            fill={s.color}
            stroke="var(--ds-surface)"
            strokeWidth={slices.length > 1 ? 2 : 0}
            strokeLinejoin="round"
            className="cursor-pointer transition-opacity duration-[var(--ds-motion-medium)] motion-reduce:transition-none"
            style={{ opacity: focus === null || focus === i ? 1 : 0.3 }}
            onPointerEnter={(e) => e.pointerType !== 'touch' && onFocus(i)}
            onClick={() => onPick(i)}
          />
        ))}
      </svg>
      {donut && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-[18%] text-center">
          <span className="max-w-full truncate text-lg font-semibold leading-6 tabular-nums text-[var(--ds-ink)]">{read ? formatValue(Math.max(0, read.value)) : hub?.value ?? formatValue(total)}</span>
          <span className="line-clamp-2 max-w-full text-[11px] leading-4 text-[var(--ds-muted)]">{read && focus !== null ? (hub ? read.name : `${read.name}, ${percent(focus)}`) : hub?.label ?? 'Total'}</span>
        </div>
      )}
    </div>
  );
};
