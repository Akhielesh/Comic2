import React, { useId, useMemo, useRef } from 'react';
import type { StockRange } from '../../../../apiTypes';
import { cn } from '../../../../lib/utils';
import { Icon, type IconName } from '../../../icons';
import { FOCUS_RING, RADIUS_CONTROL } from '../../studioDesign';
import { timeLabel, timeTicks, useChartMorph, useMeasure, useScrub } from '../kit';
import type { ScrubState } from '../kit/useScrub';
import { domainOf, labelWidth, niceTicks, px } from '../kit/scale';
import { placesOf } from './model';
import './markets.css';

// The line of the market cards, read along a trail: the part up to the reader's finger stays, the rest steps back, and
// what the point is stands above it as words, not in a box. A press and a drag (or two fingers) measures between two
// days. One line has its figures on the right; several have their names there, so no line is told by its colour alone.
// Dates run left to right in every language, as they do on every price chart.

export interface TrailLine {
  id: string;
  /** Written at the end of the line when there is more than one. Short: a symbol, a bank. */
  name: string;
  /** After the name at the end of the line: its move, or its move up to the day that is read. */
  tag?: string;
  color: string;
  /** One value per date. NaN before the line begins. */
  values: readonly number[];
  width?: number;
  dash?: string;
  /** A line behind the others, for comparison. It never stretches the scale beyond what it needs. */
  quiet?: boolean;
  /** Stays at its value until the next one: a policy rate. */
  step?: boolean;
  hidden?: boolean;
  /** Steps back while another one is looked at. */
  faint?: boolean;
}
export interface TrailMark {
  index: number;
  icon: IconName;
  /** In full, shown when the day is read: "Results published". */
  label: string;
}
export interface TrailCandle {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
}

interface TrailChartProps {
  name: string;
  dates: readonly string[];
  lines: readonly TrailLine[];
  range?: StockRange;
  /** Drawn instead of the first line; one per date. */
  candles?: readonly TrailCandle[];
  /** A value to stand against: the close before. */
  baseline?: number;
  baselineName?: string;
  /** Values above and under zero, or bars: zero must be on it. */
  zero?: boolean;
  marks?: readonly TrailMark[];
  /** Two days to shade: the best stretch, the worst one. */
  shade?: readonly [number, number] | null;
  format: (n: number) => string;
  /** On the axis, where a short figure is enough. */
  formatTick?: (n: number) => string;
  /** What a day is called. The usual words for its range when left out. */
  formatDate?: (date: string) => string;
  /** What is written above the point. The day and the first line's value when left out. */
  words?: (index: number, from?: number) => string;
  /** The points stand evenly and not by the calendar: a trading day has no night in it. */
  even?: boolean;
  /** Where each point stands, 0 to 1, when it is not a day: the length of a loan. */
  places?: readonly number[];
  /** The words under the axis, when they are not days. */
  axis?: (width: number) => readonly { index: number; label: string }[];
  /** Every point of the lines is a figure somebody gave, and is drawn as one. */
  dots?: boolean;
  /** The points whose figure is written over the line. */
  figures?: (width: number) => readonly number[];
  /** Wash under a single line. */
  area?: boolean;
  /** Without axes: a small line in a glance, with its lowest and highest point named. */
  small?: boolean;
  onRead?: (state: ScrubState) => void;
  /** The end of the line is a price of now. */
  live?: boolean;
  height?: number;
  aspect?: number;
  maxHeight?: number;
  className?: string;
}

/** Labels at 12 px, from the kit's width at 10. */
const wide = (text: string): number => Math.ceil(labelWidth(text) * 1.2);
const LANE = 20;
/** Every figure of an axis with as many decimals as the finest one, so they stand under each other. */
const evenDecimals = (texts: string[]): string[] => {
  const of = (t: string) => /\.(\d+)(?=\D*$)/.exec(t)?.[1].length ?? 0;
  const most = Math.max(0, ...texts.map(of));
  return texts.map((t) => {
    const have = of(t);
    return have === most || !/\d/.test(t) ? t : t.replace(/(\d)(?=\D*$)/, `$1${have ? '' : '.'}${'0'.repeat(most - have)}`);
  });
};

/** Heights for names at the right edge, moved apart where they would touch, in the order they came. */
const apart = (tops: number[], gap: number, lo: number, hi: number): number[] => {
  const order = tops.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y);
  order.forEach((o, k) => { o.y = Math.max(o.y, k ? order[k - 1].y + gap : lo); });
  for (let k = order.length - 1; k >= 0; k -= 1) order[k].y = Math.min(order[k].y, k === order.length - 1 ? hi : order[k + 1].y - gap);
  const out = [...tops];
  order.forEach((o) => { out[o.i] = o.y; });
  return out;
};

export const TrailChart: React.FC<TrailChartProps> = ({
  name, dates, lines, range, candles, baseline, baselineName, zero = false, marks = [], shade = null, format, formatTick = format, formatDate, words, even, places, axis, dots = false, figures, area = false, small = false, onRead, live = false,
  height = 176, aspect = 0.32, maxHeight = 300, className
}) => {
  const [attach, size] = useMeasure<HTMLDivElement>();
  const id = useId();
  const width = size.width || 640;
  const n = dates.length;
  const shown = lines.filter((l) => !l.hidden);
  const drawn = shown.filter((l) => l.values.some(Number.isFinite));
  const named = lines.length > 1 && !candles && !places;

  const xs = useMemo(() => (places ? [...places] : even || candles ? dates.map((_, i) => (candles ? (i + 0.5) / n : n > 1 ? i / (n - 1) : 0)) : placesOf(dates)), [dates, even, candles, n, places]);
  const [lo, hi] = useMemo(() => {
    const loud = drawn.filter((l) => !l.quiet);
    const all = candles ? candles.flatMap((c) => [c.low, c.high]) : (loud.length ? loud : drawn).flatMap((l) => [...l.values]);
    const quiet = candles ? [] : drawn.filter((l) => l.quiet && loud.length).flatMap((l) => [...l.values]);
    return domainOf([...all, ...quiet], { baseline, includeZero: zero, padRatio: figures ? 0.16 : small ? 0.04 : 0.07 });
  }, [drawn.map((l) => l.id).join(), lines, candles, baseline, zero, small]); // eslint-disable-line react-hooks/exhaustive-deps

  const H = small ? height : Math.round(Math.min(maxHeight, Math.max(height, width * aspect)));
  const ticks = small ? [] : niceTicks(lo, hi, H > 220 ? 5 : 4);
  const tickText = evenDecimals(ticks.map(formatTick));
  const gutter = Math.max(0, ...tickText.map(wide)) + 8;
  // Room for the longest move, so the line does not shift while days are read.
  // The names at the ends may take more of a narrow chart: a cut name says nothing.
  const names = named ? Math.min(width * (width < 320 ? 0.5 : small || width < 420 ? 0.42 : 0.3), Math.max(0, ...drawn.map((l) => wide(l.name) + (l.tag === undefined ? 0 : Math.max(wide(l.tag), 34) + 6))) + 10) : 0;
  const lane = !small && marks.length ? 20 : 0;
  const box = { x: small ? 3 : named ? gutter : 0, y: small ? LANE : LANE + 4, right: named ? names : small ? 4 : gutter, bottom: small ? (named ? 6 : LANE - 2) : 22 + lane, inset: places ? 14 : 0 };
  // Points that are written out keep half a figure's room at both ends.
  const W = Math.max(1, width - box.x - box.right - 2 * box.inset);
  const PH = Math.max(1, H - box.y - box.bottom);
  const left = box.x + box.inset;
  const X = (i: number) => left + xs[i] * W;
  const Y = (v: number) => box.y + (1 - (v - lo) / (hi - lo || 1)) * PH;

  const lead = drawn.find((l) => !l.quiet) ?? drawn[0];
  const dateWords = formatDate ?? ((d: string) => timeLabel(d, range));
  const valueAt = (i: number) => (candles ? candles[i]?.close : lead?.values[i]);
  const say = words ?? ((i: number, from?: number) => {
    const v = valueAt(i);
    if (from !== undefined) return `${dateWords(dates[from])} to ${dateWords(dates[i])}`;
    return [dateWords(dates[i]), v !== undefined && Number.isFinite(v) ? format(v) : ''].filter(Boolean).join('\u2002');
  });

  const scrub = useScrub({
    count: n,
    width,
    padL: left,
    padR: box.right + box.inset,
    indexAt: (x) => {
      const at = (x - left) / W;
      let a = 0;
      let b = n - 1;
      while (b - a > 1) {
        const mid = (a + b) >> 1;
        if (xs[mid] <= at) a = mid;
        else b = mid;
      }
      return at - xs[a] <= xs[b] - at ? a : b;
    },
    label: name,
    valueText: (i) => [say(i), ...marks.filter((m) => m.index === i).map((m) => m.label)].join(', '),
    onChange: onRead
  });
  const at = scrub.index !== null && scrub.index < n ? scrub.index : null;
  const measured = scrub.range && scrub.range[1] < n ? scrub.range : null;

  // ---- the lines: one path each, moved from the shape on screen to the new one ----
  const paths = useRef(new Map<string, SVGPathElement | null>());
  const unit = (l: TrailLine) => {
    const keep = l.values.map((v, i) => [v, i] as const).filter(([v]) => Number.isFinite(v));
    if (!l.step) return { xs: keep.map(([, i]) => xs[i]), ys: keep.map(([v]) => (v - lo) / (hi - lo || 1)) };
    const out = { xs: [] as number[], ys: [] as number[] };
    keep.forEach(([v, i], k) => {
      if (k) { out.xs.push(xs[i]); out.ys.push((keep[k - 1][0] - lo) / (hi - lo || 1)); }
      out.xs.push(xs[i]);
      out.ys.push((v - lo) / (hi - lo || 1));
    });
    return out;
  };
  const path = (s: { xs: readonly number[]; ys: readonly number[] }) => {
    let d = '';
    for (let i = 0; i < s.xs.length; i += 1) d += `${i ? 'L' : 'M'}${px(left + s.xs[i] * W)} ${px(box.y + (1 - s.ys[i]) * PH)}`;
    return d;
  };
  const shapes = drawn.map(unit);
  const close = (d: string, s: { xs: readonly number[] }) => (d && s.xs.length ? `${d}L${px(left + s.xs[s.xs.length - 1] * W)} ${box.y + PH}L${px(left + s.xs[0] * W)} ${box.y + PH}Z` : '');
  useChartMorph(
    { lines: shapes },
    (shape) => {
      shape.lines.forEach((s, k) => {
        const l = drawn[k];
        if (!l) return;
        const d = path(s);
        paths.current.get(l.id)?.setAttribute('d', d);
        paths.current.get(`${l.id}:trail`)?.setAttribute('d', d);
        if (k === 0) paths.current.get('area')?.setAttribute('d', close(d, s));
      });
    },
    `${drawn.map((l) => l.id).join()}|${dates[0]}|${dates[n - 1]}|${n}|${lead?.values[0]}|${range ?? ''}|${zero}`
  );

  if (n < 2 || (!drawn.length && !candles)) return null;

  const timeSlots = Math.max(2, Math.floor(W / 78));
  const times = axis ? axis(W) : small ? [] : timeTicks(dates, range, timeSlots);
  const ends = named ? apart(drawn.map((l) => { let i = n - 1; while (i > 0 && !Number.isFinite(l.values[i])) i -= 1; return Y(l.values[i]); }), 15, box.y + 4, box.y + PH) : [];

  // The words over the point stay inside the drawing.
  const over = at !== null ? say(at, measured ? (measured[0] === at ? measured[1] : measured[0]) : undefined) : '';
  const overX = at !== null ? (measured ? (X(measured[0]) + X(measured[1])) / 2 : X(at)) : 0;
  const half = wide(over) / 2 + 2;
  const overAt = Math.min(width - half, Math.max(half, overX));
  const mark = at !== null ? marks.find((m) => m.index === at) : undefined;
  // Marks closer than an icon's width would sit on each other: the newest of a crowd stays, the rest are points.
  const roomy: boolean[] = [];
  for (let k = marks.length - 1, last = Infinity; k >= 0; k -= 1) {
    const x = X(marks[k].index);
    roomy[k] = last - x >= 20;
    if (roomy[k]) last = x;
  }

  // The lowest and the highest point of a small line, named.
  const finite = small && !named && !axis && lead ? lead.values.map((v, i) => [v, i] as const).filter(([v]) => Number.isFinite(v)) : [];
  const top = finite.reduce<readonly [number, number] | null>((m, p) => (!m || p[0] > m[0] ? p : m), null);
  const foot = finite.reduce<readonly [number, number] | null>((m, p) => (!m || p[0] < m[0] ? p : m), null);
  const extreme = (p: readonly [number, number] | null, y: number) => {
    if (!p) return null;
    const text = format(p[0]);
    const w = wide(text) / 2 + 2;
    return <text x={Math.min(width - w, Math.max(w, X(p[1])))} y={y} textAnchor="middle" opacity={at !== null ? 0 : 1}>{text}</text>;
  };

  // The name of the line to stand against goes where the chart leaves it room: at one end or the other, over it or under.
  const spot = (() => {
    if (!baselineName || baseline === undefined || !Number.isFinite(baseline)) return null;
    const points = (candles ? candles.map((c) => c.close) : (lead?.values ?? [])).map((v, i) => [X(i), Y(v)] as const).filter(([, y]) => Number.isFinite(y));
    const long = wide(baselineName) + 8;
    const line = Y(baseline);
    const first = line > box.y + PH / 2;
    const free = [first, !first].flatMap((over) => [false, true].map((right) => {
      const [a, b] = over ? [line - 17, line - 2] : [line + 2, line + 17];
      const near = points.filter(([x]) => (right ? x >= box.x + W - long : x <= box.x + long)).map(([, y]) => y);
      // How far the line stays from the words; below zero is how much of it runs through them.
      const through = near.filter((y, i) => (y >= a && y <= b) || (i > 0 && Math.min(y, near[i - 1]) < a && Math.max(y, near[i - 1]) > b)).length;
      const [high, low] = [Math.min(...near), Math.max(...near)];
      return { over, right, room: a < box.y || b > box.y + PH ? -2 : !near.length ? 99 : through ? -through / near.length : high > b ? high - b : low < a ? a - low : 0 };
    }));
    return free.reduce((best, f) => (f.room > best.room ? f : best));
  })();

  const cut = `${id}-trail`;
  const slot = candles ? W / n : 0;
  return (
    <div dir="ltr" className={cn('mk-chart min-w-0', className)}>
      <div {...scrub.bind} ref={attach} data-trail-chart="" className={cn('relative w-full cursor-crosshair select-none', RADIUS_CONTROL, FOCUS_RING)} style={{ ...scrub.bind.style, height: H }}>
        <svg aria-hidden="true" width="100%" height={H} viewBox={`0 0 ${width} ${H}`} className="block overflow-visible">
          <defs>
            <clipPath id={cut}>
              <rect x={box.x - 4} y={0} width={at === null ? width : Math.max(0, X(at) - box.x + 4)} height={H} />
            </clipPath>
            <linearGradient id={`${id}-wash`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor={lead?.color} stopOpacity="0.16" />
              <stop offset="1" stopColor={lead?.color} stopOpacity="0" />
            </linearGradient>
          </defs>

          {ticks.map((t, i) => (
            <g key={t}>
              <line className="mk-grid" x1={box.x} x2={width - box.right} y1={Y(t)} y2={Y(t)} style={zero && t === 0 ? { stroke: 'var(--ds-faint)' } : undefined} />
              <text x={named ? gutter - 8 : width - box.right + 8} y={Y(t) + 4} textAnchor={named ? 'end' : 'start'}>{tickText[i]}</text>
            </g>
          ))}

          {shade ? <rect data-shade="" x={X(shade[0])} width={Math.max(1, X(shade[1]) - X(shade[0]))} y={box.y} height={PH} fill="var(--ds-ink)" opacity="0.08" /> : null}
          {measured ? <rect x={X(measured[0])} width={Math.max(1, X(measured[1]) - X(measured[0]))} y={box.y} height={PH} fill="var(--ds-ink)" opacity="0.08" /> : null}

          {baseline !== undefined && Number.isFinite(baseline) ? (
            <g>
              <line x1={box.x} x2={box.x + W} y1={Y(baseline)} y2={Y(baseline)} stroke="var(--ds-faint)" strokeWidth="1" strokeDasharray="2 4" />
            </g>
          ) : null}

          {candles ? (
            <g>
              {candles.map((c, i) => {
                const up = c.close >= c.open;
                const w = Math.max(1.5, Math.min(11, slot * 0.62));
                const color = up ? 'var(--ds-success-text)' : 'var(--ds-danger-text)';
                const [y1, y2] = [Y(Math.max(c.open, c.close)), Y(Math.min(c.open, c.close))];
                return (
                  <g key={c.date} stroke={color} opacity={at !== null && i > at ? 0.28 : 1}>
                    <line x1={X(i)} x2={X(i)} y1={Y(c.high)} y2={y1} />
                    <line x1={X(i)} x2={X(i)} y1={y2} y2={Y(c.low)} />
                    {/* A day that rose is hollow, one that fell is filled: the colour only repeats it. */}
                    <rect x={X(i) - w / 2} y={y1} width={w} height={Math.max(1, y2 - y1)} fill={up ? 'var(--widget-ground, var(--ds-canvas))' : color} />
                  </g>
                );
              })}
            </g>
          ) : (
            <g className="mk-lines">
              {area && lead ? <path ref={(el) => { paths.current.set('area', el); }} d={close(path(shapes[drawn.indexOf(lead)]), shapes[drawn.indexOf(lead)])} fill={`url(#${id}-wash)`} opacity={at === null ? 1 : 0.4} /> : null}
              {drawn.map((l, k) => {
                const d = path(shapes[k]);
                const line = { d, fill: 'none', stroke: l.color, strokeWidth: l.width ?? (l.quiet ? 1.5 : 2), strokeDasharray: l.dash, strokeLinejoin: 'round', strokeLinecap: 'round' } as const;
                return (
                  <g key={l.id}>
                    <path ref={(el) => { paths.current.set(l.id, el); }} {...line} opacity={at === null ? (l.faint ? 0.3 : 1) : l.faint ? 0.12 : 0.28} />
                    <path ref={(el) => { paths.current.set(`${l.id}:trail`, el); }} {...line} clipPath={`url(#${cut})`} opacity={at === null ? 0 : l.faint ? 0.35 : 1} />
                  </g>
                );
              })}
            </g>
          )}

          {spot && baseline !== undefined ? <text data-baseline="" x={spot.right ? box.x + W - 4 : box.x + 2} textAnchor={spot.right ? 'end' : 'start'} y={Y(baseline) + (spot.over ? -5 : 14)}>{baselineName}</text> : null}
          {dots ? drawn.map((l) => l.values.map((v, i) => (Number.isFinite(v) && at !== i ? <circle key={`${l.id}:${i}`} cx={X(i)} cy={Y(v)} r={l.quiet ? 1.75 : 2.75} fill={l.color} opacity={at === null ? 1 : 0.35} /> : null))) : null}
          {lead && at === null && figures ? figures(W).map((i) => {
            const y = Y(lead.values[i]);
            const above = lines.filter((l) => l !== lead && !l.hidden && l.values[i] > lead.values[i] && y - Y(l.values[i]) < 22).map((l) => Y(l.values[i]));
            // Under the point where another line runs just above it. At the foot of the chart the days stand there: then over both lines.
            const over = above.length > 0 && y + 19 <= box.y + PH + 2;
            // A figure over a line that climbs stands a little to the left of its point, over one that falls to the right.
            const [a, b] = [Math.max(0, i - 1), Math.min(n - 1, i + 1)];
            const slope = (Y(lead.values[b]) - Y(lead.values[a])) / Math.max(1, X(b) - X(a));
            const aside = (Math.abs(slope) > 0.12 ? 12 : 0) * Math.sign(slope) * (over ? -1 : 1);
            return Number.isFinite(lead.values[i]) ? <text key={`f${i}`} data-strong="" x={Math.min(width - 20, Math.max(20, X(i) + aside))} y={over ? y + 19 : Math.min(y, ...above) - 9} textAnchor="middle">{format(lead.values[i])}</text> : null;
          }) : null}
          {named ? drawn.map((l, k) => <text key={l.id} data-strong="" x={box.x + W + 8} y={ends[k] + 4} style={{ fill: l.color, opacity: l.faint ? 0.45 : 1 }}>{l.name}{l.tag ? <tspan dx="5">{l.tag}</tspan> : null}</text>) : null}
          {extreme(top, 14)}
          {foot && top && foot[1] !== top[1] ? extreme(foot, H - 3) : null}

          {marks.map((m, k) => {
            const on = at === m.index;
            const x = X(m.index);
            const y = box.y + PH + 3;
            return (
              <g key={`${m.index}:${m.label}`} className="mk-mark" data-on={on || undefined}>
                {on ? <line x1={x} x2={x} y1={box.y} y2={y} stroke="var(--ds-faint)" strokeWidth="1" /> : null}
                {roomy[k] || on ? <g transform={`translate(${x - 7} ${y})`}><Icon name={m.icon} size={14} /></g> : <circle cx={x} cy={y + 7} r="1.5" fill="currentColor" />}
              </g>
            );
          })}

          {mark ? (
            (() => {
              const w = wide(mark.label) / 2 + 2;
              return <text data-strong="" x={Math.min(width - w, Math.max(w, X(mark.index)))} y={H - 5} textAnchor="middle">{mark.label}</text>;
            })()
          ) : times.map((t) => {
            const w = wide(t.label) / 2 + 1;
            return <text key={t.index} x={Math.min(width - w, Math.max(w, X(t.index)))} y={H - 5} textAnchor="middle">{t.label}</text>;
          })}

          {at !== null ? (
            <g>
              <line x1={X(at)} x2={X(at)} y1={small ? 18 : box.y - 4} y2={box.y + PH} stroke="var(--ds-faint)" strokeWidth="1" />
              {candles ? null : drawn.map((l) => (Number.isFinite(l.values[at]) ? <circle key={l.id} cx={X(at)} cy={Y(l.values[at])} r="4" fill={l.color} stroke="var(--widget-ground, var(--ds-canvas))" strokeWidth="2" /> : null))}
              <text data-strong="" x={overAt} y="13" textAnchor="middle">{over}</text>
            </g>
          ) : lead && !candles && !named && !dots ? (
            <circle cx={X(n - 1)} cy={Y(lead.values[n - 1])} r="3.5" fill={lead.color} />
          ) : null}
        </svg>
        {live && at === null && lead && !candles ? (
          <span aria-hidden="true" className="ds-live-dot ds-live-dot-settle pointer-events-none absolute -ml-[3px] -mt-[3px] size-1.5 rounded-full bg-current" style={{ left: X(n - 1), top: Y(lead.values[n - 1]), color: lead.color }} />
        ) : null}
      </div>
    </div>
  );
};
