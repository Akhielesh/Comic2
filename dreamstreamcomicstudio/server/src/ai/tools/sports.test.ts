// @vitest-environment node
// Shape: openfootball/football.json, {name, matches:[{round,date,time?,team1,team2,score?:{ht,ft},status?}]}.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SportsBoardArtifact } from '../../../../apiTypes.js';

const web = vi.hoisted(() => ({ webSearch: vi.fn(), readArticle: vi.fn() }));
vi.mock('./search.js', async (original) => ({ ...(await original<object>()), webSearch: web.webSearch }));
vi.mock('./readArticle.js', async (original) => ({ ...(await original<object>()), readArticle: web.readArticle }));

import { __resetProviderUsage } from '../../lib/providerUsage.js';
import { __resetSports, clubIn, formOf, leagueIn, readMatch, sportsMatchesTool, runOf, tableOf } from './sports.js';

const NOW = Date.parse('2026-11-10T12:00:00Z');
const m = (date: string, team1: string, team2: string, ft?: [number, number], time: string | undefined = '15:00', extra = {}) => ({ round: 'Matchday 3', date, ...(time ? { time } : {}), team1, team2, ...(ft ? { score: { ht: [0, 0], ft } } : {}), ...extra });
const PLAYED = [m('2026-11-07', 'Alpha FC', 'Beta United FC', [2, 1]), m('2026-11-08', 'Gamma City AFC', 'Alpha FC', [0, 0])];
const AHEAD = [m('2026-11-21', 'Beta United FC', 'Alpha FC'), m('2026-12-05', 'Alpha FC', 'Gamma City AFC', undefined, '')];

let files: Record<string, unknown>;
let paths: string[];
beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  __resetSports();
  __resetProviderUsage();
  paths = [];
  files = { '2026-27/en.1.json': { matches: [...PLAYED, ...AHEAD] } };
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const path = new URL(input).pathname.split('/master/')[1];
    paths.push(path);
    return files[path] ? new Response(JSON.stringify(files[path]), { status: 200 }) : new Response('404: Not Found', { status: 404 });
  }));
  web.webSearch.mockReset().mockResolvedValue({ results: [{ title: 'Scores', url: 'https://www.nba.com/games', snippet: 'Games of the day' }], provider: 'x', tried: [], status: 'ok' });
  web.readArticle.mockReset().mockResolvedValue({ ok: true, title: 'Games', resolvedUrl: 'https://www.nba.com/games', blocks: [{ type: 'p', text: 'Red Team 101, Blue Team 99' }] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const boardOf = (out: { artifacts?: { data: unknown }[] }) => out.artifacts![0].data as SportsBoardArtifact;

describe('readMatch', () => {
  it('turns the clock of the league into an instant, summer and winter', () => {
    expect(readMatch(m('2026-08-22', 'A', 'B'), 'Europe/London', 0)?.at).toBe('2026-08-22T14:00:00.000Z');
    expect(readMatch(m('2026-12-05', 'A', 'B'), 'Europe/London', 0)?.at).toBe('2026-12-05T15:00:00.000Z');
  });
  it('tells a match that is ahead from one whose result is not known here', () => {
    const state = (date: string, time?: string) => readMatch({ date, time, team1: 'A', team2: 'B' }, 'Europe/London', NOW)?.state;
    expect(state('2026-11-10', '15:00')).toBe('ahead');
    expect(state('2026-11-10')).toBe('ahead');
    expect(state('2026-11-09', '15:00')).toBe('missing');
  });
});

it('tableOf counts points, then goal difference', () => {
  const rows = tableOf(PLAYED.map((x) => readMatch(x, 'Europe/London', NOW)!));
  expect(rows.map((r) => [r.team, r.points, r.scored - r.conceded])).toEqual([['Alpha FC', 4, 1], ['Gamma City AFC', 1, 0], ['Beta United FC', 0, -1]]);
});

it('runOf tells a season from one side: score, points and the place that evening', () => {
  const played = PLAYED.map((x) => readMatch(x, 'Europe/London', NOW)!);
  expect(runOf(played, 'Alpha FC', true)).toEqual([
    { date: '2026-11-07', home: true, other: 'Beta United FC', score: [2, 1], points: 3, place: 1 },
    { date: '2026-11-08', home: false, other: 'Gamma City AFC', score: [0, 0], points: 4, place: 1 }
  ]);
  // Without every result the place would be a guess.
  expect(runOf(played, 'Beta United FC', false)).toEqual([{ date: '2026-11-07', home: false, other: 'Alpha FC', score: [1, 2], points: 0 }]);
  expect(formOf(played, 'Alpha FC')).toEqual(['won', 'drawn']);
});

it('clubIn knows what fans say and never guesses between two', () => {
  const teams = ['Manchester United FC', 'Manchester City FC', 'FC Bayern München', 'FC Barcelona', 'RCD Espanyol de Barcelona', 'AC Milan', 'FC Internazionale Milano'];
  expect(['Man Utd', 'bayern munich', 'Barcelona', 'Inter'].map((t) => clubIn(teams, t))).toEqual(['Manchester United FC', 'FC Bayern München', 'FC Barcelona', 'FC Internazionale Milano']);
  expect(clubIn(teams, 'Manchester')).toBeNull();
});

describe('leagueIn', () => {
  it.each([
    ['Premier League', 'en.1'], ['English Premier League 2026/27', 'en.1'], ['the Premier League (England)', 'en.1'], ['EPL', 'en.1'], ['Premier League football', 'en.1'], ['EFL Championship', 'en.2'], ['championship', 'en.2'],
    ['Bundesliga', 'de.1'], ['1. Bundesliga', 'de.1'], ['German football league', 'de.1'], ['LaLiga', 'es.1'], ['Primera División de España', 'es.1'], ['Spanish Primera División', 'es.1'], ['Serie A', 'it.1'], ['Italian Serie A table', 'it.1'],
    ['Ligue 1', 'fr.1'], ['Dutch Eredivisie', 'nl.1'], ['Liga Portugal', 'pt.1'], ['Portuguese league', 'pt.1']
  ])('%s', (asked, id) => expect(leagueIn(asked)?.id).toBe(id));

  it.each([
    'Indian Premier League', 'Scottish Premier League', 'Egyptian Premier League', 'Premier League 2', 'English League One', 'English Football League', 'England', 'England national team', "Women's Super League", 'Premier League women',
    '2. Bundesliga', 'Austrian Bundesliga', 'Frauen-Bundesliga', 'Handball-Bundesliga', 'Basketball Bundesliga', 'Campeonato Brasileiro Serie A', 'Serie B', 'French Ligue 2', 'Coupe de France', 'Primera División',
    'World Snooker Championship', 'PDC World Darts Championship', 'African Nations Championship', 'Scottish Championship', 'Copa del Rey', 'Liga', 'Eredivisie Vrouwen', 'Liga MX', 'German Cup'
  ])('is none of the eight: %s', (asked) => expect(leagueIn(asked)).toBeUndefined());
});

describe('sports_matches', () => {
  it('another country, tier or sport gets its own page, never a card of the big league', async () => {
    for (const competition of ['Indian Premier League', '2. Bundesliga', "Women's Super League", 'PDC World Darts Championship', 'Rugby World Cup']) {
      const out = await sportsMatchesTool.execute({ competition });
      expect(out.artifacts, competition).toBeUndefined();
    }
    expect(paths).toEqual([]);
    // Asked for by name on the page of the sport it belongs to.
    web.webSearch.mockResolvedValue({ results: [{ title: 'Football', url: 'https://www.fifa.com/x', snippet: '' }, { title: 'Rugby', url: 'https://www.world.rugby/x', snippet: '' }], provider: 'x', tried: [], status: 'ok' });
    web.readArticle.mockClear();
    await sportsMatchesTool.execute({ competition: 'Rugby World Cup' });
    expect(web.readArticle.mock.calls[0][0]).toBe('https://www.world.rugby/x');
  });

  it('shows what is ahead and the results of a club, with a table while the list is complete', async () => {
    const out = await sportsMatchesTool.execute({ competition: 'Premier League', team: 'Alpha' });
    expect(out.artifacts![0].type).toBe('sports_board');
    expect(boardOf(out)).toMatchObject({ league: 'Premier League', season: '2026/27', team: 'Alpha FC', missing: 0, resultsTo: '2026-11-08' });
    expect(boardOf(out).upcoming.map((x) => x.date)).toEqual(['2026-11-21', '2026-12-05']);
    expect(boardOf(out).upcoming[1]).not.toHaveProperty('at');
    expect(boardOf(out).table![0].team).toBe('Alpha FC');
    expect(web.webSearch).not.toHaveBeenCalled();
  });

  it('finds the league from the club alone', async () => {
    files = { ...files, '2026-27/de.1.json': { matches: [m('2026-11-21', 'SV Delta', 'FC Epsilon')] } };
    // The other leagues have no file here: a part that is away must not become "no such club".
    expect(await sportsMatchesTool.execute({ team: 'Epsilon' })).toMatchObject({ artifacts: [{ data: { league: 'Bundesliga', team: 'FC Epsilon' } }] });
    expect(await sportsMatchesTool.execute({ team: 'Zeta' })).toMatchObject({ failure: 'provider' });
  });

  it('says up to when it has results, shows no table then, and reads the official page for newer ones', async () => {
    files = { '2026-27/en.1.json': { matches: [...PLAYED, m('2026-11-09', 'Beta United FC', 'Gamma City AFC'), ...AHEAD] } };
    const ahead = await sportsMatchesTool.execute({ competition: 'Premier League' });
    expect(boardOf(ahead)).toMatchObject({ missing: 1 });
    expect(boardOf(ahead)).not.toHaveProperty('table');
    expect(ahead.content).toContain('no result yet for 1 match');
    expect(web.webSearch).not.toHaveBeenCalled();
    web.readArticle.mockResolvedValue({ ok: true, title: 'Results', resolvedUrl: 'https://www.premierleague.com/results', blocks: [{ type: 'p', text: 'Beta United 3-3 Gamma City' }] });
    web.webSearch.mockResolvedValue({ results: [{ title: 'Blog', url: 'https://blog.example/x', snippet: '' }, { title: 'Results', url: 'https://www.premierleague.com/results', snippet: '' }], provider: 'x', tried: [], status: 'ok' });
    const results = await sportsMatchesTool.execute({ competition: 'Premier League', want: 'results' });
    expect(web.readArticle.mock.calls[0][0]).toBe('https://www.premierleague.com/results');
    expect(results.content).toContain('Beta United 3-3 Gamma City');
    expect(results.citations![0].url).toBe('https://www.premierleague.com/results');
  });

  it('reads the official page for a sport it has no source for, and says when none can be opened', async () => {
    const out = await sportsMatchesTool.execute({ competition: 'NBA', want: 'results' });
    expect(paths).toEqual([]);
    expect(out.content).toContain('the official page on nba.com');
    expect(out.content).toContain('Red Team 101');
    web.readArticle.mockResolvedValue({ ok: false, blocks: [], access: 'refused' });
    const shut = await sportsMatchesTool.execute({ competition: 'NBA', want: 'results' });
    expect(shut.content).toContain('none could be opened');
    expect(shut.content).toContain('do not add facts from memory');
    web.webSearch.mockResolvedValue({ results: [], provider: 'none', tried: [], status: 'error' });
    expect(await sportsMatchesTool.execute({ competition: 'NBA' })).toMatchObject({ failure: 'provider' });
  });

  it('asks which league instead of reading them all', async () => {
    expect(await sportsMatchesTool.execute({ competition: 'football' })).toMatchObject({ failure: 'input' });
    expect(paths).toEqual([]);
    await sportsMatchesTool.execute({ competition: 'Copa del Rey', team: 'Alpha' });
    expect(web.webSearch.mock.calls[0][0]).toContain('Alpha Copa del Rey');
  });

  it('uses the last season while the new list is not there', async () => {
    vi.setSystemTime(Date.parse('2026-07-02T12:00:00Z'));
    files = { '2025-26/en.1.json': { matches: [m('2026-05-20', 'Alpha FC', 'Beta United FC', [1, 0])] } };
    expect(boardOf(await sportsMatchesTool.execute({ competition: 'Premier League' }))).toMatchObject({ season: '2025/26', resultsTo: '2026-05-20' });
  });

  it('a list that does not answer is not "no matches"', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('down', { status: 503 })));
    expect(await sportsMatchesTool.execute({ competition: 'Premier League' })).toMatchObject({ failure: 'provider', nextStep: { routes: [{ kind: 'retry_tool' }, { kind: 'send' }] } });
  });
});
