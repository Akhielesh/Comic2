// The small and medium look of a tile: the number first, then what it means, then its shape over time.
import React from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { CLIP_TEXT, HEADING, MUTED, TEXT_2XL, TEXT_3XL, TONE_TEXT, TWO_LINE_TEXT } from '../studioDesign';
import { Sparkline, WeatherIcon } from '../artifacts/kit';
import type { Direction, FaceRow, TileFace } from './tileFace';

const MOVE_INK: Record<Direction, string> = { up: TONE_TEXT.success, down: TONE_TEXT.danger, flat: MUTED };

const Move: React.FC<{ move: NonNullable<TileFace['move']> }> = ({ move }) => (
  <span className={cn('inline-flex shrink-0 items-center gap-0.5 text-xs font-medium leading-5 tabular-nums', MOVE_INK[move.direction])}>
    {move.direction === 'up' && <ArrowUp className="size-3" aria-hidden="true" />}
    {move.direction === 'down' && <ArrowDown className="size-3" aria-hidden="true" />}
    {move.text}
  </span>
);

const Gauge: React.FC<{ gauge: NonNullable<TileFace['gauge']> }> = ({ gauge }) => (
  <div className="mt-2 max-w-60" aria-hidden="true">
    <div className="relative h-1.5 rounded-full bg-[var(--ds-well)] ring-1 ring-inset ring-[var(--ds-hairline)]">
      <span
        className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--ds-surface)] bg-[var(--ds-ink)] transition-[left] duration-[var(--ds-motion-slow)] ease-[var(--ds-ease)] motion-reduce:transition-none"
        style={{ left: `${Math.max(4, Math.min(96, gauge.score))}%` }}
      />
    </div>
    <div className={cn('mt-1 flex justify-between text-[11px] leading-4', MUTED)}>
      <span>{gauge.low}</span>
      <span>{gauge.high}</span>
    </div>
  </div>
);

/** The days ahead, one column each. */
const Days: React.FC<{ rows: FaceRow[]; tall: boolean }> = ({ rows, tall }) => (
  <ul className="m-0 flex min-w-0 flex-1 list-none items-stretch justify-between gap-1 self-center p-0">
    {rows.map((day) => (
      <li key={day.label} className="flex min-w-0 flex-1 flex-col items-center gap-0.5 text-xs leading-4">
        <span className={cn('text-[11px]', MUTED)}>{day.label}</span>
        {day.weather !== undefined && <WeatherIcon code={day.weather} isDay size={tall ? 32 : 22} still />}
        <span className="font-medium tabular-nums text-[var(--ds-ink)]">{day.value}</span>
        <span className={cn('tabular-nums', MUTED)}>{day.meta}</span>
      </li>
    ))}
  </ul>
);

/** Name, value and move on one line: a market tape, a set of figures. */
const Figures: React.FC<{ rows: FaceRow[]; columns: 1 | 2 | 3 }> = ({ rows, columns }) => (
  <ul className={cn('m-0 grid min-h-0 flex-1 list-none content-start gap-x-6 gap-y-1.5 p-0', columns === 3 ? 'grid-cols-3' : columns === 2 ? 'grid-cols-2' : 'grid-cols-1')}>
    {rows.map((row) => (
      <li key={row.label} className="flex min-w-0 items-baseline gap-2 text-[13px] leading-5">
        <span className={cn('flex-1', CLIP_TEXT, MUTED)}>{row.label}</span>
        <span className="shrink-0 font-medium tabular-nums text-[var(--ds-ink)]">{row.value}</span>
        {row.move && <Move move={row.move} />}
        {row.meta && <span className={cn('shrink-0 text-xs', MUTED)}>{row.meta}</span>}
      </li>
    ))}
  </ul>
);

/** Headlines or names: the first ones, in full where there is room. Across a whole board they stand side by side. */
const Lines: React.FC<{ rows: FaceRow[]; single: boolean; across: boolean }> = ({ rows, single, across }) => (
  <ul className={cn('m-0 grid min-h-0 flex-1 list-none content-start gap-x-6 gap-y-2 p-0', across && 'grid-cols-3')}>
    {rows.map((row) => (
      <li key={row.label} className="min-w-0">
        <p className={cn('m-0 text-[13px] font-medium leading-[18px] text-[var(--ds-ink)]', single ? TWO_LINE_TEXT : CLIP_TEXT)}>{row.label}</p>
        {row.meta && <p className={cn('m-0 text-[11px] leading-4', CLIP_TEXT, MUTED)}>{row.meta}</p>}
      </li>
    ))}
  </ul>
);

export interface FaceViewProps {
  face: TileFace;
  /** Half the board or more: room for a chart or a forecast beside the number. */
  wide: boolean;
  /** The whole width of a board that has more than two columns. */
  across?: boolean;
  /** Two rows or more. */
  tall: boolean;
  /** A line sits under the face: the chart gives way to it. */
  snug?: boolean;
  /** Changes when the number does, so it is seen to change. */
  pulse: number;
}

export const FaceView: React.FC<FaceViewProps> = ({ face, wide, across = false, tall, snug = false, pulse }) => {
  if (face.value === undefined) {
    const rows = face.rows ?? [];
    if (rows.every((r) => r.value !== undefined)) return <Figures rows={rows.slice(0, tall ? 8 : wide ? 6 : 3)} columns={across ? 3 : wide && rows.length > 3 ? 2 : 1} />;
    return <Lines rows={rows.slice(0, across ? 6 : tall ? 4 : wide ? 2 : 1)} single={!wide || tall} across={across} />;
  }
  const chart = face.spark && face.spark.length > 1 ? face.spark : null;
  const direction = face.move?.direction === 'down' ? 'down' : 'up';
  const beside = wide && !tall;
  const days = face.weather && face.rows?.length ? face.rows : null;
  return (
    <div className={cn('flex min-h-0 min-w-0 flex-1', beside ? 'flex-row items-stretch gap-5' : 'flex-col gap-1')}>
      <div className={cn('flex min-w-0 flex-col', beside && cn('shrink-0', across ? 'w-1/4' : days ? 'w-[34%]' : 'w-[42%]'))}>
        <div className="flex min-w-0 items-center gap-2">
          <span
            key={pulse}
            className={cn('min-w-0 truncate rounded-[var(--ds-radius-sm)] tabular-nums', HEADING, tall && wide ? TEXT_3XL : TEXT_2XL, pulse > 0 && 'ds-flash')}
          >
            {face.value}
          </span>
          {face.weather && <WeatherIcon code={face.weather.code} isDay={face.weather.isDay} size={28} className="shrink-0" />}
        </div>
        <div className="flex min-w-0 items-start gap-1.5">
          {face.move && <Move move={face.move} />}
          {face.caption && <span className={cn('text-xs leading-5', beside && !face.move ? TWO_LINE_TEXT : CLIP_TEXT, MUTED)}>{face.caption}</span>}
        </div>
        {face.gauge && <Gauge gauge={face.gauge} />}
      </div>
      {chart ? (
        <div className={cn('min-w-0', beside ? 'flex-1 self-end' : 'mt-auto')} aria-hidden="true">
          <Sparkline values={chart} height={tall ? 150 : beside ? (snug ? 64 : 84) : snug ? 24 : 34} direction={direction} color={face.move ? (direction === 'down' ? 'var(--ds-danger-text)' : 'var(--ds-success-text)') : 'var(--ds-chart-1)'} />
        </div>
      ) : days && (wide || tall) ? (
        <Days rows={wide ? days : days.slice(0, 4)} tall={tall} />
      ) : face.rows?.length && !days && (wide || tall) ? (
        <Figures rows={face.rows} columns={1} />
      ) : null}
    </div>
  );
};
