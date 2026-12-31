import React from 'react';
import { cn } from '../../../../lib/utils';
import { FOCUS_RING, INK, WIDGET_CAPTION, WIDGET_CAPTION_SIZE } from '../../studioDesign';
import './markets.css';

// Years or quarters as columns from one zero, each with its figure written on it, so the picture reads without an axis.
// A part of a column can be filled: the profit in the sales.

export interface PeriodBar {
  id: string;
  /** Under the column: "2026", "Jun 2026". */
  label: string;
  value: number;
  text: string;
  /** Read out in full. */
  name: string;
  part?: number;
}

export const PeriodBars: React.FC<{ bars: readonly PeriodBar[]; label: string; tall?: string; on?: string | null; onPick?: (id: string) => void }> = ({ bars, label, tall, on, onPick }) => {
  const hi = Math.max(0, ...bars.map((b) => b.value));
  const lo = Math.min(0, ...bars.map((b) => b.value));
  const span = hi - lo || 1;
  const zero = (hi / span) * 100;
  // The figure stands over a column, so the tallest leaves room for it. More than eight figures would touch.
  const said = (i: number) => bars.length <= 8 || i === bars.length - 1 || (bars.length - 1 - i) % 2 === 0;
  const inside = (b: PeriodBar, i: number) => {
    const size = (Math.abs(b.value) / span) * 100;
    const top = b.value >= 0 ? zero - size : zero;
    return (
      <>
        <span className={cn('block h-4 truncate tabular-nums', WIDGET_CAPTION_SIZE, i === bars.length - 1 || on === b.id ? cn(INK, 'font-semibold') : 'text-[var(--ds-muted)]', !said(i) && 'invisible')}>{b.text}</span>
        <span data-space="">
          <span data-column="" data-new={i === bars.length - 1 || undefined} style={{ top: `${top}%`, height: `max(2px, ${size}%)` }}>
            {b.part !== undefined && b.part > 0 && b.value > 0 ? <span style={{ height: `${Math.min(100, (b.part / b.value) * 100)}%` }} /> : null}
          </span>
          <span data-zero="" style={{ top: `${zero}%` }} />
        </span>
        <span className={cn('mt-1 block truncate', WIDGET_CAPTION, !said(i) && 'invisible')}>{b.label}</span>
      </>
    );
  };
  const style = tall ? ({ '--tall': tall } as React.CSSProperties) : undefined;
  if (!onPick) return <div role="img" aria-label={`${label}: ${bars.map((b) => b.name).join('; ')}`} className="mk-years" style={style}>{bars.map((b, i) => <span key={b.id}>{inside(b, i)}</span>)}</div>;
  return (
    <div role="group" aria-label={label} className="mk-years" style={style}>
      {bars.map((b, i) => <button key={b.id} type="button" aria-pressed={on === b.id} aria-label={b.name} onClick={() => onPick(b.id)} className={FOCUS_RING}>{inside(b, i)}</button>)}
    </div>
  );
};
