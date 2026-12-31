import React, { useEffect, useRef, useState } from 'react';
import type { SkyTonightArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import type { SiteId } from '../../../shared/sky/judge';
import { lightsOf, nightCloud } from '../../../shared/sky/judge';
import type { SkyAhead, SkyCheck, SkySource } from '../../../shared/sky/types';
import { plusDays } from '../../../shared/sky/when';
import { aheadLine, aheadTitle, capital, cloudLine, cloudWords, darkLine, lightsLine, lightsName, lightsShort, listed, moonLine, moonShort, percent, spoilWords, wayName } from '../../../shared/sky/words';
import { Button } from '../../ds/Button';
import { IconButton } from '../../ds/IconButton';
import { Input } from '../../ds/Input';
import { Segmented } from '../../ds/Segmented';
import { Icon } from '../../icons';
import { FOCUS_RING, INK, MUTED, RADIUS_CONTROL, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LABEL_SIZE, WIDGET_LEAD, WIDGET_MEASURE, WIDGET_TITLE, WIDGET_VALUE } from '../studioDesign';
import { FactList, Glance, GlanceMeta, type GlanceFact, Surface, SurfaceBody, SurfaceTitle, useCompact, useLiveData } from './kit';
import { prefersReducedMotion } from './kit/measure';
import { QuietLink } from './MarketParts';
import { AheadMark } from './sky/AheadMark';
import { CloseUp } from './sky/CloseUp';
import { stepAround } from './sky/draw';
import { bodyOf, facingFor, type Lane, lanesOf, notTonight, pickWords, STEP_MS, within } from './sky/model';
import { NightBar } from './sky/NightBar';
import { SkyView } from './sky/SkyView';
import { type SkyState, useSky } from './sky/useSky';

// The night sky over one place (docs/features/component-library.md).
//  - compact: the answer in a sentence, the sky the way to look at the hour on the strip under it, and what is up.
//  - detailed: the whole sky as a map that turns with the hour and with the person, one light explained in plain words,
//    the night on one clock with everything that is up in it, what spoils it, and the dates to come.
// Places in the sky, the Moon, twilight, showers and eclipses are worked out on this device (shared/sky). Cloud, storms
// around the Earth and the space station come from the three sources named at the foot; one that did not answer is said
// where its answer would stand, and never drawn as a clear sky or as nothing to see.

const SOURCES: Readonly<Record<SkySource, { name: string; what: string; url: string }>> = {
  cloud: { name: 'MET Norway (CC BY 4.0)', what: 'Cloud', url: 'https://www.met.no/en' },
  aurora: { name: 'NOAA Space Weather Prediction Center', what: 'Storms', url: 'https://www.swpc.noaa.gov/products/planetary-k-index' },
  station: { name: 'CelesTrak', what: 'Space station orbit', url: 'https://celestrak.org/NORAD/elements/' }
};
const SITE_NAMES: { value: SiteId; label: string }[] = [{ value: 'city', label: 'City' }, { value: 'suburb', label: 'Suburb' }, { value: 'country', label: 'Countryside' }];

const checkOf = (d: SkyTonightArtifact, source: SkySource): SkyCheck | undefined => d.checks.find((c) => c.source === source);

/** Picks a light, and turns to it when it is behind the person or not up at this hour. */
const usePicking = (s: SkyState) => (id: string, turnTo = false) => {
  s.pick(id === s.picked && !turnTo ? null : id);
  if (turnTo) s.setFacing(facingFor(s.night, s.d.place, id, s.at));
};

const Sky: React.FC<{ s: SkyState; mode: 'whole' | 'one'; most: number; small?: boolean; over: string | null; onOver: (id: string | null) => void }> = ({ s, mode, most, small, over, onOver }) => {
  const choose = usePicking(s);
  return (
    <SkyView
      night={s.night} place={s.d.place} at={s.at} mode={mode} facing={s.facing} onFacing={s.setFacing} site={s.site} cloud={s.hour.cloud}
      picked={s.picked} over={over} onOver={onOver} onPick={choose} passes={s.d.station?.passes} clock={s.clock} most={most} small={small}
    />
  );
};

/** Where each outside figure comes from, when it was read, and that the rest is this app's own sums. */
const Sources: React.FC<{ d: SkyTonightArtifact; clock: (ms: number) => string; className?: string }> = ({ d, clock, className }) => {
  const read: Record<SkySource, string | undefined> = { cloud: d.cloud?.checkedAt, aurora: d.aurora?.checkedAt, station: d.station?.checkedAt };
  return (
    <GlanceMeta
      className={className}
      items={[
        ...(['cloud', 'aurora', 'station'] as const).map((k) => (read[k] ? <span key={k}>{SOURCES[k].what}: <QuietLink href={SOURCES[k].url}>{SOURCES[k].name}</QuietLink>, read at {clock(Date.parse(read[k]!))}</span> : null)),
        Object.values(read).some(Boolean) ? 'Everything else is worked out here from the place and the date' : 'All of this is worked out here from the place and the date'
      ]}
    />
  );
};

/** Which sources did not answer, what still holds, and one way to ask again. */
const Missed: React.FC<{ d: SkyTonightArtifact }> = ({ d }) => {
  const live = useLiveData();
  const missed = d.checks.filter((c) => c.state === 'missed').map((c) => SOURCES[c.source]);
  if (!missed.length) return null;
  const names = missed.map((m) => m.name.replace(/ \(.*/, ''));
  return (
    <p className={cn('m-0 flex flex-wrap items-center gap-x-3 gap-y-1', WIDGET_LABEL)}>
      <span>{`${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]} did not answer just now. The map, the hours and the dates do not need ${missed.length > 1 ? 'them' : 'it'}.`}</span>
      {live.canRefresh ? <Button size="sm" variant="outline" loading={live.refreshing} onClick={() => void live.refresh()}>Ask again</Button> : null}
    </p>
  );
};

// ── The glance ───────────────────────────────────────────────────────────────────────────────────────────────────────

const GlanceRowOf: React.FC<{ lane: Lane; on: boolean; onPick: () => void; onOver: (id: string | null) => void }> = ({ lane, on, onPick, onOver }) => (
  <li className="min-w-0">
    <button
      type="button"
      aria-pressed={on}
      onClick={onPick}
      onPointerEnter={(e) => e.pointerType !== 'touch' && onOver(lane.id)}
      onPointerLeave={(e) => e.pointerType !== 'touch' && onOver(null)}
      onFocus={() => onOver(lane.id)}
      onBlur={() => onOver(null)}
      className={cn('-mx-2 flex w-[calc(100%+1rem)] min-w-0 items-baseline justify-between gap-3 px-2 py-1 text-start can-hover:hover:bg-[var(--ds-hover)] coarse:min-h-11 coarse:items-center', RADIUS_CONTROL, TRANSITION, FOCUS_RING)}
    >
      <span className={cn('shrink-0', on ? WIDGET_VALUE : WIDGET_BODY)}>{lane.name}</span>
      <span className={cn('min-w-0 text-end', WIDGET_LABEL_SIZE, on ? INK : MUTED)}>{lane.say}</span>
    </button>
  </li>
);

const Compact: React.FC<{ s: SkyState }> = ({ s }) => {
  const choose = usePicking(s);
  const [over, setOver] = useState<string | null>(null);
  const { d, night } = s;
  const lanes = lanesOf(night, d.place, s.hours, s.at, d.station?.passes ?? [], s.clock, s.site);
  const chosen = s.picked ? lanes.find((l) => l.id === s.picked) : undefined;
  // What is up now comes first; the one that is picked is always there.
  const up = (l: Lane) => (l.runs.some((r) => s.at >= r.from && s.at <= r.to) ? 0 : l.runs.some((r) => r.from > s.at) ? 1 : 2);
  const shown = [...lanes].sort((a, b) => up(a) - up(b)).filter((l, i) => i < 4 || l === chosen).slice(-5);
  const missedCloud = checkOf(d, 'cloud')?.state === 'missed';
  const words = s.picked ? pickWords(d, night, s.picked, s.at, s.clock, s.day, s.site) : null;
  // The first sentence may have said where it is already; then this one says what it looks like.
  const told = !!words && s.lead.toLowerCase().includes(words.line.toLowerCase().split(/, until|\. /)[0].replace(/\.$/, ''));
  const about = words && [words.about, words.help].filter(Boolean).join(' ');
  return (
    <Surface tone="plain">
      <SurfaceBody className="pt-[var(--widget-pad)]">
        <Glance>
          <p className={WIDGET_LEAD}>{s.lead}</p>
          <div className="sky-glance mt-2.5">
            <div className="min-w-0">
              <Sky s={s} mode="one" most={196} small over={over} onOver={setOver} />
              <div className="mt-2">
                <NightBar place={d.place} hours={s.hours} at={s.at} onAt={s.setAt} best={s.best} clock={s.clock} hourText={s.hourText} say={s.hourSay} />
              </div>
            </div>
            <div className="flex min-w-0 flex-col">
              <p className={cn('m-0', WIDGET_LABEL)}><span className={WIDGET_VALUE}>{s.clock(s.at)}</span>{` ${s.hourSay.charAt(0).toLowerCase()}${s.hourSay.slice(1)}`}</p>
              {shown.length ? (
                <ul className="m-0 mt-1 list-none p-0">
                  {shown.map((l) => <GlanceRowOf key={l.id} lane={l} on={l.id === s.picked} onPick={() => choose(l.id, l.id !== s.picked)} onOver={setOver} />)}
                </ul>
              ) : <p className={cn('m-0 mt-1', WIDGET_BODY)}>{darkLine(night, s.clock)}</p>}
              {words ? (
                <p className={cn('m-0 mt-1.5', WIDGET_LABEL)}>
                  {told ? about : `${words.name}: ${words.line.charAt(0).toLowerCase()}${words.line.slice(1)}`}
                  {told ? null : <span className="sky-more">{` ${about}`}</span>}
                </p>
              ) : null}
            </div>
          </div>
          <GlanceMeta
            className="mt-2"
            items={[
              `${d.place.label}, ${s.nightTitle.toLowerCase() === s.nightTitle || /\d/.test(s.nightTitle) ? s.nightTitle : s.nightTitle.toLowerCase()}`,
              `Moon ${moonShort(night.moon)}`,
              missedCloud ? 'The cloud forecast could not be read just now' : d.cloud ? <span key="c">Cloud: <QuietLink href={SOURCES.cloud.url}>{SOURCES.cloud.name}</QuietLink>, {s.clock(Date.parse(d.cloud.checkedAt))}</span> : null
            ]}
          />
        </Glance>
      </SurfaceBody>
    </Surface>
  );
};

// ── The whole card ───────────────────────────────────────────────────────────────────────────────────────────────────

const PlaceForm: React.FC<{ s: SkyState; onDone: () => void }> = ({ s, onDone }) => {
  const live = useLiveData();
  const [text, setText] = useState('');
  const go = (e: React.FormEvent) => {
    e.preventDefault();
    const place = text.trim();
    if (!place) return;
    void live.refresh({ place, date: s.date === s.tonight ? undefined : s.date, looking: undefined, at: undefined }).then(onDone);
  };
  return (
    <form onSubmit={go} className="flex max-w-80 items-end gap-2">
      <label className={cn('flex min-w-0 flex-1 flex-col gap-1', WIDGET_LABEL)}>
        Town and country
        {/* eslint-disable-next-line jsx-a11y/no-autofocus -- it opens because the person pressed "Change place" */}
        <Input autoFocus className="h-9" value={text} onChange={(e) => setText(e.target.value)} maxLength={80} autoComplete="off" />
      </label>
      <Button type="submit" size="sm" loading={live.refreshing} disabled={!text.trim()}>Look there</Button>
    </form>
  );
};

const Head: React.FC<{ s: SkyState }> = ({ s }) => {
  const live = useLiveData();
  const [moving, setMoving] = useState(false);
  const away = s.date !== s.tonight;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5">
          <SurfaceTitle>{`The sky over ${s.d.place.label}`}</SurfaceTitle>
          {live.canRefresh && !moving ? <Button size="sm" variant="link" className="h-auto p-0 coarse:min-h-11" onClick={() => setMoving(true)}>Change place</Button> : null}
        </div>
        <div className="sky-spread flex items-center gap-1">
          <IconButton size="sm" label="The night before" onClick={() => s.setDate(plusDays(s.date, -1))}><Icon name="chevron-left" size={16} /></IconButton>
          <span className={cn('min-w-24 text-center', WIDGET_VALUE)} aria-live="polite">{s.nightTitle}</span>
          <IconButton size="sm" label="The next night" onClick={() => s.setDate(plusDays(s.date, 1))}><Icon name="chevron-right" size={16} /></IconButton>
          {away ? <Button size="sm" variant="ghost" onClick={() => s.setDate(s.tonight)}>Tonight</Button> : null}
        </div>
      </div>
      {moving ? <div className="mt-2"><PlaceForm s={s} onDone={() => setMoving(false)} /></div> : null}
      {live.error && moving ? <p role="status" className={cn('m-0 mt-1', WIDGET_LABEL)}>That place could not be looked up just now. The card still shows {s.d.place.label}.</p> : null}
    </>
  );
};

const Picked: React.FC<{ s: SkyState; onSee: (id: string, at: number) => void }> = ({ s, onSee }) => {
  const words = s.picked ? pickWords(s.d, s.night, s.picked, s.at, s.clock, s.day, s.site) : null;
  const body = s.picked ? bodyOf(s.night, s.picked) : undefined;
  if (!words) return <p className={cn('m-0', WIDGET_LABEL)}>Tap a light on the map to learn what it is and where to look.</p>;
  // Only for a planet that can be seen this night.
  const drawn = words.hours ? body?.disc : undefined;
  return (
    <section aria-live="polite" aria-label={words.name}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h4 className={WIDGET_TITLE}>{words.name}</h4>
        {words.hours ? <span className={WIDGET_LABEL}>{`In sight ${words.hours}`}</span> : null}
      </div>
      <p className={cn(WIDGET_LEAD, 'mt-1')}>{words.line}</p>
      <p className={cn('m-0 mt-1', WIDGET_LABEL)}>{drawn ? words.about : [words.about, words.help].filter(Boolean).join(' ')}</p>
      {drawn ? <CloseUp id={body!.id} disc={drawn} hour={(s.at - s.night.from) / 3_600_000} south={s.d.place.lat < 0} /> : null}
      {words.goTo !== undefined ? <Button size="sm" variant="outline" className="mt-2" onClick={() => onSee(s.picked!, words.goTo!)}>{`Go to ${s.clock(words.goTo)}`}</Button> : null}
    </section>
  );
};

/** What a fact adds to its own short answer, without saying that again. */
const more = (line: string, said: RegExp): string => capital(line.replace(said, ''));
/** What decides about the night, short. Each says why when it is pointed at. */
const factsOf = (s: SkyState): GlanceFact[] => {
  const { d, night, clock } = s;
  const { place } = d;
  const lights = lightsOf(d.aurora, night, place);
  const passes = (d.station?.passes ?? []).filter((p) => p.top.at >= night.from && p.top.at < night.to);
  const missed = (k: SkySource) => checkOf(d, k)?.state === 'missed';
  const cover = nightCloud(s.hours);
  const sun = [night.sunset && `Sunset ${clock(night.sunset)}`, night.dusk && `first stars ${clock(night.dusk)}`, night.dawn && `last stars ${clock(night.dawn)}`, night.sunrise && `sunrise ${clock(night.sunrise)}`].filter(Boolean).join(', ');
  const dark = night.darkFrom !== undefined && night.darkTo !== undefined;
  return [
    { label: 'Really dark', value: dark ? `${clock(night.darkFrom!)} to ${clock(night.darkTo!)}` : 'Never this night', detail: sun && dark ? `${capital(sun)}.` : darkLine(night, clock) },
    { label: 'Cloud', value: missed('cloud') ? 'Could not be read just now' : cover === null ? 'No forecast for this night' : `${capital(cloudWords(cover))}, ${percent(cover)}`, ...(cover === null ? {} : { detail: more(cloudLine(s.hours, clock), /^.* on the whole\. /).replace(/^.* all night, about .*$/, 'Much the same all night.') }) },
    { label: 'Moon', value: moonShort(night.moon), detail: more(moonLine(night, s.hours, clock), /^\d+% lit(?:\.|, but| and)? */) || 'It makes no difference to this night.' },
    { label: capital(lightsName(place.lat)), value: missed('aurora') && lights.need !== null ? 'Could not be read just now' : lightsShort(lights), detail: `${more(lightsLine(lights, place.lat, clock), /^(?:Not likely|No forecast for this night)\. /)}${d.aurora?.now && s.date === s.tonight ? ` Right now ${percent(d.aurora.now.chance)} overhead.` : ''}` },
    {
      label: 'Space station',
      value: missed('station') ? 'Could not be read just now' : !d.station || night.from >= d.station.until ? 'Not known for this night' : passes.length ? listed(passes.slice(0, 3).map((p) => clock(p.path[0].at))) : 'No crossing in the dark',
      detail: missed('station') ? 'Its orbit did not come, so its crossings are not known.' : !d.station || night.from >= d.station.until ? 'Crossings can only be told a few days ahead.' : passes.length ? 'Like a bright star that moves steadily and never blinks.' : 'It crosses by day, or in the shadow of the Earth.'
    }
  ];
};

const Ahead: React.FC<{ s: SkyState }> = ({ s }) => {
  const [all, setAll] = useState(false);
  const list = s.d.ahead.filter((a) => a.at > s.now - 12 * 3_600_000);
  if (!list.length) return null;
  const first = list.filter((a, i) => i < 5 || a.kind.endsWith('eclipse')).slice(0, 6);
  const shown = all ? list : first;
  const open = (a: SkyAhead) => s.setDate(a.night!, a.kind === 'pair' || a.kind.endsWith('eclipse') ? a.at : null, a.kind === 'pair' ? a.pair?.[1] : a.kind === 'shower' ? `shower:${a.shower}` : a.kind === 'solar_eclipse' ? null : 'moon');
  return (
    <section aria-label="Dates ahead" className="mt-5">
      <h4 className={cn('mb-1', WIDGET_TITLE)}>Dates ahead</h4>
      <ul className="sky-ahead m-0 list-none p-0">
        {shown.map((a) => {
          const words = (
            <>
              <AheadMark a={a} south={s.d.place.lat < 0} />
              <span className="min-w-0">
                <span className="flex flex-wrap items-baseline gap-x-2">
                  <span className={WIDGET_VALUE}>{aheadTitle(a)}</span>
                  <span className={WIDGET_LABEL}>{s.day(a.at)}</span>
                </span>
                <span className={cn('block', WIDGET_LABEL)}>{aheadLine(a, s.clock)}</span>
              </span>
            </>
          );
          const row = cn('-mx-2 flex w-[calc(100%+1rem)] min-w-0 items-start gap-3 px-2 py-2 text-start', RADIUS_CONTROL);
          return (
            <li key={a.id} className="min-w-0">
              {a.night ? <button type="button" onClick={() => open(a)} aria-label={`${aheadTitle(a)}, ${s.day(a.at)}. ${aheadLine(a, s.clock)} Show that night`} className={cn(row, 'can-hover:hover:bg-[var(--ds-hover)]', TRANSITION, FOCUS_RING)}>{words}</button> : <div className={row}>{words}</div>}
            </li>
          );
        })}
      </ul>
      {list.length > first.length ? <Button size="sm" variant="ghost" className="-ml-3 mt-1" onClick={() => setAll((v) => !v)}>{all ? 'Fewer dates' : `All ${list.length} dates`}</Button> : null}
    </section>
  );
};

/** The night at a run, dusk to dawn in about fifteen seconds. A hand on the hour stops it. */
const useRun = (s: SkyState) => {
  const [on, setOn] = useState(false);
  const last = s.hours[s.hours.length - 1].at;
  const now = useRef(s);
  now.current = s;
  useEffect(() => {
    if (!on) return undefined;
    const timer = setInterval(() => {
      const { at, setAt } = now.current;
      if (at >= last) setOn(false);
      else setAt(Math.min(last, at + STEP_MS));
    }, 80);
    return () => clearInterval(timer);
  }, [on, last]);
  return {
    on,
    toggle: () => {
      if (!on && s.at >= last) s.setAt(s.hours[0].at);
      setOn(!on);
    },
    byHand: (ms: number) => {
      setOn(false);
      s.setAt(ms);
    }
  };
};

const Whole: React.FC<{ s: SkyState }> = ({ s }) => {
  const run = useRun(s);
  const [over, setOver] = useState<string | null>(null);
  const choose = usePicking(s);
  const { d, night } = s;
  const lanes = lanesOf(night, d.place, s.hours, s.at, d.station?.passes ?? [], s.clock, s.site);
  const inNight = s.date === s.tonight && s.now > s.hours[0].at && s.now < s.hours[s.hours.length - 1].at;
  const hidden = notTonight(night, d.place);
  const see = (id: string, at: number) => {
    s.setAt(within(night, at));
    s.setFacing(facingFor(night, d.place, id, within(night, at)));
  };
  return (
    <Surface>
      <SurfaceBody className="pt-[var(--widget-pad)]">
        <Glance>
          <Head s={s} />
          <p className={cn(WIDGET_LEAD, WIDGET_MEASURE, 'mt-1.5')}>{s.lead}</p>
          <Missed d={d} />
          <div className={cn('sky-page mt-3', TRANSITION, s.busy && 'opacity-60')} aria-busy={s.busy || undefined}>
            <div data-part="dome" className="min-w-0">
              <Sky s={s} mode={s.mode} most={460} over={over} onOver={setOver} />
              <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                <Segmented size="sm" label="How to see the sky" value={s.mode} onChange={(mode) => s.setKept({ mode })} options={[{ value: 'whole', label: 'Whole sky' }, { value: 'one', label: 'One way' }]} />
                <div className="sky-spread flex items-center gap-1">
                  <IconButton size="sm" label="Turn left" onClick={() => s.setFacing(stepAround(s.facing, -1))}><Icon name="chevron-left" size={16} /></IconButton>
                  <span className={cn('min-w-[8rem] text-center', WIDGET_LABEL)}>{`Facing ${wayName(s.facing)}`}</span>
                  <IconButton size="sm" label="Turn right" onClick={() => s.setFacing(stepAround(s.facing, 1))}><Icon name="chevron-right" size={16} /></IconButton>
                </div>
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <span className={WIDGET_LABEL}>Where you are</span>
                <Segmented<SiteId> size="sm" label="Where you are: it decides how many stars show" value={s.site} onChange={(site) => s.setKept({ site })} options={SITE_NAMES} />
              </div>
            </div>
            <div data-part="pick" className="min-w-0">
              <Picked s={s} onSee={see} />
            </div>
            <div data-part="facts" className="min-w-0">
              <FactList say={spoilWords(night, s.hours, s.clock, checkOf(d, 'cloud')?.state === 'missed')} facts={factsOf(s)} />
            </div>
            <div data-part="bar" className="min-w-0">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <p className={cn('m-0', WIDGET_BODY)}><span className="font-semibold tabular-nums">{s.clock(s.at)}</span>{` ${s.hourSay}`}</p>
                <div className="sky-spread flex items-center gap-1">
                  {prefersReducedMotion() ? null : <IconButton size="sm" label={run.on ? 'Stop' : 'Run through the night'} onClick={run.toggle}><Icon name={run.on ? 'pause' : 'play'} size={16} /></IconButton>}
                  {inNight ? <Button size="sm" variant="ghost" onClick={() => s.setAt(within(night, s.now))}>Now</Button> : null}
                  {s.best ? <Button size="sm" variant="ghost" onClick={() => s.setAt(within(night, s.best!.at))}>Best hour</Button> : null}
                </div>
              </div>
              <NightBar place={d.place} hours={s.hours} at={s.at} onAt={run.byHand} best={s.best} clock={s.clock} hourText={s.hourText} say={s.hourSay} lanes={lanes} picked={s.picked} over={over} onPick={(id) => choose(id, s.mode === 'one' && id !== s.picked)} onOver={setOver} />
              {hidden ? <p className={cn('m-0 mt-2', WIDGET_LABEL)}>{hidden}</p> : null}
            </div>
          </div>
          {s.failed ? <p role="status" className={cn('m-0 mt-2', WIDGET_LABEL)}>That night could not be worked out on this device. The one before is still shown.</p> : null}
          <Ahead s={s} />
          <Sources d={d} clock={s.clock} className="mt-4" />
          <p className={cn('m-0 mt-1', WIDGET_CAPTION)}>{`Times are the clock in ${d.place.label}. How faint a star shows is a rule of thumb, and hills or houses can hide what is low.`}</p>
        </Glance>
      </SurfaceBody>
    </Surface>
  );
};

export const SkyTonightCard: React.FC<{ data: SkyTonightArtifact; now?: number }> = ({ data, now }) => {
  const compact = useCompact();
  const s = useSky(data, now);
  return compact ? <Compact s={s} /> : <Whole s={s} />;
};
