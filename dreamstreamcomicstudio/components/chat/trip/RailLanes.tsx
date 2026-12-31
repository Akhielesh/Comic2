// The weather side of the time slider: the usual temperatures, the chance of rain and the daylight of the whole window,
// one lane each on the same days. Colour tells the temperature from the rain and stays in these lanes: the fares have a
// lane of their own in ink (TimeRail.tsx), so no hue ever sits on or beside a price.
import React, { memo, useMemo } from 'react';
import type { TripPlace } from '../../../shared/trip/types';
import { addDays, daylightHours } from '../../../shared/trip/when';
import { cn } from '../../../lib/utils';
import { ribbon } from '../artifacts/kit/RangeBand';
import { domainOf, niceTicks, px } from '../artifacts/kit/scale';
import { chartHue } from '../studioDesign';
import type { RailWeek } from './railModel';
import { inUnit, type TempUnit } from './temperature';

/** The warm hue of a day's high and the blue of rain: the two that stay apart for every kind of colour vision. */
export const DAY_FILL = chartHue('fill', 4) ?? '';
export const DAY_STROKE = chartHue('stroke', 4) ?? '';
export const DAY_DOT = chartHue('dot', 4) ?? '';
export const RAIN_FILL = chartHue('fill', 3) ?? '';
export const RAIN_DOT = chartHue('dot', 3) ?? '';
/** Nights are ink: the same measure as the day, the quieter of the two. */
export const NIGHT_FILL = 'fill-[var(--ds-chart-3)]';
export const NIGHT_STROKE = 'stroke-[var(--ds-chart-2)]';
export const NIGHT_DOT = 'bg-[var(--ds-chart-3)]';

export interface LaneFrame {
  /** The width the days are laid out in, and the space on its right for the scale's figures. */
  width: number;
  gutter: number;
  days: number;
  /** Where each month begins, in days. */
  months: readonly number[];
}

const Months: React.FC<{ frame: LaneFrame; height: number }> = ({ frame, height }) => (
  <>
    {frame.months.map((at) =>
      at > 0 ? <line key={at} x1={Math.round((at / frame.days) * frame.width) + 0.5} x2={Math.round((at / frame.days) * frame.width) + 0.5} y1="0" y2={height} stroke="var(--ds-hairline-soft)" shapeRendering="crispEdges" /> : null
    )}
  </>
);
export const LaneMonths = memo(Months);

const Paper: React.FC<{ frame: LaneFrame; height: number; children: React.ReactNode }> = ({ frame, height, children }) => (
  <svg width={frame.width + frame.gutter} height={height} viewBox={`0 0 ${frame.width + frame.gutter} ${height}`} className="absolute left-0 top-0 block" aria-hidden="true">
    <Months frame={frame} height={height} />
    {children}
  </svg>
);

/** Two ribbons: what the days usually reach, and what the nights usually fall to. */
export const TemperatureLane = memo<{ weeks: readonly RailWeek[]; frame: LaneFrame; height: number; unit: TempUnit }>(function TemperatureLane({ weeks, frame, height, unit }) {
  const drawn = useMemo(() => {
    const values = weeks.flatMap((w) => [w.climate.highC.high, w.climate.lowC.low].map((c) => inUnit(c, unit)));
    const [min, max] = domainOf(values, { padRatio: 0.05 });
    const y = (c: number) => 4 + (height - 8) * (1 - (inUnit(c, unit) - min) / (max - min || 1));
    const xs = weeks.map((w) => (w.at / frame.days) * frame.width);
    const of = (pick: 'highC' | 'lowC') => ribbon(xs, weeks.map((w) => y(w.climate[pick].low)), weeks.map((w) => y(w.climate[pick].mid)), weeks.map((w) => y(w.climate[pick].high)));
    const at = (v: number) => 4 + (height - 8) * (1 - (v - min) / (max - min || 1));
    const ticksAt = (many: number) => niceTicks(min, max, many).map((v) => ({ v, y: at(v) })).filter((t) => t.y > 6 && t.y < height - 4);
    // One figure is no scale: a step finer until two of them have room on the lane.
    let many = height > 80 ? 4 : 2;
    while (many < 8 && ticksAt(many).length < 2) many += 1;
    return { day: of('highC'), night: of('lowC'), ticks: ticksAt(many) };
  }, [weeks, frame, height, unit]);
  return (
    <Paper frame={frame} height={height}>
      {drawn.ticks.map((t) => (
        <g key={t.v}>
          <line x1="0" x2={frame.width} y1={Math.round(t.y) + 0.5} y2={Math.round(t.y) + 0.5} stroke="var(--ds-hairline-soft)" shapeRendering="crispEdges" />
          <text x={frame.width + frame.gutter} y={t.y + 4} textAnchor="end" fontSize="12" fill="var(--ds-muted)" className="tabular-nums">
            {`${t.v}°`}
          </text>
        </g>
      ))}
      <path data-lane="night" d={drawn.night.band} className={NIGHT_FILL} fillOpacity="0.22" />
      <path d={drawn.night.line} className={NIGHT_STROKE} fill="none" strokeWidth="1.5" strokeLinejoin="round" />
      <path data-lane="day" d={drawn.day.band} className={DAY_FILL} fillOpacity="0.26" />
      <path d={drawn.day.line} className={DAY_STROKE} fill="none" strokeWidth="2" strokeLinejoin="round" />
    </Paper>
  );
});

/** One fine mark a week, as tall as the share of days with rain; the lane's full height is every day. */
export const RainLane = memo<{ weeks: readonly RailWeek[]; frame: LaneFrame; height: number }>(function RainLane({ weeks, frame, height }) {
  const slot = (7 / frame.days) * frame.width;
  const w = Math.max(1.5, Math.min(5, slot * 0.4));
  const most = Math.max(0.2, ...weeks.map((k) => k.climate.wet));
  // The scale ends on a tenth, so the figure beside it is one a person can say.
  const top = Math.min(1, Math.ceil(most * 10 - 1e-9) / 10);
  return (
    <Paper frame={frame} height={height}>
      <line x1="0" x2={frame.width} y1={height - 0.5} y2={height - 0.5} stroke="var(--ds-hairline)" shapeRendering="crispEdges" />
      <text x={frame.width + frame.gutter} y="12" textAnchor="end" fontSize="12" fill="var(--ds-muted)" className="tabular-nums">
        {`${Math.round(top * 100)}%`}
      </text>
      {weeks.map((k) => {
        const h = Math.max(1, (k.climate.wet / top) * (height - 3));
        const x = Math.min(frame.width - w, (k.at / frame.days) * frame.width);
        return <rect key={k.at} data-lane="rain" x={px(x)} y={px(height - 1 - h)} width={px(w)} height={px(h)} rx={w / 2.5} className={RAIN_FILL} />;
      })}
    </Paper>
  );
});

/** Hours between sunrise and sunset across the window, on a scale that always spans at least four hours. */
export const DaylightLane = memo<{ place: Pick<TripPlace, 'lat'>; from: string; frame: LaneFrame; height: number }>(function DaylightLane({ place, from, frame, height }) {
  const { d, low, high } = useMemo(() => {
    const steps = Math.max(1, Math.round(frame.days / 7));
    const hours = Array.from({ length: steps + 1 }, (_, i) => daylightHours(place.lat, addDays(from, Math.round((i / steps) * frame.days))));
    const [least, most] = [Math.min(...hours), Math.max(...hours)];
    const air = Math.max(0, 4 - (most - least)) / 2;
    const [min, max] = [least - air, most + air];
    const y = (h: number) => 3 + (height - 6) * (1 - (h - min) / (max - min));
    return { d: `M${hours.map((h, i) => `${px((i / steps) * frame.width)},${px(y(h))}`).join('L')}`, low: least, high: most };
  }, [place.lat, from, frame, height]);
  return (
    <Paper frame={frame} height={height}>
      <path data-lane="daylight" data-low={low} data-high={high} d={d} stroke="var(--ds-chart-2)" fill="none" strokeWidth="1.25" strokeLinejoin="round" />
      <text x={frame.width + frame.gutter} y="12" textAnchor="end" fontSize="12" fill="var(--ds-muted)" className="tabular-nums">
        {`${Math.round(high)} h`}
      </text>
    </Paper>
  );
});

/** The mark of a lane beside its name. */
export const LaneKey: React.FC<{ className: string; line?: boolean }> = ({ className, line = false }) => <span aria-hidden="true" data-key="" className={cn('inline-block shrink-0 rounded-[var(--ds-radius-sm)]', line ? 'h-0.5 w-3' : 'size-2', className)} />;

