// The hours of a forecast in one drawing: the sky behind, the temperature as a line, the chance of rain as bars (darker for
// more of it), strong gusts where they come, and the clock with sunrise and sunset under it. One axis for all of it. A
// finger, the mouse or the arrow keys read it; the sun goes where the reader is.
import React, { useId, useMemo, useRef } from 'react';
import { cn } from '../../../../lib/utils';
import { STRONG_GUST_KPH, wetSpells } from '../../../../shared/weather/reading';
import { dayOf, hourOf } from '../../../../shared/weather/time';
import { useInViewPause } from '../../../ds';
import { Icon } from '../../../icons';
import { ScrubTrail, useLinked, useMeasure } from '../kit';
import { labelWidth, px } from '../kit/scale';
import { useScrub } from '../kit/useScrub';
import { chartHue, FOCUS_RING, RADIUS_CONTROL } from '../../studioDesign';
import { hourWords, sunMarks, type Forecast, type Hour, type Reader } from './model';
import { Sky } from './Sky';
import './weather.css';

export const RAIN_FILL = chartHue('fill', 3) ?? '';
export const TEMP_STROKE = 'var(--ds-hue-3)';
export const TEMP_FILL = chartHue('fill', 4) ?? '';
export const TEXT = 'fill-[var(--ds-muted)] text-[12px] tabular-nums';
export const STRONG = 'fill-[var(--ds-ink)] text-[12px] font-semibold tabular-nums';
/** The page's own colour around words, so a line behind them does not cross them out. */
export const HALO = { stroke: 'var(--ds-canvas)', strokeWidth: 3, strokeOpacity: 0.85, paintOrder: 'stroke' } as const;

/** How dark a bar is: the amount that falls in the hour, by the steps forecasters use for light, steady and heavy rain. */
export const rainDepth = (mm: number | undefined): number => (mm === undefined ? 0.6 : mm < 0.1 ? 0.3 : mm < 1 ? 0.5 : mm < 2.5 ? 0.7 : mm < 7.6 ? 0.88 : 1);

export interface RainScale {
  /** What the height of a bar means. */
  by: 'chance' | 'amount';
  /** The height of an hour, 0 to 1. */
  of(h: Pick<Hour, 'precipProb' | 'rainMm'>): number;
}
/** Bars by the chance where there is one, by the amount where there is not, and none where nothing is known or it stays dry. */
export const rainScale = (hours: readonly Pick<Hour, 'precipProb' | 'rainMm'>[]): RainScale | null => {
  if (hours.some((h) => h.precipProb !== undefined)) return hours.some((h) => (h.precipProb ?? 0) >= 15 || (h.rainMm ?? 0) >= 0.1) ? { by: 'chance', of: (h) => Math.min(1, Math.max(0, (h.precipProb ?? 0) / 100)) } : null;
  const top = Math.max(0, ...hours.map((h) => h.rainMm ?? 0));
  return top > 0 ? { by: 'amount', of: (h) => (h.rainMm ?? 0) / Math.max(2, top) } : null;
};

/** A smooth line through every point that never rises or falls further than the points do (monotone cubic). */
export const curve = (points: readonly (readonly [number, number])[]): string => {
  const n = points.length;
  if (n < 2) return '';
  const slope = points.slice(1).map(([x, y], i) => (y - points[i][1]) / (x - points[i][0] || 1));
  const at = points.map((_, i) => (i === 0 ? slope[0] : i === n - 1 ? slope[n - 2] : slope[i - 1] * slope[i] <= 0 ? 0 : (2 * slope[i - 1] * slope[i]) / (slope[i - 1] + slope[i])));
  let d = `M${px(points[0][0])} ${px(points[0][1])}`;
  for (let i = 1; i < n; i += 1) {
    const third = (points[i][0] - points[i - 1][0]) / 3;
    d += `C${px(points[i - 1][0] + third)} ${px(points[i - 1][1] + at[i - 1] * third)} ${px(points[i][0] - third)} ${px(points[i][1] - at[i] * third)} ${px(points[i][0])} ${px(points[i][1])}`;
  }
  return d;
};

/** Every how many hours the clock is written. */
const clockStep = (width: number, count: number, letters: number): number => {
  const each = width / Math.max(1, count - 1);
  return [1, 2, 3, 4, 6, 12, 24].find((s) => s * each >= letters * 7 + 14) ?? 24;
};

/** Where words go so that they stay inside: centred on x, or starting or ending on the edge. */
export const wordsInside = (x: number, text: string, W: number): { x: number; textAnchor: 'start' | 'middle' | 'end' } => {
  const half = textWidth(text) / 2;
  return x < half ? { x: 0, textAnchor: 'start' } : x > W - half ? { x: W, textAnchor: 'end' } : { x, textAnchor: 'middle' };
};

export interface ClockMark {
  key: string;
  x: number;
  text: string;
  anchor: 'start' | 'middle' | 'end';
  icon?: 'sunrise' | 'sunset';
  strong?: boolean;
}

/** The clock under the hours: the hour being read, or now, then sunrise and sunset, then the hours that leave them room. */
export const clockMarks = (f: Forecast, reader: Reader, W: number, index: number | null, count: number): ClockMark[] => {
  const hours = f.hours.slice(0, count);
  const step = W / Math.max(1, hours.length - 1);
  const taken: [number, number][] = [];
  const out: ClockMark[] = [];
  const put = (key: string, x: number, text: string, more: Pick<ClockMark, 'icon' | 'strong'> = {}) => {
    const w = textWidth(text) + (more.icon ? 19 : 0);
    const cx = Math.min(W - w / 2, Math.max(w / 2, x));
    if (!taken.every(([a, b]) => cx + w / 2 + 6 < a || cx - w / 2 - 6 > b)) return;
    taken.push([cx - w / 2, cx + w / 2]);
    // At an edge the words start (or end) exactly on it: the card has one left edge.
    const anchor = more.icon ? 'middle' : cx > x + 0.5 ? 'start' : cx < x - 0.5 ? 'end' : 'middle';
    out.push({ key, x: anchor === 'start' ? 0 : anchor === 'end' ? W : cx, text, anchor, ...more });
  };
  if (index !== null && hours[index]) put('read', index * step, reader.hour(hourOf(hours[index].time)), { strong: true });
  if (f.past !== null) put('now', f.past * step, 'Now', { strong: index === null });
  sunMarks(f, hours.length).forEach((m) => put(`sun${m.at}`, m.at * step, reader.clock(m.stamp), { icon: m.up ? 'sunrise' : 'sunset' }));
  const every = clockStep(W, hours.length, 5);
  hours.forEach((h, i) => {
    const hour = hourOf(h.time);
    if (hour === 0) put(`h${i}`, i * step, reader.short(dayOf(h.time)));
    else if (hour % every === 0) put(`h${i}`, i * step, reader.hour(hour));
  });
  return out;
};

interface HoursPlotProps {
  forecast: Forecast;
  reader: Reader;
  /** Points on the line. The last one closes the drawing: 25 of them are a day. */
  count: number;
  /** The temperatures at the foot and the top, shared with whatever stands beside. */
  scale: readonly [number, number];
  /** Px for the temperature. */
  tall?: number;
  /** Leave out the band of the sky: a row among others. */
  slim?: boolean;
  /** The days beside have rain: keep its room, so both drawings end on one line. */
  rainBeside?: boolean;
  /** Hours to mark under the line, for what the person wants to do. */
  windows?: readonly { from: number; to: number }[];
  label: string;
  onRead?: (index: number | null) => void;
  className?: string;
}

/** How wide words draw at 12 px. */
export const textWidth = (text: string): number => Math.ceil(labelWidth(text) * 1.16);

/** Where the parts of the drawing stand, from the top: the sky, the temperature, the rain, the clock. The days use it too, so 18° is at one height in both. */
export const plotFrame = (tall: number, rain: boolean, sky = 42) => {
  const lineTop = sky + 16;
  const lineEnd = lineTop + tall;
  const rainTop = lineEnd + 30;
  const rainEnd = rain ? rainTop + 26 : lineEnd + 18;
  return { sky, lineTop, lineEnd, rainTop, rainEnd, height: rainEnd + 20 };
};
const SLIM = { sky: 16, lineTop: 8 };

export const HoursPlot: React.FC<HoursPlotProps> = ({ forecast, reader, count, scale, tall = 56, slim = false, rainBeside = false, windows, label, onRead, className }) => {
  const [attach, size] = useMeasure<HTMLDivElement>();
  const root = useRef<HTMLDivElement | null>(null);
  const edge = useId();
  useInViewPause(root);
  const hours = useMemo(() => forecast.hours.slice(0, count), [forecast, count]);
  const n = hours.length;
  // Before it is measured (a test without layout) it is drawn at a common width.
  const W = size.width || 360;
  const step = W / Math.max(1, n - 1);
  const X = (i: number) => px(i * step);
  const [lo, hi] = scale;
  const rain = useMemo(() => rainScale(hours.slice(0, -1)), [hours]);
  const place = plotFrame(tall, rain !== null || rainBeside);
  const skyH = slim ? SLIM.sky : place.sky;
  const lineTop = slim ? SLIM.lineTop : place.lineTop;
  const lineEnd = lineTop + tall;
  const rainTop = slim ? lineEnd + 6 : place.rainTop;
  const rainEnd = slim ? rainTop + (rain ? 16 : 0) : place.rainEnd;
  const H = rainEnd + 20 + (windows?.length ? 5 : 0);
  const Y = (c: number) => px(lineTop + tall * (1 - (c - lo) / (hi - lo || 1)));

  const { index, bind } = useScrub({ count: n, width: W, padL: 0, padR: 0, label, valueText: (i) => (hours[i] ? hourWords(hours[i], reader) : ''), onChange: (s) => onRead?.(s.index) });
  // A day pointed at beside the drawing shows which of these hours are its own.
  const today = useLinked(`day:${hours[0] ? dayOf(hours[0].time) : ''}`);
  const nextDay = hours.find((h) => dayOf(h.time) !== dayOf(hours[0]?.time ?? ''));
  const next = useLinked(`day:${nextDay ? dayOf(nextDay.time) : ''}`);
  const midnight = nextDay ? hours.indexOf(nextDay) : -1;

  const d = useMemo(() => curve(hours.map((h, i) => [X(i), Y(h.tempC)] as const)), [hours, W, lo, hi, tall, lineTop]); // eslint-disable-line react-hooks/exhaustive-deps
  const { spells, sure } = useMemo(() => wetSpells(hours.slice(0, -1)), [hours]);

  if (n < 2) return null;
  const temps = hours.map((h) => h.tempC);
  const top = temps.indexOf(Math.max(...temps));
  const foot = temps.lastIndexOf(Math.min(...temps));
  const nowAt = forecast.past;
  const at = index ?? nowAt ?? 0;
  const read = index === null ? null : hours[index];
  const inside = (x: number, text: string) => wordsInside(x, text, W);
  const nowY = nowAt !== null ? Y(temps[0] + (temps[1] - temps[0]) * nowAt) : null;

  const axisY = rainEnd + (windows?.length ? 5 : 0) + 15;
  const words = clockMarks(forecast, reader, W, index, n);

  const gusts = hours.map((h) => h.gustKph ?? 0);
  const windiest = Math.max(...gusts) >= STRONG_GUST_KPH ? gusts.indexOf(Math.max(...gusts)) : -1;
  const gustWords = windiest >= 0 ? reader.wind(gusts[windiest]) : '';
  const gustW = 19 + textWidth(gustWords);
  const gustX = windiest >= 0 ? Math.min(W - gustW / 2, Math.max(gustW / 2 + 22, X(windiest))) : 0;
  // Between the sky and the line, or under the line where that is high up.
  const lineThere = windiest >= 0 ? Y(temps[windiest]) : 0;
  const gustY = lineThere > skyH + 24 ? skyH + 13 : lineThere + 20;
  const barWidth = Math.max(1, step - Math.min(2, step * 0.2));

  return (
    <div
      {...bind}
      ref={(el) => {
        root.current = el;
        attach(el);
      }}
      dir="ltr"
      data-hours-plot=""
      data-reading={index !== null || undefined}
      className={cn('relative min-w-0 cursor-default select-none', RADIUS_CONTROL, FOCUS_RING, 'focus-visible:outline-offset-4', className)}
    >
      <svg aria-hidden="true" width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block max-w-full overflow-visible">
        <clipPath id={edge}>
          <rect width={W} height={H} rx="6" />
        </clipPath>
        <g clipPath={`url(#${edge})`}>
          <Sky forecast={forecast} count={n} width={W} height={skyH} fade={slim ? lineEnd - skyH : tall - 4} at={slim ? null : at} quiet={slim} />
          {today.on && midnight > 0 ? <rect width={X(midnight)} height={rainEnd} fill="var(--ds-ink)" fillOpacity="0.06" /> : null}
          {next.on && midnight > 0 ? <rect x={X(midnight)} width={W - X(midnight)} height={rainEnd} fill="var(--ds-ink)" fillOpacity="0.06" /> : null}
        </g>
        {midnight > 0 ? <line x1={X(midnight)} x2={X(midnight)} y1={slim ? 4 : skyH} y2={rainEnd} stroke="var(--ds-hairline)" shapeRendering="crispEdges" /> : null}

        {rain ? (
          <g data-rain={rain.by}>
            {hours.slice(0, -1).map((h, i) => {
              const tallest = rainEnd - rainTop;
              const height = Math.max(rain.of(h) > 0 ? 1.5 : 0, rain.of(h) * tallest);
              return height ? <rect key={h.time + i} x={X(i) + (step - barWidth) / 2} y={rainEnd - height} width={barWidth} height={height} rx={Math.min(2, barWidth / 3)} className={RAIN_FILL} opacity={rainDepth(h.rainMm) * (index === null || index === i ? 1 : 0.55)} /> : null;
            })}
            <line x1="0" x2={W} y1={rainEnd + 0.5} y2={rainEnd + 0.5} stroke="var(--ds-hairline)" shapeRendering="crispEdges" />
            {index === null
              ? spells.map((s) => {
                  // The words stand over the tallest bar of the stretch: how likely, and how much in all.
                  const inBars = hours.slice(s.from, s.to).map((h) => rain.of(h));
                  const peak = s.from + inBars.indexOf(Math.max(...inBars));
                  const amount = s.mm !== undefined && s.mm >= 0.1 ? reader.rain(s.mm) : null;
                  const chance = s.chance !== undefined ? `${Math.round(s.chance)}%` : null;
                  const text = slim ? chance ?? amount : [chance, sure ? amount : null].filter(Boolean).join(', ');
                  if (!text || (s.to - s.from) * step < 10) return null;
                  return (
                    <text key={s.from} {...inside(X(peak) + step / 2, text)} y={rainEnd - Math.max(...inBars) * (rainEnd - rainTop) - 4} className={TEXT} {...HALO}>
                      {text}
                    </text>
                  );
                })
              : null}
          </g>
        ) : null}

        <ScrubTrail d={d} x={index === null ? null : X(index)} box={{ x: 0, y: 0, width: W, height: H }} color={TEMP_STROKE} strokeWidth={slim ? 1.75 : 2.25} />
        {windows?.map((w) => (
          <line key={w.from} data-window="" x1={X(w.from) + 2} x2={X(Math.min(w.to, n - 1)) - 2} y1={rainEnd + 4} y2={rainEnd + 4} stroke="var(--ds-ink)" strokeWidth="3" strokeLinecap="round" />
        ))}

        {index === null && !slim ? (
          <>
            {top * step > 34 || nowAt === null ? <text {...inside(X(top), reader.temp(temps[top]))} y={Y(temps[top]) - 7} className={STRONG}>{reader.temp(temps[top])}</text> : null}
            {foot * step > 34 || nowAt === null ? <text {...inside(X(foot), reader.temp(temps[foot]))} y={Y(temps[foot]) + 17} className={TEXT} {...HALO}>{reader.temp(temps[foot])}</text> : null}
            {windiest >= 0 ? (
              <g data-gust="">
                <Icon name="wind" size={15} x={gustX - gustW / 2} y={gustY - 12} className="text-[var(--ds-ink)]" />
                <text x={gustX - gustW / 2 + 19} y={gustY} className={TEXT} {...HALO}>{gustWords}</text>
              </g>
            ) : null}
          </>
        ) : null}
        {nowY !== null && index === null ? <circle cx={X(nowAt!)} cy={nowY} r={slim ? 3.5 : 4.5} className={TEMP_FILL} stroke="var(--ds-canvas)" strokeWidth="2" /> : null}

        {read && index !== null ? (
          <g data-cursor="">
            <line x1={X(index)} x2={X(index)} y1={slim ? 2 : 6} y2={rainEnd} stroke="var(--ds-ink)" strokeOpacity="0.55" shapeRendering="crispEdges" />
            <circle cx={X(index)} cy={Y(read.tempC)} r="4.5" className={TEMP_FILL} stroke="var(--ds-canvas)" strokeWidth="2" />
            {slim ? null : <text {...inside(X(index), reader.temp(read.tempC))} y={Y(read.tempC) - 9} className={STRONG} {...HALO}>{reader.temp(read.tempC)}</text>}
          </g>
        ) : null}

        {words.map((w) => (
          <g key={w.key}>
            {w.icon ? <Icon name={w.icon} size={15} x={w.x - (textWidth(w.text) + 19) / 2} y={axisY - 12} className="text-[var(--ds-muted)]" /> : null}
            <text x={w.icon ? w.x + 9.5 : w.x} y={axisY} textAnchor={w.anchor} className={w.strong ? STRONG : TEXT}>{w.text}</text>
          </g>
        ))}
      </svg>
    </div>
  );
};
