import React, { useCallback, useMemo } from 'react';
import type { SportsBoardArtifact, SportsMatch, SportsSeasonStep, SportsTableRow } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds/Button';
import { Segmented } from '../../ds/Segmented';
import { FOCUS_RING, RADIUS_CONTROL, TONE_TEXT, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_CAPTION_SIZE, WIDGET_LABEL, WIDGET_VALUE } from '../studioDesign';
import { Glance, GlanceGrid, GlanceMeta, LinkGroup, PeekLine, Surface, SurfaceBody, SurfaceTitle, useCardFrame, useCompact, useLiveData, useWidgetView, type GlanceFact } from './kit';
import { QuietLink } from './MarketParts';
import { ReadLine, clockText, dayName, dayText, midSentence, readItems, useNow } from './liveWords';
import { useAskChat } from '../trip/askChat';
import { FormDots, SeasonStrip, streakOf } from './SeasonStrip';

// A football league or one club: what is next, how the last ones ended, and the table.
//  - compact: the next match in a sentence, the season so far on one line, the place in the table and what is missing.
//  - detailed: the season with the place in the table over it, matches by day, results, and the table when it is
//    complete. A club in the table opens its own matches.
// The list is kept by volunteers, so it says up to which day it has results, and links to the league for the rest.

type View = 'ahead' | 'results' | 'table';

const score = (m: SportsMatch): string => (m.score ? `${m.score[0]}\u2013${m.score[1]}` : '');
const day = (m: SportsMatch, now: number): string => dayName(m.at ?? m.date, now);
const when = (m: SportsMatch, now: number): string => (m.at ? `${day(m, now)}, ${clockText(m.at)}` : `${day(m, now)}, hour not set`);

/** "1st", "2nd", "11th". */
export const ordinal = (n: number): string => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`;

/** How a match went for one side: "Won 2–1 at Riverside". */
export const outcome = (m: SportsMatch, team: string): string => {
  if (!m.score) return '';
  const home = m.home === team;
  const [own, other] = home ? m.score : [m.score[1], m.score[0]];
  return `${own > other ? 'Won' : own < other ? 'Lost' : 'Drew'} ${own}\u2013${other} ${home ? 'against' : 'at'} ${home ? m.away : m.home}`;
};

/** The one sentence: the next match, or how it stands when none is ahead. */
export const matchSentence = (d: SportsBoardArtifact, now: number): string => {
  const next = d.upcoming.find((m) => m.state === 'ahead');
  if (next) {
    const who = d.team ? (next.home === d.team ? `${d.team} play ${next.away} at home` : `${d.team} play at ${next.home}`) : `Next: ${next.home} against ${next.away}`;
    return `${who}, ${midSentence(day(next, now))}${next.at ? ` at ${clockText(next.at)}` : ''}.`;
  }
  const last = d.results[0];
  return last ? `No match is planned in the list. ${d.team ? outcome(last, d.team) : `${last.home} ${score(last)} ${last.away}`}, ${midSentence(day(last, now))}.` : 'The list has no matches for this season yet.';
};

/** A season for a card saved before it kept one: what its last results say. */
const runFrom = (d: SportsBoardArtifact): SportsSeasonStep[] =>
  d.run ?? (d.team ? [...d.results].reverse().flatMap((m) => (m.score ? [{ date: m.date, home: m.home === d.team, other: m.home === d.team ? m.away : m.home, score: m.home === d.team ? m.score : [m.score[1], m.score[0]] as [number, number], points: 0 }] : [])) : []);
/** "Sat, Dec 12: won 2\u20131 at Northgate, 3rd after it". */
export const stepWords = (s: SportsSeasonStep, now: number): string =>
  `${dayName(s.date, now)}: ${s.score[0] > s.score[1] ? 'won' : s.score[0] < s.score[1] ? 'lost' : 'drew'} ${s.score[0]}\u2013${s.score[1]} ${s.home ? 'against' : 'at'} ${s.other}${s.place ? `, ${ordinal(s.place)} after it` : ''}`;

/** "Against Harbour Town this season: lost 1\u20132 away, Sat, Nov 14." */
const metWords = (s: SportsSeasonStep, now: number): string =>
  `Against ${s.other} this season: ${s.score[0] > s.score[1] ? 'won' : s.score[0] < s.score[1] ? 'lost' : 'drew'} ${s.score[0]}\u2013${s.score[1]} ${s.home ? 'at home' : 'away'}, ${midSentence(dayName(s.date, now))}.`;

/** What the list lacks, in words. */
const gap = (d: SportsBoardArtifact): string | null =>
  d.missing ? `${d.resultsTo ? `Results here go up to ${dayText(d.resultsTo)}. ` : ''}${d.missing} ${d.missing === 1 ? 'match has' : 'matches have'} been played since.` : null;

const Side: React.FC<{ name: string; own: boolean; end?: boolean }> = ({ name, own, end }) => (
  <span className={cn('min-w-0 [overflow-wrap:anywhere]', own ? WIDGET_VALUE : WIDGET_BODY, end && 'text-right')}>{name}</span>
);

const MatchRow: React.FC<{ match: SportsMatch; team?: string }> = ({ match: m, team }) => (
  <li className="grid grid-cols-[minmax(0,1fr)_4.75rem_minmax(0,1fr)] items-center gap-x-2 py-1.5">
    <Side name={m.home} own={m.home === team} end />
    <span className="text-center">
      {m.score ? (
        <>
          <span className={cn('block', WIDGET_VALUE)}>{score(m)}</span>
          {m.halfTime ? <span className={cn('block', WIDGET_CAPTION)}>{`half ${m.halfTime[0]}\u2013${m.halfTime[1]}`}</span> : null}
        </>
      ) : m.state === 'postponed' ? (
        <span className={cn(WIDGET_CAPTION_SIZE, TONE_TEXT.warning)}>Postponed</span>
      ) : m.state === 'missing' ? (
        <span className={WIDGET_CAPTION}>No result yet</span>
      ) : (
        <span className={WIDGET_LABEL}>{m.at ? clockText(m.at) : 'Not set'}</span>
      )}
    </span>
    <Side name={m.away} own={m.away === team} />
  </li>
);

/** Matches under their day, in the order they came. */
const Days: React.FC<{ matches: readonly SportsMatch[]; team?: string; now: number; label: string }> = ({ matches, team, now, label }) => {
  const days = matches.reduce<{ name: string; round?: string; list: SportsMatch[] }[]>((all, m) => {
    const name = day(m, now);
    const last = all[all.length - 1];
    if (last?.name === name) last.list.push(m);
    else all.push({ name, round: m.round, list: [m] });
    return all;
  }, []);
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-3">
      {days.map((d) => (
        <section key={d.name}>
          <h4 className={cn('m-0 flex flex-wrap items-baseline justify-between gap-x-3', WIDGET_LABEL)}>
            <span>{d.name}</span>
            {d.round && d.list.every((m) => m.round === d.round) ? <span className={WIDGET_CAPTION}>{d.round}</span> : null}
          </h4>
          <ul className="m-0 list-none divide-y divide-[var(--ds-hairline-soft)] p-0">
            {d.list.map((m) => <MatchRow key={`${m.date}:${m.home}:${m.away}`} match={m} team={team} />)}
          </ul>
        </section>
      ))}
    </div>
  );
};

const WIDE = 'hidden [@container_glance_(min-width:26rem)]:table-cell';
const Table: React.FC<{ rows: readonly SportsTableRow[]; team?: string; league: string; onTeam?: (team: string) => void }> = ({ rows, team, league, onTeam }) => (
  <Glance>
    <table className="w-full border-collapse">
      <caption className="sr-only">{`${league} table`}</caption>
      <thead>
        <tr className={cn('text-right', WIDGET_CAPTION)}>
          <th scope="col" className="w-7 py-1 text-left font-normal"><span className="sr-only">Place</span></th>
          <th scope="col" className="py-1 text-left font-normal">Club</th>
          <th scope="col" className="w-9 py-1 font-normal"><abbr title="Played" className="no-underline">Pl</abbr></th>
          <th scope="col" className={cn(WIDE, 'w-9 py-1 font-normal')}><abbr title="Won" className="no-underline">W</abbr></th>
          <th scope="col" className={cn(WIDE, 'w-9 py-1 font-normal')}><abbr title="Drawn" className="no-underline">D</abbr></th>
          <th scope="col" className={cn(WIDE, 'w-9 py-1 font-normal')}><abbr title="Lost" className="no-underline">L</abbr></th>
          <th scope="col" className={cn(WIDE, 'w-14 py-1 font-normal')}>Goals</th>
          <th scope="col" className="w-10 py-1 font-normal"><abbr title="Goal difference" className="no-underline">+/-</abbr></th>
          <th scope="col" className="w-12 py-1 font-normal">Points</th>
          {rows.some((r) => r.form?.length) ? <th scope="col" className={cn(WIDE, 'w-20 py-1 font-normal')}>Last five</th> : null}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => {
          const own = r.team === team;
          const diff = r.scored - r.conceded;
          const cell = cn('py-1.5 text-right tabular-nums', WIDGET_BODY);
          return (
            <tr key={r.team} aria-current={own || undefined} className={cn('border-t border-[var(--ds-hairline-soft)] can-hover:hover:bg-[var(--ds-hover)]', TRANSITION, own && 'bg-[var(--ds-hover)]')}>
              <td className={cn('py-1.5 tabular-nums', WIDGET_LABEL)}>{i + 1}</td>
              <th scope="row" className={cn('py-1.5 text-left', own ? WIDGET_VALUE : cn(WIDGET_BODY, 'font-normal'))}>
                {onTeam ? <button type="button" onClick={() => onTeam(r.team)} className={cn('min-w-0 text-left underline decoration-transparent underline-offset-4 can-hover:hover:decoration-current coarse:min-h-11', RADIUS_CONTROL, FOCUS_RING)}>{r.team}<span className="sr-only">, show its matches</span></button> : r.team}
              </th>
              <td className={cell}>{r.played}</td>
              <td className={cn(WIDE, cell)}>{r.won}</td>
              <td className={cn(WIDE, cell)}>{r.drawn}</td>
              <td className={cn(WIDE, cell)}>{r.lost}</td>
              <td className={cn(WIDE, cell)}>{`${r.scored}:${r.conceded}`}</td>
              <td className={cell}>{diff > 0 ? `+${diff}` : diff}</td>
              <td className={cn('py-1.5 text-right', WIDGET_VALUE)}>{r.points}</td>
              {rows.some((x) => x.form?.length) ? <td className={cn(WIDE, 'py-1.5 text-right')}>{r.form ? <FormDots form={r.form} /> : null}</td> : null}
            </tr>
          );
        })}
      </tbody>
    </table>
  </Glance>
);

export const SportsBoardCard: React.FC<{ data: SportsBoardArtifact }> = ({ data }) => {
  const compact = useCompact();
  const { showAll } = useCardFrame();
  const live = useLiveData();
  const now = useNow(60_000);
  const { ask, said } = useAskChat();
  const [view, setView] = useWidgetView<View>('view', data.upcoming?.length ? 'ahead' : 'results');
  const run = useMemo(() => runFrom({ ...data, results: data.results ?? [] }), [data]);
  const today = Math.floor(now / 3_600_000) * 3_600_000;
  const words = useCallback((s: SportsSeasonStep) => stepWords(s, today), [today]);
  const upcoming = data.upcoming ?? [];
  const results = data.results ?? [];
  const table = data.table ?? [];
  if (!upcoming.length && !results.length && !table.length) return null;

  const place = data.team ? table.findIndex((r) => r.team === data.team) : -1;
  const missing = gap(data);
  const streak = streakOf(run);
  const left = data.left ?? upcoming.length;
  const next = upcoming.find((m) => m.state === 'ahead');
  const rival = next && data.team ? (next.home === data.team ? next.away : next.home) : null;
  const met = rival ? run.filter((s) => s.other === rival) : [];
  const latest = missing ? (
    <span className="inline-flex flex-wrap items-center gap-x-2">
      <Button size="sm" variant="outline" onClick={() => ask(`Find the latest ${data.team ?? data.league} results on ${data.official.name}`)}>Find the latest results</Button>
      {said ? <span className={WIDGET_CAPTION}>{said}</span> : null}
    </span>
  ) : null;

  if (compact) {
    const last = results[0];
    const facts: GlanceFact[] = data.team
      ? [
          ...upcoming.slice(1, 3).map((m, i) => ({ id: `next-${i}`, label: i ? 'And then' : 'After that', value: m.home === data.team ? m.away : `at ${m.home}`, note: when(m, now) })),
          ...(last ? [{ id: 'last', label: 'Last result', value: outcome(last, data.team), note: day(last, now) }] : []),
          ...(place >= 0 ? [{ id: 'place', label: 'In the table', value: ordinal(place + 1), note: `${table[place].points} points from ${table[place].played}` }] : [])
        ]
      : [
          ...upcoming.slice(1, 3).map((m, i) => ({ id: `next-${i}`, label: when(m, now), value: `${m.home} v ${m.away}` })),
          ...(last ? [{ id: 'last', label: 'Last result', value: `${last.home} ${score(last)} ${last.away}`, note: day(last, now) }] : []),
          ...(table[0] ? [{ id: 'top', label: 'Top of the table', value: table[0].team, note: `${table[0].points} points from ${table[0].played}` }] : [])
        ];
    if (run.length > 1 && data.team)
      return (
        <Surface tone="plain">
          <SurfaceBody>
            <LinkGroup>
              <div className="grid gap-2">
                <PeekLine>{matchSentence(data, now)}</PeekLine>
                <SeasonStrip run={run} left={left} words={words} label={`${data.team}, match by match`} />
                <p className={cn('m-0', WIDGET_BODY)}>
                  {[place >= 0 ? `${ordinal(place + 1)} with ${table[place].points} points.` : null, streak ? `${streak}.` : last ? `Last time: ${midSentence(outcome(last, data.team).replace(/^./, (c) => c.toLowerCase()))}.` : null, met.length ? metWords(met[met.length - 1], now) : null].filter(Boolean).join(' ')}
                </p>
                {missing ? <p className={cn('m-0', WIDGET_LABEL)}>{missing} <QuietLink href={data.official.url}>{`Latest on ${data.official.name}`}</QuietLink></p> : null}
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <GlanceMeta items={[data.league, data.season, ...readItems(data.source, now)]} />
                  {showAll ? <Button size="sm" variant="ghost" onClick={showAll} className="-mx-3">{table.length ? 'Matches and table' : 'All matches'}</Button> : null}
                </div>
              </div>
            </LinkGroup>
          </SurfaceBody>
        </Surface>
      );
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <SurfaceTitle>{data.team ?? data.league}</SurfaceTitle>
          <GlanceGrid className="mt-1" say={matchSentence(data, now)} facts={facts} most={4} />
          {missing ? <p className={cn('m-0 mt-2', WIDGET_LABEL)}>{missing} <QuietLink href={data.official.url}>{`Latest on ${data.official.name}`}</QuietLink></p> : null}
          <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <GlanceMeta items={[data.team ? data.league : null, data.season, ...readItems(data.source, now)]} />
            {showAll ? <Button size="sm" variant="ghost" onClick={showAll} className="-mx-3">{table.length ? 'Matches and table' : 'All matches'}</Button> : null}
          </div>
        </SurfaceBody>
      </Surface>
    );
  }

  const views: { value: View; label: string }[] = [
    ...(upcoming.length ? [{ value: 'ahead' as const, label: 'Ahead' }] : []),
    ...(results.length ? [{ value: 'results' as const, label: 'Results' }] : []),
    ...(table.length ? [{ value: 'table' as const, label: 'Table' }] : [])
  ];
  const shown = views.some((v) => v.value === view) ? view : views[0].value;
  const openTeam = live.canRefresh
    ? (team: string) => {
        setView('ahead');
        void live.refresh({ team, want: 'fixtures' });
      }
    : undefined;

  return (
    <Surface
      header={
        <>
          <SurfaceTitle>{data.team ? `${data.team} in the ${data.league}` : data.league}</SurfaceTitle>
          <GlanceMeta items={[data.season, place >= 0 ? `${ordinal(place + 1)}, ${table[place].points} points` : null]} />
        </>
      }
      right={data.team && live.canRefresh ? <Button size="sm" variant="ghost" loading={live.refreshing && live.patch?.team === ''} onClick={() => void live.refresh({ team: '', competition: data.league })}>Whole league</Button> : undefined}
      footer={<ReadLine source={data.source} more={[<QuietLink key="official" href={data.official.url}>{data.official.name}</QuietLink>]} />}
    >
      <SurfaceBody className="flex flex-col gap-3">
        {run.length > 1 && data.team ? (
          <LinkGroup className="flex flex-col gap-3">
            <div>
              <PeekLine>{matchSentence(data, now)}</PeekLine>
              {streak || met.length ? <p className={cn('m-0', WIDGET_LABEL)}>{[streak ? `${streak}.` : null, met.length ? metWords(met[met.length - 1], now) : null].filter(Boolean).join(' ')}</p> : null}
            </div>
            <SeasonStrip tall run={run} left={left} clubs={data.clubs} words={words} label={`${data.team}, match by match`} />
          </LinkGroup>
        ) : <p className={cn('m-0', WIDGET_BODY)}>{matchSentence(data, now)}</p>}
        {views.length > 1 ? <Segmented<View> size="sm" label="What to show" value={shown} onChange={setView} options={views} /> : null}
        {missing && shown !== 'ahead' ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <p className={cn('m-0', WIDGET_LABEL)}>{missing}</p>
            {latest}
          </div>
        ) : null}
        {shown === 'ahead' ? <Days label="Matches ahead" matches={upcoming} team={data.team} now={now} /> : null}
        {shown === 'results' ? <Days label="Results" matches={results} team={data.team} now={now} /> : null}
        {shown === 'table' ? <Table rows={table} team={data.team} league={data.league} onTeam={openTeam} /> : null}
        {shown === 'table' ? <p className={cn('m-0', WIDGET_CAPTION)}>Worked out from the results here. Clubs level on points are sorted by goal difference; the league may use another rule.</p> : null}
      </SurfaceBody>
    </Surface>
  );
};
