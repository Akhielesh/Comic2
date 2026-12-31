import React, { useCallback, useMemo, useState } from 'react';
import type { ItineraryArtifact, ItineraryStop, MapArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { addDays } from '../../../shared/clocks/trip';
import { money } from '../../../shared/board/data/money';
import { dayLine, momentAt, type Slot } from '../../../shared/trip/dayLine';
import { openRouteUrl } from '../../../services/basemap';
import { Button, Segmented, Select, announce } from '../../ds';
import { Icon, iconForWords } from '../../icons';
import { INK, MUTED, TONE_TEXT, WIDGET_BODY, WIDGET_LABEL, WIDGET_LABEL_SIZE, WIDGET_MEASURE, WIDGET_VALUE } from '../studioDesign';
import { artifactMap } from '../map/artifactMap';
import { formatKm } from '../map/geo';
import { useAskChat } from '../trip/askChat';
import { PhotoCredit, PhotoSet, PlacePhoto } from '../trip/PlacePhoto';
import { readPhoto } from '../trip/photo';
import { useTempUnit } from '../trip/temperature';
import { InlineMap } from './InlineMap';
import { DayLine, stopId } from './itinerary/DayLine';
import {
  apart, clashNote, clock, dateOf, dateWords, dayAsText, dayToShow, labelOf, lateWords, leadOf, minutesWords, nowThere, problemsOf, spanWords, stopIcon, wayWords, weatherOf, weatherWords, wetStops
} from './itinerary/model';
import { Glance, GlanceMeta, LinkGroup, PeekLine, Surface, SurfaceBody, SurfaceTitle, useCompact, useLinked, useLinkPointer, useWidgetView } from './kit';
import { readItems, useNow } from './liveWords';
import { QuietLink } from './MarketParts';
import { keptName, useKept } from './road/useKept';
import { useShareText } from './road/useShareText';
import { WordButton } from './road/WordButton';
import './itinerary/itinerary.css';

// A day out (docs/design/widgets.md).
//  - A glance: when to leave and where to, the day as one line of time, and the first thing that does not fit.
//  - The full card: the same line with the rain under it, "running late" that moves what can wait and names what cannot,
//    every stop with its hours that day and the way to it, the map and pictures.
// It is not the trip planner: a whole trip has the trip board, and the card offers it. Cards saved before with several
// days show one day at a time. A time that was worked out says "about"; hours, ways and weather come from the server
// (plan_day) and are left out when nobody gave them.

/**
 * "Add to calendar": the trip's dated, timed moments as one precise request the chat turns into a
 * batch confirmation card (calendar_create_events — nothing is written until the user confirms).
 * Transport legs carry their depart/arrive times; hotels become check-ins; timed stops become
 * events; days without a date can't be placed, so a trip with no dates says so instead.
 * (The trip's live dashboard is saved automatically by its live_board card.)
 */
export const tripCalendarRequest = (data: ItineraryArtifact): string | null => {
  const lines: string[] = [];
  for (const day of data.days) {
    if (!day.date) continue;
    for (const s of day.stops) {
      const t = s.transport;
      if (t && (t.depart || s.time)) {
        const route = [t.from, t.to].filter(Boolean).join(' → ');
        const what = [t.carrier, t.code].filter(Boolean).join(' ');
        lines.push(`- ${day.date} ${t.depart || s.time}${t.arrive ? `–${t.arrive}` : ''}: ${s.kind === 'flight' || t.mode === 'flight' ? 'Flight' : t.mode ? t.mode[0].toUpperCase() + t.mode.slice(1) : 'Travel'} ${what} ${route}`.replace(/\s+/g, ' ').trim());
      } else if (s.kind === 'hotel') {
        lines.push(`- ${day.date}${s.time ? ` ${s.time}` : ''}: Check in — ${s.name}${s.address ? ` (${s.address})` : ''}`);
      } else if (s.time) {
        const len = typeof s.durationMin === 'number' && s.durationMin > 0 ? ` for ${s.durationMin} min` : '';
        lines.push(`- ${day.date} ${s.time}${len}: ${s.name}${s.address ? ` (${s.address})` : ''}`);
      }
    }
  }
  if (!lines.length) return null;
  return `Add my "${data.title}" trip to my calendar as these events (local times at the destination${data.destination ? `, ${data.destination}` : ''}):\n${lines.slice(0, 30).join('\n')}`;
};

type Kept = { booked: string[] };
const NOTHING: Kept = { booked: [] };
const parseKept = (raw: unknown): Kept | undefined => {
  const booked = (raw as Kept)?.booked;
  return Array.isArray(booked) ? { booked: booked.filter((b): b is string => typeof b === 'string').slice(0, 40) } : undefined;
};
const LATE = [0, 10, 20, 30, 60] as const;
const price = (n: number, currency: string): string => apart(money(n, currency, { whole: Number.isInteger(n) }));
const stopsWord = (n: number): string => (n === 1 ? '1 stop' : `${n} stops`);

const hoursWords = (s: ItineraryStop, slot: Slot, holiday?: string): string | null => {
  if (slot.open) return slot.open.spans.length ? `${slot.open.unsure ? `Usually open ${slot.open.spans.map(spanWords).join(' and ')}, but it is ${holiday}` : `Open ${slot.open.spans.map(spanWords).join(' and ')}`}` : null;
  return s.hours && s.hours.length < 80 ? `Hours as published: ${s.hours}` : null;
};
/** What a stop says when it is pointed at. */
const stopWords = (s: ItineraryStop, slot: Slot, holiday?: string): string =>
  [
    `${slot.at === null ? '' : `${slot.given ? '' : 'About '}${clock(slot.there ?? slot.at)}${slot.until !== null ? ` to ${clock(slot.until)}` : ''}, `}${s.name}.`,
    ...(slot.clashes.length ? [`${clashNote(slot.clashes[0])}.`] : [hoursWords(s, slot, holiday), s.way ? wayWords(s) : null].filter(Boolean).map((w) => `${w!.charAt(0).toUpperCase()}${w!.slice(1)}.`))
  ].join(' ');

interface RowProps {
  s: ItineraryStop;
  slot: Slot;
  before?: ItineraryStop;
  currency: string;
  holiday?: string;
  past: boolean;
  here: boolean;
  /** Booked by a press here, not by the plan. */
  own: boolean;
  onBooked(booked: boolean): void;
  onPoint(on: boolean): void;
}
const StopRow: React.FC<RowProps> = ({ s, slot, before, currency, holiday, past, here, own, onBooked, onPoint }) => {
  const { on, bind } = useLinked(stopId(slot.i));
  const [gone, setGone] = useState(false);
  const photo = readPhoto(s.photo);
  const t = s.transport;
  const spots = [before, s].filter((p): p is ItineraryStop & { lat: number; lng: number } => p?.lat !== undefined && p.lng !== undefined);
  const byFoot = openRouteUrl(spots, s.way?.mode === 'bike' ? 'bicycling' : s.way?.mode === 'drive' ? 'driving' : 'walking');
  const byTransit = !s.way || s.way.minutes > 20 ? openRouteUrl(spots, 'transit') : null;
  const hours = hoursWords(s, slot, holiday);
  const moved = slot.at !== null && slot.planned !== null && slot.at > slot.planned;
  const length = s.durationMin && !t ? minutesWords(s.durationMin) : null;
  const cost = typeof s.cost !== 'number' ? null : s.cost === 0 ? 'Free' : price(s.cost, currency);
  const facts = [length, t?.arrive && slot.until !== null ? `Gets there at ${clock(slot.until)}` : null, hours, s.address, cost].filter(Boolean);
  return (
    <li>
      {spots.length === 2 && !t ? (
        <div className="it-way">
          <span className={cn('tabular-nums', WIDGET_LABEL)}>{s.way && slot.at !== null ? clock(slot.at - s.way.minutes) : ''}</span>
          <span className="it-dots" aria-hidden="true" />
          <span className={cn('min-w-0', WIDGET_LABEL)}>
            {s.way ? <>{slot.at !== null ? 'Leave: ' : ''}{`${slot.at !== null ? wayWords(s) : wayWords(s).replace(/^./, (c) => c.toUpperCase())}, ${formatKm(s.way.km).replace(' ', '\u00a0')}${s.way.drive ? `, or ${minutesWords(s.way.drive.minutes)} by car` : ''}. `}</> : null}
            <QuietLink href={byFoot ?? undefined} label={`Directions to ${s.name}`}>Directions</QuietLink>
            {byTransit ? <>, <QuietLink href={byTransit} label={`Public transport to ${s.name}`}>public transport</QuietLink></> : null}
          </span>
        </div>
      ) : null}
      <div
        {...bind}
        onPointerEnter={(e) => { bind.onPointerEnter?.(e); if (e.pointerType !== 'touch') onPoint(true); }}
        onPointerLeave={(e) => { bind.onPointerLeave?.(e); if (e.pointerType !== 'touch') onPoint(false); }}
        className="it-row"
        data-on={on || undefined}
        data-past={past || undefined}
      >
        <span>
          <span className={cn('it-said block', slot.at === null ? WIDGET_LABEL : WIDGET_VALUE)}>{slot.at === null ? (slot.i ? 'Then' : 'First') : clock(slot.at)}</span>
          {moved ? <span className={cn('block tabular-nums line-through', WIDGET_LABEL)}><span className="sr-only">was </span>{clock(slot.planned!)}</span> : slot.at !== null && !slot.given ? <span className={cn('block', WIDGET_LABEL)}>about</span> : null}
        </span>
        <span className="it-mark" aria-hidden="true"><Icon name={stopIcon(s)} size={20} /></span>
        <div className="min-w-0 pb-1">
          <p className={cn('it-said m-0', WIDGET_BODY, 'font-semibold')}>
            {s.url ? <QuietLink href={s.url}>{s.name}</QuietLink> : s.name}
            {here ? <span className={cn('font-normal', MUTED)}>, now</span> : null}
          </p>
          {t && (t.from || t.to || t.carrier || t.code) ? <p className={cn('m-0', WIDGET_LABEL)}>{[[t.carrier, t.code].filter(Boolean).join(' '), [t.from, t.to].filter(Boolean).join(' to ')].filter(Boolean).join(', ')}</p> : null}
          {slot.clashes.map((c) => <p key={c.kind} className={cn('m-0 flex items-start gap-1.5', WIDGET_LABEL_SIZE, TONE_TEXT.warning)}><Icon name="warning" size={16} className="mt-px shrink-0" />{clashNote(c)}</p>)}
          {facts.length ? <p className={cn('m-0', WIDGET_LABEL)}>{facts.join('. ')}</p> : null}
          {s.notes ? <p className={cn('m-0', WIDGET_LABEL_SIZE, INK)}>{s.notes}</p> : null}
          {s.booked !== undefined ? (
            <p className={cn('m-0 flex flex-wrap items-center gap-x-3', WIDGET_LABEL)}>
              {s.booked ? <span className="inline-flex items-center gap-1"><Icon name="check" size={16} />{own ? 'Booked, you said' : 'Booked'}</span> : <span>Not booked yet</span>}
              {!s.booked || own ? <WordButton onClick={() => onBooked(!s.booked)} aria-label={s.booked ? `${s.name} is not booked` : `${s.name} is booked`}>{s.booked ? 'Undo' : 'It is booked'}</WordButton> : null}
            </p>
          ) : null}
        </div>
        {photo && !gone ? <div className="it-photo"><PlacePhoto photo={photo} name={s.name} className="aspect-[4/3]" onGone={() => setGone(true)} /></div> : null}
      </div>
    </li>
  );
};

const Notes: React.FC<{ heading: string; items: readonly string[] }> = ({ heading, items }) => (
  <section className="min-w-0">
    <h4 className={cn('m-0 mb-1', WIDGET_VALUE)}>{heading}</h4>
    <ul className="m-0 list-none p-0">{items.map((t, i) => <li key={i} className={cn('py-0.5', WIDGET_BODY, WIDGET_MEASURE)}>{t}</li>)}</ul>
  </section>
);

/** Everything the card knows about the day it shows, for both sizes. */
const useDay = (data: ItineraryArtifact) => {
  const now = useNow(30_000);
  const there = nowThere(now, data.tz);
  const days = data.days;
  const [picked, setPicked] = useWidgetView<number>('day', -1);
  const [late, setLate] = useWidgetView<number>('late', 0);
  const index = Math.min(picked >= 0 ? picked : dayToShow(data, there.date), days.length - 1);
  const day = days[index];
  const date = dateOf(data, index);
  const [kept, setKept] = useKept<Kept>(keptName('day', data.title, date ?? index), NOTHING, parseKept);
  const [unit] = useTempUnit();
  const stops = useMemo(() => day.stops.filter((s) => s?.name).map((s) => (kept.booked.includes(s.name) ? { ...s, booked: true } : s)), [day, kept]);
  const holiday = day.holiday;
  const plan = useMemo(() => dayLine(stops, { date, holiday: Boolean(holiday) }), [stops, date, holiday]);
  // Past midnight the evening before is still going on.
  const ends = Math.max(0, ...plan.map((s) => s.until ?? s.at ?? 0));
  const minute = date === undefined ? null : there.date === date ? there.minute : there.date === addDays(date, 1) && there.minute + 1440 <= ends ? there.minute + 1440 : null;
  const from = minute === null ? -1 : (momentAt(plan, minute).here ?? -1);
  const slots = useMemo(() => (late ? dayLine(stops, { date, holiday: Boolean(holiday), late: { from, minutes: late } }) : plan), [late, plan, stops, date, holiday, from]);
  const at = minute === null ? { state: 'unknown' as const, here: null, next: null } : momentAt(slots, minute);
  const weather = useMemo(() => weatherOf(data, date, unit), [data, date, unit]);
  const words = useCallback((i: number) => stopWords(stops[i], slots[i], holiday), [stops, slots, holiday]);
  return {
    index, setPicked, late, setLate, kept, setKept, day, date, stops, plan, slots, minute, from, at, weather, words, holiday,
    lead: leadOf(stops, slots, minute, at), problems: problemsOf(stops, slots, holiday), open: stops.filter((s) => s.booked === false), wet: wetStops(stops, slots, weather)
  };
};
type Day = ReturnType<typeof useDay>;

const whenWords = (data: ItineraryArtifact, d: Day): string => [d.date ? dateWords(d.date) : labelOf(d.day) || (data.days.length > 1 ? `Day ${d.index + 1}` : ''), d.holiday].filter(Boolean).join(', ');

const Glimpse: React.FC<{ data: ItineraryArtifact; d: Day }> = ({ data, d }) => {
  const [first, ...more] = d.problems;
  return (
    <LinkGroup>
      <SurfaceTitle>{data.title}</SurfaceTitle>
      <GlanceMeta items={[whenWords(data, d), d.weather ? weatherWords(d.weather) : null]} />
      <PeekLine className="mt-1.5">{d.lead}</PeekLine>
      <div className="mt-1.5"><DayLine stops={d.stops} slots={d.slots} minute={d.minute} words={d.words} /></div>
      {first ? <p className={cn('m-0 mt-1.5 flex items-start gap-1.5', WIDGET_LABEL_SIZE, TONE_TEXT.warning)}><Icon name="warning" size={16} className="mt-px shrink-0" /><span className="min-w-0">{first.words}{more.length ? ` And ${more.length} more.` : ''}</span></p> : null}
      <GlanceMeta className="mt-1" items={[stopsWord(d.stops.length), d.open.length ? `${d.open.length} still to book` : null, d.late ? `${minutesWords(d.late)} late` : null, data.days.length > 1 ? `Day ${d.index + 1} of ${data.days.length}` : null]} />
    </LinkGroup>
  );
};

const FullDay: React.FC<{ data: ItineraryArtifact; d: Day }> = ({ data, d }) => {
  const { ask, said } = useAskChat();
  const { share, said: shared } = useShareText();
  const point = useLinkPointer();
  const [pointed, setPointed] = useState<number | null>(null);
  const { stops, slots, problems, date } = d;
  const currency = data.currency ?? 'USD';
  const calendar = useMemo(() => tripCalendarRequest(data), [data]);
  const when = date ? dateWords(date) : '';

  const map = useMemo(() => {
    const found = stops.flatMap((s, i) => (s.lat !== undefined && s.lng !== undefined ? [{ s, i, lat: s.lat, lng: s.lng }] : []));
    if (!found.length) return null;
    const roads = found.slice(1).map((f) => f.s.way?.line);
    // One gap without a road and the whole way is drawn as a plain link between the stops: a straight line is not a road.
    const route = roads.every((r) => r && r.length > 1) ? roads.flatMap((r) => r!.map(([lat, lng]) => ({ lat, lng }))) : found.map(({ lat, lng }) => ({ lat, lng }));
    const map: MapArtifact = {
      title: data.title, route,
      markers: found.map(({ s, i, lat, lng }) => ({ lat, lng, label: `${i + 1}. ${s.name}`, category: s.kind, description: [slots[i].at === null ? '' : clock(slots[i].at!), s.address].filter(Boolean).join(', ') || undefined }))
    };
    return { map, keys: artifactMap(map).places.map((p) => p.key), at: found.map((f) => f.i) };
  }, [stops, slots, data.title]);
  const photos = [...new Map(stops.flatMap((s) => readPhoto(s.photo) ?? []).map((p) => [`${p.credit} ${p.pageUrl}`, p])).values()];
  const costs = stops.filter((s) => typeof s.cost === 'number');
  const total = costs.reduce((n, s) => n + s.cost!, 0);
  const noHours = date ? stops.filter((s) => !s.transport && !s.hours && s.kind !== 'hotel' && s.kind !== 'walk').length : 0;
  const books = d.open.map((s) => s.name).join(', ');
  const setBooked = (s: ItineraryStop, booked: boolean) => {
    d.setKept({ booked: booked ? [...d.kept.booked, s.name] : d.kept.booked.filter((n) => n !== s.name) });
    announce(booked ? `${s.name}: booked` : `${s.name}: not booked`);
  };

  return (
    <div className="grid min-w-0 gap-5">
      <header className="min-w-0">
        <SurfaceTitle>{data.title}</SurfaceTitle>
        <GlanceMeta
          items={[
            whenWords(data, d), data.destination,
            d.weather ? <span key="w" className="inline-flex items-center gap-1.5"><Icon name={iconForWords(d.weather.sky ?? '') ?? 'cloud-sun'} size={16} />{weatherWords(d.weather)}</span> : null,
            d.weather?.sunset !== undefined ? `Sunset at ${clock(d.weather.sunset)}` : null
          ]}
        />
        {data.days.length > 1 ? (
          <div className="mt-2">
            {data.days.length <= 4 ? (
              <Segmented<string> size="sm" label="Day" value={String(d.index)} onChange={(v) => d.setPicked(Number(v))} options={data.days.map((_, i) => ({ value: String(i), label: dateOf(data, i) ? dateWords(dateOf(data, i)!, false) : `Day ${i + 1}` }))} />
            ) : (
              <Select aria-label="Day" className="w-auto" value={String(d.index)} onChange={(e) => d.setPicked(Number(e.target.value))} options={data.days.map((x, i) => ({ value: String(i), label: [dateOf(data, i) ? dateWords(dateOf(data, i)!, false) : `Day ${i + 1}`, labelOf(x)].filter(Boolean).join(', ') }))} />
            )}
          </div>
        ) : null}
        <PeekLine className={cn('mt-2', WIDGET_MEASURE)}>{d.lead}</PeekLine>
        {d.day.summary ? <p className={cn('m-0', WIDGET_LABEL, WIDGET_MEASURE)}>{d.day.summary}</p> : null}
      </header>

      {d.slots.some((s) => s.at !== null) ? (
        <section className="min-w-0">
          <DayLine lanes={2} stops={stops} slots={slots} minute={d.minute} rain={d.weather?.hours} words={d.words} onRead={setPointed} />
          {d.weather?.hours.length ? <p className={cn('m-0 mt-0.5', WIDGET_LABEL)}>{`Chance of rain by the hour, up to ${Math.max(...d.weather.hours.map((h) => h.chance))}%`}</p> : null}
          {d.at.state !== 'over' && stops.length > 1 ? (
            <div className="mt-3 flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
              <span className={WIDGET_BODY}>{d.from >= 0 ? 'Running late?' : 'If you start late'}</span>
              <Segmented<string> size="sm" label={d.from >= 0 ? 'How late you are' : 'How late you start'} value={String(d.late)} onChange={(v) => d.setLate(Number(v))} options={LATE.map((n) => ({ value: String(n), label: n === 0 ? 'On time' : n === 60 ? '1 h' : `${n} min` }))} />
              <p className={cn('m-0 min-w-0 flex-1 basis-56', WIDGET_LABEL_SIZE, INK)} aria-live="polite">{d.late ? lateWords(d.plan, slots, stops) : ''}</p>
            </div>
          ) : null}
        </section>
      ) : null}

      {problems.length || books || d.wet.length ? (
        <section className="min-w-0">
          <h4 className={cn('m-0 mb-1', WIDGET_VALUE)}>To sort out</h4>
          <ul className="m-0 grid list-none gap-1 p-0">
            {problems.map((p, n) => <li key={n} className={cn('flex min-w-0 items-start gap-2', WIDGET_BODY)}><Icon name="warning" size={16} className={cn('mt-0.5 shrink-0', TONE_TEXT.warning)} /><span className="min-w-0">{p.words}</span></li>)}
            {d.wet.length ? <li className={cn('flex min-w-0 items-start gap-2', WIDGET_BODY)}><Icon name="umbrella" size={16} className="mt-0.5 shrink-0 text-[var(--ds-muted)]" /><span className="min-w-0">{`Rain is likely while you are at ${d.wet.map((i) => stops[i].name).join(' and ')}.`}</span></li> : null}
            {books ? <li className={cn('flex min-w-0 items-start gap-2', WIDGET_BODY)}><Icon name="ticket" size={16} className="mt-0.5 shrink-0 text-[var(--ds-muted)]" /><span className="min-w-0">{`Still to book: ${books}.`}</span></li> : null}
          </ul>
          {problems.length ? <Button size="sm" variant="outline" className="mt-2" onClick={() => ask(`Change "${data.title}"${when ? ` (${when})` : ''} so that it fits. ${problems.map((p) => p.words).join(' ')} Keep what is booked, and check the opening hours again.`)}>Find an order that fits</Button> : null}
        </section>
      ) : null}

      <div className={map ? 'it-split' : undefined}>
        <PhotoSet label={`Pictures of ${data.title}`} photos={stops.map((s) => ({ name: s.name, image: s.photo }))}>
          <ol className="it-list">
            {stops.map((s, i) => (
              <StopRow
                key={`${s.name}-${i}`} s={s} slot={slots[i]} before={stops[i - 1]} currency={currency} holiday={d.holiday} here={d.at.here === i}
                past={d.minute !== null && d.at.here !== i && slots[i].at !== null && slots[i].at! < d.minute} own={d.kept.booked.includes(s.name)} onBooked={(b) => setBooked(s, b)} onPoint={(on) => setPointed(on ? i : null)}
              />
            ))}
          </ol>
        </PhotoSet>
        {map ? (
          <div className="it-map">
            <InlineMap
              data={map.map} height={300} quiet focused={pointed === null ? null : (map.keys[map.at.indexOf(pointed)] ?? null)}
              onFocus={(key) => {
                const i = key === null ? undefined : map.at[map.keys.indexOf(key)];
                setPointed(i ?? null);
                point?.(i === undefined ? null : stopId(i));
              }}
            />
          </div>
        ) : null}
      </div>

      {data.budget?.lines?.length || typeof data.budget?.total === 'number' ? (
        <section className="min-w-0">
          <h4 className={cn('m-0 mb-1', WIDGET_VALUE)}>{data.days.length > 1 ? 'What the trip may cost' : 'What the day may cost'}</h4>
          <dl className="it-costs">
            {(data.budget?.lines ?? []).map((l) => <div key={l.label}><dt className={WIDGET_LABEL}>{l.label}</dt><dd className={cn('m-0', WIDGET_VALUE)}>{price(l.amount, currency)}</dd></div>)}
            {typeof data.budget?.total === 'number' ? <div><dt className={WIDGET_LABEL}>In all</dt><dd className={cn('m-0', WIDGET_VALUE)}>{price(data.budget.total, currency)}</dd></div> : null}
          </dl>
        </section>
      ) : null}
      {data.tips?.length ? <Notes heading="Good to know" items={data.tips} /> : null}
      {data.packing?.length ? <Notes heading="To bring" items={data.packing} /> : null}

      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {calendar ? <Button size="sm" variant="outline" onClick={() => ask(calendar)}><Icon name="calendar-add" size={16} />Add to calendar</Button> : null}
        <Button size="sm" variant="outline" onClick={() => void share(dayAsText(data.title, when, stops, slots), data.title)}><Icon name="copy" size={16} />{shared ?? 'Copy the day'}</Button>
        <Button size="sm" variant="ghost" onClick={() => ask(`Plan a full trip${data.destination ? ` to ${data.destination}` : ''}${date ? ` around ${when}` : ''}, with how to get there, where to stay and what to see. Keep these stops: ${stops.map((s) => s.name).join(', ')}.`)}>Plan this fully<Icon name="arrow-right" size={16} className="rtl:-scale-x-100" /></Button>
        <span className={WIDGET_LABEL} aria-hidden="true">{said ?? ''}</span>
      </div>

      <GlanceMeta
        items={[
          ...readItems(data.source), ...(d.weather && data.weather?.source ? [<React.Fragment key="wx">{'Forecast by '}<QuietLink href={data.weather.source.url}>{data.weather.source.name}</QuietLink></React.Fragment>] : []),
          costs.length ? `Prices given for ${costs.length} of ${stopsWord(stops.length)}${costs.length > 1 ? `, ${price(total, currency)} in all` : ''}` : null,
          noHours ? (noHours === stops.length ? 'No opening hours were looked up' : `No opening hours known for ${noHours} of ${stopsWord(stops.length)}`) : null,
          data.weather || !date || !data.source ? null : 'No forecast reaches that day yet',
          ...photos.map((p) => <PhotoCredit key={p.src} photo={p} />)
        ]}
      />
    </div>
  );
};

const Body: React.FC<{ data: ItineraryArtifact }> = ({ data }) => {
  const compact = useCompact();
  const d = useDay(data);
  return (
    <Surface tone="plain">
      <SurfaceBody>
        <Glance>{compact ? <Glimpse data={data} d={d} /> : <LinkGroup><FullDay data={data} d={d} /></LinkGroup>}</Glance>
      </SurfaceBody>
    </Surface>
  );
};

export const ItineraryCard: React.FC<{ data: ItineraryArtifact }> = ({ data }) => {
  const days = (data.days ?? []).filter((day) => day?.stops?.length);
  // Answers from before could bring a trip with no stops in it: its name is all there is to say.
  if (!days.length) return data.title ? <Surface tone="plain"><SurfaceBody><Glance><SurfaceTitle>{data.title}</SurfaceTitle><p className={cn('m-0', WIDGET_LABEL)}>No stops were given yet.</p></Glance></SurfaceBody></Surface> : null;
  return <Body data={days.length === data.days.length ? data : { ...data, days }} />;
};
