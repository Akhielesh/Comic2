import React, { useCallback } from 'react';
import type { LaunchScheduleArtifact, RocketLaunch } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { Icon } from '../../icons';
import { Button, buttonClasses } from '../../ds/Button';
import { Segmented } from '../../ds/Segmented';
import { FOCUS_RING, MUTED, RADIUS_CONTROL, TONE_TEXT, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_FIGURE_LG, WIDGET_LABEL, WIDGET_LABEL_SIZE, WIDGET_LEAD, WIDGET_MEASURE, WIDGET_VALUE } from '../studioDesign';
import { FactList, GlanceMeta, GlanceRow, LinkGroup, PeekLine, Surface, SurfaceBody, SurfaceTitle, safeHref, useCardFrame, useCompact, useLinked, useLiveData, useWidgetView, type GlanceFact } from './kit';
import { LaunchRail } from './LaunchRail';
import { QuietLink } from './MarketParts';
import { ReadLine, clockText, composeInChat, dayName, midSentence, readItems, spanText, useNow } from './liveWords';

// Rocket launches everywhere, ahead or flown.
//  - compact: how long until the next one, what flies and from where, all of them on one line of time, and the one after.
//  - detailed: that line, one launch in full (time where the reader is and in UTC, how sure it is, the weather, rocket,
//    landing, pad, orbit, the broadcast), and the list to pick another from.
// A launch time is a plan, so a countdown is only drawn when the hour is known, and it never counts past zero.

const DAY_MS = 86_400_000;

/** Where it stands, in words. */
export const launchState = (l: RocketLaunch, now: number): { words: string; ink?: string } => {
  if (l.state === 'success') return { words: 'Successful', ink: TONE_TEXT.success };
  if (l.state === 'partial') return { words: 'Worked in part', ink: TONE_TEXT.warning };
  if (l.state === 'failure') return { words: 'Failed', ink: TONE_TEXT.danger };
  if (l.state === 'flying') return { words: 'In flight', ink: TONE_TEXT.info };
  if (l.state === 'hold') return { words: 'On hold', ink: TONE_TEXT.warning };
  if (counts(l) && Date.parse(l.at) < now) return { words: 'The planned time has passed', ink: TONE_TEXT.warning };
  return l.state === 'go' ? { words: 'Time confirmed' } : { words: 'Time not confirmed yet' };
};
/** The hour is known, so there is something to count to. */
const counts = (l: RocketLaunch): boolean => l.known === 'minute' || l.known === 'hour';
const utcDay = (at: string, options: Intl.DateTimeFormatOptions): string => new Date(at).toLocaleDateString(undefined, { timeZone: 'UTC', ...options });

/** "Today at 3:42 PM", "Sat, Jan 3, hour not set", "In January 2027". Never more exact than the plan is. */
export const launchTime = (l: RocketLaunch, now: number): string => {
  if (l.known === 'minute') return `${dayName(l.at, now)} at ${clockText(l.at)}`;
  if (l.known === 'hour') return `${dayName(l.at, now)} around ${clockText(l.at)}`;
  // The source gives such a day in UTC, with an hour that means nothing.
  if (l.known === 'day') return `${dayName(l.at.slice(0, 10), now)}, hour not set`;
  if (l.known === 'month') return `In ${utcDay(l.at, { month: 'long', year: 'numeric' })}, day not set`;
  // "In the week of June 12", "Some time from January to March 2027", or only the year: the date sent with it says no more.
  if (!l.span) return `About ${utcDay(l.at, { year: 'numeric' })}, date not set`;
  const otherYear = !l.span.includes(String(new Date(now).getUTCFullYear()));
  return l.span.replace(/\d{4}-\d{2}-\d{2}/, (day) => utcDay(day, { month: 'long', day: 'numeric', ...(otherYear ? { year: 'numeric' } : {}) })).replace(/^./, (c) => c.toUpperCase());
};
/** The same after a name or a colon: "in March 2027, day not set", but "Sat, Jan 3". */
const timeWithin = (l: RocketLaunch, now: number): string => midSentence(launchTime(l, now)).replace(/^(?:In|Some|About)\b/, (w) => w.toLowerCase());
/** The day of a row, and the hour under it when it is known. */
const ShortTime: React.FC<{ launch: RocketLaunch; now: number }> = ({ launch: l, now }) => (
  <span className={cn('tabular-nums', WIDGET_LABEL)}>
    <span className="block">{counts(l) ? dayName(l.at, now) : l.known === 'day' ? dayName(l.at.slice(0, 10), now) : l.until && l.known === 'later' ? `${utcDay(l.at, { month: 'short' })} to ${utcDay(l.until, { month: 'short', year: 'numeric' })}` : utcDay(l.at, { ...(l.known === 'later' && !l.span ? {} : { month: 'short' }), year: 'numeric' })}</span>
    {counts(l) ? <span className="block">{clockText(l.at)}</span> : null}
  </span>
);

const Countdown: React.FC<{ launch: RocketLaunch; className?: string }> = ({ launch, className }) => {
  const left = Date.parse(launch.at) - Date.now();
  // Seconds matter in the last hour; before that a minute is close enough.
  const now = useNow(left < 3_600_000 && left > 0 ? 1000 : 30_000);
  const ms = Date.parse(launch.at) - now;
  if (!counts(launch) || launch.state === 'hold' || ms <= 0) return null;
  return <span role="timer" className={className}>{`${launch.known === 'hour' ? 'About ' : ''}${spanText(ms)}`}</span>;
};

const nameOf = (l: RocketLaunch): string => (l.rocket ? `${l.rocket}: ${l.name}` : l.name);
/** "A Falcon 9 launches Crew rotation 12 from Cape Canaveral, today at 3:42 PM." */
const sentence = (l: RocketLaunch, now: number): string => {
  const from = l.place ? ` from ${l.place}` : '';
  if (l.state === 'success' || l.state === 'partial' || l.state === 'failure') return `${nameOf(l)}${from}, ${midSentence(dayName(l.at, now))}. ${launchState(l, now).words}.`;
  return `${nameOf(l)}${from}. ${launchTime(l, now)}.`;
};

const WatchLink: React.FC<{ launch: RocketLaunch }> = ({ launch }) => {
  const href = safeHref(launch.watchUrl);
  return href ? <QuietLink href={href}>{launch.live ? 'Watch live now' : 'Broadcast'}</QuietLink> : null;
};

/** What a mark on the line says: "Lighthouse 12: Tue, Jan 5, hour not set. On hold." */
const markWords = (l: RocketLaunch, now: number): string => {
  const state = launchState(l, now);
  return `${l.name}: ${timeWithin(l, now)}${state.ink ? `. ${state.words}` : ''}`;
};

const LaunchRow: React.FC<{ launch: RocketLaunch; now: number; on: boolean; onPick: () => void }> = ({ launch, now, on, onPick }) => {
  const state = launchState(launch, now);
  const link = useLinked(launch.id);
  return (
    <li {...link.bind} className={cn(TRANSITION, link.dim && 'opacity-60')}>
      <button
        type="button"
        aria-pressed={on}
        onClick={onPick}
        className={cn('grid w-full grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 px-2 py-2 text-left can-hover:hover:bg-[var(--ds-hover)] coarse:min-h-11', on && 'bg-[var(--ds-hover)]', RADIUS_CONTROL, TRANSITION, FOCUS_RING, '-outline-offset-2')}
      >
        <ShortTime launch={launch} now={now} />
        <span className="min-w-0">
          <span className={cn('block', WIDGET_BODY)}>{launch.name}</span>
          <span className={cn('block', WIDGET_CAPTION)}>
            {[launch.rocket, launch.place].filter(Boolean).join(', ')}
            {state.ink ? <span className={cn('ml-2', state.ink)}>{state.words}</span> : null}
          </span>
        </span>
      </button>
    </li>
  );
};

export const LaunchScheduleCard: React.FC<{ data: LaunchScheduleArtifact }> = ({ data }) => {
  const compact = useCompact();
  const { showAll } = useCardFrame();
  const live = useLiveData();
  const now = useNow(30_000);
  const launches = data.launches ?? [];
  const [picked, setPicked] = useWidgetView<string>('launch', '');
  const words = useCallback((l: RocketLaunch) => markWords(l, now), [now]);
  const recent = data.when === 'recent';
  if (!launches.length) return null;
  const launch = launches.find((l) => l.id === picked) ?? launches[0];
  const state = launchState(launch, now);

  if (compact) {
    const [first, ...rest] = launches;
    const next = rest[0];
    const counting = !recent && counts(first) && first.state !== 'hold' && Date.parse(first.at) > now;
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
         <LinkGroup>
          <GlanceRow
            {...(counting ? { figure: <Countdown launch={first} />, title: 'Until the next launch' } : { lead: <Icon name="rocket" size={24} /> })}
            say={<PeekLine>{sentence(first, now)}</PeekLine>}
            meta={[recent ? null : launchState(first, now).words, first.watchUrl ? <WatchLink key="watch" launch={first} /> : null]}
          />
          {rest.length ? (
            <div className="mt-2.5">
              <LaunchRail launches={launches} now={now} past={recent} words={words} />
              <p className={cn('m-0 mt-1', WIDGET_BODY)}><span className={MUTED}>{recent ? 'Before that: ' : 'Then: '}</span>{next.name}<span className={MUTED}>, {timeWithin(next, now)}{launchState(next, now).ink ? `. ${launchState(next, now).words}` : ''}</span></p>
            </div>
          ) : null}
          <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <GlanceMeta items={readItems(data.source, now)} />
            {showAll && launches.length > 3 ? <Button size="sm" variant="ghost" onClick={showAll} className="-mx-3">{`All ${launches.length} launches`}</Button> : null}
          </div>
         </LinkGroup>
        </SurfaceBody>
      </Surface>
    );
  }

  const watch = safeHref(launch.watchUrl);
  const picture = safeHref(launch.image?.url);
  const longWindow = launch.windowEnd && Date.parse(launch.windowEnd) - Date.parse(launch.at) >= 5 * 60_000 && Date.parse(launch.windowEnd) - Date.parse(launch.at) < 3 * DAY_MS;
  const facts: GlanceFact[] = [
    ...(launch.rocket ? [{ label: 'Rocket', value: launch.rocket }] : []),
    ...(launch.by ? [{ label: 'Flown by', value: launch.by }] : []),
    ...(launch.weatherChance !== undefined ? [{ label: 'Weather', value: `${launch.weatherChance}% likely good enough`, share: launch.weatherChance / 100, ...(launch.weatherNote ? { note: launch.weatherNote } : {}) }] : launch.weatherNote ? [{ label: 'Weather', value: launch.weatherNote }] : []),
    ...(launch.landing ? [{ label: 'First stage', value: launch.landing.ok === undefined ? `Lands at ${launch.landing.where}` : launch.landing.ok ? `Landed at ${launch.landing.where}` : `Was lost on landing at ${launch.landing.where}` }] : []),
    ...(launch.pad || launch.place
      ? [{
          label: 'From',
          value: launch.coords
            ? <QuietLink href={`https://www.openstreetmap.org/?mlat=${launch.coords.lat}&mlon=${launch.coords.lng}#map=11/${launch.coords.lat}/${launch.coords.lng}`}>{[launch.pad, launch.place].filter(Boolean).join(', ')}</QuietLink>
            : [launch.pad, launch.place].filter(Boolean).join(', ')
        }]
      : []),
    ...(launch.kind || launch.orbit ? [{ label: 'Mission', value: [launch.kind, launch.orbit].filter(Boolean).join(', ') }] : []),
    ...(counts(launch) && clockText(launch.at, 'UTC') !== clockText(launch.at) ? [{ label: 'In UTC', value: `${utcDay(launch.at, { month: 'short', day: 'numeric' })}, ${clockText(launch.at, 'UTC')}` }] : []),
    ...(longWindow && counts(launch) ? [{ label: 'Can also go until', value: clockText(launch.windowEnd!) }] : [])
  ];

  return (
    <Surface
      header={
        <>
          <SurfaceTitle>{recent ? 'Recent rocket launches' : 'Next rocket launches'}</SurfaceTitle>
          {data.about ? <GlanceMeta items={[data.about]} /> : null}
        </>
      }
      right={
        live.canRefresh ? (
          <Segmented<string>
            size="sm"
            label="Which launches"
            value={live.refreshing && live.patch?.when ? String(live.patch.when) : data.when}
            onChange={(when) => void live.refresh({ when })}
            options={[{ value: 'upcoming', label: 'Ahead' }, { value: 'recent', label: 'Flown' }]}
          />
        ) : undefined
      }
      footer={<ReadLine source={data.source} />}
    >
      <SurfaceBody>
       <LinkGroup className="flex flex-col gap-4">
        {launches.length > 1 ? <LaunchRail launches={launches} now={now} past={recent} picked={launch.id} onPick={setPicked} words={words} /> : null}
        <section aria-live="polite" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-start gap-4">
            <div className="min-w-0 flex-[1_1_16rem]">
              {!recent ? <Countdown launch={launch} className={cn('block', WIDGET_FIGURE_LG)} /> : null}
              <h4 className={cn('m-0 mt-1', WIDGET_VALUE)}>{launch.name}</h4>
              <p className={WIDGET_LEAD}>{launchTime(launch, now)}</p>
              <p className={cn('m-0', WIDGET_LABEL_SIZE, state.ink ?? MUTED)}>{state.words}{launch.reason ? `: ${launch.reason}` : ''}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {watch ? <a href={watch} target="_blank" rel="noopener noreferrer" className={buttonClasses({ size: 'sm', variant: launch.live ? 'default' : 'outline' })}><Icon name="play" size={16} />{launch.live ? 'Watch live' : recent ? 'Watch it again' : 'Broadcast page'}</a> : null}
                {!recent && counts(launch) && Date.parse(launch.at) > now ? (
                  <Button size="sm" variant="ghost" onClick={() => composeInChat(`Add the launch of ${nameOf(launch)} to my calendar: ${launch.at.slice(0, 16).replace('T', ' ')} UTC, one hour.`)}>Add to my calendar</Button>
                ) : null}
              </div>
            </div>
            {picture && launch.image ? (
              <figure className="m-0 min-w-0 flex-[0_1_14rem]">
                <img src={picture} alt={launch.rocket ?? launch.name} loading="lazy" referrerPolicy="no-referrer" className={cn('aspect-[4/3] w-full object-cover', RADIUS_CONTROL)} />
                <figcaption className={cn('mt-1', WIDGET_CAPTION)}>{`Picture: ${launch.image.credit}`}</figcaption>
              </figure>
            ) : null}
          </div>
          <FactList facts={facts} />
          {launch.about ? <p className={cn('m-0', WIDGET_BODY, WIDGET_MEASURE)}>{launch.about}</p> : null}
        </section>
        {launches.length > 1 ? (
          <ul aria-label={recent ? 'Launches flown' : 'Launches ahead'} className="-mx-2 my-0 list-none p-0">
            {launches.map((l) => <LaunchRow key={l.id} launch={l} now={now} on={l.id === launch.id} onPick={() => setPicked(l.id)} />)}
          </ul>
        ) : null}
       </LinkGroup>
      </SurfaceBody>
    </Surface>
  );
};
