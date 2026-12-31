import React, { useCallback, useMemo, useState } from 'react';
import type { WorldClocksArtifact, WorldClockZone } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import {
  awakeWords, bestStarts, changeWords, DAY, doingAt, gapAt, gapWords, HOUR, inPlace, knownZone, lengthWords, listed, MINUTE, shortLabel, spansWhen, STEP, thereAt, WAKE, WORK, YOU,
  type Doing, type Pick
} from '../../../shared/clocks/zones';
import { momentOf } from '../../../shared/weather/time';
import { sunHeight } from '../../../shared/weather/sky';
import { formatClock } from '../../../shared/weather/units';
import { Button, FilterChips, Segmented } from '../../ds';
import { Icon } from '../../icons';
import { Glance, Surface, SurfaceBody, useCardFrame, useCompact } from './kit';
import { useScrub } from './kit/useScrub';
import { FOCUS_RING, RADIUS_CONTROL, WIDGET_BODY, WIDGET_CAPTION, WIDGET_FIGURE, WIDGET_LABEL, WIDGET_LEAD, WIDGET_MEASURE, WIDGET_TITLE, WIDGET_VALUE } from '../studioDesign';
import { useAskChat } from '../trip/askChat';
import { ClockStrip, DOING, everyClock } from './clocks/ClockStrip';
import { useMinute } from './clocks/useMinute';
import { readerOf, type Reader } from './weather/model';

// World clocks (docs/design/widgets.md): who is up, and when everybody could talk. Everything is worked out in the browser
// from the zone rules it already has (shared/clocks/zones); no server is asked.
//
//  - A glance: the sentence that answers, then the same day in every place on one scale, each with its own clock.
//  - The full card: any day of the week ahead, a meeting time to slide along it, the best starts, and the clock changes
//    coming up, which move the difference between two places.

const here = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;
const HOURS = 24;
/** Rulers in a glance. */
const MOST_ROWS = 5;

const dateWords = (ms: number, tz: string): string => new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long', timeZone: tz }).format(ms);

/** The difference as a note under a name: "4 h 30 min ahead". */
const gapNote = (minutes: number): string => {
  const all = Math.abs(minutes);
  return minutes === 0 ? 'same time' : `${[Math.floor(all / 60) ? `${Math.floor(all / 60)} h` : '', all % 60 ? `${all % 60} min` : ''].filter(Boolean).join(' ')} ${minutes > 0 ? 'ahead' : 'behind'}`;
};

/** What the tones mean, with the hours they stand for: they are an assumption, so they are written down. */
const Legend: React.FC<{ zones: readonly WorldClockZone[]; reader: Reader; good: boolean; level: 'work' | 'awake' }> = ({ zones, reader, good, level }) => {
  const said = ([from, to]: [number, number]) => (reader.units.hour12 ? `${reader.hour(from)} to ${reader.hour(to)}` : `${from} to ${to}`);
  const own = zones.some((z) => z.wakeStart !== undefined || z.wakeEnd !== undefined || z.workStart !== undefined || z.workEnd !== undefined);
  const items: [Doing, string][] = [
    ['work', own ? 'At work' : `At work ${said([WORK.from, WORK.to])}`],
    ['awake', own ? 'Awake' : `Awake ${said([WAKE.from, WAKE.to])}`],
    ['asleep', 'Night']
  ];
  return (
    <p className={cn('m-0 flex flex-wrap items-center gap-x-4 gap-y-1', WIDGET_CAPTION)}>
      {items.map(([doing, words]) => (
        <span key={doing} className="inline-flex items-center gap-1.5">
          <svg aria-hidden="true" width="14" height="10" className="shrink-0"><rect width="14" height="10" rx="3" fill={DOING[doing].fill} className={DOING[doing].opacity} /></svg>
          {words}
        </span>
      ))}
      {good ? (
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="block h-2.5 w-3.5 border-y-2 border-[var(--ds-ink)]" />
          {`${zones.length === 2 ? 'Both' : 'Everyone'} ${level === 'work' ? 'at work' : 'awake'}`}
        </span>
      ) : null}
      {zones.some((z) => z.coords) ? (
        <span className="inline-flex items-center gap-1.5">
          <svg aria-hidden="true" width="9" height="6" className="shrink-0"><path d="M0.5 5.5a4 4 0 0 1 8 0Z" className="fill-[var(--ds-hue-3)]" /></svg>
          Sunrise and sunset
        </span>
      ) : null}
    </p>
  );
};

const useStrip = (zones: readonly WorldClockZone[], from: number, now: number) =>
  useMemo(() => {
    const to = from + HOURS * HOUR;
    const start = Math.max(from, Math.floor(now / STEP) * STEP);
    const work = spansWhen(zones, start, to, 'work');
    return work.length ? { good: work, level: 'work' as const } : { good: spansWhen(zones, start, to, 'awake'), level: 'awake' as const };
  }, [zones, from, Math.floor(now / STEP)]); // eslint-disable-line react-hooks/exhaustive-deps

/** Daylight there now: by the sun where the card knows where it is, by the clock otherwise. */
const isLight = (z: WorldClockZone, ms: number): boolean => {
  if (z.coords) return sunHeight(ms, z.coords.lat, z.coords.lng) > -0.833;
  const { minutes } = thereAt(ms, z.tz);
  return minutes >= 420 && minutes < 1140;
};

/** One place is compared with the reader's own clock: that is the question behind "what time is it in Tokyo". */
const useRows = (zones: readonly WorldClockZone[]): readonly WorldClockZone[] =>
  useMemo(() => {
    const [one, you] = [zones[0], here()];
    return zones.length === 1 && knownZone(you) && gapAt(you, one.tz, Date.now()) !== 0 ? [one, { label: YOU, tz: you }] : zones;
  }, [zones]);

/** One place and the reader: how late it is there, and whether to call. */
const oneWords = (z: WorldClockZone, you: string, now: number, reader: Reader): string => {
  const gap = gapAt(you, z.tz, now);
  const doing = doingAt(z, now);
  const edge = (() => {
    for (let ms = Math.floor(now / STEP) * STEP + STEP; ms < now + DAY; ms += STEP) if ((doingAt(z, ms) === 'asleep') !== (doing === 'asleep')) return ms;
    return null;
  })();
  const both = edge === null ? '' : `${reader.clock(thereAt(edge, z.tz).stamp)}${gap ? `, ${reader.clock(thereAt(edge, you).stamp)} for you` : ''}`;
  if (doing === 'asleep') return `It is night there.${both ? ` People are usually up from ${both}.` : ''}`;
  return `${doing === 'work' ? 'Working hours there' : 'People are up there'}${both ? `, and it is not too late to call until ${both}` : ''}.`;
};

const Glimpse: React.FC<{ data: WorldClocksArtifact; zones: readonly WorldClockZone[]; now: number; reader: Reader }> = ({ data, zones, now, reader }) => {
  const { showAll } = useCardFrame();
  const you = here();
  const one = zones.length === 1 ? zones[0] : null;
  const rows = useRows(zones);
  const from = Math.floor(now / HOUR) * HOUR;
  // The sentence and the shared hours count everybody; the first few are drawn, the button says how many there are.
  const drawn = useMemo(() => (rows.length > MOST_ROWS + 1 ? rows.slice(0, MOST_ROWS) : rows), [rows]);
  const { good, level } = useStrip(rows, from, now);
  const [plot, setPlot] = useState({ left: 0, width: 360 });
  const onWidth = useCallback((next: { left: number; width: number }) => setPlot((p) => (p.left === next.left && p.width === next.width ? p : next)), []);
  const count = (HOURS * HOUR) / STEP + 1;
  const { index, bind, touching } = useScrub({ count, width: plot.left + plot.width, padL: plot.left, padR: 0, label: 'The same hours in every place', valueText: (i) => everyClock(rows, from + i * STEP, reader.units.hour12) });
  const at = index === null ? null : from + index * STEP;
  const change = useMemo(() => changeWords(rows, now, 21, dateWords)[0], [rows, Math.floor(now / DAY)]); // eslint-disable-line react-hooks/exhaustive-deps
  const there = one ? thereAt(now, one.tz) : null;
  return (
    <Surface tone="plain">
      <SurfaceBody>
        <Glance>
          {one && there ? (
            <div className="mb-1.5 flex min-w-0 items-center gap-3">
              <span className={cn('w-max shrink-0', WIDGET_FIGURE)}>{formatClock(Math.floor(there.minutes / 60), there.minutes % 60, reader.units.hour12)}</span>
              <Icon name={isLight(one, now) ? 'sun' : 'moon'} title={isLight(one, now) ? 'Daylight' : 'Dark'} size={26} tone />
              <div className="min-w-0">
                <h3 className={WIDGET_TITLE}>{one.label}</h3>
                <p className={cn('m-0', WIDGET_LABEL)}>{`${dateWords(now, one.tz)}, ${gapWords(gapAt(you, one.tz, now), 'you')}`}</p>
              </div>
            </div>
          ) : data.title ? <h3 className="sr-only">{data.title}</h3> : null}
          <p className={cn('mb-3', WIDGET_LEAD, WIDGET_MEASURE)}>{one ? oneWords(one, you, now, reader) : awakeWords(zones, now, reader)}</p>
          <ClockStrip zones={drawn} from={from} hours={HOURS} now={now} at={at} good={rows.length > 1 ? good : []} hour12={reader.units.hour12} bind={{ ...bind, className: cn(RADIUS_CONTROL, FOCUS_RING, 'cursor-default focus-visible:outline-offset-4') }} dragging={touching || index !== null} onWidth={onWidth} />
          {change ? <p className={cn('m-0 mt-2.5 flex items-start gap-2', WIDGET_BODY, WIDGET_MEASURE)}><Icon name="clock" size={16} className="mt-0.5" />{change.what}</p> : null}
          <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3">
            <div className="min-w-0"><Legend zones={rows} reader={reader} good={rows.length > 1 && good.length > 0} level={level} /></div>
            {showAll ? <Button size="sm" variant="ghost" onClick={showAll} className="-ms-3 shrink-0">{drawn.length < rows.length ? `All ${rows.length} places` : 'Plan a meeting'}</Button> : null}
          </div>
        </Glance>
      </SurfaceBody>
    </Surface>
  );
};

/** How a meeting falls for each place: only what is worth saying. */
const verdict = (zones: readonly WorldClockZone[], at: number, minutes: number): string => {
  const steps = Array.from({ length: Math.max(1, Math.ceil((minutes * MINUTE) / STEP)) }, (_, i) => at + i * STEP);
  const worst = zones.map((z) => steps.map((ms) => doingAt(z, ms)).reduce<Doing>((a, b) => (a === 'asleep' || b === 'asleep' ? 'asleep' : a === 'awake' || b === 'awake' ? 'awake' : 'work'), 'work'));
  const night = zones.filter((_, i) => worst[i] === 'asleep').map((z) => z.label);
  const off = zones.filter((_, i) => worst[i] === 'awake').map((z) => z.label);
  if (!night.length && !off.length) return zones.length === 1 ? 'Inside working hours.' : `Inside working hours for ${zones.length === 2 ? 'both' : 'everyone'}.`;
  // "in London and for you": the reader comes last and is not a place.
  const places = (labels: readonly string[]) => [labels.some((l) => l !== YOU) ? `in ${listed(labels.filter((l) => l !== YOU).map(shortLabel))}` : '', labels.includes(YOU) ? 'for you' : ''].filter(Boolean).join(' and ');
  return [night.length ? `It is night ${places(night)}.` : `${zones.length === 2 ? 'Both are' : 'Everyone is'} awake.`, off.length ? `Outside working hours ${places(off)}.` : null].filter(Boolean).join(' ');
};

const LENGTHS = [30, 60, 120] as const;

/** Starts that fall on the same clocks in every place are one answer on several days, not several rows with the same words. */
const groupStarts = (zones: readonly WorldClockZone[], starts: readonly Pick[]): Pick[][] => {
  const by = new Map<string, Pick[]>();
  for (const s of starts) {
    const key = zones.map((z) => thereAt(s.at, z.tz).stamp.slice(11)).join() + s.worst;
    by.set(key, [...(by.get(key) ?? []), s]);
  }
  return [...by.values()];
};

const Planner: React.FC<{ data: WorldClocksArtifact; zones: readonly WorldClockZone[]; now: number; reader: Reader }> = ({ data, zones: given, now, reader }) => {
  const zones = useRows(given);
  const you = here();
  const home = zones[0];
  const homeIn = inPlace(home.label);
  const { ask, said } = useAskChat();
  const [copied, setCopied] = useState(false);
  const asked = data.meet?.at ? Date.parse(data.meet.at) : NaN;
  const [minutes, setMinutes] = useState<number>(() => (data.meet?.minutes && data.meet.minutes >= 15 && data.meet.minutes <= 480 ? data.meet.minutes : 60));
  const [at, setAt] = useState<number | null>(() => (Number.isFinite(asked) && asked > now ? Math.round(asked / STEP) * STEP : null));
  const today = thereAt(now, home.tz).day;
  const [day, setDay] = useState<string>(() => (at === null ? today : thereAt(at, home.tz).day));
  // Today starts at this hour, because what is over cannot be planned. Another day is midnight to midnight at the first place.
  const from = day <= today ? Math.floor(now / HOUR) * HOUR : (momentOf(`${day}T00:00`, home.tz) ?? now);
  const { good, level } = useStrip(zones, from, now);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => thereAt(now + i * DAY, home.tz).day).filter((d, i, all) => all.indexOf(d) === i), [today, home.tz]); // eslint-disable-line react-hooks/exhaustive-deps
  const starts = useMemo(() => bestStarts(zones, now, 7, minutes).slice(0, 5).sort((a, b) => a.at - b.at), [zones, minutes, Math.floor(now / (30 * MINUTE))]); // eslint-disable-line react-hooks/exhaustive-deps
  const changes = useMemo(() => changeWords(zones, now, 240, dateWords), [zones, today]); // eslint-disable-line react-hooks/exhaustive-deps
  const [plot, setPlot] = useState({ left: 0, width: 360 });
  const onWidth = useCallback((next: { left: number; width: number }) => setPlot((p) => (p.left === next.left && p.width === next.width ? p : next)), []);
  const [dragging, setDragging] = useState(false);
  const [first, last] = [Math.ceil(Math.max(from, now) / STEP) * STEP, from + HOURS * HOUR - STEP];
  const pick = (ms: number) => setAt(Math.min(last, Math.max(first, Math.round(ms / STEP) * STEP)));
  // Another day opens at noon at the first place, so the hand is in sight.
  const hand = at ?? (day > today ? from + 12 * HOUR : null);
  const keys = (e: React.KeyboardEvent<HTMLElement>) => {
    const cur = hand ?? first;
    const next = { ArrowRight: cur + STEP, ArrowUp: cur + STEP, ArrowLeft: cur - STEP, ArrowDown: cur - STEP, PageUp: cur + HOUR, PageDown: cur - HOUR, Home: first, End: last }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    pick(next);
  };
  const seek = (e: React.PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    pick(from + ((e.clientX - box.left - plot.left) / plot.width) * HOURS * HOUR);
  };
  const go = (ms: number) => {
    setDay(thereAt(ms, home.tz).day);
    setAt(ms);
  };
  const when = at === null ? null : { a: thereAt(at, home.tz), b: thereAt(at + minutes * MINUTE, home.tz) };
  const line = at === null ? '' : everyClock(zones, at, reader.units.hour12);
  const share = at === null ? '' : `${dateWords(at, home.tz)}, ${line}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(share);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };
  const lengths = LENGTHS.includes(minutes as 30) ? [...LENGTHS] : [...LENGTHS, minutes].sort((a, b) => a - b);
  return (
    <Surface tone="plain">
      <SurfaceBody>
        <Glance>
          <div className="grid min-w-0 gap-5">
            <header className="min-w-0">
              <h3 className={WIDGET_TITLE}>{data.title || (given.length === 1 ? home.label : listed(zones.map((z) => shortLabel(z.label))))}</h3>
              <p className={cn('mt-1', WIDGET_LEAD, WIDGET_MEASURE)}>{given.length === 1 ? oneWords(home, you, now, reader) : awakeWords(zones, now, reader)}</p>
            </header>

            <section className="min-w-0">
              <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
                <FilterChips scroll className="min-w-0" label="Day of the meeting" value={day} onChange={(d) => { setDay(d); setAt(null); }} options={days.map((d) => ({ value: d, label: d === today ? 'Today' : reader.short(d) }))} />
                <Segmented size="sm" label="How long it takes" value={String(minutes)} onChange={(v) => setMinutes(Number(v))} options={lengths.map((m) => ({ value: String(m), label: m < 60 ? `${m} min` : `${m / 60} h` }))} />
              </div>
              <ClockStrip
                zones={zones}
                from={from}
                hours={HOURS}
                now={now}
                at={hand}
                handle
                length={at === null ? 0 : minutes * MINUTE}
                good={zones.length > 1 ? good : []}
                hour12={reader.units.hour12}
                note={(z, i) => `${i === 0 ? reader.short(thereAt(hand ?? now, z.tz).day) : gapNote(gapAt(home.tz, z.tz, hand ?? now))}${z.label !== YOU && gapAt(you, z.tz, now) === 0 ? ', your time' : ''}`}
                onWidth={onWidth}
                dragging={dragging}
                bind={{
                  className: cn('cursor-ew-resize focus-visible:outline-offset-4', RADIUS_CONTROL, FOCUS_RING),
                  role: 'slider',
                  tabIndex: 0,
                  'aria-label': `Meeting time ${homeIn}`,
                  'aria-orientation': 'horizontal',
                  'aria-valuemin': 0,
                  'aria-valuemax': Math.round((last - first) / STEP),
                  'aria-valuenow': Math.min(Math.round((last - first) / STEP), Math.max(0, Math.round(((hand ?? first) - first) / STEP))),
                  'aria-valuetext': everyClock(zones, hand ?? now, reader.units.hour12),
                  onKeyDown: keys,
                  style: { touchAction: 'pan-y' },
                  onPointerDown: (e) => {
                    if (e.button !== 0 || e.clientX - e.currentTarget.getBoundingClientRect().left < plot.left) return;
                    e.currentTarget.setPointerCapture?.(e.pointerId);
                    setDragging(true);
                    seek(e);
                  },
                  onPointerMove: (e) => dragging && seek(e),
                  onPointerUp: () => setDragging(false),
                  onPointerCancel: () => setDragging(false)
                }}
              />
              <div className="mt-1.5"><Legend zones={zones} reader={reader} good={zones.length > 1 && good.length > 0} level={level} /></div>
            </section>

            {when && at !== null ? (
              <section className="min-w-0" data-meeting-words="">
                <p className={cn('m-0', WIDGET_LEAD, WIDGET_MEASURE)}>
                  <span className="font-semibold">{`${reader.day(when.a.day, today).replace(/^./, (c) => c.toUpperCase())}, ${reader.clock(when.a.stamp)} to ${reader.clock(when.b.stamp)} ${homeIn}.`}</span>{' '}
                  {zones.length > 1 ? `That is ${everyClock(zones, at, reader.units.hour12).split(', ').slice(1).join(', ')}. ` : ''}{verdict(zones, at, minutes)}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-x-8">
                  <Button size="sm" variant="ghost" className="-mx-3" onClick={() => ask(`Put a meeting in my calendar: ${share}, for ${lengthWords(minutes)}.`)}><Icon name="calendar" size={16} />Put it in my calendar</Button>
                  <Button size="sm" variant="ghost" className="-mx-3" onClick={() => void copy()}><Icon name={copied ? 'check' : 'copy'} size={16} />{copied ? 'Copied' : 'Copy the times'}</Button>
                  <Button size="sm" variant="ghost" className="-mx-3" onClick={() => { setAt(null); setDay(today); }}>Back to now</Button>
                  {said ? <span role="status" className={WIDGET_LABEL}>{said}</span> : null}
                </div>
              </section>
            ) : null}

            {zones.length > 1 && starts.length ? (
              <section className="min-w-0">
                <h4 className={cn('m-0', WIDGET_VALUE)}>{starts.some((s) => s.worst === 'work') ? 'Good starts in the next week' : 'The fairest starts in the next week'}</h4>
                <ul className="m-0 mt-1.5 grid list-none gap-3 p-0">
                  {groupStarts(zones, starts).map((group) => (
                    <li key={group[0].at} className="m-0 min-w-0">
                      <p className={cn('m-0 mb-1.5', WIDGET_BODY, WIDGET_MEASURE)}>
                        <span className="font-semibold">{`${reader.clock(thereAt(group[0].at, home.tz).stamp)} ${homeIn}`}</span>
                        {`, ${zones.slice(1).map((z) => `${reader.clock(thereAt(group[0].at, z.tz).stamp)} ${inPlace(z.label)}`).join(', ')}. ${verdict(zones, group[0].at, minutes)}`}
                      </p>
                      <FilterChips scroll label={`Days for ${reader.clock(thereAt(group[0].at, home.tz).stamp)}`} value={at === null ? '' : String(at)} onChange={(v) => v && go(Number(v))} options={group.map((s) => ({ value: String(s.at), label: reader.day(thereAt(s.at, home.tz).day, today).replace(/^./, (c) => c.toUpperCase()) }))} />
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            <section className="min-w-0">
              <h4 className={cn('m-0', WIDGET_VALUE)}>Clock changes ahead</h4>
              {changes.length ? (
                <ul className="m-0 mt-1.5 grid list-none gap-1.5 p-0">{changes.map((c) => <li key={c.words} className={cn('m-0', WIDGET_BODY, WIDGET_MEASURE)}>{c.words}</li>)}</ul>
              ) : (
                <p className={cn('m-0 mt-1', WIDGET_LABEL)}>{given.length === 1 ? 'The clocks do not change there in the next eight months.' : 'No clock changes in these places in the next eight months.'}</p>
              )}
            </section>
          </div>
        </Glance>
      </SurfaceBody>
    </Surface>
  );
};

export const WorldClocks: React.FC<{ data: WorldClocksArtifact }> = ({ data }) => {
  const compact = useCompact();
  const now = useMinute();
  const reader = useMemo(() => readerOf('C'), []);
  const zones = useMemo(() => (Array.isArray(data.zones) ? data.zones : []).filter((z): z is WorldClockZone => Boolean(z?.label) && knownZone(z?.tz)), [data.zones]);
  if (!zones.length) return null;
  return compact ? <Glimpse data={data} zones={zones} now={now} reader={reader} /> : <Planner data={data} zones={zones} now={now} reader={reader} />;
};
