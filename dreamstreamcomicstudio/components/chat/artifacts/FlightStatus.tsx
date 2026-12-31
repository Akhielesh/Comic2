import React, { useMemo } from 'react';
import type { FlightPhase, FlightStatusArtifact, FlightUnavailableReason, MapArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { Button, Input, Segmented, Slider, storedNumberIn, useStoredState } from '../../ds';
import { buttonClasses } from '../../ds/Button';
import { Icon } from '../../icons';
import { formatKm } from '../map/geo';
import { TONE_TEXT, WIDGET_BODY, WIDGET_FIGURE, WIDGET_LABEL, WIDGET_MEASURE, WIDGET_TITLE, WIDGET_VALUE } from '../studioDesign';
import { useAskChat } from '../trip/askChat';
import { WordButton } from './road/WordButton';
import { InlineMap } from './InlineMap';
import { QuietLink } from './MarketParts';
import { FlightLine } from './flight/FlightLine';
import { MINUTE, cityOf, darkParts, darkWords, dayThere, endOf, expectedClock, flightSentence, gapTo, gapWords, lateWords, plannedClock, sameClock, setOut, shareOf, shareWords, spanWords, type End } from './flight/model';
import { FactList, Glance, GlanceMeta, LinkGroup, PeekLine, Surface, SurfaceBody, SurfaceTitle, useCardFrame, useCompact, useLiveData, useWidgetView, type GlanceFact } from './kit';
import { clockText, useNow } from './liveWords';
import { useShareText } from './road/useShareText';

// One flight, now (docs/design/widgets.md).
//  - A glance: the clock of what happens next, the gate or the belt, and the way as a line with the plane on it.
//  - The full card: the line with the clocks along it and the dark part of the way, both airports with planned and expected
//    times, when to leave for the airport, whether a next flight still fits, and the way on a map.
//  - Without live data: the flight number, why, and one link to check the flight on the web. No times, gates, terminals or
//    delays: nothing that could read as a schedule somebody remembered. Any card with `live: false` takes this path, so
//    cards saved before (live:false with remembered times, no `unavailable`) show none of their times.
// Everything the card works out (when to leave, the gap to a next flight, light and dark outside) comes from the
// reported times and is said as such. No airline's minimum connection time is made up.

const UNAVAILABLE_TEXT: Record<FlightUnavailableReason, string> = {
  no_source: 'Live status needs a data source',
  no_record: 'No live status for this flight right now',
  busy: 'Live flight status is busy right now',
  no_answer: 'Live flight status is not answering right now'
};
const PHASES: readonly FlightPhase[] = ['scheduled', 'active', 'landed', 'cancelled', 'diverted', 'unknown'];
const OLD_MS = 5 * MINUTE;

/** A web search for the flight number (no times of our own to show). */
const flightSearchUrl = (flightNumber: string): string => `https://www.google.com/search?q=${encodeURIComponent(`${flightNumber} flight status`)}`;

const Unavailable: React.FC<{ title: string; flightNumber: string; reason: FlightUnavailableReason }> = ({ title, flightNumber, reason }) => {
  const live = useLiveData();
  return (
    <Surface tone="plain">
      <SurfaceBody>
        <Glance>
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <div className="min-w-0">
              <SurfaceTitle>{title}</SurfaceTitle>
              <p className={cn('m-0', WIDGET_LABEL)}>{UNAVAILABLE_TEXT[reason]}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {live.canRefresh && (reason === 'busy' || reason === 'no_answer') ? <Button size="sm" variant="ghost" loading={live.refreshing} onClick={() => void live.refresh()}>Try again</Button> : null}
              <a href={flightSearchUrl(flightNumber)} target="_blank" rel="noopener noreferrer" className={buttonClasses({ variant: 'outline', size: 'sm' })}>
                Check this flight on the web
                <Icon name="arrow-up-right" size={16} />
              </a>
            </div>
          </div>
        </Glance>
      </SurfaceBody>
    </Surface>
  );
};

/** What one airport says. What the source left out is said too, where somebody would look for it. */
const endFacts = (e: End, side: 'out' | 'in', phase: FlightPhase): GlanceFact[] => {
  const late = lateWords(e);
  const done = e.done || (side === 'in' && phase === 'landed');
  const over = phase === 'cancelled' || phase === 'diverted';
  const known = e.p.actual || e.p.estimated || e.late;
  return [
    ...(plannedClock(e) ? [{ id: `${side}-plan`, label: 'Planned', value: plannedClock(e) }] : []),
    ...(known && !over ? [{ id: `${side}-now`, label: done ? (side === 'out' ? 'Left' : 'Landed') : 'Expected', value: expectedClock(e), note: late ?? undefined, state: e.late ? (e.late > 0 ? ('attention' as const) : undefined) : ('healthy' as const) }] : []),
    ...(e.p.terminal ? [{ id: `${side}-t`, label: 'Terminal', value: e.p.terminal }] : []),
    ...(over ? [] : [{ id: `${side}-g`, label: 'Gate', value: e.p.gate ?? <span className={WIDGET_LABEL}>not given yet</span> }]),
    ...(side === 'in' && !over ? [{ id: 'in-b', label: 'Baggage belt', value: e.p.belt ?? <span className={WIDGET_LABEL}>{phase === 'landed' ? 'not given' : 'not given yet'}</span> }] : [])
  ];
};

const Airport: React.FC<{ heading: string; e: End; facts: GlanceFact[]; day?: string }> = ({ heading, e, facts, day }) => (
  <section className="min-w-0">
    <h4 className={cn('m-0', WIDGET_LABEL)}>{heading}</h4>
    <p className={cn('m-0', WIDGET_VALUE)}>{cityOf(e.p)}</p>
    <p className={cn('m-0 mb-1.5', WIDGET_LABEL)}>{[e.p.airport, day].filter(Boolean).join(', ')}</p>
    <FactList facts={facts} />
  </section>
);

type Who = 'fly' | 'meet';
const EARLY = [60, 90, 120, 180] as const;

/** When to set out, for somebody who flies and for somebody who picks them up. */
const SetOut: React.FC<{ dep: End; arr: End; now: number; phase: FlightPhase }> = ({ dep, arr, now, phase }) => {
  const [who, setWho] = useWidgetView<Who>('who', phase === 'scheduled' ? 'fly' : 'meet');
  const [travel, setTravel] = useStoredState<number>('ds.flight.travel', 45, { parse: storedNumberIn(0, 240) });
  const [early, setEarly] = useStoredState<number>('ds.flight.early', 120, { parse: storedNumberIn(0, 300) });
  const flying = who === 'fly' && phase === 'scheduled' && dep.expected !== null;
  const end = flying ? dep : arr;
  if (end.expected === null || phase === 'landed') return null;
  // By the plan for somebody who flies: a delay can shrink again, and the counters close by the plan.
  const base = flying ? Math.min(dep.planned ?? dep.expected!, dep.expected!) : end.expected;
  const at = setOut(base, travel, flying ? early : 0);
  const tz = end.p.tz;
  const day = dayThere(at, tz, now);
  const past = at < now;
  return (
    <section className="min-w-0">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h4 className={cn('m-0', WIDGET_VALUE)}>When to set out</h4>
        {phase === 'scheduled' && dep.expected !== null && arr.expected !== null ? (
          <Segmented<Who> size="sm" label="Who sets out" value={who} onChange={setWho} options={[{ value: 'fly', label: 'I am flying' }, { value: 'meet', label: 'I am picking someone up' }]} />
        ) : null}
      </div>
      <p className={cn('m-0', WIDGET_BODY, WIDGET_MEASURE)}>
        {past ? 'That time has passed: it was ' : 'Leave '}
        <span className="font-semibold tabular-nums">{`${past ? '' : 'by '}${clockText(new Date(at).toISOString(), tz)}`}</span>
        {day !== 'today' ? ` ${day}` : ''}{sameClock(at, tz) ? '' : `, on the clock in ${cityOf(end.p)},`}
        {flying ? ` to be at the airport ${spanWords(early * MINUTE)} before the planned time. A delay can shrink again, so this does not count on it.` : ' to be there when it lands. Passport check and bags come after that.'}
      </p>
      <div className="mt-2 grid min-w-0 gap-2">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className={cn('w-40 shrink-0 tabular-nums', WIDGET_LABEL)}>{travel ? `${spanWords(travel * MINUTE)} to the airport` : 'Already at the airport'}</span>
          <Slider value={travel} min={0} max={240} step={5} onValueChange={setTravel} aria-label="Time to the airport" valueText={(v) => `${v} minutes`} className="w-auto min-w-40 flex-1" />
        </div>
        {flying ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className={cn('w-40 shrink-0', WIDGET_LABEL)}>There before it leaves</span>
            <Segmented<string> size="sm" label="How early to be there" value={String(early)} onChange={(v) => setEarly(Number(v))} options={EARLY.map((m) => ({ value: String(m), label: spanWords(m * MINUTE) }))} />
          </div>
        ) : null}
      </div>
    </section>
  );
};

/** Whether a next flight still fits after this one. */
const Connection: React.FC<{ arr: End; name: string; ask(text: string): void }> = ({ arr, name, ask }) => {
  const [clock, setClock] = useWidgetView<string>('next', '');
  if (arr.expected === null) return null;
  const gap = gapTo(clock, arr);
  return (
    <section className="min-w-0">
      <h4 className={cn('m-0 mb-2', WIDGET_VALUE)}>{`Flying on from ${cityOf(arr.p)}?`}</h4>
      <label className={cn('flex flex-wrap items-center gap-x-3 gap-y-1', WIDGET_LABEL)}>
        <span>Your next flight leaves at</span>
        <Input type="time" value={clock} onChange={(e) => setClock(e.target.value)} className="w-32" />
      </label>
      <div aria-live="polite">
        {gap ? (
          <>
            <p className={cn('m-0 mt-2', WIDGET_BODY, WIDGET_MEASURE, gap.minutes <= 0 && 'font-semibold')}>{gapWords(gap)}</p>
            <p className={cn('m-0 mt-1', WIDGET_LABEL, WIDGET_MEASURE)}>
              {[arr.p.terminal ? `You land in terminal ${arr.p.terminal}.` : 'The source does not give the terminal.', 'How long a change needs depends on the airport and on passport and bag checks; your airline publishes its shortest time.'].join(' ')}
            </p>
            <Button size="sm" variant="outline" className="mt-2" onClick={() => ask(`I land in ${cityOf(arr.p)} (${arr.p.code}) at ${expectedClock(arr)}${arr.p.terminal ? `, terminal ${arr.p.terminal}` : ''}, on ${name}, and my next flight leaves at ${clockText(new Date(gap.next).toISOString(), arr.p.tz)}. Is that enough time to change there, and what can I do if I miss it?`)}>{gap.minutes <= 0 ? 'What can I do now?' : 'Is that enough?'}</Button>
          </>
        ) : null}
      </div>
    </section>
  );
};

const wayMap = (d: FlightStatusArtifact, title: string): MapArtifact | null => {
  const [a, b] = [d.departure, d.arrival];
  if (a?.lat === undefined || a.lng === undefined || b?.lat === undefined || b.lng === undefined) return null;
  const ends = [{ lat: a.lat, lng: a.lng, label: a.airport ?? cityOf(a) }, { lat: b.lat, lng: b.lng, label: b.airport ?? cityOf(b) }];
  const plane = d.position ? [{ lat: d.position.lat, lng: d.position.lng, label: `${d.flightNumber}${d.position.at ? `, reported at ${clockText(d.position.at)}` : ''}`, category: 'flight' }] : [];
  return { title, markers: [...ends.map((e) => ({ ...e, category: plane.length ? 'other' : 'flight' })), ...plane], segments: [{ points: ends, arc: true }] };
};

export const FlightStatus: React.FC<{ data: FlightStatusArtifact }> = ({ data }) => {
  const compact = useCompact();
  const { showAll } = useCardFrame();
  const live = useLiveData();
  const now = useNow(30_000);
  const { ask, said } = useAskChat();
  const { share: give, said: gave } = useShareText();
  const map = useMemo(() => wayMap(data, `${data.flightNumber} on the map`), [data]);
  if (!data.flightNumber && !data.departure?.code && !data.arrival?.code) return null;

  const name = [data.airline, data.flightNumber].filter(Boolean).join(' ') || 'Flight';
  // `live: false` is never live data: the old keyless path saved cards that way with the times the
  // model remembered (and no `unavailable` flag), so they take this path too and show none of them.
  if (data.unavailable || data.live === false || !data.departure || !data.arrival) {
    const reason = data.unavailableReason && UNAVAILABLE_TEXT[data.unavailableReason] ? data.unavailableReason : 'no_source';
    return <Unavailable title={name} flightNumber={data.flightNumber || name} reason={reason} />;
  }

  const phase: FlightPhase = data.status && PHASES.includes(data.status) ? data.status : 'unknown';
  const dep = endOf(data.departure, data.delayMin);
  const arr = endOf(data.arrival);
  const share = shareOf({ ...data, status: phase }, dep, arr, now);
  const cancelled = phase === 'cancelled';
  const off = cancelled || phase === 'diverted';
  const readAt = Date.parse(live.asOf ?? data.source?.at ?? data.asOf ?? '');
  const old = Number.isFinite(readAt) && now - readAt > OLD_MS && phase !== 'landed' && !cancelled;
  const source = [
    Number.isFinite(readAt) ? (now - readAt < MINUTE ? 'Read just now' : `Read ${spanWords(now - readAt)} ago`) : null,
    data.source ? <QuietLink key="who" href={data.source.url}>{data.source.name}</QuietLink> : null
  ];
  const again = old && live.canRefresh ? <Button size="sm" variant="outline" loading={live.refreshing} onClick={() => void live.refresh()}>Read again</Button> : null;
  const instead = () => ask(`My flight ${name} from ${cityOf(dep.p)} (${dep.p.code}) to ${cityOf(arr.p)} (${arr.p.code})${plannedClock(dep) ? `, planned for ${plannedClock(dep)},` : ''} is ${cancelled ? 'cancelled' : 'diverted'}. Which other flights go there next, and what can I ask the airline for?`);

  if (compact) {
    const leaving = phase === 'scheduled' || phase === 'unknown';
    const e = leaving ? dep : arr;
    const clock = off ? '' : expectedClock(e);
    const late = lateWords(e);
    const left = e.expected !== null && e.expected > now ? `in ${spanWords(e.expected - now)}` : '';
    const day = e.expected !== null ? dayThere(e.expected, e.p.tz, now) : '';
    const facts = [
      left, day && !/^to/.test(day) && phase !== 'landed' ? day : null,
      leaving ? (e.p.gate ? `gate ${e.p.gate}` : null) : e.p.belt ? `belt ${e.p.belt}` : null,
      e.p.terminal ? `terminal ${e.p.terminal}` : null
    ].filter(Boolean);
    const title = off ? `${data.flightNumber} is ${phase}` : leaving ? `${data.flightNumber} ${phase === 'unknown' ? 'is planned' : 'leaves'} for ${cityOf(arr.p)}` : `${data.flightNumber} ${phase === 'landed' ? 'landed' : 'lands'} in ${cityOf(arr.p)}`;
    return (
      <Surface tone="plain">
        <SurfaceBody>
          <Glance>
            <div className="flex min-w-0 items-center gap-3.5">
              {clock ? <span className={cn('shrink-0', WIDGET_FIGURE)}>{clock}</span> : null}
              <div className="min-w-0">
                <h3 className={cn('m-0', WIDGET_TITLE)}>{title}</h3>
                <p className={cn('m-0', WIDGET_LABEL)}>
                  {off ? flightSentence(data, dep, arr, now).replace(/^This flight is cancelled\. ?/, '') : (
                    <>
                      {late ? <span className={e.late! > 0 ? TONE_TEXT.warning : TONE_TEXT.success}>{late}</span> : null}
                      {facts.length ? `${late ? ', ' : ''}${facts.join(', ')}` : null}
                    </>
                  )}
                </p>
              </div>
            </div>
            <div className="mt-2"><FlightLine dep={dep} arr={arr} share={share} cancelled={off} /></div>
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <GlanceMeta items={[dep.p.tz ? 'Each airport on its own clock' : null, ...source]} />
              <span className="flex flex-wrap items-center gap-x-1">
                {again}
                {off ? <Button size="sm" variant="outline" onClick={instead}>Find another flight</Button>
                  : showAll && phase === 'scheduled' ? <WordButton onClick={showAll}>When to set out</WordButton>
                    : showAll && phase === 'active' ? <WordButton onClick={showAll}>Check a connection</WordButton> : null}
              </span>
            </div>
            {said ? <p role="status" className={cn('m-0', WIDGET_LABEL)}>{said}</p> : null}
          </Glance>
        </SurfaceBody>
      </Surface>
    );
  }

  const dark = off ? null : darkParts(dep, arr);
  const over = phase === 'active' && arr.expected !== null && arr.expected > now ? `${spanWords(arr.expected - now)} to go` : undefined;
  const flown = [
    data.altitudeM ? `${(data.altitudeM / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 })} km up` : '', data.speedKmh ? `flying ${Math.round(data.speedKmh)} km/h` : '',
    data.leftKm !== undefined ? `${formatKm(data.leftKm)} to go in a straight line` : ''
  ].filter(Boolean).join(', ');
  const air = phase === 'active' && flown ? `${flown.charAt(0).toUpperCase()}${flown.slice(1)}${data.position?.at ? `, reported at ${clockText(data.position.at)} your time` : ''}.` : null;
  const tools = !off && phase !== 'unknown';
  return (
    <Surface tone="plain">
      <SurfaceBody>
        <Glance>
          <div className="grid min-w-0 gap-5">
            <LinkGroup>
              <header className="mb-5 min-w-0">
                <SurfaceTitle>{`${name}, ${cityOf(dep.p)} to ${cityOf(arr.p)}`}</SurfaceTitle>
                <GlanceMeta items={[data.distanceKm ? `${formatKm(data.distanceKm)} in a straight line` : null, data.aircraft ? `aircraft ${data.aircraft}` : null, dep.p.tz ? 'each airport on its own clock' : null]} />
                <div className="mt-1.5"><PeekLine className={WIDGET_MEASURE}>{flightSentence({ ...data, status: phase }, dep, arr, now)}</PeekLine></div>
                {data.statusNote ? <p className={cn('m-0 mt-1', WIDGET_LABEL)}>{data.statusNote}</p> : null}
              </header>
              <div className="min-w-0">
                <FlightLine dep={dep} arr={arr} share={share} cancelled={off} dark={dark} over={over} read={!off} />
                {dark && dep.expected !== null && arr.expected !== null ? <p className={cn('m-0 mt-1.5', WIDGET_LABEL)}>{`${darkWords(dark, arr.expected - dep.expected)}, if it flies the shortest way.`}</p> : null}
                {air ? <p className={cn('m-0 mt-0.5', WIDGET_LABEL)}>{air}</p> : null}
              </div>
            </LinkGroup>
            <div className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] gap-x-8 gap-y-4">
              <Airport heading="Departure" e={dep} facts={endFacts(dep, 'out', phase)} day={dep.expected !== null ? dayThere(dep.expected, dep.p.tz, now) : undefined} />
              <Airport heading="Arrival" e={arr} facts={endFacts(arr, 'in', phase)} day={arr.expected !== null ? dayThere(arr.expected, arr.p.tz, now) : undefined} />
            </div>
            {off ? <div><Button size="sm" variant="outline" onClick={instead}>Find another flight</Button></div> : null}
            {tools ? <SetOut dep={dep} arr={arr} now={now} phase={phase} /> : null}
            {tools ? <Connection arr={arr} name={name} ask={ask} /> : null}
            {map && !off ? <InlineMap data={map} height={220} quiet /> : null}
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <GlanceMeta items={source} />
              <span className="flex flex-wrap items-center gap-2">
                {again}
                <Button size="sm" variant="outline" onClick={() => void give(shareWords(name, { ...data, status: phase }, dep, arr, now), name)}><Icon name="share" size={16} />Tell someone</Button>
              </span>
            </div>
            {said || gave ? <p role="status" className={cn('m-0 -mt-3', WIDGET_LABEL)}>{said ?? gave}</p> : null}
          </div>
        </Glance>
      </SurfaceBody>
    </Surface>
  );
};
