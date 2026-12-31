// The weather of the trip: what the days and nights at each stop usually are on the chosen dates, how the whole year
// runs there with the stay marked on it, what that means and what to pack. Past years are called past years; a real
// forecast is used, and named, as soon as the dates are close enough to have one.
import React, { useId, useMemo } from 'react';
import { ChevronDown } from 'lucide-react';
import type { TripBoardData, TripClimate, TripForecastDay, TripPlace, TripWhen } from '../../../shared/trip/types';
import { addDays, climateFor, daylightHours, endOf, type ClimateView } from '../../../shared/trip/when';
import { cn } from '../../../lib/utils';
import { Collapse, Segmented } from '../../ds';
import { NumberRoll, RangeBand, RangeTrack, useMeasure, useWidgetView, WeatherIcon } from '../artifacts/kit';
import { niceTicks } from '../artifacts/kit/scale';
import { SourceMarks } from '../SourceLink';
import { DENSITY, FOCUS_RING, RADIUS_CONTROL, WRAP_TEXT } from '../studioDesign';
import { climateStory, codeOfWords, packFor, placeInYear, weekWords, type PlaceWeather } from './climateWords';
import type { TripSectionProps } from './contract';
import { formatDay, formatMinutes, formatMonth, formatSpan } from './format';
import { daysAt } from './listModel';
import { BODY, QUIET, quietNote, Section, SMALL_HEAD } from './listParts';
import { PlaceName } from './PlaceName';
import { rainWords } from './railModel';
import { DAY_DOT, DAY_FILL, DAY_STROKE, LaneKey, NIGHT_DOT, NIGHT_FILL, NIGHT_STROKE, RAIN_DOT } from './RailLanes';
import { degreeRange, degrees, inUnit, useTempUnit, type TempUnit } from './temperature';

interface StopWeather {
  place: TripPlace;
  /** The days spent there. */
  when: TripWhen;
  view: ClimateView;
  past: TripClimate | null;
  daylight: number;
  /** Days of the stay with a real forecast, when some have one. */
  ahead: TripForecastDay[];
}

const weatherOf = (board: TripBoardData, when: TripWhen): StopWeather[] =>
  board.brief.stops.flatMap((place) => {
    const there = daysAt(board.brief, place.key, when);
    const view = there && climateFor(board, place.key, there);
    if (!view) return [];
    const end = endOf(there);
    return [{
      place, when: there, view, past: board.climate.find((c) => c.placeKey === place.key) ?? null, daylight: daylightHours(place.lat, there.start),
      ahead: board.forecast.filter((f) => f.placeKey === place.key && f.date >= there.start && f.date <= end).sort((a, b) => a.date.localeCompare(b.date))
    }];
  });

/** From this width on the year and its meaning stand side by side. */
const WIDE = 720;
/** From here on the four figures of a stop stand in one row, and the words in two columns. */
const ROOMY = 480;

export const ClimateSection: React.FC<TripSectionProps> = ({ board, view }) => {
  const [unit, setUnit] = useTempUnit();
  const [attach, size] = useMeasure<HTMLDivElement>();
  const wide = size.width >= WIDE;
  const roomy = size.width >= ROOMY;
  const stops = useMemo(() => weatherOf(board, view.when), [board, view.when]);
  const [chosen, setChosen] = useWidgetView<string>('trip.climate.stop', '');
  const stop = stops.find((s) => s.place.key === chosen) ?? stops[0];

  if (!stops.length) {
    const note = quietNote({ board }, 'climate', 'No weather records were found for these places.');
    return note ? <Section name="climate" title="Weather" said={note} /> : null;
  }
  const lead = stops[0];
  const said = `${lead.view.from === 'forecast' ? 'The forecast is' : 'Usually'} ${degreeRange(lead.view.highC.low, lead.view.highC.high, unit)} by day and ${degreeRange(lead.view.lowC.low, lead.view.lowC.high, unit)} at night in ${lead.place.name}, with rain on ${rainWords(lead.view.wetShare)}.`;
  // A town the trip is too short for is not missing records: nobody is there.
  const missing = board.brief.stops.filter((p) => daysAt(board.brief, p.key, view.when) && !stops.some((s) => s.place.key === p.key));
  // The place is chosen where the first thing is that follows it.
  const several = stops.length > 1 && stops.some((s) => s.past);
  const early = roomy || stops.some((s) => s.ahead.length > 0);
  const picker = <Segmented className="mt-4" size="sm" label="Place" value={stop.place.key} onChange={setChosen} options={stops.map((s) => ({ value: s.place.key, label: s.place.name }))} />;

  return (
    <Section
      name="climate"
      title="Weather"
      said={said}
      tools={<Segmented className="shrink-0" size="sm" label="Temperatures in" value={unit} onChange={setUnit} options={[{ value: 'C', label: '°C' }, { value: 'F', label: '°F' }]} />}
    >
      <div ref={attach}>
        <StopRows stops={stops} unit={unit} wide={wide} roomy={roomy} />
        {missing.length > 0 && <p className={cn(QUIET, 'm-0 mt-1')}>{`No weather records were found for ${missing.map((p) => p.name).join(' or ')}.`}</p>}
        {several && early && picker}
        {stop.ahead.length > 0 && <Ahead stop={stop} board={board} unit={unit} />}
        <Rest folds={size.width > 0 && !roomy} stops={stops} unit={unit}>
          {several && !early && picker}
          <div data-beside="" className={cn('mt-4 grid gap-x-8 gap-y-5', wide && 'grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]')}>
            {stop.past && <Year stop={stop} past={stop.past} board={board} unit={unit} tall={wide} />}
            <div className={cn('min-w-0 gap-4', roomy && !wide ? 'grid grid-cols-2 gap-x-8' : 'flex flex-col')}>
              <Meaning stop={stop} unit={unit} />
              <Packing stops={stops} unit={unit} />
            </div>
          </div>
        </Rest>
      </div>
    </Section>
  );
};

/** On a phone the year and the bag are a long way to scroll, so one line holds the answer and a press brings the rest. */
const Rest: React.FC<{ folds: boolean; stops: readonly StopWeather[]; unit: TempUnit; children: React.ReactNode }> = ({ folds, stops, unit, children }) => {
  const [open, setOpen] = useWidgetView<boolean>('trip.climate.rest', false);
  const id = useId();
  const take = useMemo(() => bagFor(stops, unit).filter((l) => l.key !== 'layers' && l.key !== 'sun').map((l, i) => (i ? l.take.charAt(0).toLowerCase() + l.take.slice(1) : l.take)), [stops, unit]);
  if (!folds) return <>{children}</>;
  return (
    <div className="mt-2 border-t border-[var(--ds-hairline-soft)] pt-1">
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className={`${cn('-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 px-2 py-1.5 text-start hover:bg-[var(--ds-hover)]', RADIUS_CONTROL, DENSITY.coarse)} ${FOCUS_RING}`}>
        <span className="min-w-0 flex-1">
          <span className={cn(BODY, 'block font-medium')}>What to pack, and the whole year</span>
          <span className={cn(QUIET, WRAP_TEXT, 'block')}>{`${take.join(', ')}.`}</span>
        </span>
        <ChevronDown aria-hidden="true" className={cn('size-4 shrink-0 text-[var(--ds-muted)] transition-transform duration-[var(--ds-motion-medium)] motion-reduce:transition-none', open && 'rotate-180')} />
      </button>
      <Collapse open={open} id={id}><div className="pb-1">{children}</div></Collapse>
    </div>
  );
};

/** One bag for the whole trip. */
const bagFor = (stops: readonly StopWeather[], unit: TempUnit) => packFor(stops.map((s): PlaceWeather => ({ view: s.view, daylight: s.daylight, ...(stops.length > 1 ? { name: s.place.name } : {}) })), unit);

// ----------------------------------------------------- the chosen dates ------

/** One line a stop, all on one scale of degrees, so two places compare by eye. */
const StopRows: React.FC<{ stops: readonly StopWeather[]; unit: TempUnit; wide: boolean; roomy: boolean }> = ({ stops, unit, wide, roomy }) => {
  const across = !wide && (roomy ? 'col-span-4' : 'col-span-2');
  const low = Math.min(...stops.map((s) => inUnit(s.view.lowC.low, unit)));
  const high = Math.max(...stops.map((s) => inUnit(s.view.highC.high, unit)));
  const ticks = niceTicks(low, high, wide ? 6 : 4);
  const step = ticks.length > 1 ? ticks[1] - ticks[0] : 5;
  const [min, max] = [Math.floor(low / step) * step, Math.ceil(high / step) * step];
  const shown = niceTicks(min, max, wide ? 6 : 4);
  const at = (v: number) => ((v - min) / (max - min || 1)) * 100;
  return (
    <div role="table" aria-label="Weather on your dates" className={cn('min-w-0', wide && 'grid gap-x-7 grid-cols-[minmax(6.5rem,0.7fr)_minmax(9rem,2fr)_repeat(4,auto)]')}>
      <div role="row" className={cn(wide ? ROW : 'sr-only', 'pb-1 text-[12px] leading-4 text-[var(--ds-muted)]')}>
        <span role="columnheader">Place</span>
        <span aria-hidden="true" data-scale="" className="relative h-4">
          {shown.map((t) => (
            <span key={t} className="absolute -translate-x-1/2 tabular-nums" style={{ left: `${at(t)}%` }}>{`${t}°`}</span>
          ))}
        </span>
        <span role="columnheader">Day high</span>
        <span role="columnheader">Night low</span>
        <span role="columnheader">Rain</span>
        <span role="columnheader">Daylight</span>
      </div>
      {stops.map((s) => (
        <div role="row" key={s.place.key} className={cn('border-t border-[var(--ds-hairline-soft)] py-2', wide ? ROW : cn('grid gap-x-4 gap-y-1.5', roomy ? 'grid-cols-4' : 'grid-cols-2'))}>
          <span role="rowheader" className={cn('min-w-0', across, !wide && 'flex flex-wrap items-baseline gap-x-2')}>
            <span className={cn(BODY, WRAP_TEXT, 'block font-medium')}><PlaceName>{s.place.name}</PlaceName></span>
            <span className={cn(QUIET, 'block tabular-nums')}>
              {formatSpan(s.when.start, endOf(s.when))}
              {s.view.from === 'forecast' ? ', forecast' : ''}
            </span>
          </span>
          <span aria-hidden="true" className={cn('relative block', across)}>
            <RangeTrack
              stacked
              min={min}
              max={max}
              ticks={shown}
              className="h-7"
              bands={[
                { low: inUnit(s.view.highC.low, unit), mid: inUnit(s.view.highC.mid, unit), high: inUnit(s.view.highC.high, unit), className: DAY_DOT },
                { low: inUnit(s.view.lowC.low, unit), mid: inUnit(s.view.lowC.mid, unit), high: inUnit(s.view.lowC.high, unit), className: NIGHT_DOT }
              ]}
            />
            {!wide && (
              <span className="mt-0.5 flex justify-between text-[12px] leading-4 tabular-nums text-[var(--ds-muted)]">
                <span>{`${min}°`}</span>
                <span>{`${max}°`}</span>
              </span>
            )}
          </span>
          <Figure wide={wide} mark={<LaneKey line className={DAY_DOT} />} name="Day high">
            <Degrees low={s.view.highC.low} high={s.view.highC.high} unit={unit} />
          </Figure>
          <Figure wide={wide} mark={<LaneKey line className={NIGHT_DOT} />} name="Night low">
            <Degrees low={s.view.lowC.low} high={s.view.lowC.high} unit={unit} />
          </Figure>
          <Figure wide={wide} mark={<LaneKey className={RAIN_DOT} />} name="Rain">
            {rainWords(s.view.wetShare)}
          </Figure>
          <Figure wide={wide} mark={<LaneKey line className="h-px bg-[var(--ds-chart-2)]" />} name="Daylight">
            {formatMinutes(s.daylight * 60)}
          </Figure>
        </div>
      ))}
    </div>
  );
};
/** A row lays its cells on the table's own columns, so the scale of every stop starts and ends at the same place. */
const ROW = 'col-span-full grid grid-cols-subgrid items-center';

const Figure: React.FC<{ wide: boolean; mark: React.ReactNode; name: string; children: React.ReactNode }> = ({ wide, mark, name, children }) => (
  <span role="cell" className="min-w-0">
    <span className={cn('flex items-center gap-1.5 text-[12px] leading-4 text-[var(--ds-muted)]', wide && 'sr-only')}>
      {mark}
      {name}
    </span>
    <span className={cn(BODY, 'flex items-center gap-1.5 font-semibold tabular-nums')}>
      {wide && mark}
      <span>{children}</span>
    </span>
  </span>
);

const Degrees: React.FC<{ low: number; high: number; unit: TempUnit }> = ({ low, high, unit }) => (
  <>
    <NumberRoll value={inUnit(low, unit)} format={(n) => String(Math.round(n))} /> to <NumberRoll value={inUnit(high, unit)} format={(n) => `${Math.round(n)}°`} />
  </>
);

// ---------------------------------------------------------- the forecast ------

/** The real days, as far as the forecast reaches into the stay. */
const Ahead: React.FC<{ stop: StopWeather; board: TripBoardData; unit: TempUnit }> = ({ stop, board, unit }) => {
  const days = stop.when.nights + 1;
  return (
    <div className="mt-4 min-w-0">
      <h4 className={SMALL_HEAD}>
        {stop.ahead.length < days ? `The forecast reaches ${stop.ahead.length} of your ${days} days in ${stop.place.name}. The rest is what is usual.` : `The forecast for your days in ${stop.place.name}`}{' '}
        <SourceMarks src={[...new Set(stop.ahead.flatMap((d) => d.src))]} sources={board.sources} />
      </h4>
      <ul className="m-0 mt-1.5 grid list-none grid-cols-[repeat(auto-fill,minmax(6.25rem,1fr))] gap-x-4 gap-y-3 p-0">
        {stop.ahead.map((d) => {
          const code = codeOfWords(d.text);
          return (
            <li key={d.date} className="min-w-0 border-t border-[var(--ds-hairline)] pt-1.5">
              <span className={cn(QUIET, 'block tabular-nums')}>{formatDay(d.date, 'weekday')}</span>
              <span className={cn(BODY, 'mt-0.5 flex items-center gap-1.5 font-semibold tabular-nums')}>
                {code !== null && <WeatherIcon code={code} size={20} still />}
                {degrees(d.highC, unit)} <span className="font-normal text-[var(--ds-muted)]">{degrees(d.lowC, unit)}</span>
              </span>
              {d.text && <span className={cn(QUIET, WRAP_TEXT, 'block')}>{d.text}</span>}
              {typeof d.rainChance === 'number' && <span className={cn(QUIET, 'block tabular-nums')}>{`Rain ${Math.round(d.rainChance)}%`}</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
};

// ----------------------------------------------------- the year around it ------

const MONTHS = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'));

const Year: React.FC<{ stop: StopWeather; past: TripClimate; board: TripBoardData; unit: TempUnit; tall: boolean }> = ({ stop, past, board, unit, tall }) => {
  const weeks = useMemo(() => [...past.weeks].sort((a, b) => a.week - b.week), [past]);
  const series = useMemo(() => {
    const of = (pick: 'highC' | 'lowC') => weeks.map((w) => ({ low: inUnit(w[pick].low, unit), mid: inUnit(w[pick].mid, unit), high: inUnit(w[pick].high, unit) }));
    return [
      { name: 'Night low', points: of('lowC'), fill: NIGHT_FILL, stroke: NIGHT_STROKE },
      { name: 'Day high', points: of('highC'), fill: DAY_FILL, stroke: DAY_STROKE }
    ];
  }, [weeks, unit]);
  const bottom = useMemo(() => MONTHS.map((m) => ({ at: placeInYear(`2027-${m}-15`), label: formatMonth(m, 'short') })), []);
  const from = placeInYear(stop.when.start);
  const to = placeInYear(addDays(endOf(stop.when), 1));
  return (
    <figure className="m-0 min-w-0">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
        <span className={cn(BODY, 'font-medium')}>{`The year in ${stop.place.name}`}</span>
        <span className={cn(QUIET, 'flex flex-wrap items-center gap-x-3')}>
          <span className="flex items-center gap-1.5"><LaneKey line className={DAY_DOT} />Day high</span>
          <span className="flex items-center gap-1.5"><LaneKey line className={NIGHT_DOT} />Night low</span>
          <span className="flex items-center gap-1.5"><span aria-hidden="true" className="inline-block h-3 w-2 border-x border-[var(--ds-ink)] bg-ds-ink/[0.06]" />Your dates</span>
        </span>
      </figcaption>
      <RangeBand
        className="mt-1.5"
        height={tall ? 224 : 184}
        series={series}
        label={`Usual temperatures in ${stop.place.name}, week by week`}
        // A stay over New Year is marked up to the end of the curve.
        span={{ from, to: to < from ? 1 : to }}
        bottom={bottom}
        formatTick={(n) => `${Math.round(n)}°`}
        heading={(i) => weekWords(weeks[i].week)}
        rows={(i) => [
          { label: 'Day high', value: degreeRange(weeks[i].highC.low, weeks[i].highC.high, unit) },
          { label: 'Night low', value: degreeRange(weeks[i].lowC.low, weeks[i].lowC.high, unit) },
          { label: 'Rain', value: rainWords(weeks[i].wet) }
        ]}
      />
      <p className={cn(QUIET, WRAP_TEXT, 'm-0 mt-1')}>
        {`Daily records, ${past.years}. Lines are the middle day, bands hold 8 days in 10. ${past.caution ?? ''}`.trim()} <SourceMarks src={past.src} sources={board.sources} />
      </p>
    </figure>
  );
};

const Meaning: React.FC<{ stop: StopWeather; unit: TempUnit }> = ({ stop, unit }) => {
  const story = useMemo(() => (stop.past ? climateStory(stop.past, stop.view, stop.when, stop.place.name, unit) : []), [stop, unit]);
  if (!story.length) return null;
  return (
    <div className="min-w-0">
      <h4 className={cn(BODY, 'm-0 font-medium')}>What that means</h4>
      <p className={cn(BODY, WRAP_TEXT, 'm-0 mt-1 max-w-[60ch] text-pretty')}>{story.join(' ')}</p>
    </div>
  );
};

/** One bag for the whole trip. Each thing says which figure it follows from. */
const Packing: React.FC<{ stops: readonly StopWeather[]; unit: TempUnit }> = ({ stops, unit }) => {
  const lines = useMemo(() => bagFor(stops, unit), [stops, unit]);
  return (
    <div className="min-w-0">
      <h4 className={cn(BODY, 'm-0 font-medium')}>What to pack</h4>
      <ul className="m-0 mt-1 list-none space-y-1 p-0">
        {lines.map((l) => (
          <li key={l.key} className={cn(BODY, WRAP_TEXT)}>
            {l.take}
            <span className="text-[var(--ds-muted)]">{`: ${l.because}`}</span>
          </li>
        ))}
      </ul>
    </div>
  );
};
