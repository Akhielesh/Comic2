// The next departures on one line of minutes from now. A mark stands where it is expected to leave, a late one drags a
// line behind it from where it was planned, a cancelled one is crossed out, and the minutes somebody needs to the platform
// are shaded: what stands in the shade leaves without them. The marks come closer as the minutes pass.
import React, { useMemo } from 'react';
import type { TransitDeparture } from '../../../../apiTypes';
import { cn } from '../../../../lib/utils';
import { useLinked, useLinkPointer, useMeasure } from '../kit';
import { labelWidth, px } from '../kit/scale';
import { useDescribed } from '../kit/link';
import { useScrub } from '../kit/useScrub';
import { FOCUS_RING, RADIUS_CONTROL } from '../../studioDesign';
import { MINUTE, canCatch, keyOf, leavesAt, placeNames, spanFor, stepFor } from './model';
import './departures.css';

const LANE = 17;
const LANES = 2;
const INK = 'fill-[var(--ds-ink)] text-[12px] font-semibold tabular-nums';
const QUIET = 'fill-[var(--ds-muted)] text-[12px] tabular-nums';

interface MarkProps {
  d: TransitDeparture;
  x: number;
  y: number;
  /** Too soon for somebody who still has to walk there. */
  quiet: boolean;
}
const opacityOf = (quiet: boolean, on: boolean, dim: boolean): number => (quiet && !on ? 0.45 : dim ? 0.55 : 1);

/** From when it should have left to when it will. */
const Late: React.FC<MarkProps & { from: number }> = ({ d, x, from, y, quiet }) => {
  const { on, dim } = useLinked(keyOf(d));
  return (
    <g className="db-mark" data-late="" opacity={opacityOf(quiet, on, dim)}>
      <line x1={px(from + 3)} x2={px(x - 5)} y1={y} y2={y} stroke="var(--ds-warning)" strokeWidth="2.5" className="db-late" />
      <circle cx={px(from)} cy={y} r="3" fill="var(--ds-canvas)" stroke="var(--ds-warning)" strokeWidth="2" />
    </g>
  );
};

const Mark: React.FC<MarkProps & { name: { x: number; lane: number | null }; lanes: number }> = ({ d, x, y, name, lanes, quiet }) => {
  const { on, dim } = useLinked(keyOf(d));
  return (
    <g className="db-mark" data-cancelled={d.cancelled || undefined} opacity={opacityOf(quiet, on, dim)}>
      {name.lane !== null ? (
        <>
          <line x1={px(x)} x2={px(x)} y1={y - 8} y2={(lanes - name.lane) * LANE - 1} stroke="var(--ds-hairline)" strokeWidth="1" />
          <text x={px(name.x)} y={(lanes - name.lane) * LANE - 5} textAnchor="middle" className={d.cancelled ? cn(QUIET, 'line-through') : INK}>{d.line}</text>
        </>
      ) : null}
      {d.cancelled ? (
        <path d={`M${px(x - 4)} ${y - 4}l8 8m0-8l-8 8`} stroke="var(--ds-danger-mark)" strokeWidth="2" strokeLinecap="round" />
      ) : (
        <circle cx={px(x)} cy={y} r={on ? 7 : 5} className="db-dot" fill="var(--ds-ink)" stroke="var(--ds-canvas)" strokeWidth="2" />
      )}
    </g>
  );
};

export const MinuteLine: React.FC<{
  departures: readonly TransitDeparture[];
  now: number;
  /** Minutes this person needs to the platform. */
  walk?: number;
  /** What a mark says when it is read. */
  words(d: TransitDeparture): string;
  station: string;
  onRead?(key: string | null): void;
}> = ({ departures, now, walk = 0, words, station, onRead }) => {
  const [attach, size] = useMeasure<HTMLDivElement>();
  const width = size.width || 640;
  const point = useLinkPointer();
  const span = spanFor(departures, now, walk);
  const x = (ms: number): number => 5 + Math.max(0, Math.min(1, (ms - now) / (span * MINUTE))) * (width - 12);
  const shown = departures.filter((d) => leavesAt(d) - now <= span * MINUTE).slice(0, 40);
  const names = placeNames(shown.map((d) => ({ key: keyOf(d), x: x(leavesAt(d)), w: labelWidth(d.line) * 1.22 + 2 })), width, LANES);
  const described = useMemo(() => shown.map((d) => ({ id: keyOf(d), words: words(d) })), [departures, now, span, words]); // eslint-disable-line react-hooks/exhaustive-deps
  useDescribed(described);
  const { bind } = useScrub({
    count: shown.length,
    width,
    padL: 0,
    padR: 0,
    label: `The next departures from ${station}, by the minute`,
    indexAt: (at) => shown.reduce((best, d, i) => (Math.abs(x(leavesAt(d)) - at) < Math.abs(x(leavesAt(shown[best])) - at) ? i : best), 0),
    valueText: (i) => described[i]?.words ?? '',
    onChange: (s) => {
      const key = s.index === null ? null : (described[s.index]?.id ?? null);
      point?.(key);
      onRead?.(key);
    }
  });
  if (!shown.length) return null;
  const lanes = 1 + Math.max(0, ...names.map((n) => n.lane ?? 0));
  const quiet = (d: TransitDeparture): boolean => !d.cancelled && !canCatch(d, now, walk);
  const y = lanes * LANE + 9;
  const height = y + 27;
  const step = stepFor(span, width);
  const minutes = (n: number): string => (span > 90 ? `${n % 60 === 0 ? `${n / 60} h` : `${Math.floor(n / 60)} h ${n % 60}`}` : `${n} min`);
  const ticks = Array.from({ length: Math.floor(span / step) }, (_, i) => (i + 1) * step);
  return (
    <div ref={attach} dir="ltr" {...bind} data-minute-line="" className={cn('min-w-0 cursor-default select-none', RADIUS_CONTROL, FOCUS_RING, bind.className)}>
      <svg aria-hidden="true" width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="block max-w-full overflow-visible">
        {walk ? <rect x="0" y={y - 9} width={px(x(now + walk * MINUTE))} height="18" rx="4" className="db-walk fill-[var(--ds-well-strong)]" /> : null}
        <line x1="0" x2={width} y1={y} y2={y} stroke="var(--ds-hairline)" strokeWidth="2" />
        {ticks.map((t) => <line key={t} x1={px(x(now + t * MINUTE))} x2={px(x(now + t * MINUTE))} y1={y + 5} y2={y + 9} stroke="var(--ds-hairline)" strokeWidth="1.5" />)}
        <text x="0" y={height - 3} className={INK}>Now</text>
        {ticks.map((t) => {
          const at = x(now + t * MINUTE);
          const w = labelWidth(minutes(t)) * 1.16;
          return at - w / 2 < 34 ? null : <text key={t} x={px(Math.min(width - w / 2, at))} y={height - 3} textAnchor="middle" className={QUIET}>{minutes(t)}</text>;
        })}
        {shown.map((d, i) => {
          const from = d.planned && d.expected && !d.cancelled ? x(Date.parse(d.planned)) : NaN;
          return x(leavesAt(d)) - from > 1 ? <Late key={`${keyOf(d)}:${i}`} d={d} x={x(leavesAt(d))} from={from} y={y} quiet={quiet(d)} /> : null;
        })}
        {shown.map((d, i) => <Mark key={`${keyOf(d)}:${i}`} d={d} x={x(leavesAt(d))} y={y} name={names[i]} lanes={lanes} quiet={quiet(d)} />)}
      </svg>
    </div>
  );
};
