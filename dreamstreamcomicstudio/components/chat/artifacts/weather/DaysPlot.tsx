// The next days beside (or under) the hours, on the same scale of temperature: the sky, the span from the coldest to the
// warmest, the chance of rain. Each day is one thing to point at, and pointing at it marks its hours in the other drawing.
import React, { useMemo } from 'react';
import type { WeatherDaily } from '../../../../apiTypes';
import { cn } from '../../../../lib/utils';
import { Icon, iconForWeather } from '../../../icons';
import { useLinkPointer, useMeasure } from '../kit';
import { px } from '../kit/scale';
import { useScrub } from '../kit/useScrub';
import { useDescribed } from '../kit/link';
import { FOCUS_RING, RADIUS_CONTROL } from '../../studioDesign';
import { plotFrame, RAIN_FILL, rainDepth, rainScale, TEMP_FILL, textWidth } from './HoursPlot';
import { dayWords, type Reader } from './model';

const TEXT = 'fill-[var(--ds-muted)] text-[12px] tabular-nums';
const STRONG = 'fill-[var(--ds-ink)] text-[12px] font-semibold tabular-nums';

export const DaysPlot: React.FC<{
  days: readonly WeatherDaily[];
  today: string;
  reader: Reader;
  scale: readonly [number, number];
  tall?: number;
  /** The day the person asked about. */
  focus?: string;
  /** Line up with the hours beside. Under them the sky needs less room. */
  aligned?: boolean;
  /** Room kept for the rain even when these days are dry, because the hours beside have some. */
  rainBeside?: boolean;
}> = ({ days, today, reader, scale, tall = 56, focus, aligned = false, rainBeside = false }) => {
  const [attach, size] = useMeasure<HTMLDivElement>();
  const point = useLinkPointer();
  const n = days.length;
  const W = size.width || 300;
  const slot = W / Math.max(1, n);
  const [lo, hi] = scale;
  const rain = useMemo(() => rainScale(days), [days]);
  const described = useMemo(() => days.map((d) => ({ id: `day:${d.date}`, words: dayWords(d, reader, today) })), [days, reader, today]);
  useDescribed(described);
  const { index, bind } = useScrub({
    count: n,
    width: W,
    padL: 0,
    padR: 0,
    mode: 'band',
    label: 'The next days',
    valueText: (i) => (days[i] ? dayWords(days[i], reader, today) : ''),
    onChange: (s) => point?.(s.index === null ? null : `day:${days[s.index]?.date}`)
  });
  if (!n) return null;

  const { sky, lineTop, lineEnd, rainEnd, height: H } = plotFrame(tall, rain !== null || rainBeside, aligned ? undefined : 24);
  const Y = (c: number) => lineTop + (lineEnd - lineTop) * (1 - (c - lo) / (hi - lo || 1));
  const bar = Math.min(10, slot * 0.3);
  const names = days.map((d) => reader.short(d.date));
  const tight = slot < Math.max(...names.map(textWidth)) + 4;

  return (
    <div {...bind} ref={attach} dir="ltr" data-days-plot="" className={cn('relative min-w-0 cursor-default select-none', RADIUS_CONTROL, FOCUS_RING, 'focus-visible:outline-offset-4')}>
      <svg aria-hidden="true" width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block max-w-full overflow-visible">
        {days.map((d, i) => {
          const x = px((i + 0.5) * slot);
          const on = index === i;
          const meant = index === null && d.date === focus;
          const chance = rain ? rain.of(d) : 0;
          const [a, b] = [Y(d.maxC), Y(d.minC)];
          const label = rain?.by === 'chance' ? `${Math.round(d.precipProb ?? 0)}%` : d.rainMm ? reader.rain(d.rainMm) : '';
          return (
            <g key={d.date} data-day={d.date} opacity={index === null || on ? 1 : 0.55} className="transition-opacity duration-[var(--ds-motion-fast)] motion-reduce:transition-none">
              {on || meant ? <rect x={px(i * slot) + 1} width={Math.max(0, px(slot) - 2)} height={H} rx="8" fill="var(--ds-ink)" fillOpacity="0.055" /> : null}
              <Icon name={iconForWeather(d.code)} size={20} x={x - 10} y={sky - 22} className="text-[var(--ds-ink)]" />
              <text x={x} y={a - 5} textAnchor="middle" className={STRONG}>{reader.temp(d.maxC)}</text>
              <rect x={x - bar / 2} width={bar} y={px(a)} height={px(Math.max(bar, b - a))} rx={bar / 2} className={TEMP_FILL} fillOpacity="0.85" />
              <text x={x} y={Math.max(b, a + bar) + 14} textAnchor="middle" className={TEXT}>{reader.temp(d.minC)}</text>
              {chance > 0 ? <rect x={x - Math.min(slot * 0.62, 26) / 2} width={Math.min(slot * 0.62, 26)} y={rainEnd - Math.max(2, chance * 24)} height={Math.max(2, chance * 24)} rx="2" className={RAIN_FILL} opacity={rainDepth(d.rainMm === undefined ? undefined : d.rainMm / 4)} /> : null}
              {chance >= 0.2 && textWidth(label) < slot + 4 ? <text x={x} y={rainEnd - Math.max(2, chance * 24) - 4} textAnchor="middle" className={TEXT} stroke="var(--ds-canvas)" strokeWidth="3" paintOrder="stroke">{label}</text> : null}
              <text x={x} y={H - 5} textAnchor="middle" className={on || meant || (index === null && !focus && d.date === today) ? STRONG : TEXT}>{tight ? names[i].slice(0, 2) : names[i]}</text>
            </g>
          );
        })}
        {rain ? <line x1="0" x2={W} y1={rainEnd + 0.5} y2={rainEnd + 0.5} stroke="var(--ds-hairline)" shapeRendering="crispEdges" /> : null}
      </svg>
    </div>
  );
};
