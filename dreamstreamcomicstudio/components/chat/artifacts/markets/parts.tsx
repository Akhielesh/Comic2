import React, { useId, useRef, useState } from 'react';
import { cn } from '../../../../lib/utils';
import { Button } from '../../../ds/Button';
import { isRtl, nextRovingIndex } from '../../../ds/roving';
import { Icon, type IconName } from '../../../icons';
import { FOCUS_RING, INK, MUTED, RADIUS_CONTROL, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_CAPTION_SIZE, WIDGET_LABEL, WIDGET_VALUE } from '../../studioDesign';
import { usePeek } from '../kit';
import { moveInk } from '../marketWords';
import { shortPercent } from './model';
import './markets.css';

// The rows and controls the market cards share: ranges that say how far each moved, moves on one scale, a named part of
// a card, and what to ask next.

export const compose = (text: string): void => {
  window.dispatchEvent(new CustomEvent('dreamstream:compose', { detail: { text } }));
};
export const finite = (n: number | undefined | null): n is number => typeof n === 'number' && Number.isFinite(n);
export const sentenceCase = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** A part of a card with its name. The name is a heading, never a caption in capitals. */
export const Part: React.FC<{ title?: React.ReactNode; aside?: React.ReactNode; className?: string; children: React.ReactNode }> = ({ title, aside, className, children }) => (
  <section className={cn('min-w-0', className)}>
    {title || aside ? (
      <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-3">
        {title ? <h4 className={cn('m-0', WIDGET_VALUE)}>{title}</h4> : <span />}
        {aside ? <div className={WIDGET_CAPTION}>{aside}</div> : null}
      </div>
    ) : null}
    {children}
  </section>
);

export interface RangeChoice<T extends string> {
  value: T;
  label: string;
  /** Read out in full: "past 6 months". */
  name: string;
  percent?: number;
  /** Another way to say the move: points for a rate. */
  text?: string;
}

interface RangeMovesProps<T extends string> {
  options: readonly RangeChoice<T>[];
  value: T;
  onChange: (value: T) => void;
  label: string;
}

/** The ranges as a row of radios. Each says how far it moved, so the row answers "and over the year?" before it is pressed. */
export const RangeMoves = <T extends string>({ options, value, onChange, label }: RangeMovesProps<T>): React.ReactElement => {
  const root = useRef<HTMLDivElement>(null);
  const said = options.some((o) => finite(o.percent) || o.text);
  return (
    <div
      ref={root}
      role="radiogroup"
      aria-label={label}
      className="mk-ranges"
      onKeyDown={(e) => {
        const next = nextRovingIndex(e.key, options.findIndex((o) => o.value === value), options.map(() => true), isRtl(root.current));
        if (next === null) return;
        e.preventDefault();
        e.stopPropagation();
        onChange(options[next].value);
        (root.current?.children[next] as HTMLElement | undefined)?.focus();
      }}
    >
      {options.map((o) => {
        const on = o.value === value;
        const move = o.text ?? (finite(o.percent) ? shortPercent(o.percent) : '');
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={[sentenceCase(o.name), move].filter(Boolean).join(', ')}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(o.value)}
            className={cn('can-hover:hover:bg-[var(--ds-hover)]', FOCUS_RING, TRANSITION)}
          >
            <span className={cn('block', WIDGET_CAPTION_SIZE, on ? cn(INK, 'font-semibold') : MUTED)}>{o.label}</span>
            {said ? <span className={cn('block tabular-nums', WIDGET_CAPTION_SIZE)} style={{ color: moveInk(o.percent) }}>{move || '\u00A0'}</span> : null}
          </button>
        );
      })}
    </div>
  );
};

export interface MoveRow {
  id: string;
  name: React.ReactNode;
  /** Read out instead of `name` when that is not only words. */
  label?: string;
  value: number;
  /** The figure as it is written. A signed percentage when left out. */
  text?: React.ReactNode;
  /** In the sentence's place when the row is pointed at. */
  detail?: string;
  /** The one the card is about. */
  strong?: boolean;
  /** Before the name: the swatch of its line. */
  mark?: React.ReactNode;
  /** An amount and not a move: its figure is ink, whatever its sign. */
  plain?: boolean;
  /** After the figure, in its own column: a move beside a worth. Then the row has no bar. */
  extra?: React.ReactNode;
  /** Before the figure, in a column of its own, for rows with an `extra`: how much of the whole it is. */
  share?: string;
  color?: string;
  /** Chosen, where a row can be. */
  on?: boolean;
}

/** `onRead` is there when the card has no sentence to show the details in: then they stand under the rows. */
const MoveLine: React.FC<{ row: MoveRow; zero: number; span: number; onPick?: (id: string) => void; onRead?: (id: string | null) => void }> = ({ row, zero, span, onPick, onRead }) => {
  const peek = usePeek(row.id, row.detail);
  const at = (row.value / span) * 100;
  const inside = (
    <>
      <span className={cn('flex min-w-0 items-center gap-2 text-start', WIDGET_BODY, (row.strong || row.on) && 'font-semibold')}>{row.mark}<span className={cn('min-w-0', row.extra !== undefined ? 'line-clamp-2' : 'truncate')}>{row.name}</span></span>
      {row.extra !== undefined ? <span className={cn('text-end tabular-nums', WIDGET_LABEL)}>{row.share}</span> : <span aria-hidden="true" className="mk-bar" style={{ '--zero': `${zero}%` } as React.CSSProperties}>
        <span style={{ left: `${at < 0 ? zero + at : zero}%`, width: `max(2px, ${Math.abs(at)}%)`, background: row.color ?? (row.strong ? 'var(--ds-ink)' : 'var(--ds-chart-3)') }} />
      </span>}
      <span className={cn('text-end tabular-nums', WIDGET_BODY, 'font-semibold')} style={{ color: row.plain ? undefined : moveInk(row.value) }}>{row.text ?? shortPercent(row.value)}</span>
      {row.extra !== undefined ? <span className={cn('text-end tabular-nums', WIDGET_BODY)}>{row.extra}</span> : null}
    </>
  );
  const look = cn('-mx-2 px-2', RADIUS_CONTROL, TRANSITION, peek.dim && 'opacity-60');
  if (onPick) {
    return (
      <button type="button" {...peek.bind} aria-pressed={row.on} onClick={() => onPick(row.id)} className={cn(look, 'can-hover:hover:bg-[var(--ds-hover)]', row.on && 'bg-[var(--ds-hover)]', FOCUS_RING)}>
        {inside}
      </button>
    );
  }
  if (onRead && row.detail) {
    const { bind } = peek;
    return (
      <button
        type="button" onClick={() => onRead(row.id)} className={cn(look, 'can-hover:hover:bg-[var(--ds-hover)]', FOCUS_RING)}
        onPointerEnter={(e) => { bind.onPointerEnter?.(e); if (e.pointerType !== 'touch') onRead(row.id); }} onPointerLeave={(e) => { bind.onPointerLeave?.(e); if (e.pointerType !== 'touch') onRead(null); }}
        onFocus={(e) => { bind.onFocus?.(e); onRead(row.id); }} onBlur={(e) => { bind.onBlur?.(e); onRead(null); }}
      >
        {inside}
        <span className="sr-only">. {row.detail}</span>
      </button>
    );
  }
  return peek.can ? (
    <button {...peek.button} className={cn(look, 'can-hover:hover:bg-[var(--ds-hover)]', FOCUS_RING)}>
      {inside}
      <span className="sr-only">. {row.detail}</span>
    </button>
  ) : (
    <div {...peek.bind} className={look}>{inside}</div>
  );
};

/** Moves set beside each other: one scale and one zero for all of them, so the longer bar is the larger move. */
export const MoveRows: React.FC<{ rows: readonly MoveRow[]; onPick?: (id: string) => void; to?: number; className?: string }> = ({ rows, onPick, to = 0, className }) => {
  const [read, setRead] = useState<string | null>(null);
  const hasSentence = usePeek(`rows${useId()}`, 'details').can;
  if (!rows.length) return null;
  const own = !onPick && !hasSentence && rows.some((r) => r.detail);
  const lo = Math.min(0, ...rows.map((r) => r.value));
  // `to` is the end of a scale that has one: 100 for an index, 1 for a share.
  const hi = Math.max(to, ...rows.map((r) => r.value));
  const span = hi - lo || 1;
  const list = (
    <div className={cn('mk-moves', className)}>
      {rows.map((r) => <MoveLine key={r.id} row={r} zero={(-lo / span) * 100} span={span} onPick={onPick} onRead={own ? setRead : undefined} />)}
    </div>
  );
  if (!own) return list;
  const words = rows.find((r) => r.id === read)?.detail;
  return (
    <div className="min-w-0">
      {list}
      <p aria-hidden="true" className={cn('m-0 mt-1 min-h-4', words ? cn(WIDGET_CAPTION_SIZE, INK) : WIDGET_CAPTION)}>{words ?? <><span className="coarse:hidden">Point at a row for more</span><span className="hidden coarse:inline">Press a row for more</span></>}</p>
    </div>
  );
};

/** Two or three things to do next, in the reader's own words. They write a message; they never spend or buy. */
export const NextSteps: React.FC<{ steps: readonly ({ label: string; icon?: IconName; ask: string } | null | undefined | false)[] }> = ({ steps }) => {
  const shown = steps.filter((s): s is { label: string; icon?: IconName; ask: string } => Boolean(s));
  if (!shown.length) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {shown.map((s) => (
        <Button key={s.label} size="sm" variant="outline" onClick={() => compose(s.ask)}>
          {s.icon ? <Icon name={s.icon} size={16} /> : null}
          {s.label}
        </Button>
      ))}
    </div>
  );
};

/** A swatch for a line: its own dash too, so two lines are told apart without colour. */
export const LineKey: React.FC<{ color: string; dash?: string }> = ({ color, dash }) => (
  <svg aria-hidden="true" width="16" height="8" className="shrink-0"><path d="M1 4H15" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeDasharray={dash} /></svg>
);

export { WIDGET_LABEL };
