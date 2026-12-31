import React, { useMemo, useState } from 'react';
import type { TripCountdownArtifact, WeatherDaily } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { clockPart, daysBetween, dueWords, openTodos, todosOf, tripDays, tripForecast, tripWords, type Todo, type TripDays } from '../../../shared/clocks/trip';
import { gapAt, gapWords, knownZone } from '../../../shared/clocks/zones';
import { momentOf, stampAt } from '../../../shared/weather/time';
import { sunTimes } from '../../../shared/weather/sky';
import { Button, Checkbox, IconButton, Input, Progress } from '../../ds';
import { Icon } from '../../icons';
import { Glance, GlanceMeta, LinkGroup, PeekLine, Surface, SurfaceBody, useCardFrame, useCompact, useLinked } from './kit';
import { QuietLink } from './MarketParts';
import { MUTED, STATUS_INK, TRANSITION, WIDGET_BODY, WIDGET_LABEL, WIDGET_LABEL_SIZE, WIDGET_MEASURE, WIDGET_TITLE, WIDGET_VALUE } from '../studioDesign';
import { useAskChat } from '../trip/askChat';
import { useTempUnit } from '../trip/temperature';
import { useMinute } from './clocks/useMinute';
import { TripTrail } from './countdown/TripTrail';
import { tripId, useTripList } from './countdown/useTripList';
import { DayRows } from './weather/DayRows';
import { readerOf, readForecast, type Reader } from './weather/model';

// A trip that is coming (docs/design/widgets.md): what is left to do before it, and what to expect there. The list is the
// card: a tick stays in this browser (countdown/useTripList) and every card of the same trip shows it.
//
//  - A glance: when it is and what is left, the way to the day with the due things on it, and the next three to tick off.
//  - The full card: the whole list with room for more, the days of the trip in the forecast once it reaches them (what is
//    usual in that week before that), and how the clock and the daylight differ there.

const HERE = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;
/** The day on the reader's own wall calendar: a trip is counted from home. */
const todayHere = (now: number): string => stampAt(now, HERE())?.slice(0, 10) ?? new Date(now).toISOString().slice(0, 10);

const longDay = (day: string, today: string): string =>
  new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'long', ...(Math.abs(daysBetween(today, day)) > 300 ? { year: 'numeric' } : {}), timeZone: 'UTC' }).format(Date.parse(`${day}T12:00:00Z`));

const TodoRow: React.FC<{ t: Todo; today: string; reader: Reader; onTick(done: boolean): void; onRemove?(): void }> = ({ t, today, reader, onTick, onRemove }) => {
  const { bind } = useLinked(t.key);
  const late = !t.done && t.by !== undefined && t.by < today;
  return (
    <li {...bind} className="m-0 flex min-w-0 items-start justify-between gap-2">
      <Checkbox
        checked={t.done}
        onCheckedChange={(v) => onTick(v)}
        className="min-w-0"
        label={
          <span className={cn('[overflow-wrap:anywhere]', TRANSITION, t.done && 'text-[var(--ds-muted)] line-through decoration-[color:var(--ds-faint)]')}>
            {t.text}{' '}
            {t.by && !t.done ? <span className={cn('inline-block', WIDGET_LABEL_SIZE, late ? STATUS_INK.error : MUTED)}>{dueWords(t.by, today, reader)}</span> : null}
          </span>
        }
      />
      {t.link && !t.done ? <span className={cn('shrink-0 self-center', WIDGET_LABEL)}><QuietLink href={t.link.url}>{t.link.title ?? 'Do it now'}</QuietLink></span> : null}
      {onRemove ? <IconButton size="sm" variant="ghost" label={`Remove ${t.text}`} onClick={onRemove}><Icon name="close" size={14} /></IconButton> : null}
    </li>
  );
};

/** How far the forecast goes, seen from the trip. */
const reachWords = (daily: readonly { date: string }[], trip: TripDays, today: string, reader: Reader): string | null => {
  const last = daily[daily.length - 1]?.date;
  if (!last || last < today || trip.phase !== 'before' || last >= trip.start) return null;
  const short = daysBetween(last, trip.start);
  if (short > 14) return 'The forecast does not reach that far yet.';
  return `The forecast ends on ${reader.day(last, today)}, ${short} day${short === 1 ? '' : 's'} before it starts.`;
};

/** The clock and the daylight there, when the card knows the place. */
const thereWords = (data: TripCountdownArtifact, trip: TripDays, today: string, place: string, reader: Reader): string[] => {
  const out: string[] = [];
  const on = trip.phase === 'during' ? today : trip.start;
  const at = momentOf(`${on}T12:00`, data.tz);
  if (at === null || !knownZone(data.tz)) return out;
  const gap = gapAt(HERE(), data.tz, at);
  out.push(gap === 0 ? `The clocks in ${place} show the same time as yours.` : `${place} ${trip.phase === 'during' ? 'is' : 'will be'} ${gapWords(gap, 'you')}.`);
  if (data.coords) {
    const sun = sunTimes(at - 13 * 3_600_000, at + 13 * 3_600_000, data.coords.lat, data.coords.lng);
    const [rise, set] = [sun.find((s) => s.up && s.at < at), sun.find((s) => !s.up && s.at > at)].map((s) => (s ? stampAt(s.at, data.tz) : null));
    if (rise && set) out.push(`${trip.phase === 'during' ? 'Today' : 'On the first day'} it is light from ${reader.clock(rise)} to ${reader.clock(set)}.`);
  }
  return out;
};

const usualSaid = (data: TripCountdownArtifact, reader: Reader): string | null => {
  const u = data.weather?.usual;
  return u ? `Usual there in that week: highs of ${reader.temp(u.highC.low)} to ${reader.temp(u.highC.high)}, nights of ${reader.temp(u.lowC.low)} to ${reader.temp(u.lowC.high)}, and rain on ${Math.round(u.wet * 10)} days in 10.` : null;
};

/** A forecast day in words: "Sunday there: 16° to 23°, light rain, 60% chance of rain". */
const daySaid = (d: Partial<WeatherDaily> & { date: string }, today: string, reader: Reader): string => {
  const name = reader.day(d.date, today);
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} there: ${d.minC !== undefined ? `${reader.temp(d.minC)} to ` : 'up to '}${reader.temp(d.maxC!)}${d.description ? `, ${d.description.toLowerCase()}` : ''}${d.precipProb !== undefined ? `, ${Math.round(d.precipProb)}% chance of rain` : ''}`;
};

export const TripCountdown: React.FC<{ data: TripCountdownArtifact }> = ({ data }) => {
  const compact = useCompact();
  const { showAll } = useCardFrame();
  const now = useMinute();
  const [unit] = useTempUnit();
  const reader = useMemo(() => readerOf(unit), [unit]);
  const { ask, said } = useAskChat();
  const today = todayHere(now);
  const trip = useMemo(() => tripDays(data, today), [data, today]);
  const destination = typeof data.destination === 'string' ? data.destination.trim() : '';
  const list = useTripList(tripId(destination, trip?.start ?? ''));
  const todos = useMemo(() => todosOf(data.checklist, list.ticked, list.own), [data.checklist, list.ticked, list.own]);
  // The three that were open when the card came up stay where they are: a tick must not make its own row jump away.
  const [shown] = useState(() => openTodos(todos).slice(0, 3).map((t) => t.key));
  const [open, setOpen] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  if (!trip || !destination) return null;

  const place = destination.split(',')[0].trim();
  const words = tripWords(place, trip, todos, today, reader);
  const daily = data.weather?.daily ?? [];
  const sky = tripForecast(daily, trip, today);
  const clock = clockPart(data.startDate);
  const dates = `${longDay(trip.start, today)}${clock ? `, ${reader.clock(`${trip.start}T${clock}`)}` : ''}${trip.hasEnd && trip.length > 1 ? ` to ${longDay(trip.end, today)}, ${trip.length} days` : ''}`;
  const row = (t: Todo, removable = false) => (
    <TodoRow key={t.key} t={t} today={today} reader={reader} onTick={(v) => list.tick(t.key, v)} onRemove={removable && t.own ? () => list.remove(t.text) : undefined} />
  );
  const trail = trip.phase !== 'after' && (trip.away > 0 || trip.length > 1) ? <TripTrail trip={trip} today={today} todos={todos} sky={sky} place={place} reader={reader} /> : null;
  const lead = (
    <PeekLine className={WIDGET_MEASURE}>
      <span className="font-semibold">{words.lead}</span> {words.rest}
    </PeekLine>
  );

  if (compact) {
    const pick = shown.map((key) => todos.find((t) => t.key === key)).filter((t): t is Todo => Boolean(t));
    const others = openTodos(todos).filter((t) => !shown.includes(t.key)).length;
    const first = sky[0];
    const weather = first?.maxC !== undefined ? `${daySaid(first, today, reader)}.` : usualSaid(data, reader);
    return (
      <Surface tone="plain">
        <SurfaceBody>
          <Glance>
            <LinkGroup>
              <h3 className="sr-only">{data.title || `Trip to ${destination}`}</h3>
              {lead}
              {trail ? <div className="mt-1.5">{trail}</div> : null}
              {pick.length && trip.phase !== 'after' ? <ul className="m-0 mt-2 grid list-none gap-1.5 p-0 coarse:gap-0">{pick.map((t) => row(t))}</ul> : null}
              {weather && !pick.length ? <p className={cn('m-0 mt-2', WIDGET_BODY, WIDGET_MEASURE)}>{weather}</p> : null}
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3">
                <GlanceMeta items={[dates]} />
                {showAll ? <Button size="sm" variant="ghost" onClick={showAll} className="-ms-3 shrink-0">{others > 0 ? `${others} more to do` : 'The whole trip'}</Button> : null}
              </div>
            </LinkGroup>
          </Glance>
        </SurfaceBody>
      </Surface>
    );
  }

  const done = todos.filter((t) => t.done).length;
  const ordered = [...openTodos(todos), ...todos.filter((t) => t.done)];
  const whole = sky.filter((d): d is WeatherDaily => d.minC !== undefined && d.maxC !== undefined && d.code !== undefined && Number.isFinite(d.minC) && Number.isFinite(d.maxC));
  // `over`: the rows must not mark a temperature for this minute, the card has none.
  const forecast = whole.length ? { ...readForecast({ location: destination, tz: data.tz, coords: data.coords, current: { tempC: whole[0].maxC, tempF: 0, code: whole[0].code, description: '', isDay: true }, hourly: [], daily: whole }, now), today, days: whole, over: true } : null;
  // A card saved before 2027 has fewer figures for a day: they are said, one line each.
  const plain = whole.length ? [] : sky.filter((d) => d.maxC !== undefined);
  const reach = sky.length && sky[sky.length - 1].date < trip.end ? `The forecast reaches to ${reader.day(sky[sky.length - 1].date, today)}.` : sky.length ? null : reachWords(daily, trip, today, reader);
  const usual = usualSaid(data, reader);
  const about = trip.phase === 'after' ? [] : thereWords(data, trip, today, place, reader);
  const nowThere = trip.phase !== 'after' && data.weather?.tempC !== undefined ? `When this card was made it was ${reader.temp(data.weather.tempC)} there${data.weather.description ? `, ${data.weather.description.toLowerCase()}` : ''}.` : null;
  const there = trip.phase !== 'after' && (forecast || plain.length || reach || usual || about.length || nowThere);
  const add = (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    list.add(text);
    setDraft('');
  };
  return (
    <Surface tone="plain">
      <SurfaceBody>
        <Glance>
          <LinkGroup>
            <div className="grid min-w-0 gap-5">
              <header className="min-w-0">
                <h3 className={WIDGET_TITLE}>{data.title || destination}</h3>
                <p className={cn('m-0', WIDGET_LABEL)}>{[data.title && !data.title.includes(place) ? destination : null, dates].filter(Boolean).join(', ')}</p>
                <div className="mt-2">{lead}</div>
                {trail ? <div className="mt-2">{trail}</div> : null}
              </header>

              {trip.phase !== 'after' ? (
                <section className="min-w-0">
                  <div className="flex items-baseline justify-between gap-3">
                    <h4 className={cn('m-0', WIDGET_VALUE)}>{trip.phase === 'before' ? 'Before you go' : 'Still on the list'}</h4>
                    {todos.length ? <span className={WIDGET_LABEL}>{`${done} of ${todos.length} done`}</span> : null}
                  </div>
                  {todos.length ? <Progress size="sm" value={done} max={todos.length} label="Done before the trip" valueText={`${done} of ${todos.length}`} className="mb-3 mt-1.5" /> : <p className={cn('m-0 mb-2 mt-1', WIDGET_LABEL)}>Nothing is on the list yet.</p>}
                  <ul className="m-0 grid list-none gap-1.5 p-0 coarse:gap-0">{ordered.map((t) => row(t, true))}</ul>
                  <form onSubmit={add} className="mt-2.5 flex max-w-md items-center gap-2">
                    <Input value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={120} aria-label="Something else to do" placeholder="Something else to do" enterKeyHint="done" />
                    <Button type="submit" size="sm" variant="secondary" disabled={!draft.trim()}>Add</Button>
                  </form>
                </section>
              ) : null}

              {there ? (
                <section className="min-w-0">
                  <h4 className={cn('m-0 mb-1', WIDGET_VALUE)}>{`In ${place}`}</h4>
                  {forecast ? <DayRows f={forecast} reader={reader} open={open} onOpen={setOpen} /> : null}
                  {plain.length ? <ul className="m-0 grid list-none gap-1 p-0">{plain.map((d) => <li key={d.date} className={cn('m-0', WIDGET_BODY)}>{daySaid(d, today, reader)}</li>)}</ul> : null}
                  <div className={cn('grid gap-1', WIDGET_BODY, WIDGET_MEASURE, (forecast || plain.length) && 'mt-2')}>
                    {[!forecast && !plain.length ? usual : null, reach, ...about, !forecast && !plain.length && !usual ? nowThere : null].filter(Boolean).map((w) => <p key={w} className="m-0">{w}</p>)}
                  </div>
                  <GlanceMeta
                    className="mt-2"
                    items={[
                      data.weather?.source ? <QuietLink key="f" href={data.weather.source.url}>{`Forecast: ${data.weather.source.name}`}</QuietLink> : null,
                      data.weather?.readAt ? `Read ${reader.day(todayHere(Date.parse(data.weather.readAt)), today)} ${reader.clock(stampAt(Date.parse(data.weather.readAt), HERE()) ?? '')}` : null,
                      usual && !forecast && data.weather?.usual ? <QuietLink key="u" href={data.weather.usual.source.url}>{`Usual weather ${data.weather.usual.years}: ${data.weather.usual.source.name}`}</QuietLink> : null
                    ]}
                  />
                </section>
              ) : null}

              {trip.phase !== 'after' ? (
                <div className="-mt-1 flex flex-wrap items-center gap-x-8">
                  <Button size="sm" variant="ghost" className="-mx-3" onClick={() => ask(`Make a packing list for ${destination}, ${trip.start}${trip.hasEnd ? ` to ${trip.end}` : ''}.`)}><Icon name="checklist" size={16} />Make a packing list</Button>
                  <Button size="sm" variant="ghost" className="-mx-3" onClick={() => ask(`What else do I need to do before my trip to ${destination} on ${trip.start}? On my list already: ${todos.map((t) => t.text).join('; ') || 'nothing'}.`)}>What did I forget?</Button>
                  <Button size="sm" variant="ghost" className="-mx-3" onClick={() => ask(`Put my trip to ${destination} in my calendar, ${trip.start}${clock ? ` ${clock}` : ''}${trip.hasEnd ? ` to ${trip.end}` : ''}.`)}><Icon name="calendar" size={16} />Put it in my calendar</Button>
                  {said ? <span role="status" className={WIDGET_LABEL}>{said}</span> : null}
                </div>
              ) : null}
            </div>
          </LinkGroup>
        </Glance>
      </SurfaceBody>
    </Surface>
  );
};
