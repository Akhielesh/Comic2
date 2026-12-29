import React, { useRef } from 'react';
import { cn } from '../../../../lib/utils';
import { FOCUS_RING, PRESS, RADIUS_PILL, TRANSITION } from '../../studioDesign';

// The names under (or over) a chart, as switches: press one to hide its line, double click or press and hold to see
// only that one, and again to bring the others back. The last line on the chart cannot be hidden.

export interface LegendItem {
  name: string;
  color: string;
  /** A figure beside the name, in its own ink. */
  note?: string;
  noteTone?: string;
}

const HOLD_MS = 450;

export const SeriesLegend: React.FC<{
  items: LegendItem[];
  hidden: ReadonlySet<number>;
  onChange: (hidden: Set<number>) => void;
  label?: string;
  className?: string;
}> = ({ items, hidden, onChange, label = 'Lines on the chart', className }) => {
  const hold = useRef(0);
  const held = useRef(false);
  const others = (i: number) => new Set(items.map((_, k) => k).filter((k) => k !== i));
  const only = (i: number) => onChange(hidden.size === items.length - 1 && !hidden.has(i) ? new Set() : others(i));
  const toggle = (i: number) => {
    if (held.current) {
      held.current = false;
      return;
    }
    const next = new Set(hidden);
    if (next.has(i)) next.delete(i);
    else if (next.size < items.length - 1) next.add(i);
    onChange(next);
  };
  return (
    <div role="group" aria-label={label} className={cn('flex flex-wrap items-center gap-1.5 coarse:gap-y-3', className)}>
      {items.map((item, i) => {
        const on = !hidden.has(i);
        return (
          <button
            key={i}
            type="button"
            aria-pressed={on}
            title={items.length > 1 ? `${on ? 'Hide' : 'Show'} ${item.name}. Double click to see only this one.` : undefined}
            onClick={() => toggle(i)}
            onDoubleClick={() => only(i)}
            onPointerDown={(e) => {
              held.current = false;
              if (e.pointerType !== 'touch') return;
              window.clearTimeout(hold.current);
              hold.current = window.setTimeout(() => {
                held.current = true;
                only(i);
              }, HOLD_MS);
            }}
            onPointerUp={() => window.clearTimeout(hold.current)}
            onPointerCancel={() => window.clearTimeout(hold.current)}
            onContextMenu={(e) => {
              if (held.current) e.preventDefault();
            }}
            className={cn(
              // Under a finger the chip stays small and its reach grows to 44 px.
              'relative inline-flex h-7 max-w-full select-none items-center gap-1.5 border px-2.5 text-[11px] font-medium',
              RADIUS_PILL,
              on ? 'border-[var(--ds-hairline)] bg-[var(--ds-well)] text-[var(--ds-ink)]' : 'border-[var(--ds-hairline-soft)] text-[var(--ds-muted)]',
              'hover:bg-[var(--ds-hover)]',
              "coarse:h-8 coarse:before:absolute coarse:before:-inset-y-1.5 coarse:before:inset-x-0 coarse:before:content-['']",
              TRANSITION,
              PRESS,
              FOCUS_RING
            )}
          >
            <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={on ? { backgroundColor: item.color } : { boxShadow: 'inset 0 0 0 1.5px var(--ds-muted)' }} />
            <span className={cn('min-w-0 truncate', !on && 'line-through decoration-[var(--ds-muted)]')}>{item.name}</span>
            {item.note && (
              <span className="shrink-0 font-semibold tabular-nums" style={{ color: on ? item.noteTone : undefined }}>
                {item.note}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
};
