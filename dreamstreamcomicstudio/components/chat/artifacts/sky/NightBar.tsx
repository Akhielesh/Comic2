// The night from dusk to dawn on one clock. The strip shows how dark it is and, hanging from its top, how much of the sky
// the forecast puts under cloud; the hour is dragged on it. In the big card everything that is up has a line of its own
// under the same clock, so one look tells what overlaps with what.
import React, { useId, useMemo } from 'react';
import { cn } from '../../../../lib/utils';
import type { Best, Hour } from '../../../../shared/sky/judge';
import type { SkyPlace } from '../../../../shared/sky/types';
import { clock24 } from '../../../../shared/sky/when';
import { percent, type Clock } from '../../../../shared/sky/words';
import { Slider } from '../../../ds/Slider';
import { useMeasure } from '../kit';
import { chartHue, FOCUS_RING, INK, MUTED, RADIUS_CONTROL, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_CAPTION_SIZE, WIDGET_LABEL } from '../../studioDesign';
import { lightOf } from './draw';
import { fullHours, type Lane, STEP_MS } from './model';
import './sky.css';

const BAR = chartHue('fill', 0) ?? '';

interface NightBarProps {
  place: SkyPlace;
  hours: readonly Hour[];
  at: number;
  onAt: (ms: number) => void;
  best: Best | null;
  clock: Clock;
  /** Only the hour: "8 PM". */
  hourText: Clock;
  /** What the hour is like, spoken with it. */
  say: string;
  lanes?: readonly Lane[];
  picked?: string | null;
  over?: string | null;
  onPick?: (id: string) => void;
  onOver?: (id: string | null) => void;
}

export const NightBar: React.FC<NightBarProps> = ({ place, hours, at, onAt, best, clock, hourText, say, lanes, picked, over, onPick, onOver }) => {
  const id = useId();
  const [attach, size] = useMeasure<HTMLDivElement>();
  const [from, to] = [hours[0].at, hours[hours.length - 1].at];
  const x = (ms: number): number => (Math.min(to, Math.max(from, ms)) - from) / (to - from);
  const left = (ms: number): string => `${(x(ms) * 100).toFixed(3)}%`;
  const tall = lanes ? 34 : 30;

  const drawn = useMemo(() => {
    const at100 = (ms: number) => ((ms - from) / (to - from)) * 1000;
    const clouds: string[] = [];
    let run: Hour[] = [];
    const close = () => {
      if (run.length > 1) clouds.push(`M${at100(run[0].at).toFixed(1)} 0${run.map((h) => `L${at100(h.at).toFixed(1)} ${(h.cloud ?? 0).toFixed(1)}`).join('')}L${at100(run[run.length - 1].at).toFixed(1)} 0Z`);
      run = [];
    };
    for (const h of hours) h.cloud === null ? close() : run.push(h);
    close();
    return { clouds: clouds.join(''), stops: hours.filter((_, i) => i % 2 === 0 || i === hours.length - 1).map((h) => ({ o: (h.at - from) / (to - from), ...lightOf(h.sun) })) };
  }, [hours, from, to]);

  const ticks = useMemo(() => {
    const all = fullHours(from, to, place.tz);
    const width = size.width || 300;
    const longest = Math.max(...all.map((t) => hourText(t).length));
    const every = [1, 2, 3, 4, 6].find((n) => (width / (to - from)) * n * 3_600_000 >= longest * 6.6 + 12) ?? 6;
    // Whole steps of the clock: 18, 20, 22 and not 17, 19, 21.
    return all.filter((t) => Number(clock24(t, place.tz).slice(0, 2)) % every === 0).filter((t) => (t - from) / (to - from) * width > longest * 3 && (to - t) / (to - from) * width > longest * 3);
  }, [from, to, place.tz, hourText, size.width]);

  const gutter = lanes ? 'sky-lane' : '';
  const cursor = <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 w-px -translate-x-1/2 bg-[var(--ds-ink)]" style={{ left: left(at) }} />;

  return (
    <div className="sky-inks min-w-0">
      <div className={gutter}>
        {lanes ? (
          <div className="flex min-w-0 flex-col justify-center self-start" style={{ height: tall }}>
            <span className={WIDGET_BODY}>Darkness</span>
            {hours.some((h) => h.cloud !== null) ? <span className={WIDGET_CAPTION}>pale is cloud</span> : null}
          </div>
        ) : null}
        <div className="min-w-0">
          <div ref={attach} className="sky-hours" style={{ height: tall, '--bar': `${tall}px` } as React.CSSProperties}>
            <svg width="100%" height={tall} viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true" className={cn('block overflow-hidden', RADIUS_CONTROL)}>
              <defs>
                {(['dusk', 'day'] as const).map((k) => (
                  <linearGradient key={k} id={`${id}${k}`} x1="0" x2="1" y1="0" y2="0">
                    {drawn.stops.map((s) => <stop key={s.o} offset={s.o} stopOpacity={s[k]} style={{ stopColor: `var(--sky-${k})` }} />)}
                  </linearGradient>
                ))}
              </defs>
              <rect width="1000" height="100" fill="var(--sky-night)" />
              <rect width="1000" height="100" fill={`url(#${id}dusk)`} />
              <rect width="1000" height="100" fill={`url(#${id}day)`} />
              {drawn.clouds ? <path d={drawn.clouds} fill="var(--sky-dim)" opacity="0.5" /> : null}
            </svg>
            {best ? <span aria-hidden="true" className="pointer-events-none absolute inset-y-[3px] rounded-[var(--ds-radius-sm)] border-[1.5px] border-[var(--sky-planet)]" style={{ left: left(best.at), width: `${((x(best.at + 3_600_000) - x(best.at)) * 100).toFixed(3)}%` }} /> : null}
            <Slider
              id={id}
              className="sky-range"
              aria-label="Hour of the night"
              min={0}
              max={Math.round((to - from) / STEP_MS)}
              step={1}
              largeStep={12}
              value={Math.round((at - from) / STEP_MS)}
              onValueChange={(v) => onAt(from + v * STEP_MS)}
              valueText={() => `${clock(at)}. ${say}`}
            />
          </div>
          <div aria-hidden="true" className={cn('relative mt-1 h-4', WIDGET_CAPTION)}>
            {ticks.map((t) => <span key={t} className="sky-tick" style={{ left: left(t) }}>{hourText(t)}</span>)}
          </div>
        </div>
      </div>
      {lanes?.length ? (
        <ul className="m-0 mt-1.5 list-none p-0">
          {lanes.map((l) => {
            const on = l.id === picked;
            const lit = on || l.id === over;
            return (
              <li key={l.id}>
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => onPick?.(l.id)}
                  onPointerEnter={(e) => e.pointerType !== 'touch' && onOver?.(l.id)}
                  onPointerLeave={(e) => e.pointerType !== 'touch' && onOver?.(null)}
                  onFocus={() => onOver?.(l.id)}
                  onBlur={() => onOver?.(null)}
                  className={cn('w-full items-stretch text-start coarse:min-h-11', gutter, RADIUS_CONTROL, TRANSITION, FOCUS_RING, 'can-hover:hover:bg-[var(--ds-hover)]')}
                >
                  <span className="flex min-w-0 flex-wrap content-center items-baseline gap-x-2 py-1">
                    <span className={cn(WIDGET_BODY, on && 'font-semibold')}>{l.name}</span>
                    <span className={cn('sky-lane-say', WIDGET_CAPTION_SIZE, lit ? INK : MUTED)}>{l.say}</span>
                  </span>
                  <span className="relative min-w-0">
                    <span aria-hidden="true" className="absolute inset-x-0 top-1/2 h-px bg-[var(--ds-hairline-soft)]" />
                    <svg aria-hidden="true" className="absolute inset-0 size-full overflow-visible">
                      {l.runs.map((r) =>
                        l.marks ? (
                          <circle key={r.from} cx={left((r.from + r.to) / 2)} cy="50%" r="4" className={BAR} opacity={lit ? 1 : 0.75} />
                        ) : (
                          <rect key={r.from} x={left(r.from)} width={`${((x(r.to) - x(r.from)) * 100).toFixed(3)}%`} y="50%" height="8" rx="4" transform="translate(0 -4)" className={cn(BAR, TRANSITION)} opacity={lit ? 1 : 0.55} />
                        )
                      )}
                      {l.best !== undefined && lit ? <circle cx={left(l.best)} cy="50%" r="2.5" fill="var(--ds-canvas)" /> : null}
                    </svg>
                    {cursor}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      {lanes ? null : <p className={cn('sr-only', WIDGET_LABEL)}>{say}</p>}
    </div>
  );
};

/** How much of the sky is under cloud at an hour, in a word for the row beside the strip. */
export const cloudShort = (h: Hour): string => (h.cloud === null ? '' : `${percent(h.cloud)} cloud`);
