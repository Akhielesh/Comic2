// The hours of the full card: one clock, and under it everything the forecast says, each on its own scale. Reading one hour
// reads all of them: the figures beside the lanes follow the finger, the mouse or the arrow keys.
import React, { useId, useMemo, useRef } from 'react';
import { cn } from '../../../../lib/utils';
import { COVER_UV, dewWords, hoursOver, STRONG_GUST_KPH, uvWords, wetSpells } from '../../../../shared/weather/reading';
import { dayOf, hourOf } from '../../../../shared/weather/time';
import { fromWords } from '../../../../shared/weather/units';
import { useInViewPause } from '../../../ds';
import { Icon, type IconName } from '../../../icons';
import { ScrubTrail, useMeasure } from '../kit';
import { px } from '../kit/scale';
import { useScrub } from '../kit/useScrub';
import { chartHue, FOCUS_RING, RADIUS_CONTROL, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_VALUE } from '../../studioDesign';
import { clockMarks, curve, HALO, RAIN_FILL, rainDepth, rainScale, STRONG, TEMP_FILL, TEMP_STROKE, TEXT, textWidth, wordsInside } from './HoursPlot';
import { hourWords, span, type Forecast, type Hour, type Reader } from './model';
import { Sky } from './Sky';

const SUN_BAR = chartHue('fill', 4) ?? '';
/** From this width on the figures stand in a column beside the lanes. */
const BESIDE = 560;
const COLUMN = 176;

interface LaneProps { icon: IconName; name: string; value: React.ReactNode; note?: string; beside: boolean; children: React.ReactNode }
const Lane: React.FC<LaneProps> = ({ icon, name, value, note, beside, children }) => (
  <div data-lane={name} className={cn('relative min-w-0', beside ? 'flex items-center py-1' : 'pt-2')}>
    <div className={cn('flex min-w-0 flex-wrap items-center gap-x-2', beside ? 'shrink-0 content-center pe-4' : 'pb-0.5')} style={beside ? { width: COLUMN } : undefined}>
      <span className={cn('inline-flex items-center gap-1.5', WIDGET_LABEL)}>
        <Icon name={icon} size={16} />
        {name}
      </span>
      <span className={WIDGET_VALUE}>{value}</span>
      {/* Two lines are kept for it, so nothing moves while the hours are read. */}
      <span className={cn(WIDGET_CAPTION, beside && 'block min-h-8 w-full')}>{note}</span>
    </div>
    <div className="min-w-0 flex-1">{children}</div>
  </div>
);

interface RailProps {
  forecast: Forecast;
  reader: Reader;
  /** Which hours are drawn. The last one closes the drawing. */
  from: number;
  count: number;
  windows?: readonly { from: number; to: number }[];
}

/** An arrow the way the wind blows, not where it comes from. */
const Arrow: React.FC<{ x: number; y: number; from: number }> = ({ x, y, from }) => (
  <path d="M0 -5V5M-3 2L0 5.5L3 2" transform={`translate(${px(x)} ${y}) rotate(${Math.round(from)})`} fill="none" stroke="var(--ds-ink)" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
);

export const Rail: React.FC<RailProps> = ({ forecast, reader, from, count, windows }) => {
  const [attach, size] = useMeasure<HTMLDivElement>();
  const root = useRef<HTMLDivElement | null>(null);
  const edge = useId();
  useInViewPause(root);
  const hours = useMemo(() => forecast.hours.slice(from, from + count), [forecast, from, count]);
  const shown = useMemo<Forecast>(() => ({ ...forecast, hours, past: from === 0 ? forecast.past : null }), [forecast, hours, from]);
  const n = hours.length;
  const full = size.width || 640;
  const beside = full >= BESIDE;
  const left = beside ? COLUMN : 0;
  const W = Math.max(120, full - left);
  const step = W / Math.max(1, n - 1);
  const X = (i: number) => px(i * step);
  const { index, bind } = useScrub({ count: n, width: full, padL: left, padR: 0, label: `Hour by hour in ${forecast.location}`, valueText: (i) => (hours[i] ? longWords(hours[i], reader) : '') });

  const [lo, hi] = useMemo(() => span([...hours.map((h) => h.tempC), ...hours.map((h) => h.feels)]), [hours]);
  const marks = useMemo(() => clockMarks(shown, reader, W, index, n), [shown, reader, W, index, n]);
  const rain = useMemo(() => rainScale(hours.slice(0, -1)), [hours]);
  const { spells, sure } = useMemo(() => wetSpells(hours.slice(0, -1)), [hours]);
  if (n < 2) return null;

  const at = index ?? 0;
  const h = hours[at];
  const has = (pick: (x: Hour) => number | undefined) => hours.some((x) => pick(x) !== undefined);
  const nowAt = shown.past;
  const cursor = index ?? nowAt ?? 0;
  const midnight = hours.findIndex((x, i) => i > 0 && dayOf(x.time) !== dayOf(hours[i - 1].time));
  const bar = Math.max(1, step - Math.min(2.5, step * 0.2));
  const dim = (i: number) => (index === null || index === i ? 1 : 0.5);

  // ---- temperature ----
  const SKY = 44;
  const TALL = beside ? 78 : 66;
  const tempH = SKY + 18 + TALL + 18;
  const Y = (c: number) => px(SKY + 18 + TALL * (1 - (c - lo) / (hi - lo || 1)));
  const temps = hours.map((x) => x.tempC);
  const [top, foot] = [temps.indexOf(Math.max(...temps)), temps.lastIndexOf(Math.min(...temps))];
  const feelsApart = hours.some((x) => Math.abs(x.feels - x.tempC) >= 1.5);
  const line = curve(hours.map((x, i) => [X(i), Y(x.tempC)] as const));

  // ---- wind ----
  const WIND = 46;
  const gustTop = Math.max(45, ...hours.map((x) => Math.max(x.gustKph ?? 0, x.windKph ?? 0))) * 1.05;
  const windY = (k: number) => px(WIND - 2 - (k / gustTop) * (WIND - 16));
  const windLine = (pick: (x: Hour) => number | undefined) => curve(hours.flatMap((x, i) => (pick(x) === undefined ? [] : [[X(i), windY(pick(x)!)] as const])));
  const gustPeak = hours.reduce((best, x, i) => ((x.gustKph ?? 0) > (hours[best].gustKph ?? 0) ? i : best), 0);
  const everyArrow = Math.max(1, Math.ceil(26 / step));

  // ---- sun ----
  const UV = 40;
  const uvTop = Math.max(6, ...hours.map((x) => x.uv ?? 0));
  const cover = hoursOver(hours.slice(0, -1).map((x) => x.uv), COVER_UV);
  const strongest = hours.reduce((best, x, i) => ((x.uv ?? 0) > (hours[best].uv ?? 0) ? i : best), 0);

  // ---- damp ----
  const DAMP = 34;
  const dampLine = curve(hours.flatMap((x, i) => (x.humidity === undefined ? [] : [[X(i), px(DAMP - 3 - (x.humidity / 100) * (DAMP - 8))] as const])));

  const svg = (height: number, children: React.ReactNode) => (
    <svg aria-hidden="true" width={W} height={height} viewBox={`0 0 ${W} ${height}`} className="block max-w-full overflow-visible">
      {children}
    </svg>
  );
  const foot0 = (y: number) => <line x1="0" x2={W} y1={y - 0.5} y2={y - 0.5} stroke="var(--ds-hairline)" shapeRendering="crispEdges" />;

  return (
    <div
      {...bind}
      ref={(el) => {
        root.current = el;
        attach(el);
      }}
      dir="ltr"
      data-weather-rail=""
      data-reading={index !== null || undefined}
      className={cn('relative min-w-0 cursor-default select-none', RADIUS_CONTROL, FOCUS_RING, 'focus-visible:outline-offset-4')}
    >
      {/* What holds for all lanes: the hours that suit a plan, midnight, and the hour being read. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-y-0" style={{ left, width: W }}>
        {windows?.map((w) => {
          const [a, b] = [Math.max(0, w.from - from), Math.min(n - 1, w.to - from)];
          return b > a ? <div key={w.from} data-window="" className={cn('absolute inset-y-0 border-t-[3px] border-[var(--ds-ink)] bg-ds-ink/[0.06]')} style={{ left: X(a), width: X(b) - X(a) }} /> : null;
        })}
        {midnight > 0 ? <div className="absolute inset-y-0 w-px bg-[var(--ds-hairline)]" style={{ left: X(midnight) }} /> : null}
        {index !== null ? <div data-cursor="" className="absolute inset-y-0 w-px bg-ds-ink/60" style={{ left: X(index) }} /> : null}
      </div>

      <Lane beside={beside} icon="temperature" name="Temperature" value={reader.temp(h.tempC)} note={feelsApart || Math.round(h.feels) !== Math.round(h.tempC) ? `feels like ${reader.temp(h.feels)}` : undefined}>
        {svg(tempH, (
          <>
            <clipPath id={edge}><rect width={W} height={tempH} rx="6" /></clipPath>
            <g clipPath={`url(#${edge})`}><Sky forecast={shown} count={n} width={W} height={SKY} fade={TALL} at={cursor} /></g>
            {feelsApart ? <path data-feels="" d={curve(hours.map((x, i) => [X(i), Y(x.feels)] as const))} fill="none" stroke="var(--ds-muted)" strokeWidth="1.5" strokeDasharray="4 4" strokeLinecap="round" /> : null}
            <ScrubTrail d={line} x={index === null ? null : X(index)} box={{ x: 0, y: 0, width: W, height: tempH }} color={TEMP_STROKE} strokeWidth={2.5} />
            {index === null ? (
              <>
                {top * step > 34 || nowAt === null ? <text {...wordsInside(X(top), reader.temp(temps[top]), W)} y={Y(temps[top]) - 8} className={STRONG} {...HALO}>{reader.temp(temps[top])}</text> : null}
                {foot * step > 34 || nowAt === null ? <text {...wordsInside(X(foot), reader.temp(temps[foot]), W)} y={Math.min(tempH - 2, Math.max(Y(temps[foot]), Y(hours[foot].feels)) + 16)} className={TEXT} {...HALO}>{reader.temp(temps[foot])}</text> : null}
                {nowAt !== null ? <circle cx={X(nowAt)} cy={Y(temps[0] + (temps[1] - temps[0]) * nowAt)} r="4.5" className={TEMP_FILL} stroke="var(--ds-canvas)" strokeWidth="2" /> : null}
              </>
            ) : (
              <circle cx={X(index)} cy={Y(h.tempC)} r="5" className={TEMP_FILL} stroke="var(--ds-canvas)" strokeWidth="2" />
            )}
          </>
        ))}
      </Lane>

      {svgAxis(marks, W, left)}

      {has((x) => x.precipProb) || has((x) => x.rainMm) ? (
        <Lane beside={beside} icon="umbrella" name="Rain" value={h.precipProb !== undefined ? `${Math.round(h.precipProb)}%` : reader.rain(h.rainMm ?? 0)} note={h.precipProb !== undefined && h.rainMm !== undefined ? (h.rainMm > 0 ? `${reader.rain(h.rainMm)} in the hour` : 'dry in the hour') : undefined}>
          {rain ? (
            svg(52, (
              <>
                {hours.slice(0, -1).map((x, i) => {
                  const height = Math.max(rain.of(x) > 0 ? 1.5 : 0, rain.of(x) * 34);
                  return height ? <rect key={x.time + i} x={X(i) + (step - bar) / 2} y={51 - height} width={bar} height={height} rx={Math.min(2.5, bar / 3)} className={RAIN_FILL} opacity={rainDepth(x.rainMm) * dim(i)} /> : null;
                })}
                {foot0(52)}
                {index === null ? spells.map((s) => {
                  const inBars = hours.slice(s.from, s.to).map((x) => rain.of(x));
                  const peak = s.from + inBars.indexOf(Math.max(...inBars));
                  const text = [s.chance !== undefined ? `${Math.round(s.chance)}%` : null, sure && s.mm !== undefined && s.mm >= 0.1 ? `${reader.rain(s.mm)} in all` : null].filter(Boolean).join(', ');
                  return text ? <text key={s.from} {...wordsInside(X(peak) + step / 2, text, W)} y={51 - Math.max(...inBars) * 34 - 4} className={TEXT} {...HALO}>{text}</text> : null;
                }) : null}
              </>
            ))
          ) : (
            <p className={cn('m-0 py-2', WIDGET_LABEL)}>No rain to speak of in these hours.</p>
          )}
        </Lane>
      ) : null}

      {has((x) => x.windKph) || has((x) => x.gustKph) ? (
        <Lane beside={beside} icon="wind" name="Wind" value={h.windKph !== undefined ? reader.wind(h.windKph) : `gusts ${reader.wind(h.gustKph ?? 0)}`} note={[h.gustKph !== undefined && h.windKph !== undefined ? `gusts ${reader.wind(h.gustKph)}` : null, h.windDir !== undefined ? `from the ${fromWords(h.windDir)}` : null].filter(Boolean).join(', ') || undefined}>
          {svg(WIND + 16, (
            <>
              {has((x) => x.windKph) ? <path d={`${windLine((x) => x.windKph)}L${W} ${WIND}L0 ${WIND}Z`} fill="var(--ds-chart-4)" fillOpacity="0.32" /> : null}
              {has((x) => x.gustKph) ? <path d={windLine((x) => x.gustKph)} fill="none" stroke="var(--ds-chart-2)" strokeWidth="1.75" /> : null}
              {gustTop / 1.05 > STRONG_GUST_KPH ? <line x1="0" x2={W} y1={windY(STRONG_GUST_KPH)} y2={windY(STRONG_GUST_KPH)} stroke="var(--ds-muted)" strokeWidth="1" strokeDasharray="1 4" strokeLinecap="round" /> : null}
              {gustTop / 1.05 > STRONG_GUST_KPH && index === null ? <text x={gustPeak * step < W / 2 ? W : 0} y={windY(STRONG_GUST_KPH) - 5} textAnchor={gustPeak * step < W / 2 ? 'end' : 'start'} className={TEXT} {...HALO}>{`strong from ${reader.wind(STRONG_GUST_KPH)}`}</text> : null}
              {index === null && hours[gustPeak].gustKph ? <text {...wordsInside(X(gustPeak), reader.wind(hours[gustPeak].gustKph!), W)} y={Math.max(11, windY(hours[gustPeak].gustKph!) - 5)} className={TEXT} {...HALO}>{reader.wind(hours[gustPeak].gustKph!)}</text> : null}
              {index !== null && h.gustKph !== undefined ? <circle cx={X(index)} cy={windY(h.gustKph)} r="3.5" fill="var(--ds-chart-2)" stroke="var(--ds-canvas)" strokeWidth="1.5" /> : null}
              {foot0(WIND)}
              {hours.map((x, i) => (x.windDir !== undefined && i % everyArrow === 0 && X(i) > 6 && X(i) < W - 6 ? <g key={i} opacity={index === null || index === i ? 0.75 : 0.35}><Arrow x={X(i)} y={WIND + 9} from={x.windDir} /></g> : null))}
            </>
          ))}
        </Lane>
      ) : null}

      {has((x) => x.uv) ? (
        <Lane beside={beside} icon="uv" name="Sun strength" value={`UV ${Math.round(h.uv ?? 0)}`} note={uvWords(h.uv ?? 0)}>
          {(hours[strongest].uv ?? 0) >= 1 ? (
            svg(UV, (
              <>
                {hours.slice(0, -1).map((x, i) => {
                  const height = ((x.uv ?? 0) / uvTop) * (UV - 16);
                  return height > 0.5 ? <rect key={i} x={X(i) + (step - bar) / 2} y={UV - 1 - height} width={bar} height={height} rx={Math.min(2.5, bar / 3)} className={SUN_BAR} opacity={((x.uv ?? 0) >= COVER_UV ? 0.9 : 0.38) * dim(i)} /> : null;
                })}
                {foot0(UV)}
                {index === null && cover ? (() => {
                  const text = `cover up ${reader.hour(hourOf(hours[cover[0]].time))} to ${reader.hour(hourOf(hours[cover[1]].time))}`;
                  return <text {...wordsInside((X(cover[0]) + X(cover[1])) / 2, text, W)} y={UV - 1 - ((hours[strongest].uv ?? 0) / uvTop) * (UV - 16) - 4} className={TEXT} {...HALO}>{text}</text>;
                })() : null}
              </>
            ))
          ) : (
            <p className={cn('m-0 py-1.5', WIDGET_LABEL)}>The sun is not strong enough to burn.</p>
          )}
        </Lane>
      ) : null}

      {dampLine ? (
        <Lane beside={beside} icon="humidity" name="Humidity" value={h.humidity !== undefined ? `${Math.round(h.humidity)}%` : 'Not given'} note={h.dewPointC !== undefined ? `${dewWords(h.dewPointC, h.tempC)}, dew point ${reader.temp(h.dewPointC)}` : undefined}>
          {svg(DAMP, (
            <>
              <path d={dampLine} fill="none" stroke="var(--ds-chart-3)" strokeWidth="1.75" />
              {index !== null && h.humidity !== undefined ? <circle cx={X(index)} cy={DAMP - 3 - (h.humidity / 100) * (DAMP - 8)} r="3.5" fill="var(--ds-chart-2)" stroke="var(--ds-canvas)" strokeWidth="1.5" /> : null}
              {foot0(DAMP)}
            </>
          ))}
        </Lane>
      ) : null}
    </div>
  );
};

/** The clock, once, right under the temperature. */
const svgAxis = (marks: ReturnType<typeof clockMarks>, W: number, left: number) => (
  <div className="relative pb-2" style={{ marginLeft: left }}>
    <svg aria-hidden="true" width={W} height={20} viewBox={`0 0 ${W} 20`} className="block max-w-full overflow-visible">
      {marks.map((w) => (
        <g key={w.key}>
          {w.icon ? <Icon name={w.icon} size={15} x={w.x - (textWidth(w.text) + 19) / 2} y={1} className="text-[var(--ds-muted)]" /> : null}
          <text x={w.icon ? w.x + 9.5 : w.x} y={14} textAnchor={w.anchor} className={w.strong ? STRONG : TEXT} {...HALO}>{w.text}</text>
        </g>
      ))}
    </svg>
  </div>
);

/** Everything about an hour in words, for a screen reader. */
const longWords = (h: Hour, r: Reader): string =>
  [hourWords(h, r), h.windDir !== undefined ? `wind from the ${fromWords(h.windDir)}` : null, h.uv !== undefined && h.uv >= 1 ? `UV ${Math.round(h.uv)}, ${uvWords(h.uv)}` : null, h.humidity !== undefined ? `humidity ${Math.round(h.humidity)}%` : null].filter(Boolean).join(', ');
