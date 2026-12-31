// The full weather card: warnings first, then what to do, then the hours in lanes, the days, the air, the sun and the moon,
// the radar, and another place beside this one. Every part leaves when the forecast has nothing for it, and says so.
import React, { lazy, Suspense, useMemo, useState } from 'react';
import type { WeatherArtifact, WeatherPlanId, WeatherWarning } from '../../../../apiTypes';
import { cn } from '../../../../lib/utils';
import { bestHours, PLAN_IDS, planOf } from '../../../../shared/weather/plans';
import { airWords, dewWords, feelsOf, isSnowCode, skyWords } from '../../../../shared/weather/reading';
import { dayOf, hourOf, stampAt } from '../../../../shared/weather/time';
import { fromWords } from '../../../../shared/weather/units';
import { Button, Collapse, FilterChips, Input, Segmented } from '../../../ds';
import { COARSE_HIT_AREA } from '../../../ds/layout';
import { Icon, iconForWeather, type IconName } from '../../../icons';
import { FactList, Glance, GlanceColumns, GlanceMeta, LinkGroup, PeekLine, Surface, SurfaceBody, useLiveData, useWidgetView, type GlanceFact } from '../kit';
import { FOCUS_RING, STATUS_INK, WIDGET_BODY, WIDGET_CAPTION, WIDGET_FIGURE_LG, WIDGET_LABEL, WIDGET_LEAD, WIDGET_MEASURE, WIDGET_TITLE, WIDGET_VALUE } from '../../studioDesign';
import { useAskChat } from '../../trip/askChat';
import { composeInChat } from '../liveWords';
import { QuietLink } from '../MarketParts';
import { DayRows } from './DayRows';
import type { Forecast, Reader } from './model';
import { NextHour } from './NextHour';
import { Rail } from './Rail';
import { SunMoon } from './SunMoon';
import { madeItems, PlacesRows } from './WeatherGlance';
import { glanceWords, placesWords, planLead, usualWords, windowWords } from './words';
import './weather.css';

const InlineMap = lazy(() => import('../InlineMap').then((m) => ({ default: m.InlineMap })));

const PLAN_ICON: Record<WeatherPlanId, IconName> = { walk: 'walk', run: 'run', cycle: 'bike', outside: 'restaurant', washing: 'shirt', photos: 'camera', stars: 'telescope' };
type Range = 'next' | 'tomorrow' | 'both';

const Heading: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className }) => <h4 className={cn('m-0', WIDGET_VALUE, className)}>{children}</h4>;

/** One official warning in full, in the words of the service that gave it. */
const Warning: React.FC<{ w: WeatherWarning; f: Forecast; reader: Reader; start: boolean }> = ({ w, f, reader, start }) => {
  const [open, setOpen] = useState(start);
  const at = (iso: string | undefined): string | null => {
    const s = iso ? stampAt(Date.parse(iso), f.tz) : null;
    return s ? `${reader.day(dayOf(s), f.today)} ${reader.clock(s)}` : null;
  };
  const [from, until] = [at(w.from), at(w.until)];
  const bad = w.severity === 'extreme' || w.severity === 'severe';
  const body = [w.text, w.advice].filter(Boolean);
  return (
    <li className="m-0">
      <button type="button" aria-expanded={body.length ? open : undefined} disabled={!body.length} onClick={() => setOpen(!open)} className={cn('flex w-full cursor-pointer items-start gap-2 text-start disabled:cursor-default', FOCUS_RING, COARSE_HIT_AREA)}>
        <span className={cn('inline-flex', STATUS_INK[bad ? 'error' : 'attention'])}><Icon name="warning" size={18} className="mt-px" /></span>
        <span className="min-w-0 flex-1">
          <span className={WIDGET_VALUE}>{w.title}</span>
          <span className={cn('block', WIDGET_LABEL)}>{[from && until ? `From ${from} to ${until}` : until ? `Until ${until}` : from ? `From ${from}` : null, w.area].filter(Boolean).join(', ')}</span>
        </span>
        {body.length ? <Icon name={open ? 'chevron-up' : 'chevron-down'} size={18} className="mt-px text-[var(--ds-muted)]" /> : null}
      </button>
      <Collapse open={open && body.length > 0}>
        <div className={cn('ps-[26px] pt-1', WIDGET_MEASURE)}>
          {body.map((t, i) => <p key={i} className={cn('m-0 whitespace-pre-line', i && 'mt-1.5', WIDGET_BODY)}>{t}</p>)}
        </div>
      </Collapse>
      <p className={cn('m-0 ps-[26px] pt-0.5', WIDGET_CAPTION)}>Official warning from <QuietLink href={w.source.url}>{w.source.name}</QuietLink></p>
    </li>
  );
};

const VISIBLE = (km: number): string => (km < 1 ? 'fog' : km < 4 ? 'poor' : km < 10 ? 'fair' : 'clear');

const factsOf = (data: WeatherArtifact | undefined, f: Forecast, r: Reader): GlanceFact[] => {
  const { now } = f;
  const feels = feelsOf(now);
  const out: GlanceFact[] = [];
  const air = data?.airQuality;
  const pollen = data?.pollen;
  if (Math.abs(feels - now.tempC) >= 1) out.push({ id: 'feels', label: 'Feels like', value: r.temp(feels), icon: <Icon name="temperature" size={15} />, detail: feels < now.tempC ? 'The wind takes warmth away from the skin.' : 'Damp air keeps sweat from cooling you.' });
  if (now.humidity !== undefined) out.push({ id: 'damp', label: 'Humidity', value: `${Math.round(now.humidity)}%`, note: now.dewPointC !== undefined ? dewWords(now.dewPointC, now.tempC) : undefined, icon: <Icon name="humidity" size={15} />, detail: now.dewPointC !== undefined ? `Dew point ${r.temp(now.dewPointC)}: the lower it is, the drier the air feels.` : undefined });
  if (now.windKph !== undefined) out.push({ id: 'wind', label: 'Wind', value: r.wind(now.windKph), note: now.windDir !== undefined ? `from the ${fromWords(now.windDir)}` : undefined, icon: <Icon name="wind" size={15} />, detail: now.windGustKph !== undefined ? `Gusts reach ${r.wind(now.windGustKph)}.` : undefined });
  if (now.cloudCover !== undefined) out.push({ id: 'cloud', label: 'Cloud', value: `${Math.round(now.cloudCover)}%`, note: 'of the sky', icon: <Icon name="cloud" size={15} />, share: now.cloudCover / 100 });
  if (now.visibilityKm !== undefined) out.push({ id: 'see', label: 'You can see', value: r.units.wind === 'mph' ? `${Math.round(now.visibilityKm * 0.621371)} miles` : `${Math.round(now.visibilityKm)} km`, note: VISIBLE(now.visibilityKm), icon: <Icon name="eye" size={15} /> });
  if (now.pressureHpa !== undefined) out.push({ id: 'pressure', label: 'Pressure', value: `${Math.round(now.pressureHpa)} hPa`, icon: <Icon name="gauge" size={15} />, detail: 'The average at sea level is 1013 hPa. Below it, weather tends to be unsettled.' });
  if (air?.usAqi !== undefined) out.push({ id: 'air', label: 'Air', value: airWords(air.usAqi).split(' for ')[0].replace(/^./, (c) => c.toUpperCase()), note: `index ${Math.round(air.usAqi)}`, icon: <Icon name="air-quality" size={15} />, detail: `${air.pm25 !== undefined ? `Fine dust ${Math.round(air.pm25)} micrograms in a cubic metre. ` : ''}US index ${Math.round(air.usAqi)} of 500: ${airWords(air.usAqi)}.`, state: air.usAqi > 150 ? 'error' : air.usAqi > 100 ? 'attention' : undefined });
  if (pollen?.level || pollen?.grass !== undefined || pollen?.tree !== undefined || pollen?.weed !== undefined) {
    const kinds = ([['grass', pollen.grass], ['trees', pollen.tree], ['weeds', pollen.weed]] as const).filter(([, v]) => v !== undefined && v > 0);
    out.push({ id: 'pollen', label: 'Pollen', value: pollen.level ? pollen.level.charAt(0).toUpperCase() + pollen.level.slice(1).toLowerCase() : 'Measured', icon: <Icon name="leaf" size={15} />, detail: kinds.length ? `Grains in a cubic metre: ${kinds.map(([k, v]) => `${k} ${Math.round(v!)}`).join(', ')}.` : 'Hardly any pollen in the air.' });
  }
  return out;
};

/** The air in a sentence: what is in it matters more than how damp it is. */
const airSaid = (data: WeatherArtifact, f: Forecast, own: boolean): string | undefined => {
  const air = own ? data.airQuality?.usAqi : undefined;
  const pollen = own ? data.pollen : undefined;
  const kinds = ([['grass', pollen?.grass], ['tree', pollen?.tree], ['weed', pollen?.weed]] as const).filter(([, v]) => (v ?? 0) > 0).sort((a, b) => b[1]! - a[1]!);
  const high = /high/i.test(pollen?.level ?? '') ? `${kinds[0] ? `${kinds[0][0]} ` : ''}pollen is ${pollen!.level!.toLowerCase()}` : null;
  if (air !== undefined) return `The air is ${airWords(air)}${high ? `, but ${high}` : ''}.`;
  if (high) return `${high.charAt(0).toUpperCase()}${high.slice(1)}.`;
  const { dewPointC, tempC } = f.now;
  return dewPointC !== undefined ? `The air feels ${dewWords(dewPointC, tempC)}.` : undefined;
};

/** Another place beside this one: asked again with both where the card can, written into the message box where it cannot. */
const AddPlace: React.FC<{ data: WeatherArtifact; f: Forecast }> = ({ data, f }) => {
  const live = useLiveData();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const asked = [...(data.others ?? []).map((o) => o.location)];
  const full = asked.length >= 4;
  if (full) return null;
  if (!live.canRefresh) return <Button size="sm" variant="ghost" className="-mx-3" onClick={() => composeInChat(`Compare the weather in ${[f.location, ...asked].join(', ')} with `)}><Icon name="plus" size={16} />Compare with another place</Button>;
  const add = (e: React.FormEvent) => {
    e.preventDefault();
    const place = text.trim();
    if (!place || live.refreshing) return;
    void live.refresh({ also: [...asked, place].slice(0, 4) });
    setText('');
    setOpen(false);
  };
  return open ? (
    <form onSubmit={add} className="flex min-w-0 max-w-sm items-center gap-2">
      <Input autoFocus value={text} onChange={(e) => setText(e.target.value)} maxLength={80} aria-label="Place to compare with" placeholder="City or place" className="min-w-0 flex-1" />
      <Button size="sm" type="submit" variant="outline" disabled={!text.trim() || live.refreshing}>Compare</Button>
    </form>
  ) : (
    <Button size="sm" variant="ghost" className="-mx-3" disabled={live.refreshing} onClick={() => setOpen(true)}><Icon name="plus" size={16} />{live.refreshing && live.patch?.also ? 'Looking up the place' : 'Compare with another place'}</Button>
  );
};

/** The hours that suit something outside, with the limits written out: a person can only agree with rules they can see. */
const Plans: React.FC<{ plan: WeatherPlanId | 'none'; onPlan(p: WeatherPlanId | 'none'): void; f: Forecast; reader: Reader }> = ({ plan, onPlan, f, reader }) => {
  const { ask, said } = useAskChat();
  const answer = useMemo(() => (plan === 'none' ? null : bestHours(plan, f.hours, f.coords)), [plan, f]);
  const lead = answer ? planLead(f, answer, reader) : null;
  const first = answer?.windows[0];
  return (
    <div className="mb-3 min-w-0">
      <p className={cn('m-0 mb-1.5', WIDGET_LABEL)}>Good hours for</p>
      <FilterChips
        scroll
        label="Good hours for"
        value={plan}
        onChange={(p) => onPlan(p === plan ? 'none' : p)}
        options={PLAN_IDS.map((id) => ({ value: id as WeatherPlanId | 'none', label: planOf(id).label }))}
      />
      <Collapse open={lead !== null}>
        {lead && answer ? (
          <div className="pt-2.5">
            <p className={cn('m-0 flex items-start gap-2', WIDGET_BODY, WIDGET_MEASURE)}><Icon name={PLAN_ICON[answer.plan.id]} size={18} className="mt-px" /><span>{[lead.lead, lead.advice].filter(Boolean).join(' ')}</span></p>
            <p className={cn('m-0 mt-1', WIDGET_CAPTION, WIDGET_MEASURE)}>Our limits: {answer.plan.limits.map((l) => l.words(reader)).join(', ')}{answer.plan.least > 1 ? `, ${answer.plan.least} hours in a row` : ''}.</p>
            {first ? (
              <div className="mt-1 flex flex-wrap items-center gap-x-3">
                <Button size="sm" variant="ghost" className="-mx-3" onClick={() => ask(`Add ${answer.plan.goal} to my calendar for ${windowWords(f, first, reader).replace(/^now/, 'today from now')}, in ${f.location}.`)}><Icon name="calendar" size={16} />Put it in my calendar</Button>
                {said ? <span role="status" className={WIDGET_LABEL}>{said}</span> : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </Collapse>
    </div>
  );
};

interface DetailProps { data: WeatherArtifact; f: Forecast; others: readonly Forecast[]; reader: Reader; now: number; setUnit(u: 'C' | 'F'): void }

export const WeatherDetail: React.FC<DetailProps> = ({ data, f: main, others, reader, now, setUnit }) => {
  const live = useLiveData();
  const places = useMemo(() => [main, ...others], [main, others]);
  const [which, setWhich] = useWidgetView('weather.place', 0);
  const f = places[which] ?? main;
  const own = f === main;
  const warnings = (own ? data.warnings : data.others?.[which - 1]?.warnings) ?? [];
  const from = own ? data.warningsFrom : undefined;

  const [plan, setPlan] = useWidgetView<WeatherPlanId | 'none'>('weather.plan', data.plan ?? 'none');
  const [range, setRange] = useWidgetView<Range>('weather.range', 'next');
  const [day, setDay] = useState<string | null>(data.focus && f.days.some((d) => d.date === data.focus) ? data.focus : null);
  const [radar, setRadar] = useState(false);

  const total = f.hours.length;
  const tomorrow = f.hours.findIndex((h, i) => i > 0 && hourOf(h.time) === 0);
  const canTomorrow = tomorrow > 0 && total - tomorrow >= 20;
  const ranges: { value: Range; label: string }[] = [{ value: 'next', label: '24 hours' }, ...(canTomorrow ? [{ value: 'tomorrow' as const, label: 'Tomorrow' }] : []), ...(total > 30 ? [{ value: 'both' as const, label: `${Math.min(48, total)} hours` }] : [])];
  const view = ranges.some((r) => r.value === range) ? range : 'next';
  const drawn = view === 'tomorrow' ? { from: tomorrow, count: 25 } : view === 'both' ? { from: 0, count: 49 } : { from: 0, count: 25 };
  const windows = useMemo(() => (plan === 'none' ? undefined : bestHours(plan, f.hours, f.coords).windows), [plan, f]);

  const openDay = (d: string | null) => {
    setDay(d);
    // The hours go to the day that was opened, when the forecast has them.
    if (d === f.today) setRange('next');
    else if (d && tomorrow > 0 && canTomorrow && d === dayOf(f.hours[tomorrow].time)) setRange('tomorrow');
  };

  const said = useMemo(() => glanceWords({ ...data, plan: undefined, ...(own ? {} : { focus: undefined }) }, f, reader), [data, f, reader, own]);
  const usual = own && !f.over ? usualWords(data, f, reader) : null;
  const facts = useMemo(() => factsOf(own ? data : undefined, f, reader), [own, data, f, reader]);
  const missing = own && !f.over ? [data.airQuality?.usAqi === undefined ? 'air quality' : null, data.pollen?.level === undefined && data.pollen?.grass === undefined ? 'pollen' : null].filter(Boolean) : [];
  const feels = feelsOf(f.now);

  return (
    <Surface tone="plain">
      <SurfaceBody>
        <Glance>
          <div className="grid min-w-0 gap-6">
            {warnings.length ? <ul className="m-0 grid list-none gap-4 p-0">{warnings.map((w, i) => <Warning key={w.id} w={w} f={f} reader={reader} start={i === 0} />)}</ul> : null}

            {others.length ? (
              <LinkGroup>
                <PeekLine className="mb-3">{placesWords(places, reader)}</PeekLine>
                <PlacesRows data={data} places={places} reader={reader} />
                <FilterChips className="mt-4" scroll label="Which place to show in full" value={String(f === main ? 0 : which)} onChange={(v) => setWhich(Number(v))} options={places.map((p, i) => ({ value: String(i), label: p.location.split(',')[0] }))} />
              </LinkGroup>
            ) : null}

            <header className="min-w-0">
              <div className="flex min-w-0 items-start gap-3">
                <span className={WIDGET_FIGURE_LG}>{reader.temp(f.now.tempC)}</span>
                <Icon name={iconForWeather(f.now.code, f.now.isDay)} size={34} tone />
                <div className="min-w-0 flex-1">
                  <h3 className={WIDGET_TITLE}>{f.location}</h3>
                  <p className={cn('m-0', WIDGET_LABEL)}>{[skyWords(f.now.code, f.now.description || undefined), Math.abs(feels - f.now.tempC) >= 1 ? `feels like ${reader.temp(feels)}` : null].filter(Boolean).join(', ')}</p>
                </div>
                <Segmented size="sm" label="Temperature unit" value={reader.units.temp} onChange={setUnit} options={[{ value: 'C', label: '°C' }, { value: 'F', label: '°F' }]} />
              </div>
              <p className={cn('mt-2', WIDGET_LEAD, WIDGET_MEASURE)}>
                {f.over ? 'This forecast has ended. What follows is what was expected then.' : [said?.lead, said?.advice, usual].filter(Boolean).join(' ')}
              </p>
              {f.over && live.canRefresh ? <Button size="sm" variant="outline" className="mt-2" disabled={live.refreshing} onClick={() => void live.refresh()}>{live.refreshing ? 'Reading the forecast' : 'Get the weather now'}</Button> : null}
            </header>

            {own && data.nextHour && !f.over ? <NextHour next={data.nextHour} f={f} reader={reader} now={now} snow={isSnowCode(f.now.code)} /> : null}

            {total >= 3 ? (
              <section className="min-w-0">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <Heading>Hour by hour</Heading>
                  {ranges.length > 1 ? <Segmented size="sm" label="Hours shown" value={view} onChange={(r) => setRange(r)} options={ranges} /> : null}
                </div>
                {f.over ? null : <Plans plan={plan} onPlan={setPlan} f={f} reader={reader} />}
                <Rail forecast={f} reader={reader} {...drawn} windows={windows} />
              </section>
            ) : <p className={cn('m-0', WIDGET_LABEL)}>This forecast has no hours, only days.</p>}

            {f.days.length ? (
              <section className="min-w-0">
                <Heading className="mb-1">{f.days.length > 1 ? `The next ${f.days.length} days` : 'The day'}</Heading>
                <DayRows f={f} reader={reader} usual={own ? data.usual : undefined} open={day} onOpen={openDay} />
              </section>
            ) : null}

            <GlanceColumns>
              {facts.length ? (
                <section className="min-w-0">
                  <Heading className="mb-1">{f.over ? 'When this was made' : 'Right now'}</Heading>
                  <FactList facts={facts} say={airSaid(data, f, own)} />
                  {missing.length ? <p className={cn('m-0 mt-2', WIDGET_CAPTION)}>This source has no figures for {missing.join(' or ')} here.</p> : null}
                </section>
              ) : null}
              {f.coords && f.tz ? (
                <section className="min-w-0">
                  <Heading className="mb-1">Sun and moon today</Heading>
                  <SunMoon f={f} reader={reader} now={now} />
                </section>
              ) : null}
            </GlanceColumns>

            {f.coords ? (
              <section className="min-w-0">
                {radar ? (
                  <>
                    <Heading className="mb-2">Rain radar</Heading>
                    <Suspense fallback={<div className="h-[280px]" />}>
                      <InlineMap radar height={280} data={{ title: f.location, markers: [{ lat: f.coords.lat, lng: f.coords.lng, label: f.location }] }} />
                    </Suspense>
                  </>
                ) : null}
                <div className="flex flex-wrap items-center gap-x-8">
                  {radar ? null : <Button size="sm" variant="ghost" className="-mx-3" onClick={() => setRadar(true)}><Icon name="map" size={16} />Open the rain radar</Button>}
                  <AddPlace data={data} f={main} />
                </div>
              </section>
            ) : null}

            <div>
              <GlanceMeta items={[...madeItems(data, main, reader, now), data.usual ? <>Usual weather from <QuietLink href={data.usual.source.url}>{data.usual.source.name}</QuietLink></> : null]} />
              {from && !warnings.length ? (
                <p className={cn('m-0 mt-0.5', WIDGET_CAPTION)}>
                  {from.asked ? <>No official warnings now, says <QuietLink href={from.url}>{from.name}</QuietLink>.</> : <>Official warnings are not read here. <QuietLink href={from.url}>{from.name}</QuietLink> has them.</>}
                </p>
              ) : null}
              {data.usual?.caution ? <p className={cn('m-0 mt-0.5', WIDGET_CAPTION)}>{data.usual.caution}</p> : null}
            </div>
          </div>
        </Glance>
      </SurfaceBody>
    </Surface>
  );
};
