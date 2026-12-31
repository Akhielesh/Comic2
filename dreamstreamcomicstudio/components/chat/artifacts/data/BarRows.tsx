import React from 'react';
import { cn } from '../../../../lib/utils';
import { FOCUS_RING, INK, MUTED, RADIUS_CONTROL, TRANSITION, TWO_LINE_TEXT, WIDGET_BODY, WIDGET_CAPTION, WIDGET_CAPTION_SIZE, WIDGET_VALUE } from '../../studioDesign';
import { useLinked, type LinkId } from '../kit/link';
import './data.css';

// Names with a bar and a figure each, on one scale that includes zero: the plainest true picture of who has how much.

export interface BarPart {
  value: number | null;
  text: string;
  /** A CSS colour. Ink when left out. */
  color?: string;
  name?: string;
}

export interface BarRow {
  id: LinkId;
  name: string;
  value?: number | null;
  text?: string;
  color?: string;
  /** Several bars in one row, one per series. */
  parts?: readonly BarPart[];
  /** Up is good and down is bad here, as for anything that says how far it moved. */
  tone?: 'moved';
  /** A few words under the name. */
  note?: string;
  /** The parts stand end to end as one bar, and `text` says what they come to. */
  piled?: boolean;
}

const inkOf = (part: BarPart, tone: BarRow['tone']): string =>
  part.color ?? (tone === 'moved' && part.value !== null ? (part.value >= 0 ? 'var(--ds-success)' : 'var(--ds-danger-mark)') : 'var(--ds-chart-2)');

const Row: React.FC<{ row: BarRow; low: number; high: number; thick: number; onPress?: (id: LinkId) => void; pressed: boolean; dimmed: boolean }> = ({ row, low, high, thick, onPress, pressed, dimmed }) => {
  const link = useLinked(row.id);
  const span = high - low || 1;
  const zero = (0 - low) / span;
  const parts = row.parts ?? [{ value: row.value ?? null, text: row.text ?? '', color: row.color }];
  const inside = (
    <>
      <span data-part="name" className="min-w-0">
        <span className={cn(WIDGET_BODY, TWO_LINE_TEXT)}>{row.name}</span>
        {row.note ? <span className={cn('block', WIDGET_CAPTION)}>{row.note}</span> : null}
      </span>
      <span data-part="bars" aria-hidden="true">
        {row.piled ? (
          <span className="flex gap-0.5" style={{ height: thick, width: `${(parts.reduce((a, p) => a + (p.value ?? 0), 0) / (high || 1)) * 100}%` }}>
            {parts.map((part, i) => (part.value ? <span key={i} data-bar="" className="data-bar block h-full min-w-px last:rounded-e-[3px]" style={{ flex: `${part.value} 1 0`, background: inkOf(part, row.tone), opacity: link.dim ? 0.35 : 1 }} /> : null))}
          </span>
        ) : parts.map((part, i) => {
          const end = part.value === null ? zero : (part.value - low) / span;
          return (
            <span key={i} className="relative block" style={{ height: thick }}>
              {low < 0 ? <span className="absolute -inset-y-1 w-px bg-[var(--ds-hairline)]" style={{ insetInlineStart: `${zero * 100}%` }} /> : null}
              {!part.value ? null : (
                <span
                  data-bar=""
                  className={cn('data-bar absolute inset-y-0 min-w-[2px]', part.value < 0 ? 'rounded-s-[3px]' : 'rounded-e-[3px]')}
                  style={{ insetInlineStart: `${Math.min(zero, end) * 100}%`, width: `${Math.abs(end - zero) * 100}%`, background: inkOf(part, row.tone), opacity: link.dim || dimmed ? 0.35 : 1 }}
                />
              )}
            </span>
          );
        })}
      </span>
      <span data-part="values" className="grid">
        {row.piled ? <span className={WIDGET_VALUE}><bdi>{row.text}</bdi></span> : parts.map((part, i) => (
          <span key={i} className={part.value === null ? cn(WIDGET_CAPTION, 'leading-5') : parts.length > 1 ? cn(WIDGET_CAPTION_SIZE, INK) : WIDGET_VALUE}>
            {part.name ? <span className="sr-only">{part.name} </span> : null}
            <bdi>{part.value === null ? part.text || 'No figure' : part.text}</bdi>
          </span>
        ))}
      </span>
    </>
  );
  if (!onPress) return <li {...link.bind} className="bar-row">{inside}</li>;
  return (
    <li className="contents">
      <button
        type="button"
        {...link.bind}
        aria-pressed={pressed}
        onClick={() => onPress(row.id)}
        className={cn('bar-row -mx-2 px-2 py-1 text-start coarse:min-h-11 can-hover:hover:bg-[var(--ds-hover)]', pressed && 'bg-[var(--ds-hover)]', RADIUS_CONTROL, TRANSITION, FOCUS_RING)}
      >
        {inside}
      </button>
    </li>
  );
};

export const BarRows: React.FC<{
  rows: readonly BarRow[];
  /** What the figures are. */
  label: string;
  low?: number;
  high: number;
  thick?: number;
  onPress?: (id: LinkId) => void;
  pressed?: LinkId | null;
  className?: string;
}> = ({ rows, label, low = 0, high, thick = 10, onPress, pressed = null, className }) => (
  <div className={cn('data-box', className)}>
    <ul aria-label={label} data-long={rows.some((r) => r.name.length > 18) || undefined} className={cn('bar-rows m-0 list-none p-0', MUTED)} style={onPress ? ({ '--bar-gap': '0px' } as React.CSSProperties) : undefined}>
      {rows.map((row) => (
        <Row key={row.id} row={row} low={low} high={high} thick={thick} onPress={onPress} pressed={pressed === row.id} dimmed={pressed !== null && pressed !== row.id && !onPress} />
      ))}
    </ul>
  </div>
);
