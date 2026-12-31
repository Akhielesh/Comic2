// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DepartureBoardArtifact, LaunchScheduleArtifact, RocketLaunch, ScreenTitleArtifact, SportsBoardArtifact, TransitDeparture } from '../../../apiTypes';
import { roughSpan } from '../../../server/src/ai/tools/launches';
import { DensityProvider, LiveDataContext, type LiveDataApi } from './kit';
import { DepartureBoardCard, howItRuns } from './DepartureBoardCard';
import { launchReach, railOf } from './LaunchRail';
import { LaunchScheduleCard, launchState, launchTime } from './LaunchScheduleCard';
import { ScreenTitleCard, titleSentence } from './ScreenTitleCard';
import { SportsBoardCard, matchSentence, ordinal, outcome } from './SportsBoardCard';
import { streakOf } from './SeasonStrip';
import { spanText } from './liveWords';

const NOW = Date.parse('2027-01-05T12:00:00Z');
const at = (minutes: number) => new Date(NOW + minutes * 60_000).toISOString();
const source = { name: 'Sample source', url: 'https://example.com/', at: at(-1), note: 'A credit' };

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const show = (node: React.ReactNode, { compact = false, live }: { compact?: boolean; live?: Partial<LiveDataApi> } = {}) =>
  render(
    <LiveDataContext.Provider value={{ canRefresh: !!live, refreshing: false, refresh: async () => undefined, ...live }}>
      <DensityProvider value={compact ? 'compact' : 'detailed'}>{node}</DensityProvider>
    </LiveDataContext.Provider>
  );
const heard = (name: string) => {
  const texts: string[] = [];
  const listen = (e: Event) => void texts.push((e as CustomEvent<{ text: string }>).detail.text);
  window.addEventListener(name, listen);
  return { texts, stop: () => window.removeEventListener(name, listen) };
};

describe('words', () => {
  it('a span has the two parts that matter', () => {
    expect([12 * 86_400_000, 2 * 86_400_000 + 4 * 3_600_000, 3 * 3_600_000 + 12 * 60_000, 725_000, 40_000].map(spanText)).toEqual(['12 days', '2 days 4 h', '3 h 12 min', '12 min 05 s', '40 s']);
  });
  it('a place in a table', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd']);
  });
});

describe('LaunchScheduleCard', () => {
  const launch = (o: Partial<RocketLaunch>): RocketLaunch => ({ id: o.name ?? 'a', name: 'Relay 7', rocket: 'Meridian 4', at: at(125), known: 'minute', state: 'go', place: 'Sample Point', ...o });
  const data = (launches: RocketLaunch[], o: Partial<LaunchScheduleArtifact> = {}): LaunchScheduleArtifact => ({ when: 'upcoming', launches, source, ...o });

  it('counts down to the next one, by the second in the last hour', () => {
    show(<LaunchScheduleCard data={data([launch({ at: at(10) })])} />);
    expect(screen.getByRole('timer').textContent).toBe('10 min 00 s');
    act(() => void vi.advanceTimersByTime(2000));
    expect(screen.getByRole('timer').textContent).toBe('9 min 58 s');
  });

  it('never counts to a time that is not known, is on hold, or has passed', () => {
    for (const l of [launch({ known: 'day' }), launch({ state: 'hold' }), launch({ at: at(-5) })]) {
      show(<LaunchScheduleCard data={data([l])} />, { compact: true });
      expect(screen.queryByRole('timer')).toBeNull();
      cleanup();
    }
    expect(launchState(launch({ at: at(-5) }), NOW).words).toBe('The planned time has passed');
    expect(launchTime(launch({ known: 'day', at: '2027-01-09T00:00:00Z' }), NOW)).toMatch(/9.*hour not set/);
    expect(launchTime(launch({ known: 'month', at: '2027-03-01T00:00:00Z' }), NOW)).toBe('In March 2027, day not set');
  });

  it('opens the details of the one that is picked, with its picture only beside its credit', () => {
    show(<LaunchScheduleCard data={data([launch({}), launch({ name: 'Lighthouse 12', at: at(3000), about: 'Looks at the sea.', image: { url: 'https://example.com/a.jpg', credit: 'A. Maker' }, watchUrl: 'https://example.com/watch' })])} />);
    expect(screen.queryByText('Looks at the sea.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Lighthouse 12/ }));
    expect(screen.getByText('Looks at the sea.')).toBeTruthy();
    expect(screen.getByText('Picture: A. Maker')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Broadcast page/ }).getAttribute('href')).toBe('https://example.com/watch');
  });

  it('draws each launch as wide as its time is unsure, in the order it comes', () => {
    const days = (l: RocketLaunch) => launchReach(l).map((t) => (t - NOW) / 86_400_000);
    expect(days(launch({ at: at(1440) }))).toEqual([1, 1]);
    expect(launchReach(launch({ known: 'day', at: '2027-01-09T07:00:00Z' })).map((t) => new Date(t).toISOString().slice(0, 10))).toEqual(['2027-01-09', '2027-01-10']);
    expect(launchReach(launch({ known: 'month', at: '2027-03-31T00:00:00Z' })).map((t) => new Date(t).toISOString().slice(0, 10))).toEqual(['2027-03-01', '2027-04-01']);
    expect(days(launch({ known: 'later', at: '2027-01-12T12:00:00Z', span: 'in the week of 2027-01-12' }))).toEqual([7, 14]);
    expect(launchReach(launch({ known: 'later', at: '2029-12-31T00:00:00Z' })).map((t) => new Date(t).toISOString().slice(0, 10))).toEqual(['2029-01-01', '2030-01-01']);
    const { marks, ticks, lanes } = railOf([launch({ name: 'far', known: 'month', at: '2027-03-01T00:00:00Z' }), launch({ name: 'soon' }), launch({ name: 'same time' })], NOW, false, 600);
    expect(marks.map((m) => m.launch.name)).toEqual(['soon', 'same time', 'far']);
    expect(marks.map((m) => m.lane)).toEqual([0, 1, 0]);
    expect(lanes).toBe(2);
    expect(marks[2].to).toBeCloseTo(1);
    expect(marks[2].to - marks[2].from).toBeGreaterThan(marks[0].to - marks[0].from);
    expect(ticks.map((t) => t.word)).toContain('a week');
  });

  it('reads as a sentence for every stretch the source can name, at the start of a line and inside one', () => {
    // The words are the ones the launch tool makes itself, so a new form there shows up here.
    const said = (precision: string, day: string) => {
      const span = roughSpan(precision, day)?.words;
      const l = launch({ name: 'Relay 9', known: 'later', at: `${day}T00:00:00Z`, ...(span ? { span } : {}) });
      const { container } = show(<LaunchScheduleCard data={data([launch({}), l])} />, { compact: true });
      const line = [...container.querySelectorAll('p')].find((p) => p.textContent!.startsWith('Then: '))!.textContent;
      cleanup();
      return [launchTime(l, NOW), line];
    };
    expect(said('Week', '2027-01-06')).toEqual(['In the week of January 6', 'Then: Relay 9, in the week of January 6']);
    expect(said('Week', '2028-01-05')).toEqual(['In the week of January 5, 2028', 'Then: Relay 9, in the week of January 5, 2028']);
    expect(said('Quarter 1', '2027-03-31')).toEqual(['Some time from January to March 2027', 'Then: Relay 9, some time from January to March 2027']);
    expect(said('Half 2', '2027-12-31')).toEqual(['Some time from July to December 2027', 'Then: Relay 9, some time from July to December 2027']);
    expect(said('Year', '2027-12-31')).toEqual(['Some time in 2027', 'Then: Relay 9, some time in 2027']);
    // Only a decade or a year of accounts is known: the day that came with it is its last one, not its first.
    expect(said('Decade', '2029-12-31')).toEqual(['About 2029, date not set', 'Then: Relay 9, about 2029, date not set']);
    expect(launchTime(launch({ known: 'day', at: '2027-01-06T07:00:00Z' }), NOW)).toBe('Tomorrow, hour not set');
  });

  it('says a rough stretch in words, why one is on hold, and the chance the weather gives it', () => {
    expect(launchTime(launch({ known: 'later', span: 'some time from January to March 2027' }), NOW)).toBe('Some time from January to March 2027');
    show(<LaunchScheduleCard data={data([launch({ state: 'hold', reason: 'A valve is being replaced.', weatherChance: 70 })])} />);
    expect(screen.getByText(/On hold: A valve is being replaced/)).toBeTruthy();
    expect(screen.getByText('70% likely good enough')).toBeTruthy();
  });

  it('reads the flown ones in place, and puts a calendar request in the message box', () => {
    const refresh = vi.fn(async () => undefined);
    const box = heard('dreamstream:compose');
    show(<LaunchScheduleCard data={data([launch({})])} />, { live: { canRefresh: true, refresh } });
    fireEvent.click(screen.getByRole('radio', { name: 'Flown' }));
    expect(refresh).toHaveBeenCalledWith({ when: 'recent' });
    fireEvent.click(screen.getByRole('button', { name: 'Add to my calendar' }));
    expect(box.texts[0]).toContain('Meridian 4: Relay 7 to my calendar: 2027-01-05 14:05 UTC');
    box.stop();
  });
});

describe('SportsBoardCard', () => {
  const data: SportsBoardArtifact = {
    league: 'Sample League', season: '2026 to 2027', team: 'Riverside', missing: 3, resultsTo: '2026-12-20',
    upcoming: [{ date: '2027-01-06', at: at(1440), home: 'Harbour Town', away: 'Riverside', state: 'ahead' }],
    results: [{ date: '2026-12-20', home: 'Riverside', away: 'Old Mill', score: [2, 1], state: 'played' }],
    table: [{ team: 'Old Mill', played: 2, won: 2, drawn: 0, lost: 0, scored: 4, conceded: 1, points: 6 }, { team: 'Riverside', played: 2, won: 1, drawn: 0, lost: 1, scored: 3, conceded: 3, points: 3 }],
    official: { name: 'league.example', url: 'https://league.example/' }, source
  };

  it('says the next match and the last result from the side of the club', () => {
    expect(matchSentence(data, NOW)).toMatch(/^Riverside play at Harbour Town, tomorrow at /);
    expect(outcome(data.results[0], 'Riverside')).toBe('Won 2\u20131 against Old Mill');
    expect(outcome(data.results[0], 'Old Mill')).toBe('Lost 1\u20132 at Riverside');
  });

  it('says up to when it has results, in both sizes, and offers to find the rest', () => {
    show(<SportsBoardCard data={data} />, { compact: true });
    expect(screen.getByText(/3 matches have been played since/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Latest on league.example' })).toBeTruthy();
    cleanup();
    const sent = heard('dreamstream:send');
    show(<SportsBoardCard data={data} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Results' }));
    fireEvent.click(screen.getByRole('button', { name: 'Find the latest results' }));
    expect(sent.texts).toEqual(['Find the latest Riverside results on league.example']);
    sent.stop();
  });

  it('draws the season match by match and says what each one was, also when it is only read', () => {
    const run = [[0, 2], [1, 1], [3, 1], [2, 0], [1, 0]].map(([own, their], i) => ({ date: `2026-12-0${i + 1}`, home: i % 2 === 0, other: i ? 'Old Mill' : 'Harbour Town', score: [own, their] as [number, number], points: 0, place: 3 }));
    expect(streakOf(run)).toBe('Won the last 3');
    expect(streakOf(run.slice(0, 3))).toBeNull();
    expect(streakOf([...run.slice(1), { ...run[1] }])).toBe('Unbeaten in 5');
    const { container } = show(<SportsBoardCard data={{ ...data, run, left: 9 }} />, { compact: true });
    expect([...container.querySelectorAll('[data-went]')].map((e) => e.getAttribute('data-went'))).toEqual(['lost', 'drawn', 'won', 'won', 'won']);
    expect(document.body.textContent).toContain('2nd with 3 points. Won the last 3. Against Harbour Town this season: lost 0\u20132 at home');
    const strip = screen.getByRole('slider', { name: 'Riverside, match by match' });
    fireEvent.keyDown(strip, { key: 'Home' });
    expect(strip.getAttribute('aria-valuetext')).toMatch(/lost 0\u20132 against Harbour Town, 3rd after it$/);
  });

  it('opens the matches of a club in the table', () => {
    const refresh = vi.fn(async () => undefined);
    show(<SportsBoardCard data={data} />, { live: { canRefresh: true, refresh } });
    fireEvent.click(screen.getByRole('radio', { name: 'Table' }));
    const table = screen.getByRole('table', { name: 'Sample League table' });
    fireEvent.click(within(table).getByRole('button', { name: /Old Mill/ }));
    expect(refresh).toHaveBeenCalledWith({ team: 'Old Mill', want: 'fixtures' });
  });
});

describe('ScreenTitleCard', () => {
  const series: ScreenTitleArtifact = { kind: 'series', title: 'The Tide Office', years: '2024', genres: ['Drama'], status: 'Still running', next: { season: 3, number: 4, name: 'Slack water', at: '2027-01-08' }, seasons: [{ number: 1, episodes: 8 }, { number: 2, episodes: 6 }], links: [], source };

  it('says when the next episode is, and stops saying it once that day is over', () => {
    expect(titleSentence(series, NOW)).toMatch(/^The next episode, “Slack water”, is on .*8.*\.$/);
    expect(titleSentence({ ...series, next: { season: 3, at: '2027-01-05' } }, NOW)).toBe('The next episode is today.');
    expect(titleSentence(series, NOW + 10 * 86_400_000)).toBe('Still running. No date is known for the next episode.');
    expect(titleSentence({ ...series, next: undefined, status: 'Ended', last: { season: 2, at: '2026-03-01' } }, NOW)).toBe('It ended in 2026 after 2 seasons.');
  });

  it('a film: who made it and how long it is, and a question about cinema times that waits for a place', () => {
    const film: ScreenTitleArtifact = { kind: 'film', title: 'Paper Lighthouse', years: '2019', genres: ['Animated'], minutes: 96, by: ['Ada Brook'], cast: [{ name: 'Mara Linde', as: 'The keeper' }], links: [{ label: 'On Wikipedia', url: 'https://example.com/w' }], source };
    expect(titleSentence(film, NOW)).toBe('A 2019 animated film by Ada Brook, 1 h 36 min long.');
    expect(titleSentence({ ...film, years: undefined, by: undefined, minutes: undefined }, NOW)).toBe('An animated film.');
    const box = heard('dreamstream:compose');
    show(<ScreenTitleCard data={film} />);
    expect(screen.getByText('The keeper')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cinema times' }));
    expect(box.texts).toEqual(['When is Paper Lighthouse (2019) showing in the cinema near ']);
    box.stop();
  });
});

describe('DepartureBoardCard', () => {
  const leave = (minutes: number, line: string, o: Partial<TransitDeparture> = {}): TransitDeparture => ({ line, mode: 'train', to: 'Old Mill', planned: at(minutes), ...o });
  const board = (departures: TransitDeparture[], o: Partial<DepartureBoardArtifact> = {}): DepartureBoardArtifact => ({ station: 'Harbour Central', tz: 'Europe/Zurich', departures, source, ...o });

  it('only says "on time" when the operator reports it', () => {
    expect(howItRuns(leave(5, 'S1'))).toBeNull();
    expect(howItRuns(leave(5, 'S1', { expected: at(5) }))?.words).toBe('On time');
    expect(howItRuns(leave(5, 'S1', { expected: at(9) }))?.words).toBe('4 min late');
    expect(howItRuns(leave(5, 'S1', { cancelled: true }))?.words).toBe('Cancelled');
  });

  it('shows station time, skips a cancelled one in the sentence, and drops what has left', () => {
    show(<DepartureBoardCard data={board([leave(2, 'S1', { cancelled: true }), leave(4, 'S2', { platform: '7' })])} />);
    expect(screen.getByText(/The next is the S2 to Old Mill at (13:04|1:04\sPM) from platform 7\./)).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    act(() => void vi.advanceTimersByTime(3 * 60_000));
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });

  it('never reads by itself: an old board says so and offers to', () => {
    const refresh = vi.fn(async () => undefined);
    show(<DepartureBoardCard data={board([leave(40, 'S1')])} />, { live: { canRefresh: true, refresh } });
    act(() => void vi.advanceTimersByTime(10 * 60_000));
    expect(refresh).not.toHaveBeenCalled();
    expect(screen.getByText(/This board is 11 min old/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Read the board again' }));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('narrows to one kind of transport, and changes to another stop in place', () => {
    const refresh = vi.fn(async () => undefined);
    show(<DepartureBoardCard data={board([leave(4, 'S2'), leave(6, '11', { mode: 'tram' })], { others: ['Harbour West'] })} />, { live: { canRefresh: true, refresh } });
    fireEvent.click(screen.getByRole('radio', { name: 'Trams' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Harbour West' }));
    expect(refresh).toHaveBeenCalledWith({ station: 'Harbour West', to: '' });
  });
});
