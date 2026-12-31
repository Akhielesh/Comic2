// The sky over the hours of a forecast, drawn from its figures: the light from the height of the sun, the sun and the moon
// where they stand (the moon with its real phase), cloud over as much of the sky as the forecast gives, and rain under it
// where it will fall. It sits behind the temperature and fades into the page, so it is a ground and not a box.
import React, { memo, useId, useMemo } from 'react';
import { moonAt, moonHeight } from '../../../../shared/weather/sky';
import { isSnowCode, isWetCode, wetness } from '../../../../shared/weather/reading';
import { chartHue } from '../../studioDesign';
import { HOUR_MS, type Forecast, type Hour } from './model';

export const SUN_FILL = chartHue('fill', 4) ?? '';
export const RAIN_STROKE = chartHue('stroke', 3) ?? '';
const clamp = (n: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n));

/** Always the same clouds for the same hours: a picture that changes by itself would say something that is not there. */
const speck = (n: number): number => {
  const x = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return x - Math.floor(x);
};

/** How much of the sky is covered, 0 to 1: the service's figure, or what its word for the sky means. */
export const cover = (h: Pick<Hour, 'cloud' | 'code'>): number =>
  h.cloud !== undefined ? clamp(h.cloud / 100) : isWetCode(h.code) || h.code === 45 || h.code === 48 ? 1 : ({ 0: 0, 1: 0.15, 2: 0.45, 3: 0.95 } as Record<number, number>)[h.code] ?? 0.5;

/** Day, low sun and night as shares of the light at a height of the sun. */
export const lightAt = (sun: number): { day: number; low: number; night: number } => ({
  day: clamp((sun + 3) / 12),
  low: clamp(1 - Math.abs(sun + 0.5) / 7.5),
  night: clamp((-sun - 1) / 9)
});

/** The lit part of the moon as one shape. North of the equator it grows from the right. */
export const moonPath = (r: number, lit: number, growing: boolean, south: boolean): string => {
  const right = growing !== south;
  const k = r * Math.abs(1 - 2 * lit);
  // The limb, then back along the edge of the light: bulging away from it when more than half is lit.
  const limb = right ? 1 : 0;
  const back = lit > 0.5 ? limb : 1 - limb;
  return `M0 ${-r}A${r} ${r} 0 0 ${limb} 0 ${r}A${k.toFixed(2)} ${r} 0 0 ${back} 0 ${-r}Z`;
};

export const MoonDisc: React.FC<{ r: number; lit: number; growing: boolean; south?: boolean }> = ({ r, lit, growing, south = false }) => (
  <>
    <circle r={r} fill="var(--ds-chart-3)" fillOpacity="0.28" />
    <path d={moonPath(r, lit, growing, south)} fill="var(--ds-chart-2)" />
  </>
);

interface SkyProps {
  forecast: Pick<Forecast, 'hours' | 'coords'>;
  /** Points drawn; the last one ends the drawing. */
  count: number;
  width: number;
  /** The band the clouds and the sun live in. The light fades out over `fade` px below it. */
  height: number;
  fade?: number;
  /** The hour the sun and the moon are drawn at, in hours from the start. */
  at: number | null;
  /** No sun, no rain: only the light, behind a lane that has something else to say. */
  quiet?: boolean;
}

/** Blue by day, warm where the sun is low, deep blue by night. */
const LIGHT = { day: 'var(--ds-hue-7)', low: 'var(--ds-hue-3)', night: 'color-mix(in srgb, var(--ds-hue-1) 62%, #10142c)' } as const;

const Light: React.FC<Pick<SkyProps, 'forecast' | 'count' | 'width' | 'height'> & { fade: number }> = ({ forecast, count, width, height, fade }) => {
  const id = useId();
  const stops = useMemo(() => {
    const hours = forecast.hours.slice(0, count);
    const out: { at: number; day: number; low: number; night: number }[] = [];
    // Three stops an hour, so a short dusk is not drawn as a long one.
    for (let i = 0; i < hours.length; i += 1) {
      const [a, b] = [hours[i], hours[i + 1] ?? hours[i]];
      for (const part of i === hours.length - 1 ? [0] : [0, 1 / 3, 2 / 3]) {
        const light = lightAt(a.sun + (b.sun - a.sun) * part);
        const grey = cover(a) + (cover(b) - cover(a)) * part;
        out.push({ at: (i + part) / Math.max(1, hours.length - 1), day: light.day * (1 - 0.6 * grey), low: light.low * (1 - 0.55 * grey), night: light.night });
      }
    }
    return out;
  }, [forecast, count]);
  const total = height + fade;
  return (
    <>
      <defs>
        {(['day', 'low', 'night'] as const).map((key) => (
          <linearGradient key={key} id={`${id}${key}`} x1="0" x2="1" y1="0" y2="0">
            {stops.map((s) => (
              <stop key={s.at} offset={s.at} stopOpacity={s[key]} style={{ stopColor: LIGHT[key] }} />
            ))}
          </linearGradient>
        ))}
        <linearGradient id={`${id}fade`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#fff" />
          <stop offset={height / total} stopColor="#fff" stopOpacity="0.72" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <mask id={`${id}mask`} maskUnits="userSpaceOnUse" x="0" y="0" width={width} height={total}>
          <rect width={width} height={total} fill={`url(#${id}fade)`} />
        </mask>
      </defs>
      <g mask={`url(#${id}mask)`}>
        <rect width={width} height={total} fill={`url(#${id}day)`} opacity="0.26" />
        <rect width={width} height={total} fill={`url(#${id}low)`} opacity="0.24" />
        <rect width={width} height={total} fill={`url(#${id}night)`} className="opacity-[0.26] dark:opacity-[0.34]" />
      </g>
    </>
  );
};

/** Soft cloud over the share of the sky that is covered, closed up into one roof where all of it is. */
const Clouds: React.FC<{ hours: readonly Hour[]; width: number; top: number }> = ({ hours, width, top }) => {
  const id = useId();
  const drawn = useMemo(() => {
    const STEP = 9;
    const puff = (x: number, y: number, r: number, flat: number) =>
      `M${(x - r).toFixed(1)} ${y.toFixed(1)}a${r.toFixed(1)} ${(r * 0.8).toFixed(1)} 0 1 1 ${(2 * r).toFixed(1)} 0a${r.toFixed(1)} ${(r * flat).toFixed(1)} 0 1 1 ${(-2 * r).toFixed(1)} 0`;
    // Fair clouds are light, clouds with rain in them are grey.
    const out = { fair: '', fairFar: '', grey: '', greyFar: '' };
    for (let k = 0; k * STEP <= width; k += 1) {
      const x = k * STEP + (speck(k) - 0.5) * 5;
      const place = clamp(x / width) * (hours.length - 1);
      const i = Math.floor(place);
      const c = cover(hours[i]) + (cover(hours[Math.min(i + 1, hours.length - 1)]) - cover(hours[i])) * (place - i);
      // Six neighbours decide together, so half a sky of cloud is a few clouds and not a row of crumbs. The ends of a cloud are thin.
      const inside = (k % 6) / 5;
      const group = speck(Math.floor(k / 6) + 500);
      if (c < 0.08 || group > c * 1.1) continue;
      const full = c > 0.85 ? 1 : 0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, Math.max(0, inside)));
      const r = (5 + 5 * c + 4 * speck(k + 40)) * full;
      const kind = wetness(hours[i]) > 0 ? 'grey' : 'fair';
      out[`${kind}Far`] += puff(x, top + 6 + speck(k + 21) * 3, r * 1.5, 0.45);
      out[kind] += puff(x, top + 8 + speck(k + 7) * 3, r, 0.35);
    }
    return out;
  }, [hours, width, top]);
  if (!drawn.fair && !drawn.grey) return null;
  return (
    <g>
      <filter id={id} x="-5%" width="110%" y="-60%" height="260%">
        <feGaussianBlur stdDeviation="3" />
      </filter>
      {drawn.fair ? (
        <>
          <path d={drawn.fairFar} filter={`url(#${id})`} fill="var(--ds-chart-3)" className="opacity-[0.3]" />
          <path d={drawn.fair} className="fill-[var(--ds-canvas)] opacity-[0.8] dark:fill-[var(--ds-chart-3)] dark:opacity-[0.55]" />
        </>
      ) : null}
      {drawn.grey ? (
        <>
          <path d={drawn.greyFar} filter={`url(#${id})`} fill="var(--ds-chart-3)" className="opacity-[0.5] dark:opacity-[0.35]" />
          <path d={drawn.grey} fill="var(--ds-chart-4)" className="opacity-[0.62] dark:opacity-[0.7]" />
        </>
      ) : null}
    </g>
  );
};

/** Fine lines in the hours that will be wet: more of them, and darker, for more rain, leaning as the wind blows. Dots for snow. */
const Falling: React.FC<{ hours: readonly Hour[]; width: number; from: number; to: number }> = ({ hours, width, from, to }) => {
  const step = width / Math.max(1, hours.length - 1);
  const lines = useMemo(() => {
    const out: { x: number; snow: boolean; weight: number; lag: number; lean: number }[] = [];
    hours.slice(0, -1).forEach((h, i) => {
      if (wetness(h) < 2) return;
      const weight = h.rainMm === undefined ? 0.5 : clamp(0.3 + h.rainMm / 5, 0.3, 1);
      const many = Math.max(1, Math.round((step / 7) * (0.6 + weight)));
      for (let k = 0; k < many; k += 1) out.push({ x: (i + (k + 0.5) / many) * step, snow: isSnowCode(h.code), weight, lag: speck(i * 9 + k) * 14, lean: 0.06 + clamp((h.windKph ?? 10) / 60) * 0.7 });
    });
    return out;
  }, [hours, step]);
  return (
    <g fill="none" strokeLinecap="round">
      {lines.map(({ x, snow, weight, lag, lean }) =>
        snow ? (
          <line key={x} x1={x} x2={x - (to - from) * lean * 0.6} y1={from} y2={to} stroke="var(--ds-chart-3)" strokeWidth="2.2" strokeDasharray="0 9" strokeDashoffset={-lag} className="wx-snow" opacity={0.5 + 0.4 * weight} />
        ) : (
          <line key={x} x1={x} x2={x - (to - from) * lean} y1={from} y2={to} strokeWidth="1" strokeDasharray="5 9" strokeDashoffset={-lag} className={`wx-rain ${RAIN_STROKE}`} opacity={0.35 + 0.5 * weight} />
        )
      )}
    </g>
  );
};

/** Where a height of 0 to 90 degrees stands in the band. */
const heightIn = (degrees: number, height: number): number => height - 4 - (clamp(degrees, 0, 90) / 90) * (height - 14);

/** The sun and the moon at one hour, each at its height. Under the horizon they are gone. */
const Orbs: React.FC<{ forecast: SkyProps['forecast']; count: number; width: number; height: number; at: number }> = ({ forecast, count, width, height, at }) => {
  const { hours, coords } = forecast;
  const i = Math.min(count - 1, Math.max(0, Math.floor(at)));
  const [a, b] = [hours[i], hours[Math.min(i + 1, count - 1)]];
  if (!a) return null;
  const x = clamp((at / Math.max(1, count - 1)) * width, 8, width - 8);
  const sun = a.sun + (b.sun - a.sun) * (at - i);
  const ms = a.ms === null ? null : a.ms + (at - i) * HOUR_MS;
  const moonUp = ms !== null && coords ? moonHeight(ms, coords.lat, coords.lng) : -90;
  const moon = ms !== null ? moonAt(ms) : null;
  const night = sun < -4;
  return (
    <>
      <g className="wx-orb" style={{ transform: `translate(${x}px, ${heightIn(sun, height)}px)`, opacity: sun > -0.8 ? 1 : 0 }}>
        <circle r="12" className={SUN_FILL} fillOpacity="0.16" />
        <circle r="6" className={SUN_FILL} />
      </g>
      {moon && moonUp > 0 && night && moon.lit > 0.02 ? (
        <g className="wx-orb" style={{ transform: `translate(${x}px, ${heightIn(moonUp, height)}px)` }}>
          <MoonDisc r={6} lit={moon.lit} growing={moon.growing} south={(coords?.lat ?? 0) < 0} />
        </g>
      ) : null}
    </>
  );
};

/** The way the sun takes, as a dotted line while it is up. */
const SunPath: React.FC<{ hours: readonly Hour[]; width: number; height: number }> = ({ hours, width, height }) => {
  const d = useMemo(() => {
    let out = '';
    let pen = 'M';
    const last = hours.length - 1;
    for (let k = 0; k <= last * 3; k += 1) {
      const i = Math.min(last, Math.floor(k / 3));
      const next = hours[Math.min(last, i + 1)];
      const sun = hours[i].sun + (next.sun - hours[i].sun) * ((k % 3) / 3);
      if (sun < 0) {
        pen = 'M';
        continue;
      }
      out += `${pen}${((k / 3 / Math.max(1, last)) * width).toFixed(1)} ${heightIn(sun, height).toFixed(1)}`;
      pen = 'L';
    }
    return out;
  }, [hours, width, height]);
  return <path d={d} fill="none" stroke="var(--ds-ink)" strokeOpacity="0.32" strokeWidth="1" strokeDasharray="1 4" strokeLinecap="round" />;
};

/** Everything of the sky, to stand first inside a plot's own <svg>. */
export const Sky = memo<SkyProps>(function Sky({ forecast, count, width, height, fade = 36, at, quiet = false }) {
  const hours = useMemo(() => forecast.hours.slice(0, count), [forecast, count]);
  if (hours.length < 2 || width <= 0) return null;
  return (
    <g data-sky="">
      <Light forecast={forecast} count={count} width={width} height={height} fade={fade} />
      {quiet ? null : (
        <>
          <SunPath hours={hours} width={width} height={height} />
          {at !== null ? <Orbs forecast={forecast} count={hours.length} width={width} height={height} at={at} /> : null}
          <Clouds hours={hours} width={width} top={2} />
          <Falling hours={hours} width={width} from={21} to={height + 4} />
        </>
      )}
    </g>
  );
});
