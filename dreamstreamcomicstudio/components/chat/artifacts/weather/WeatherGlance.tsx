// The weather in a few lines: the temperature, the sentence that decides something, and one drawing with the hours and the
// days on one scale. Several places share that scale and the axis, one row each.
import React, { useMemo } from 'react';
import type { WeatherArtifact } from '../../../../apiTypes';
import { cn } from '../../../../lib/utils';
import { feelsOf, skyWords } from '../../../../shared/weather/reading';
import { dayOf, stampAt } from '../../../../shared/weather/time';
import { Icon, iconForWeather } from '../../../icons';
import { Button } from '../../../ds';
import { Glance, GlanceMeta, LinkGroup, PeekLine, Surface, SurfaceBody, useCardFrame, useLinkPointer, useMeasure, useSharedScale } from '../kit';
import { STATUS_INK, WIDGET_FIGURE, WIDGET_LABEL, WIDGET_LABEL_SIZE, WIDGET_TITLE, WIDGET_VALUE } from '../../studioDesign';
import { useDescribed } from '../kit/link';
import { QuietLink } from '../MarketParts';
import { DaysPlot } from './DaysPlot';
import { HoursPlot, rainScale } from './HoursPlot';
import { hourWords, span, type Forecast, type Reader } from './model';
import { glanceWords, placesWords, planFor } from './words';
import './weather.css';

/** From this width on the days stand beside the hours. */
const BESIDE = 560;

/** Who made it and when, in one line under every version of the card. */
export const madeItems = (data: WeatherArtifact, f: Forecast, r: Reader, now: number): React.ReactNode[] => {
  const stamp = data.readAt ?? data.madeAt;
  const local = stamp ? stampAt(Date.parse(stamp), Intl.DateTimeFormat().resolvedOptions().timeZone) : null;
  const today = stampAt(now, Intl.DateTimeFormat().resolvedOptions().timeZone);
  const when = local ? `${local.slice(0, 10) === today?.slice(0, 10) ? '' : `${r.day(local.slice(0, 10), local.slice(0, 10)) && new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(Date.parse(`${local.slice(0, 10)}T12:00:00Z`))}, `}${r.clock(local)}` : null;
  return [
    data.readAt ? `Read at ${when}. The service does not answer now.` : when ? `Forecast made at ${when}` : null,
    data.source ? <QuietLink key="src" href={data.source.url}>{data.source.name}</QuietLink> : null
  ];
};

/** Hands the words of each hour to the sentence line, so a finger on the drawing reads them there. */
const HourWords: React.FC<{ forecast: Forecast; count: number; reader: Reader }> = ({ forecast, count, reader }) => {
  const entries = useMemo(() => forecast.hours.slice(0, count).map((h) => ({ id: `${forecast.location}|${h.time}`, words: hourWords(h, reader) })), [forecast, count, reader]);
  useDescribed(entries);
  return null;
};

export const WarningLine: React.FC<{ data: Pick<WeatherArtifact, 'warnings'> }> = ({ data }) => {
  const [first, ...rest] = data.warnings ?? [];
  if (!first) return null;
  return (
    <p className={cn('m-0 flex items-start gap-2', WIDGET_LABEL_SIZE, STATUS_INK[first.severity === 'extreme' || first.severity === 'severe' ? 'error' : 'attention'])}>
      <Icon name="warning" size={16} className="mt-px" />
      <span>
        <span className="font-semibold">{first.title}</span>
        {rest.length ? `, and ${rest.length} more official ${rest.length === 1 ? 'warning' : 'warnings'}` : ''}, from <QuietLink href={first.source.url}>{first.source.name}</QuietLink>
      </span>
    </p>
  );
};

const Drawing: React.FC<{ data: WeatherArtifact; f: Forecast; reader: Reader }> = ({ data, f, reader }) => {
  const [attach, size] = useMeasure<HTMLDivElement>();
  const point = useLinkPointer();
  const beside = (size.width || 360) >= BESIDE;
  // The day they asked about, hour by hour, when the forecast has it hour by hour.
  const shown = useMemo<Forecast>(() => {
    if (!data.focus || data.focus <= f.today) return f;
    const at = f.hours.findIndex((h) => dayOf(h.time) === data.focus);
    return at >= 0 && f.hours.length - at >= 20 ? { ...f, hours: f.hours.slice(at), past: null } : f;
  }, [data.focus, f]);
  const count = Math.min(25, shown.hours.length);
  const hours = useMemo(() => shown.hours.slice(0, count), [shown, count]);
  const own = useMemo(() => span([...hours.map((h) => h.tempC), ...f.days.flatMap((d) => [d.minC, d.maxC])]), [hours, f.days]);
  const scale = useSharedScale('temperature', own);
  const wetHours = useMemo(() => rainScale(hours.slice(0, -1)) !== null, [hours]);
  const wetDays = useMemo(() => rainScale(f.days) !== null, [f.days]);
  const plan = useMemo(() => planFor(shown, data.plan), [shown, data.plan]);
  const few = f.days.length < 2;
  const drawHours = count >= 3;
  const tall = beside ? 58 : 48;
  return (
    <div ref={attach} className={cn('grid min-w-0', beside ? 'items-end gap-x-7' : 'gap-y-3')} style={beside && drawHours && !few ? { gridTemplateColumns: 'minmax(0, 1.42fr) minmax(0, 1fr)' } : undefined}>
      {drawHours ? (
        <>
          <HourWords forecast={shown} count={count} reader={reader} />
          <HoursPlot
            forecast={shown}
            reader={reader}
            count={count}
            scale={scale}
            tall={tall}
            rainBeside={beside && wetDays && !few}
            windows={plan?.windows}
            label={`Weather hour by hour in ${f.location}`}
            onRead={(i) => point?.(i === null ? null : `${shown.location}|${hours[i]?.time}`)}
          />
        </>
      ) : null}
      {few ? null : <DaysPlot days={f.days.slice(0, 7)} today={f.today} reader={reader} scale={scale} tall={beside ? tall : 40} focus={data.focus} aligned={beside && drawHours} rainBeside={beside && wetHours} />}
    </div>
  );
};

/** One place among several: its figures, then its hours on the axis and the scale of the others. */
const PlaceRow: React.FC<{ f: Forecast; data: Pick<WeatherArtifact, 'warnings'>; reader: Reader; scale: readonly [number, number] }> = ({ f, data, reader, scale }) => {
  const point = useLinkPointer();
  const count = Math.min(25, f.hours.length);
  const day = f.days[0];
  return (
    <li className="wx-place m-0 grid min-w-0 gap-x-5 gap-y-1 border-t border-[var(--ds-hairline-soft)] py-2.5 first:border-t-0 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <Icon name={iconForWeather(f.now.code, f.now.isDay)} size={20} />
          <span className={WIDGET_VALUE}>{reader.temp(f.now.tempC)}</span>
          <span className={cn('min-w-0 flex-1 truncate', WIDGET_VALUE)}>{f.location.split(',')[0]}</span>
        </div>
        <p className={cn('m-0', WIDGET_LABEL)}>{[day ? `${reader.temp(day.minC)} to ${reader.temp(day.maxC)}` : null, day?.precipProb !== undefined ? `rain ${Math.round(day.precipProb)}%` : null].filter(Boolean).join(', ')}</p>
        <WarningLine data={data} />
      </div>
      {count >= 3 ? (
        <>
          <HourWords forecast={f} count={count} reader={reader} />
          <HoursPlot slim forecast={f} reader={reader} count={count} scale={scale} tall={34} label={`Weather hour by hour in ${f.location}`} onRead={(i) => point?.(i === null ? null : `${f.location}|${f.hours[i]?.time}`)} />
        </>
      ) : null}
    </li>
  );
};

export const PlacesRows: React.FC<{ data: WeatherArtifact; places: readonly Forecast[]; reader: Reader }> = ({ data, places, reader }) => {
  const own = useMemo(() => span(places.flatMap((f) => f.hours.slice(0, 25).map((h) => h.tempC))), [places]);
  const scale = useSharedScale('temperature', own);
  return (
    <ul className="wx-places m-0 list-none p-0">
      {places.map((f, i) => <PlaceRow key={f.location + i} f={f} data={i ? data.others![i - 1] : data} reader={reader} scale={scale} />)}
    </ul>
  );
};

export const WeatherGlance: React.FC<{ data: WeatherArtifact; f: Forecast; others: readonly Forecast[]; reader: Reader; now: number }> = ({ data, f, others, reader, now }) => {
  const { showAll } = useCardFrame();
  const said = useMemo(() => glanceWords(data, f, reader), [data, f, reader]);
  const meta = (
    <div className="mt-1.5 flex items-center gap-3">
      <GlanceMeta items={madeItems(data, f, reader, now)} className="min-w-0 flex-1" />
      {showAll ? <Button size="sm" variant="ghost" onClick={showAll} className="shrink-0">{others.length ? 'Compare in full' : 'Full forecast'}</Button> : null}
    </div>
  );

  if (others.length) {
    const places = [f, ...others];
    return (
      <Surface tone="plain">
        <SurfaceBody>
          <LinkGroup>
            <Glance>
              <PeekLine className="mb-3">{placesWords(places, reader)}</PeekLine>
              <PlacesRows data={data} places={places} reader={reader} />
              {meta}
            </Glance>
          </LinkGroup>
        </SurfaceBody>
      </Surface>
    );
  }

  const feels = feelsOf(f.now);
  const focused = data.focus && data.focus > f.today ? f.days.find((d) => d.date === data.focus) : undefined;
  const sky = skyWords(focused?.code ?? f.now.code, focused?.description || f.now.description || undefined);
  return (
    <Surface tone="plain">
      <SurfaceBody>
        <LinkGroup>
          <Glance>
            <div className="wx-head mb-2">
              <div className="flex min-w-0 items-center gap-3">
                <span className={WIDGET_FIGURE}>{reader.temp(focused?.maxC ?? f.now.tempC)}</span>
                <Icon name={iconForWeather(focused?.code ?? f.now.code, focused ? true : f.now.isDay)} size={28} tone />
                <div className="min-w-0">
                  <h3 className={WIDGET_TITLE}>{f.location}</h3>
                  <p className={cn('m-0', WIDGET_LABEL)}>
                    {focused ? `Highest ${/^(tomorrow)$/.test(reader.day(focused.date, f.today)) ? '' : 'on '}${reader.day(focused.date, f.today)}` : [f.over ? null : sky, Math.abs(feels - f.now.tempC) >= 2 ? `feels like ${reader.temp(feels)}` : null].filter(Boolean).join(', ')}
                  </p>
                </div>
              </div>
              <div className="min-w-0">
                {f.over ? (
                  <PeekLine>{`This forecast ended ${f.hours.length ? `on ${new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(Date.parse(`${dayOf(f.hours[f.hours.length - 1].time)}T12:00:00Z`))}` : 'some time ago'}. Ask again for the weather now.`}</PeekLine>
                ) : (
                  <PeekLine>{said ? [said.lead, said.advice].filter(Boolean).join(' ') : `${sky}.`}</PeekLine>
                )}
              </div>
            </div>
            <WarningLine data={data} />
            <div className={data.warnings?.length ? 'mt-2' : undefined}>
              <Drawing data={data} f={f} reader={reader} />
            </div>
            {meta}
          </Glance>
        </LinkGroup>
      </SurfaceBody>
    </Surface>
  );
};
