// The sun and the moon over the day of a place: their heights hour by hour, worked out from the position. Read any hour and
// both go to it.
import React, { useId, useMemo } from 'react';
import { cn } from '../../../../lib/utils';
import { moonAt, moonHeight, moonTimes, nextMoon, sunHeight, sunTimes } from '../../../../shared/weather/sky';
import { dayOf, momentOf, stampAt } from '../../../../shared/weather/time';
import { Icon } from '../../../icons';
import { useMeasure } from '../kit';
import { useScrub } from '../kit/useScrub';
import { px } from '../kit/scale';
import { chartHue, FOCUS_RING, RADIUS_CONTROL, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LABEL_SIZE, WIDGET_VALUE } from '../../studioDesign';
import { HOUR_MS, type Forecast, type Reader } from './model';
import { MoonDisc } from './Sky';
import { lengthWords } from './words';

const SUN = chartHue('fill', 4) ?? '';
const SUN_LINE = chartHue('stroke', 4) ?? '';
const QUARTERS = 4;

export const SunMoon: React.FC<{ f: Forecast; reader: Reader; now: number }> = ({ f, reader, now }) => {
  const [attach, size] = useMeasure<HTMLDivElement>();
  const { coords, tz } = f;
  const up = useId();
  const today = coords && tz ? stampAt(now, tz) : null;
  const sky = useMemo(() => {
    if (!coords || !tz || !today) return null;
    const start = momentOf(`${dayOf(today)}T00:00`, tz, coords.lng);
    if (start === null) return null;
    const { lat, lng } = coords;
    const end = start + 24 * HOUR_MS;
    const at = Array.from({ length: 24 * QUARTERS + 1 }, (_, i) => start + (i * HOUR_MS) / QUARTERS);
    const cross = sunTimes(start, end, lat, lng);
    const light = (from: number) => {
      const c = sunTimes(from, from + 24 * HOUR_MS, lat, lng);
      const [up, down] = [c.find((x) => x.up)?.at, c.find((x) => !x.up)?.at];
      return up !== undefined && down !== undefined && down > up ? down - up : null;
    };
    return { start, at, sun: at.map((ms) => sunHeight(ms, lat, lng)), moon: at.map((ms) => moonHeight(ms, lat, lng)), rise: cross.find((c) => c.up)?.at, set: cross.find((c) => !c.up)?.at, long: light(start), before: light(start - 24 * HOUR_MS), moonIs: moonTimes(start, end, lat, lng) };
  }, [coords, tz, today?.slice(0, 10)]); // eslint-disable-line react-hooks/exhaustive-deps
  const W = size.width || 320;
  const clock = (ms: number | undefined): string | null => {
    const s = ms === undefined ? null : stampAt(ms, tz);
    return s ? reader.clock(s) : null;
  };
  const whole = (n: number) => Math.abs(Math.round(n));
  const n = sky?.at.length ?? 0;
  const { index, bind } = useScrub({
    count: n,
    width: W,
    padL: 0,
    padR: 0,
    label: `The sun and the moon today in ${f.location}`,
    valueText: (i) => (sky ? `${clock(sky.at[i])}: the sun is ${whole(sky.sun[i])} degrees ${sky.sun[i] >= 0 ? 'up' : 'below the horizon'}, the moon ${sky.moon[i] >= 0 ? `${whole(sky.moon[i])} degrees up` : 'is down'}` : '')
  });
  if (!sky || !coords) return null;

  const here = Math.min(n - 1, Math.max(0, (now - sky.start) / (HOUR_MS / QUARTERS)));
  const at = index ?? here;
  const i = Math.round(at);
  const HORIZON = 74;
  const X = (k: number) => px((k / (n - 1)) * W);
  // 90 degrees up is the top of the band; the night only needs enough to show how deep it is.
  const Y = (deg: number) => px(deg >= 0 ? HORIZON - (deg / 90) * 68 : HORIZON - (deg / 90) * 30);
  const path = (heights: readonly number[]) => heights.map((d, k) => `${k ? 'L' : 'M'}${X(k)} ${Y(d)}`).join('');
  const moon = moonAt(sky.at[i]);
  const [full, dark] = [nextMoon(now, 180), nextMoon(now, 0)];
  const date = (ms: number) => new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', timeZone: tz }).format(ms);
  const change = sky.long !== null && sky.before !== null ? Math.round((sky.long - sky.before) / 60_000) : 0;
  const [rise, set] = [clock(sky.rise), clock(sky.set)];
  return (
    <div className="min-w-0">
      <p className={cn('m-0', WIDGET_VALUE)}>
        {sky.long !== null ? `${lengthWords(sky.long)} of daylight` : sky.sun[n >> 1] > 0 ? 'The sun does not set today' : 'The sun does not rise today'}
        {change ? <span className={cn('font-normal', WIDGET_LABEL)}>{`, ${Math.abs(change)} min ${change > 0 ? 'more' : 'less'} than yesterday`}</span> : null}
      </p>
      <div {...bind} ref={attach} dir="ltr" data-reading={index !== null || undefined} className={cn('relative mt-1 min-w-0 cursor-default select-none', RADIUS_CONTROL, FOCUS_RING)}>
        <svg aria-hidden="true" width={W} height={122} viewBox={`0 0 ${W} 122`} className="block max-w-full overflow-visible">
          <clipPath id={up}><rect width={W} height={HORIZON} /></clipPath>
          <path d={`${path(sky.sun)}L${W} ${HORIZON}L0 ${HORIZON}Z`} clipPath={`url(#${up})`} className={SUN} fillOpacity="0.13" />
          <path d={path(sky.moon)} fill="none" stroke="var(--ds-chart-3)" strokeWidth="1.25" strokeDasharray="2 4" strokeLinecap="round" />
          <path d={path(sky.sun)} fill="none" className={SUN_LINE} strokeWidth="2" />
          <line x1="0" x2={W} y1={HORIZON} y2={HORIZON} stroke="var(--ds-hairline)" shapeRendering="crispEdges" />
          {[6, 12, 18].map((h) => <text key={h} x={X(h * QUARTERS)} y={118} textAnchor="middle" className="fill-[var(--ds-muted)] text-[12px] tabular-nums">{clock(sky.at[h * QUARTERS])}</text>)}
          {index !== null ? <line x1={X(index)} x2={X(index)} y1="0" y2="103" stroke="var(--ds-ink)" strokeOpacity="0.4" shapeRendering="crispEdges" /> : null}
          <g className="wx-orb" style={{ transform: `translate(${X(at)}px, ${Y(sky.moon[i])}px)`, opacity: sky.moon[i] >= 0 ? 1 : 0.35 }}><MoonDisc r={7} lit={moon.lit} growing={moon.growing} south={coords.lat < 0} /></g>
          <g className="wx-orb" style={{ transform: `translate(${X(at)}px, ${Y(sky.sun[i])}px)`, opacity: sky.sun[i] >= -0.8 ? 1 : 0.35 }}>
            <circle r="13" className={SUN} fillOpacity="0.16" />
            <circle r="6.5" className={SUN} />
          </g>
        </svg>
      </div>
      <p className={cn('m-0 flex flex-wrap gap-x-5 gap-y-1', WIDGET_LABEL)}>
        {index !== null ? (
          <span>{`${clock(sky.at[i])}, sun ${whole(sky.sun[i])}° ${sky.sun[i] >= 0 ? 'up' : 'below the horizon'}, moon ${sky.moon[i] >= 0 ? `${whole(sky.moon[i])}° up` : 'down'}`}</span>
        ) : (
          <>
            {rise ? <span className="inline-flex items-center gap-1.5"><Icon name="sunrise" size={16} title="Sunrise" />{rise}</span> : null}
            {set ? <span className="inline-flex items-center gap-1.5"><Icon name="sunset" size={16} title="Sunset" />{set}</span> : null}
          </>
        )}
      </p>
      <div className="mt-3 flex items-center gap-3">
        <svg aria-hidden="true" width="36" height="36" viewBox="-18 -18 36 36" className="shrink-0"><MoonDisc r={16} lit={moon.lit} growing={moon.growing} south={coords.lat < 0} /></svg>
        <div className="min-w-0">
          <p className={cn('m-0', WIDGET_VALUE)}>{moon.name.charAt(0).toUpperCase() + moon.name.slice(1)}<span className={cn('font-normal text-[var(--ds-muted)]', WIDGET_LABEL_SIZE)}>{`, ${Math.round(moon.lit * 100)}% lit`}</span></p>
          <p className={cn('m-0', WIDGET_LABEL)}>
            {[clock(sky.moonIs.rise) ? `up at ${clock(sky.moonIs.rise)}` : null, clock(sky.moonIs.set) ? `down at ${clock(sky.moonIs.set)}` : null].filter(Boolean).join(', ')}
          </p>
        </div>
      </div>
      <p className={cn('m-0 mt-2', WIDGET_CAPTION)}>{full < dark ? `Full moon on ${date(full)}, new moon on ${date(dark)}.` : `New moon on ${date(dark)}, full moon on ${date(full)}.`} Worked out from the position of the place.</p>
    </div>
  );
};
