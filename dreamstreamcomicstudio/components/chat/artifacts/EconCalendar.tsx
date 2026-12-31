import React, { useState } from 'react';
import type { EconCalendarArtifact, EconEvent } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { Segmented } from '../../ds/Segmented';
import { Icon } from '../../icons';
import { FOCUS_RING, MUTED, RADIUS_CONTROL, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_FIGURE, WIDGET_LABEL, WIDGET_VALUE } from '../studioDesign';
import { Glance, GlanceMeta, LinkGroup, PeekLine, Surface, SurfaceBody, SurfaceTitle, useCompact, usePeek, useWidgetView } from './kit';
import { QuietLink, StampLine, UnsourcedCard, useStamp } from './MarketParts';
import { dayText, daysFromToday } from './marketWords';
import { clock, isOver, meaningOf, numberIn, releaseDay, releaseDue, resultWords, timeOf, unitText } from './markets/economyWords';
import { NextSteps, finite, sentenceCase } from './markets/parts';

// Figures about the economy that are due, and what came out.
//  - compact: when the next one that matters comes, what is expected of it against the last one, what came out before it,
//    and what follows.
//  - detailed: the releases on their days along a line. Each says what is expected, the last figure and, once it is out,
//    what came, on one short scale. It opens on what the figure measures. They can be narrowed to those that move markets.
// A source that gives only the day gets no clock time here: a guessed time is worse than none.

const WEIGHT = { 1: 'Little effect on markets', 2: 'Some effect on markets', 3: 'Often moves markets' } as const;
const GLANCE_ITEMS = 3;

/** One to three bars: how much a release tends to move markets. The words are in its name. */
const Weight: React.FC<{ of?: 1 | 2 | 3 }> = ({ of }) =>
  of ? (
    <span role="img" aria-label={WEIGHT[of]} title={WEIGHT[of]} className="inline-flex shrink-0 items-end gap-0.5">
      {[1, 2, 3].map((n) => <span key={n} className={cn('w-1 rounded-full', n <= of ? 'bg-[var(--ds-ink)]' : 'bg-[var(--ds-well-strong)]')} style={{ height: 3 + n * 3 }} />)}
    </span>
  ) : null;

/** The last figure (a stroke), the expected one (a ring) and what came (a full dot), where they stand to each other. */
const Three: React.FC<{ event: EconEvent }> = ({ event }) => {
  const [came, wanted, last] = [numberIn(event.actual), numberIn(event.forecast), numberIn(event.previous)];
  const all = [came, wanted, last].filter(finite);
  if (all.length < 2) return null;
  const [lo, hi] = [Math.min(...all), Math.max(...all)];
  const at = (n: number): string => `${hi > lo ? 6 + ((n - lo) / (hi - lo)) * 88 : 50}%`;
  return (
    <span aria-hidden="true" className="mk-three block">
      {finite(last) ? <span data-last="" style={{ left: at(last) }} /> : null}
      {finite(wanted) ? <span style={{ left: at(wanted) }} /> : null}
      {finite(came) ? <span data-came="" style={{ left: at(came) }} /> : null}
    </span>
  );
};

const NextRow: React.FC<{ event: EconEvent; id: string; now: number }> = ({ event, id, now }) => {
  const means = meaningOf(event.title);
  const peek = usePeek(id, means ? `${event.title}: ${means.charAt(0).toLowerCase()}${means.slice(1)}` : undefined);
  const inside = (
    <>
      <span className="min-w-0 py-0.5 text-start"><span className={cn('block', WIDGET_BODY)}>{event.title}</span><span className={cn('block', WIDGET_CAPTION)}>{[event.country, clock(event.time)].filter(Boolean).join(', ')}</span></span>
      <span className={cn('text-end tabular-nums', WIDGET_LABEL)}>{event.forecast !== undefined && event.forecast !== '' ? `${unitText(event.forecast, event.unit)} expected` : event.previous !== undefined && event.previous !== '' ? `${unitText(event.previous, event.unit)} last` : ''}</span>
      <span className={cn('text-end tabular-nums', WIDGET_VALUE)}>{releaseDay(event.time, now)}</span>
    </>
  );
  return peek.can ? <button {...peek.button} className={cn(RADIUS_CONTROL, TRANSITION, 'can-hover:hover:bg-[var(--ds-hover)] can-hover:hover:shadow-[0_0_0_4px_var(--ds-hover)]', FOCUS_RING)}>{inside}<span className="sr-only">. {means}</span></button> : <div {...peek.bind}>{inside}</div>;
};

const Release: React.FC<{ event: EconEvent; now: number; open: boolean; onToggle: () => void }> = ({ event, now, open, onToggle }) => {
  const words = resultWords(event);
  const means = meaningOf(event.title);
  const over = isOver(event, now);
  return (
    <div className="min-w-0">
      <button type="button" aria-expanded={open} onClick={onToggle} className={cn('mk-held -mx-2 w-[calc(100%+1rem)] px-2 py-2 text-start can-hover:hover:bg-[var(--ds-hover)]', RADIUS_CONTROL, TRANSITION, FOCUS_RING)}>
        <span className="min-w-0">
          <span className={cn('flex items-center gap-2', WIDGET_VALUE)}><span className="min-w-0">{event.title}</span><Weight of={event.importance} /><Icon name="chevron-down" size={12} className={cn('shrink-0', MUTED, TRANSITION, open && 'rotate-180')} /></span>
          <span className={cn('block', words ? WIDGET_BODY : WIDGET_LABEL)}>{words ? sentenceCase(words) : over ? 'The figure is not known here' : 'No forecast was given'}</span>
        </span>
        <span data-bar=""><Three event={event} /></span>
        <span className={cn('text-end tabular-nums', WIDGET_LABEL)}>{[clock(event.time), event.country].filter(Boolean).join(', ')}</span>
      </button>
      {open ? (
        <div className="mk-open flex flex-col gap-2.5 pb-3 pt-0.5">
          {means ? <p className={cn('m-0', WIDGET_BODY)}>{means}</p> : null}
          <p className={cn('m-0', WIDGET_LABEL)}>
            {event.importance ? `${WEIGHT[event.importance]}. ` : ''}
            {event.url ? <QuietLink href={event.url}>The release's own page</QuietLink> : null}
          </p>
          <NextSteps steps={[{ label: 'Past readings', icon: 'chart-line', ask: `Show me the past readings of ${event.title}${event.country ? ` for ${event.country}` : ''}` }, over ? { label: 'What was said about it', icon: 'file-text', ask: `What was reported about the latest ${event.title}${event.country ? ` in ${event.country}` : ''}?` } : null]} />
        </div>
      ) : null}
    </div>
  );
};

export const EconCalendar: React.FC<{ data: EconCalendarArtifact }> = ({ data }) => {
  const compact = useCompact();
  const [only, setOnly] = useWidgetView<'all' | 'big'>('only', 'all');
  const [open, setOpen] = useState<string | null>(null);
  const stamp = data.stamp ?? (data.live ? { source: 'Finnhub' } : undefined);
  const when = useStamp(stamp);
  const now = Date.now();
  const events = (data.events ?? []).filter((e) => e?.title && Number.isFinite(timeOf(e))).sort((a, b) => timeOf(a) - timeOf(b));
  if (!events.length) return null;

  const title = data.title ?? 'Economic calendar';
  if (!stamp) return <UnsourcedCard title={title} about={[...new Set(events.map((e) => e.title))]} />;
  const ahead = events.filter((e) => !isOver(e, now));

  if (compact) {
    // The next one that often moves markets within the coming days, else simply the next one.
    const soon = ahead.filter((e) => daysFromToday(e.time, now) <= 7);
    const next = soon.find((e) => e.importance === 3) ?? ahead[0];
    const out = [...events].reverse().filter((e) => isOver(e, now) && e.actual !== undefined && e.actual !== '');
    const latest = out.find((e) => e.importance === 3) ?? out[0];
    const all = next ? ahead.filter((e) => e !== next) : [];
    const rest = all.slice(0, GLANCE_ITEMS);
    const means = next ? meaningOf(next.title) : undefined;
    const words = next ? resultWords(next) : '';
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <LinkGroup>
            <Glance>
              <div className="mk-quote">
                <div className="min-w-0">
                  <SurfaceTitle>{title}</SurfaceTitle>
                  {next ? (
                    <>
                      <p className="m-0"><span className={WIDGET_FIGURE}>{next.title}</span>{next.country ? <span className={cn('ms-2', WIDGET_LABEL)}>{next.country}</span> : null}</p>
                      <PeekLine className={cn('mt-0.5', WIDGET_BODY)}>{`Due ${releaseDue(next.time, now)}. ${words ? `${sentenceCase(words)}.` : means ?? ''}`}</PeekLine>
                    </>
                  ) : <p className={cn('m-0', WIDGET_BODY)}>Everything on this list is out.</p>}
                  {latest ? <p className={cn('m-0 mt-0.5', WIDGET_LABEL)}>{`Out ${releaseDay(latest.time, now).toLowerCase() === 'yesterday' ? 'yesterday' : releaseDay(latest.time, now) === 'Today' ? 'today' : `on ${dayText(latest.time, now)}`}: ${latest.title}, ${resultWords(latest).split('. ')[0]}.`}</p> : null}
                  <GlanceMeta items={when} className="mt-1" />
                </div>
                {rest.length ? (
                  <div className="mk-next">
                    {rest.map((e, i) => <NextRow key={`${e.title}:${i}`} id={`${e.title}:${i}`} event={e} now={now} />)}
                    {all.length > rest.length ? <p className={cn('m-0', WIDGET_CAPTION)}><span className="col-span-full">{`and ${all.length - rest.length} more`}</span></p> : null}
                  </div>
                ) : null}
              </div>
            </Glance>
          </LinkGroup>
        </SurfaceBody>
      </Surface>
    );
  }

  const big = events.filter((e) => e.importance === 3);
  const mixed = events.length > 3 && big.length > 0 && big.length < events.length;
  const list = mixed && only === 'big' ? big : events;
  const groups: { day: string; time: string; events: { event: EconEvent; id: string }[] }[] = [];
  list.forEach((event) => {
    const day = releaseDay(event.time, now);
    const row = { event, id: `${event.time}:${event.title}` };
    const last = groups[groups.length - 1];
    if (last?.day === day) last.events.push(row);
    else groups.push({ day, time: event.time, events: [row] });
  });
  const next = list.find((e) => !isOver(e, now));
  const drawn = list.some((e) => [e.actual, e.forecast, e.previous].map(numberIn).filter(finite).length > 1);

  return (
    <Surface
      header={<><SurfaceTitle>{title}</SurfaceTitle><GlanceMeta items={[`${events.length} ${events.length === 1 ? 'release' : 'releases'}`, ahead.length ? `next ${releaseDue(ahead[0].time, now)}` : 'all out']} /></>}
      footer={<><StampLine stamp={stamp} />{events.some((e) => clock(e.time)) ? <p className={cn('m-0', WIDGET_CAPTION)}>Times are in your own time zone.</p> : null}</>}
    >
      <SurfaceBody className="flex flex-col gap-2">
        {mixed ? <div><Segmented<'all' | 'big'> size="sm" label="Show" value={only} onChange={setOnly} options={[{ value: 'all', label: 'All releases' }, { value: 'big', label: 'Market movers' }]} /></div> : null}
        <Glance>
          <div className="mk-when">
            {groups.map((g, at) => (
              <React.Fragment key={g.day}>
                <div data-when="" data-past={g.events.every((r) => isOver(r.event, now)) || undefined} data-next={g.events.some((r) => r.event === next) || undefined} data-last={at === groups.length - 1 || undefined}>
                  <span className={cn('block', WIDGET_VALUE)}>{g.day}</span>
                  {/^[A-Z][a-z]+day$|^Tomorrow$/.test(g.day) ? <span className={cn('block', WIDGET_CAPTION)}>{dayText(g.time, now)}</span> : null}
                </div>
                <div className="min-w-0">{g.events.map((r) => <Release key={r.id} event={r.event} now={now} open={open === r.id} onToggle={() => setOpen(open === r.id ? null : r.id)} />)}</div>
              </React.Fragment>
            ))}
          </div>
        </Glance>
        {drawn ? (
          <p className={cn('m-0 flex flex-wrap items-center gap-x-4', WIDGET_CAPTION)}>
            <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-3 w-0.5 rounded-sm bg-[var(--ds-faint)]" />last time</span>
            <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="size-2.5 rounded-full border-2 border-[var(--ds-muted)]" />expected</span>
            <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="size-2.5 rounded-full bg-[var(--ds-ink)]" />what came</span>
          </p>
        ) : null}
      </SurfaceBody>
    </Surface>
  );
};
