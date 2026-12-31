// The days on one scale of temperature, with what is usual for the week behind them. A day opens in place, and the hours
// above go to it when the forecast has them.
import React, { useMemo } from 'react';
import type { WeatherDaily, WeatherUsual } from '../../../../apiTypes';
import { cn } from '../../../../lib/utils';
import { decideDay, skyWords, uvWords } from '../../../../shared/weather/reading';
import { isMoment, momentOf, stampAt } from '../../../../shared/weather/time';
import { Collapse } from '../../../ds';
import { Icon, iconForWeather } from '../../../icons';
import { useSharedScale } from '../kit';
import { FOCUS_RING, RADIUS_CONTROL, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_VALUE } from '../../studioDesign';
import { dayWords, span, type Forecast, type Reader } from './model';
import { lengthWords } from './words';

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** Sunrise or sunset on the clock of the place, however it was written. */
const sunClock = (s: string | undefined, f: Forecast, r: Reader): string | null => {
  if (!s) return null;
  const stamp = isMoment(s) ? stampAt(Date.parse(s), f.tz) : s;
  return stamp ? r.clock(stamp) : null;
};

const Opened: React.FC<{ d: WeatherDaily; f: Forecast; reader: Reader }> = ({ d, f, reader }) => {
  const said = decideDay(d, reader, (day) => reader.day(day, f.today));
  const [rise, set] = [sunClock(d.sunrise, f, reader), sunClock(d.sunset, f, reader)];
  const [a, b] = [d.sunrise, d.sunset].map((s) => (s ? momentOf(s, f.tz, f.coords?.lng) : null));
  const facts = [
    rise && set ? `Sun up from ${rise} to ${set}${a !== null && b !== null && b > a ? `, ${lengthWords(b - a)} of daylight` : ''}.` : null,
    d.uvMax !== undefined ? `The sun reaches UV ${Math.round(d.uvMax)}, ${uvWords(d.uvMax)}.` : null,
    d.windKph !== undefined ? `Wind up to ${reader.wind(d.windKph)}${d.gustKph !== undefined ? `, gusts ${reader.wind(d.gustKph)}` : ''}.` : null
  ].filter(Boolean);
  return (
    <div className="pb-3 pt-0.5">
      <p className={cn('m-0', WIDGET_BODY)}>{[said.lead, said.advice].filter(Boolean).join(' ')}</p>
      {facts.length ? <p className={cn('m-0 mt-1', WIDGET_LABEL)}>{facts.join(' ')}</p> : null}
    </div>
  );
};

export const DayRows: React.FC<{ f: Forecast; reader: Reader; usual?: WeatherUsual; open: string | null; onOpen(day: string | null): void }> = ({ f, reader, usual, open, onOpen }) => {
  const { days, today } = f;
  const own = useMemo(() => span([...days.flatMap((d) => [d.minC, d.maxC]), ...(usual ? [usual.lowC.mid, usual.highC.mid] : [])]), [days, usual]);
  const [lo, hi] = useSharedScale('temperature', own);
  const at = (c: number) => ((c - lo) / (hi - lo || 1)) * 100;
  const band = usual ? { insetInlineStart: `${at(usual.lowC.mid)}%`, width: `${Math.max(1, at(usual.highC.mid) - at(usual.lowC.mid))}%` } : null;
  return (
    <ul className="m-0 list-none p-0">
      {days.map((d, i) => {
        const shown = open === d.date;
        const chance = d.precipProb !== undefined ? Math.round(d.precipProb) : null;
        const wet = [chance !== null && chance > 0 ? `${chance}%` : null, d.rainMm !== undefined && d.rainMm >= 0.1 ? reader.rain(d.rainMm) : null].filter(Boolean);
        const nowAt = i === 0 && d.date === today && !f.over ? at(Math.min(d.maxC, Math.max(d.minC, f.now.tempC))) : null;
        // The dot reaches past the bar when it is now as cold or as warm as the day gets: the figure there keeps its distance.
        const clear = (c: number) => (nowAt !== null && Math.abs(nowAt - at(c)) < 6 ? 12 : 6);
        return (
          <li key={d.date} className="m-0 border-t border-[var(--ds-hairline-soft)] first:border-t-0">
            <button
              type="button"
              aria-expanded={shown}
              aria-label={`${dayWords(d, reader, today)}. ${skyWords(d.code, d.description)}`}
              onClick={() => onOpen(shown ? null : d.date)}
              className={cn('wx-day group min-h-11 w-full cursor-pointer text-start', RADIUS_CONTROL, FOCUS_RING)}
            >
              <span className={cn('min-w-0 underline-offset-4 can-hover:group-hover:underline', WIDGET_VALUE, shown && 'underline')}>
                <span data-narrow="">{d.date === today ? 'Today' : reader.short(d.date)}</span>
                <span data-wide="" className="truncate">{cap(reader.day(d.date, today))}</span>
              </span>
              <Icon name={iconForWeather(d.code)} size={22} />
              <span className={cn('tabular-nums', WIDGET_LABEL)}>
                <span data-narrow="">{chance !== null && chance >= 5 ? `${chance}%` : wet[0] ?? ''}</span>
                <span data-wide="">{wet.length ? wet.join(', ') : d.precipProb !== undefined || d.rainMm !== undefined ? 'dry' : ''}</span>
              </span>
              <span className="relative mx-9 block h-6">
                <span className="absolute inset-x-0 top-1/2 block h-px bg-[var(--ds-hairline-soft)]" />
                {band ? <span data-usual="" className="absolute top-1/2 block h-4 -translate-y-1/2 rounded-[var(--ds-radius-sm)] bg-ds-ink/[0.07]" style={band} /> : null}
                <span className="absolute top-1/2 block h-2 -translate-y-1/2 rounded-full bg-[var(--ds-hue-3)]" style={{ insetInlineStart: `${at(d.minC)}%`, width: `${Math.max(1.5, at(d.maxC) - at(d.minC))}%` }} />
                {nowAt !== null ? <span data-now="" className="absolute top-1/2 block size-3 -translate-y-1/2 rounded-full border-2 border-[var(--ds-canvas)] bg-[var(--ds-ink)]" style={{ insetInlineStart: `calc(${nowAt}% - 6px)` }} /> : null}
                <span className={cn('absolute top-1/2 w-max -translate-y-1/2 tabular-nums', WIDGET_LABEL)} style={{ insetInlineEnd: `${100 - at(d.minC)}%`, paddingInlineEnd: clear(d.minC) }}>{reader.temp(d.minC)}</span>
                <span className={cn('absolute top-1/2 w-max -translate-y-1/2', WIDGET_VALUE)} style={{ insetInlineStart: `${Math.max(at(d.maxC), at(d.minC) + 1.5)}%`, paddingInlineStart: clear(d.maxC) }}>{reader.temp(d.maxC)}</span>
              </span>
              <span data-wide="" className={cn('truncate text-end tabular-nums', WIDGET_LABEL)}>{d.gustKph !== undefined ? `gusts ${reader.wind(d.gustKph)}` : d.windKph !== undefined ? `wind ${reader.wind(d.windKph)}` : ''}</span>
              <Icon name={shown ? 'chevron-up' : 'chevron-down'} size={16} className="text-[var(--ds-muted)]" />
            </button>
            <Collapse open={shown}>
              <Opened d={d} f={f} reader={reader} />
            </Collapse>
          </li>
        );
      })}
      {usual ? <li className={cn('m-0 pt-2', WIDGET_CAPTION)}>The grey band is a usual day in this week of the year, {reader.temp(usual.lowC.mid)} to {reader.temp(usual.highC.mid)}, from records of {usual.years}.</li> : null}
    </ul>
  );
};
