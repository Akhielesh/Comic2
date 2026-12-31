import React, { useMemo, useState } from 'react';
import type { DepartureBoardArtifact, TransitDeparture } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { Button, Select, Segmented, Slider, useStoredState } from '../../ds';
import { Icon, type IconName } from '../../icons';
import { FOCUS_RING, INK, MUTED, RADIUS_CONTROL, TONE_TEXT, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_CAPTION_SIZE, WIDGET_FIGURE, WIDGET_LABEL, WIDGET_MEASURE, WIDGET_TITLE, WIDGET_VALUE } from '../studioDesign';
import { useAskChat } from '../trip/askChat';
import { WordButton } from './road/WordButton';
import { MinuteLine } from './departures/MinuteLine';
import { MINUTE, canCatch, insteadOf, keyOf, leavesAt, placesOf, stopFor } from './departures/model';
import { Glance, GlanceMeta, LinkGroup, PeekLine, Surface, SurfaceBody, SurfaceTitle, useCardFrame, useCompact, useLinked, useLiveData, useWidgetView } from './kit';
import { clockText, spanText, useNow } from './liveWords';
import { QuietLink } from './MarketParts';

// What leaves a station next (docs/design/widgets.md).
//  - A glance: how many minutes until the next one, where it goes and from which platform, and the ones after it on a line
//    of minutes that comes closer as time passes.
//  - The full card: the same line over the board; narrow it to a kind of vehicle or to where you are going, say how long
//    you need to the platform and see which ones that leaves you, and for a cancelled one what goes there instead.
// Times are the station's own. The board never asks the server by itself: when it gets old it says so and offers to read
// it again.

type Mode = TransitDeparture['mode'];
const MODE: Record<Mode, { icon: IconName; name: string }> = {
  train: { icon: 'train', name: 'Trains' },
  metro: { icon: 'metro', name: 'Metro' },
  tram: { icon: 'tram', name: 'Trams' },
  bus: { icon: 'bus', name: 'Buses' },
  ferry: { icon: 'ferry', name: 'Boats' },
  other: { icon: 'route', name: 'Other' }
};
const OLD_MS = 3 * MINUTE;
/** How long this person needs to the platform, by station. It stays in this browser. */
const WALK_KEY = 'ds.board.walk';
const WALK_MOST = 40;
const readWalks = (raw: unknown): Record<string, number> | undefined =>
  raw && typeof raw === 'object' && !Array.isArray(raw) ? Object.fromEntries(Object.entries(raw).filter((e): e is [string, number] => typeof e[1] === 'number' && e[1] >= 0 && e[1] <= WALK_MOST)) : undefined;

/** Minutes behind plan, when the operator says when it is expected. */
export const lateBy = (d: TransitDeparture): number => (d.planned && d.expected ? Math.round((Date.parse(d.expected) - Date.parse(d.planned)) / 60_000) : 0);
/** Whether it is on time, late, or cancelled. Nothing when the operator gives no live time: a plan is not a report. */
export const howItRuns = (d: TransitDeparture): { words: string; ink: string } | null => {
  if (d.cancelled) return { words: 'Cancelled', ink: TONE_TEXT.danger };
  if (!d.expected || !d.planned) return null;
  const late = lateBy(d);
  if (late >= 1) return { words: `${late} min late`, ink: TONE_TEXT.warning };
  if (late <= -1) return { words: `${-late} min early`, ink: TONE_TEXT.warning };
  return { words: 'On time', ink: TONE_TEXT.success };
};
const spanWords = (ms: number): string => spanText(Math.round(ms / MINUTE) * MINUTE).replace(/ 00 s$/, '');
/** "4 min", "now", or nothing for one that is over an hour away. */
const minutesTo = (d: TransitDeparture, now: number): string => {
  const ms = leavesAt(d) - now;
  return ms > 60 * MINUTE ? '' : ms < 45_000 ? 'Now' : spanWords(ms);
};

/** "The next is the IC 5 to Geneva at 2:12 PM from platform 7, on time." With a walk to the platform, the next they can catch. */
export const boardSentence = (all: readonly TransitDeparture[], tz: string, now = -Infinity, walk = 0): string => {
  const next = all.find((d) => canCatch(d, now, walk));
  if (!next) return !all.length ? '' : all.every((d) => d.cancelled) ? 'Everything on this board is cancelled.' : `With ${walk} min to the platform you miss everything on this board.`;
  const runs = howItRuns(next);
  const at = clockText(next.expected ?? next.planned!, tz);
  return `${walk ? `With ${walk} min to the platform you catch` : 'The next is'} the ${next.line} to ${next.to} at ${at}${next.platform ? ` from platform ${next.platform}` : ''}${runs ? `, ${runs.words.toLowerCase()}` : ''}.`;
};

const sameClock = (tz: string, at: number): boolean => {
  try {
    const read = (timeZone?: string) => new Date(at).toLocaleTimeString('en-GB', { timeZone, hour: '2-digit', minute: '2-digit' });
    return read(tz) === read();
  } catch {
    return true;
  }
};
const cityOfZone = (tz: string): string => tz.split('/').pop()!.replace(/_/g, ' ');

/** When it gets to the place somebody asked for, as far as the board knows. */
const getsThere = (d: TransitDeparture, place: string | undefined, tz: string): string => {
  const stop = place && !d.cancelled ? stopFor(d, place) : null;
  // The source gives the planned arrival: behind time, it is no longer when it gets there.
  return stop?.at ? `${stop.name} ${lateBy(d) >= 1 ? 'planned for' : 'at'} ${clockText(stop.at, tz)}` : '';
};

interface RowProps {
  d: TransitDeparture;
  tz: string;
  now: number;
  walk: number;
  toward?: string;
  /** What goes there instead of a cancelled one. */
  instead: TransitDeparture | null;
  onAsk(): void;
}
const BoardRow: React.FC<RowProps> = ({ d, tz, now, walk, toward, instead, onAsk }) => {
  const [open, setOpen] = useState(false);
  const { on, bind } = useLinked(keyOf(d));
  const runs = howItRuns(d);
  const late = lateBy(d);
  const missed = !d.cancelled && walk > 0 && !canCatch(d, now, walk);
  const left = d.cancelled ? '' : minutesTo(d, now);
  const planned = clockText(d.planned ?? d.expected!, tz);
  const there = getsThere(d, toward, tz);
  const name = (
    <>
      <Icon name={MODE[d.mode].icon} size={16} title={MODE[d.mode].name} className="me-1.5 inline-block align-[-3px]" />
      <span className="font-semibold">{d.line}</span>{` to ${d.to}`}
    </>
  );
  return (
    <li {...bind} data-missed={missed || undefined} data-on={on || undefined} className={cn('db-row py-2', TRANSITION, missed && 'opacity-55')}>
      <span>
        {left ? <span className={cn('block', WIDGET_VALUE)}>{left}</span> : null}
        <span className={cn('block', left ? WIDGET_CAPTION : WIDGET_VALUE)}>
          <span className={cn((d.cancelled || late !== 0) && 'line-through')}>{planned}</span>
          {late !== 0 && !d.cancelled ? <> <span className={cn(WIDGET_CAPTION_SIZE, INK, 'font-semibold')}>{clockText(d.expected!, tz)}</span></> : null}
        </span>
      </span>
      <span className="min-w-0">
        {d.stops?.length ? (
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={cn('text-start underline decoration-[color:var(--ds-faint)] decoration-dotted underline-offset-4 can-hover:hover:decoration-[color:var(--ds-ink)] coarse:min-h-11', WIDGET_BODY, RADIUS_CONTROL, FOCUS_RING)}>{name}</button>
        ) : <span className={cn('block', WIDGET_BODY)}>{name}</span>}
        <span className={cn('block', WIDGET_CAPTION)}>
          {runs ? <span className={cn(WIDGET_CAPTION_SIZE, runs.ink)}>{runs.words}</span> : null}
          {[missed ? 'leaves before you get there' : '', there, d.operator].filter(Boolean).map((w, i) => `${runs || i ? ', ' : ''}${w}`).join('')}
        </span>
        {open && d.stops ? (
          <span className={cn('mt-1 block', WIDGET_CAPTION)}>{`Calls at ${d.stops.map((s) => `${s.name}${s.at ? ` ${clockText(s.at, tz)}` : ''}`).join(', ')}.`}</span>
        ) : null}
        {d.cancelled ? (
          instead ? <span className={cn('mt-0.5 block', WIDGET_LABEL)}>{`Next there: ${instead.line} at ${clockText(instead.expected ?? instead.planned!, tz)}${instead.platform ? `, platform ${instead.platform}` : ''}.`}</span>
            : <Button size="sm" variant="outline" className="mt-1.5" onClick={onAsk}>{`Another way to ${d.to}`}</Button>
        ) : null}
      </span>
      <span className="text-end">
        {d.platform ? (
          <span className={cn('block', WIDGET_BODY, d.cancelled && 'line-through')}>
            <span className={WIDGET_LABEL}>Platform </span>
            <span className="font-semibold">{d.platform}</span>
          </span>
        ) : null}
        {d.moved && !d.cancelled ? <span className={cn('block', WIDGET_CAPTION_SIZE, TONE_TEXT.warning)}>Platform changed</span> : null}
      </span>
    </li>
  );
};

export const DepartureBoardCard: React.FC<{ data: DepartureBoardArtifact }> = ({ data }) => {
  const compact = useCompact();
  const { showAll } = useCardFrame();
  const live = useLiveData();
  const now = useNow(15_000);
  const { ask, said } = useAskChat();
  const [mode, setMode] = useWidgetView<Mode | 'all'>('mode', 'all');
  const [toward, setToward] = useWidgetView<string>('toward', data.toward ?? '');
  const [walks, setWalks] = useStoredState<Record<string, number>>(WALK_KEY, {}, { parse: readWalks });
  const [read, setRead] = useState<string | null>(null);
  const tz = data.tz;
  // By when they will leave, not by when they should have: a late one is overtaken.
  const all = useMemo(() => (data.departures ?? []).filter((d) => Number.isFinite(leavesAt(d))).sort((a, b) => leavesAt(a) - leavesAt(b)), [data.departures]).filter((d) => leavesAt(d) > now - 45_000);
  const readAt = Date.parse(data.source?.at ?? '');
  const old = Number.isFinite(readAt) && now - readAt > OLD_MS;
  const zone = sameClock(tz, now) ? null : `Times in ${cityOfZone(tz)}`;
  if (!data.station) return null;

  const walk = walks[data.station] ?? 0;
  const words = (d: TransitDeparture): string => {
    const runs = howItRuns(d);
    const left = d.cancelled ? '' : minutesTo(d, now);
    return `${d.line} to ${d.to}, ${clockText(d.expected ?? d.planned!, tz)}${left ? ` (${left === 'Now' ? 'now' : `in ${left}`})` : ''}${d.platform ? `, platform ${d.platform}` : ''}${runs ? `, ${runs.words.toLowerCase()}` : ''}`;
  };
  // Said as an age: the station's clock need not be the reader's.
  const source = [Number.isFinite(readAt) ? (now - readAt < MINUTE ? 'Read just now' : `Read ${spanWords(now - readAt)} ago`) : null, data.source ? <QuietLink key="who" href={data.source.url}>{data.source.name}</QuietLink> : null, data.source?.note];
  const again = live.canRefresh && (old || !all.length) ? (
    <Button size="sm" variant="outline" loading={live.refreshing} onClick={() => void live.refresh()}>Read the board again</Button>
  ) : null;
  const age = old && all.length ? `This board is ${spanWords(now - readAt)} old, so times may have changed.` : null;
  const gone = !all.length ? <p className={cn('m-0', WIDGET_BODY)}>Everything on this board has left.</p> : null;

  if (compact) {
    const wanted = toward ? all.filter((d) => stopFor(d, toward)) : all;
    const list = wanted.length ? wanted : all;
    const next = list.find((d) => canCatch(d, now, walk)) ?? list.find((d) => !d.cancelled);
    const d = list.find((o) => keyOf(o) === read) ?? next;
    const runs = d ? howItRuns(d) : null;
    const left = d && !d.cancelled ? minutesTo(d, now) : '';
    const there = d ? getsThere(d, toward, tz) : '';
    return (
      <Surface tone="plain">
        <SurfaceBody>
          <Glance>
            <LinkGroup>
              <h3 className="sr-only">{`Departures from ${data.station}`}</h3>
              {gone}
              {!gone && !d ? <p className={cn('m-0', WIDGET_BODY)}>{boardSentence(list, tz)}</p> : null}
              {d ? (
                <div className="flex min-w-0 items-center gap-3.5" aria-live="off">
                  <span className={cn('shrink-0', WIDGET_FIGURE)}>{left || clockText(d.expected ?? d.planned!, tz)}</span>
                  <div className="min-w-0">
                    <p className={WIDGET_TITLE}>
                      <Icon name={MODE[d.mode].icon} size={18} title={MODE[d.mode].name} className="me-1.5 inline-block align-[-4px]" />
                      {`${d.line} to ${d.to}`}
                    </p>
                    <p className={cn('m-0', WIDGET_LABEL)}>
                      {[left ? clockText(d.expected ?? d.planned!, tz) : d.cancelled ? '' : `in ${spanWords(leavesAt(d) - now)}`, d.platform ? `platform ${d.platform}${d.moved ? ', changed' : ''}` : '', there].filter(Boolean).join(', ')}
                      {runs ? <>{', '}<span className={runs.ink}>{runs.words.toLowerCase()}</span></> : null}
                    </p>
                  </div>
                </div>
              ) : null}
              {list.length ? <div className="mt-2"><MinuteLine departures={list} now={now} walk={walk} words={words} station={data.station} onRead={setRead} /></div> : null}
              {age ? <p className={cn('m-0 mt-2', WIDGET_LABEL)}>{age}</p> : null}
              {again ? <div className="mt-2">{again}</div> : null}
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3">
                <GlanceMeta items={[data.station, zone, walk ? `${walk} min to the platform counted` : null, ...source]} />
                {showAll && all.length > 1 ? <WordButton onClick={showAll}>{`All ${all.length} departures`}</WordButton> : null}
              </div>
            </LinkGroup>
          </Glance>
        </SurfaceBody>
      </Surface>
    );
  }

  const modes = [...new Set(all.map((d) => d.mode))];
  const chosen = mode !== 'all' && modes.includes(mode) ? mode : 'all';
  const ofMode = chosen === 'all' ? all : all.filter((d) => d.mode === chosen);
  const places = placesOf(all);
  const going = toward && ofMode.some((d) => stopFor(d, toward)) ? toward : '';
  const shown = going ? ofMode.filter((d) => stopFor(d, going)) : ofMode;
  const setWalk = (n: number) => setWalks(({ [data.station]: _old, ...others }) => Object.fromEntries([...Object.entries(others).slice(-30), ...(n ? [[data.station, n] as const] : [])]));

  return (
    <Surface tone="plain">
      <SurfaceBody>
        <Glance>
          <LinkGroup>
            <div className="grid min-w-0 gap-4">
              <header className="min-w-0">
                <SurfaceTitle>{`Departures from ${data.station}`}</SurfaceTitle>
                <GlanceMeta items={[zone]} />
                <div className="mt-1.5">{gone ?? <PeekLine className={WIDGET_MEASURE}>{boardSentence(shown, tz, now, walk)}</PeekLine>}</div>
              </header>
              {age || again ? (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  {age ? <p className={cn('m-0', WIDGET_LABEL)}>{age}</p> : null}
                  {again}
                </div>
              ) : null}
              {modes.length > 1 || places.length > 2 ? (
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
                  {modes.length > 1 ? (
                    <Segmented<Mode | 'all'> size="sm" label="Kind of transport" value={chosen} onChange={(v) => setMode(v)} options={[{ value: 'all', label: 'All' }, ...modes.map((m) => ({ value: m, label: MODE[m].name, icon: <Icon name={MODE[m].icon} size={16} /> }))]} />
                  ) : null}
                  {places.length > 2 ? <Select size="sm" aria-label="Where to" value={going} onChange={(e) => setToward(e.target.value)} options={[{ value: '', label: 'To anywhere' }, ...[...places].sort((a, b) => a.localeCompare(b)).map((p) => ({ value: p, label: `To ${p}` })), ...(going && !places.includes(going) ? [{ value: going, label: `To ${going}` }] : [])]} wrapperClassName="w-52 max-w-full" /> : null}
                </div>
              ) : null}
              {shown.length ? (
                <div className="min-w-0">
                  <MinuteLine departures={shown} now={now} walk={walk} words={words} station={data.station} />
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span className={cn('shrink-0', WIDGET_LABEL)}>{walk ? `${walk} min to the platform` : 'How far are you from the platform?'}</span>
                    <Slider value={walk} min={0} max={WALK_MOST} onValueChange={setWalk} aria-label="Minutes you need to the platform" valueText={(v) => (v ? `${v} minutes` : 'Not counted')} className="w-auto min-w-40 flex-1" />
                  </div>
                </div>
              ) : null}
              {shown.length ? (
                <ul aria-label="Departures" className="m-0 list-none divide-y divide-[var(--ds-hairline-soft)] p-0">
                  {shown.slice(0, 60).map((d, i) => (
                    <BoardRow
                      key={`${keyOf(d)}:${i}`} d={d} tz={tz} now={now} walk={walk} toward={going || undefined}
                      instead={d.cancelled ? insteadOf(d, all, now) : null}
                      onAsk={() => ask(`How do I get from ${data.station} to ${d.to} now? The ${d.line} at ${clockText(d.planned ?? d.expected!, tz)} is cancelled.`)}
                    />
                  ))}
                </ul>
              ) : null}
              {data.others?.length && live.canRefresh ? (
                <div className="flex flex-wrap items-center gap-x-1 gap-y-1">
                  <span className={WIDGET_LABEL}>Another stop?</span>
                  {data.others.map((name) => <Button key={name} size="sm" variant="ghost" loading={live.refreshing && live.patch?.station === name} onClick={() => void live.refresh({ station: name, to: '' })}>{name}</Button>)}
                </div>
              ) : null}
              {said ? <p role="status" className={cn('m-0', WIDGET_LABEL, MUTED)}>{said}</p> : null}
              <GlanceMeta items={source} />
            </div>
          </LinkGroup>
        </Glance>
      </SurfaceBody>
    </Surface>
  );
};
