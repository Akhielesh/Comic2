// Football fixtures, results and tables, from openfootball (github.com/openfootball/football.json): a public-domain list
// kept by volunteers, so any product may use it. The scores services we found either forbid commercial use or do not say
// that it is allowed, so none of them is asked.
//
// What this list is good at is who plays whom, and when. Results reach it late, sometimes by months. The card says up to
// which day it has them, a match without one is never shown as unplayed, and for newer results, other leagues and other
// sports the league's own page is looked up and read (officialAnswer.ts).

import type { SportsBoardArtifact, SportsMatch, SportsSeasonStep, SportsTableRow } from '../../../../apiTypes.js';
import { zonedToUtc } from '../../../../shared/freeTime.js';
import { TtlCache } from '../../lib/cache.js';
import { failureKind, fetchJson } from './http.js';
import { readOfficial } from './officialAnswer.js';
import { notAnswered, notFound } from './sourceAnswers.js';
import type { ChatTool, ToolExecResult } from './types.js';

const FILES = 'https://raw.githubusercontent.com/openfootball/football.json/master';
const SOURCE = { name: 'openfootball', url: 'https://github.com/openfootball/football.json' };

export interface League {
  id: string;
  name: string;
  tz: string;
  /** Every way to write it, plain letters only. Any other word in the question makes it another competition. */
  names: readonly string[];
  /** Words for its country, which may stand next to the name and change nothing. */
  country: RegExp;
  official: { name: string; url: string };
}
export const LEAGUES: readonly League[] = [
  { id: 'en.1', name: 'Premier League', tz: 'Europe/London', names: ['premier league', 'epl', 'barclays premier league'], country: /\b(?:england|english)\b/g, official: { name: 'premierleague.com', url: 'https://www.premierleague.com/' } },
  { id: 'en.2', name: 'Championship', tz: 'Europe/London', names: ['championship', 'efl championship', 'sky bet championship', 'football league championship', 'championship efl'], country: /\b(?:england|english)\b/g, official: { name: 'efl.com', url: 'https://www.efl.com/' } },
  { id: 'de.1', name: 'Bundesliga', tz: 'Europe/Berlin', names: ['bundesliga', '1 bundesliga', 'first bundesliga'], country: /\b(?:germany|german|deutsche)\b/g, official: { name: 'bundesliga.com', url: 'https://www.bundesliga.com/' } },
  { id: 'es.1', name: 'La Liga', tz: 'Europe/Madrid', names: ['la liga', 'laliga', 'la liga ea sports', 'laliga ea sports', 'la liga santander', 'laliga santander'], country: /\b(?:spain|spanish|espana|espanola)\b/g, official: { name: 'laliga.com', url: 'https://www.laliga.com/' } },
  { id: 'it.1', name: 'Serie A', tz: 'Europe/Rome', names: ['serie a', 'serie a tim', 'serie a enilive', 'lega serie a'], country: /\b(?:italy|italian|italia|italiana)\b/g, official: { name: 'legaseriea.it', url: 'https://www.legaseriea.it/' } },
  { id: 'fr.1', name: 'Ligue 1', tz: 'Europe/Paris', names: ['ligue 1', 'ligue1', 'ligue 1 uber eats', 'ligue 1 mcdonald s'], country: /\b(?:france|french)\b/g, official: { name: 'ligue1.com', url: 'https://ligue1.com/' } },
  { id: 'nl.1', name: 'Eredivisie', tz: 'Europe/Amsterdam', names: ['eredivisie', 'vriendenloterij eredivisie'], country: /\b(?:netherlands|dutch|holland)\b/g, official: { name: 'eredivisie.nl', url: 'https://eredivisie.nl/' } },
  { id: 'pt.1', name: 'Primeira Liga', tz: 'Europe/Lisbon', names: ['primeira liga', 'liga portugal', 'liga portugal betclic', 'liga nos', 'liga'], country: /\b(?:portugal|portuguese)\b/g, official: { name: 'ligaportugal.pt', url: 'https://www.ligaportugal.pt/' } }
];
/** With its country, "the Spanish league" is its first one. England's is not here: its Football League is the second to fourth. */
const TOP_FLIGHT = /^(?:(?:football|soccer) league|league|top (?:division|flight|league)|first division|primera division(?: de)?|primeira divisao)$/;

/** The league these words name, and no other: "Indian Premier League", "2. Bundesliga" and "Ligue 1 women" name none of them. Pure. */
export const leagueIn = (asked: string): League | undefined => {
  const words = plain(asked)
    .replace(/\b(?:20)?\d\d (?:20)?\d\d\b|\b20\d\d\b/g, ' ')
    .replace(/\b(?:the|season|fixtures?|results?|scores?|standings|table|schedule|match(?:es)?|games?|men s|mens|men)\b/g, ' ')
    .replace(/^\s*(?:football|soccer)\b(?! league)|\b(?:football|soccer)\s*$/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return LEAGUES.find((l) => {
    const own = words.replace(l.country, ' ').replace(/\s+/g, ' ').trim();
    if (l.names.includes(words) && words !== 'liga') return true;
    return own !== words && (l.names.includes(own) || (l.id !== 'en.2' && TOP_FLIGHT.test(own) && !(l.id === 'en.1' && /football league/.test(own))));
  });
};

const OTHER_SPORT = '(?!.*\\b(?:rugby|cricket|t20|ski|skiing|hockey|basketball|volleyball|handball|darts|snooker|chess|swimming|athletics|cycling|biathlon|golf|badminton|table tennis|esports|baseball)\\b)';
/** Whose page has the answer for a competition that is not in the list. More specific words first. */
const OFFICIAL: readonly [RegExp, string][] = [
  [/\bwnba\b/i, 'wnba.com'], [/\bnba\b/i, 'nba.com'], [/\bnfl\b|super bowl/i, 'nfl.com'], [/\bmlb\b|world series/i, 'mlb.com'], [/\bnhl\b|stanley cup/i, 'nhl.com'],
  [/\bncaa\b|march madness/i, 'ncaa.com'], [/\bmls\b/i, 'mlssoccer.com'], [/formula ?(1|one)\b|\bf1\b/i, 'formula1.com'], [/motogp/i, 'motogp.com'], [/grand prix/i, 'formula1.com'],
  [/\bipl\b|indian premier league/i, 'iplt20.com'], [/cricket|\bicc\b|\bt20\b/i, 'icc-cricket.com'], [/six nations/i, 'sixnationsrugby.com'], [/rugby/i, 'world.rugby'],
  [/\bafc\b.*(?:champions league|cup)/i, 'the-afc.com'], [/\bcaf\b|\bafcon\b|africa cup/i, 'cafonline.com'], [/concacaf/i, 'concacaf.com'],
  [new RegExp(`^${OTHER_SPORT}.*(?:champions league|europa|conference league|\\buefa\\b|\\beuros?\\b)`, 'i'), 'uefa.com'], [new RegExp(`^${OTHER_SPORT}.*(?:world cup|\\bfifa\\b)`, 'i'), 'fifa.com'], [/wimbledon/i, 'wimbledon.com'],
  [/\batp\b/i, 'atptour.com'], [/\bwta\b/i, 'wtatennis.com'], [/roland.garros|french open/i, 'rolandgarros.com'], [/us open(?!.*golf)/i, 'usopen.org'], [/australian open/i, 'ausopen.com'],
  [/olympic/i, 'olympics.com'], [/tour de france/i, 'letour.fr'], [/\bpga\b/i, 'pgatour.com'], [/\bufc\b/i, 'ufc.com'], [/league (?:one|two)|\befl\b/i, 'efl.com'], [/women.?s super league|\bwsl\b/i, 'wslfootball.com']
];

interface FileMatch {
  round?: string;
  date?: string;
  time?: string;
  team1?: string;
  team2?: string;
  score?: { ht?: unknown; ft?: unknown };
  status?: string;
}
interface Season {
  years: string;
  matches: SportsMatch[];
}

const pair = (v: unknown): [number, number] | undefined => (Array.isArray(v) && v.length === 2 && v.every((n) => Number.isInteger(n) && n >= 0) ? [v[0], v[1]] : undefined);

/** One line of the file. `today` is the day at the league. Pure. */
export const readMatch = (m: FileMatch, tz: string, now: number): SportsMatch | null => {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(m.date ?? '');
  if (!day || !m.team1 || !m.team2) return null;
  const clock = /^(\d{1,2}):(\d{2})/.exec(m.time ?? '');
  const at = clock ? zonedToUtc(+day[1], +day[2], +day[3], +clock[1], +clock[2], tz) : undefined;
  const score = pair(m.score?.ft);
  const halfTime = pair(m.score?.ht);
  // Two hours and a half after kick-off a match is over. Without an hour, only the end of the day says so.
  const over = (at ?? zonedToUtc(+day[1], +day[2], +day[3], 21, 30, tz)) + 150 * 60_000 < now;
  return {
    date: m.date!,
    ...(at !== undefined ? { at: new Date(at).toISOString() } : {}),
    home: m.team1,
    away: m.team2,
    ...(score ? { score, ...(halfTime ? { halfTime } : {}) } : {}),
    ...(m.round ? { round: m.round } : {}),
    state: m.status === 'postponed' && !score ? 'postponed' : score ? 'played' : over ? 'missing' : 'ahead'
  };
};

/** The table after these results: three points a win, then goal difference, then goals. Pure. */
export const tableOf = (matches: readonly SportsMatch[]): SportsTableRow[] => {
  const rows = new Map<string, SportsTableRow>();
  const row = (team: string): SportsTableRow => {
    if (!rows.has(team)) rows.set(team, { team, played: 0, won: 0, drawn: 0, lost: 0, scored: 0, conceded: 0, points: 0 });
    return rows.get(team)!;
  };
  for (const m of matches) {
    const sides = [[row(m.home), 0, 1], [row(m.away), 1, 0]] as const;
    if (!m.score) continue;
    for (const [r, own, other] of sides) {
      const [mine, theirs] = [m.score[own], m.score[other]];
      r.played += 1;
      r.scored += mine;
      r.conceded += theirs;
      if (mine > theirs) [r.won, r.points] = [r.won + 1, r.points + 3];
      else if (mine === theirs) [r.drawn, r.points] = [r.drawn + 1, r.points + 1];
      else r.lost += 1;
    }
  }
  return [...rows.values()].sort((a, b) => b.points - a.points || b.scored - b.conceded - (a.scored - a.conceded) || b.scored - a.scored || a.team.localeCompare(b.team));
};

/** How the last few matches of a club went, oldest first. Pure. */
export const formOf = (matches: readonly SportsMatch[], team: string, most = 5): NonNullable<SportsTableRow['form']> =>
  matches
    .filter((m) => m.score && (m.home === team || m.away === team))
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-most)
    .map((m) => {
      const margin = (m.score![0] - m.score![1]) * (m.home === team ? 1 : -1);
      return margin > 0 ? 'won' : margin < 0 ? 'lost' : 'drawn';
    });

/** The season of one club, match by match: the score from its side, its points, and its place that evening. Pure. */
export const runOf = (matches: readonly SportsMatch[], team: string, complete: boolean): SportsSeasonStep[] => {
  const played = matches.filter((m) => m.score);
  let points = 0;
  return played
    .filter((m) => m.home === team || m.away === team)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-60)
    .map((m) => {
      const home = m.home === team;
      const score: [number, number] = home ? [m.score![0], m.score![1]] : [m.score![1], m.score![0]];
      points += score[0] > score[1] ? 3 : score[0] === score[1] ? 1 : 0;
      const place = complete ? tableOf(played.filter((x) => x.date <= m.date)).findIndex((r) => r.team === team) + 1 : 0;
      return { date: m.date, home, other: home ? m.away : m.home, score, points, ...(place ? { place } : {}) };
    });
};

const cache = new TtlCache<{ years: string; rows: FileMatch[] }>(6 * 3_600_000, 40, 7 * 86_400_000);
/** Test hook. */
export const __resetSports = (): void => cache.clear();

const seasonOf = (now: number): number => {
  const d = new Date(now);
  return d.getUTCMonth() >= 6 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
};
const yearsOf = (from: number): string => `${from}-${String((from + 1) % 100).padStart(2, '0')}`;

const readSeason = async (league: League, now: number): Promise<Season & { at: number }> => {
  const read = async (from: number) => {
    const key = `${league.id}:${from}`;
    const load = async () => {
      const d = await fetchJson<{ matches?: FileMatch[] }>(`${FILES}/${yearsOf(from)}/${league.id}.json`, { timeoutMs: 8_000 });
      if (!Array.isArray(d.matches) || !d.matches.length) throw new Error('The fixture list was empty');
      return { years: yearsOf(from), rows: d.matches };
    };
    try {
      return { value: await cache.getOrSet(key, load), at: cache.getStale(key)?.at ?? now };
    } catch (err) {
      const last = cache.getStale(key);
      if (!last) throw err;
      return last;
    }
  };
  const from = seasonOf(now);
  let got: Awaited<ReturnType<typeof read>>;
  try {
    got = await read(from);
  } catch (err) {
    // In summer the new season's list is not there yet.
    if (failureKind(err) !== 'missing') throw err;
    got = await read(from - 1);
  }
  return { years: got.value.years.replace('-', '/'), at: got.at, matches: got.value.rows.map((m) => readMatch(m, league.tz, now)).filter((m): m is SportsMatch => m !== null) };
};

const plain = (s: string): string => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** What fans say, and the words of the list. */
const NICKNAMES: Record<string, string> = {
  'man united': 'manchester united', 'man utd': 'manchester united', 'man u': 'manchester united', 'man city': 'manchester city', spurs: 'tottenham hotspur', wolves: 'wolverhampton wanderers',
  gunners: 'arsenal', barca: 'fc barcelona', atletico: 'club atletico de madrid', 'atletico madrid': 'club atletico de madrid', bilbao: 'athletic club', 'athletic bilbao': 'athletic club',
  bayern: 'bayern munchen', 'bayern munich': 'bayern munchen', dortmund: 'borussia dortmund', bvb: 'borussia dortmund', gladbach: 'borussia monchengladbach', cologne: '1 fc koln', psg: 'paris saint germain',
  marseille: 'olympique de marseille', lyon: 'olympique lyonnais', inter: 'fc internazionale milano', 'inter milan': 'fc internazionale milano', milan: 'ac milan', juve: 'juventus', rome: 'as roma', naples: 'ssc napoli',
  sporting: 'sporting clube de portugal', 'sporting lisbon': 'sporting clube de portugal', benfica: 'sport lisboa e benfica', porto: 'fc porto', qpr: 'queens park rangers', 'west brom': 'west bromwich albion'
};

/** The club meant, as the list spells it. Null when it is none of them, or could be two. Pure. */
export const clubIn = (teams: readonly string[], asked: string): string | null => {
  const words = plain(asked).replace(/\b(football club|soccer|team|the)\b/g, ' ').replace(/\s+/g, ' ').trim();
  const want = NICKNAMES[words] ?? words;
  if (!want) return null;
  const exact = teams.filter((t) => plain(t) === want || plain(t).replace(/\b(fc|afc|cf|ac|sc)\b/g, '').replace(/\s+/g, ' ').trim() === want);
  if (exact.length === 1) return exact[0];
  const inside = teams.filter((t) => ` ${plain(t)} `.includes(` ${want} `));
  return inside.length === 1 ? inside[0] : null;
};

const dayWords = (m: SportsMatch, tz: string): string =>
  m.at ? new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(m.at)) : `${m.date}, hour not set`;

export const sportsMatchesTool: ChatTool = {
  name: 'sports_matches',
  description:
    'Fixtures, kick-off times, results and tables. Football leagues of England (Premier League, Championship), Germany, Spain, Italy, France, the Netherlands and Portugal come from a fixture list, shown as a card. For any other league or sport (NBA, NFL, Formula 1, tennis, cricket, Champions League) and for the newest scores it finds and reads the official page. Use for "when does Arsenal play next", "Bundesliga fixtures", "NBA scores last night".',
  parameters: {
    type: 'object',
    properties: {
      competition: { type: 'string', description: 'League, cup or sport, e.g. "Premier League", "NBA", "Formula 1".' },
      team: { type: 'string', description: 'A club, team or player to narrow it to, e.g. "Arsenal".' },
      want: { type: 'string', enum: ['fixtures', 'results', 'table'], description: 'What they asked about: matches ahead (default), scores, or the standings.' }
    }
  },
  execute: async (args, signal) => {
    const competition = String(args?.competition ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
    const team = String(args?.team ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
    const want = args?.want === 'results' || args?.want === 'table' ? args.want : 'fixtures';
    if (!competition && !team) return { content: 'Say which league, sport or team it is about. Ask the user if they did not say.', failure: 'input' };
    const now = Date.now();
    const about = [team, competition].filter(Boolean).join(' ');
    const newest = { fixtures: 'next matches schedule', results: 'latest results scores', table: 'standings table' }[want];
    const ask = { source: 'The fixture list', title: `Find ${want === 'table' ? 'the table' : want} for ${about}`, search: `${about} ${newest} ${new Date(now).toISOString().slice(0, 7)}`, tool: 'sports_matches', args: { ...(competition ? { competition } : {}), ...(team ? { team } : {}), want } };
    const elsewhere = OFFICIAL.find(([re]) => re.test(competition));
    // "Football" says nothing about which league; a club does.
    const named = elsewhere ? undefined : leagueIn(competition);
    const official = (why: string, host?: string): Promise<ToolExecResult> => readOfficial({ query: ask.search, hosts: host ? [host] : [], why, ask }, signal);
    if (elsewhere) return official('No data source for this competition may be used here.', elsewhere[1]);
    if (!named && competition && !/^(association )?(football|soccer)( (league|match(es)?|games?))?$/i.test(competition)) return official('This competition is not in the fixture list.');
    if (!named && !team) return { content: 'Football has many leagues. Ask which league or club they mean.', failure: 'input' };

    const leagues = named ? [named] : [...LEAGUES];
    const seasons = await Promise.allSettled(leagues.map((l) => readSeason(l, now)));
    signal?.throwIfAborted();
    const read = seasons.flatMap((s, i) => (s.status === 'fulfilled' ? [{ league: leagues[i], season: s.value }] : []));
    if (!read.length) return notAnswered(ask, (seasons[0] as PromiseRejectedResult).reason, signal);

    let hit = named ? read[0] : undefined;
    let club: string | null = null;
    if (team) {
      const hits = read.flatMap((r) => {
        const name = clubIn([...new Set(r.season.matches.flatMap((m) => [m.home, m.away]))], team);
        return name ? [{ ...r, name }] : [];
      });
      if (hits.length === 1) [hit, club] = [hits[0], hits[0].name];
      else if (hits.length > 1) return { content: `"${team}" fits more than one club: ${hits.map((h) => `${h.name} (${h.league.name})`).join(', ')}. Ask which one.`, failure: 'input' };
      else if (read.length < leagues.length) return notAnswered(ask, new Error('a part of the list did not answer'), signal);
      else return official(`"${team}" is not in the fixture list, which has eight European football leagues.`);
    }
    if (!hit) return notFound(ask);

    const { league, season } = hit;
    const mine = club ? season.matches.filter((m) => m.home === club || m.away === club) : season.matches;
    const byDate = (a: SportsMatch, b: SportsMatch) => (a.at ?? `${a.date}T23`).localeCompare(b.at ?? `${b.date}T23`);
    const results = mine.filter((m) => m.state === 'played').sort(byDate).reverse();
    const upcoming = mine.filter((m) => m.state === 'ahead' || (m.state === 'postponed' && Date.parse(m.date) > now - 60 * 86_400_000)).sort(byDate);
    const missing = mine.filter((m) => m.state === 'missing').length;
    const complete = !season.matches.some((m) => m.state === 'missing') && season.matches.some((m) => m.state === 'played');
    const board: SportsBoardArtifact = {
      league: league.name,
      season: season.years,
      ...(club ? { team: club } : {}),
      upcoming: upcoming.slice(0, club ? 8 : 12),
      results: results.slice(0, club ? 6 : 10),
      ...(club && results.length ? { run: runOf(season.matches, club, complete) } : {}),
      ...(club ? { left: upcoming.length, clubs: new Set(season.matches.flatMap((m) => [m.home, m.away])).size } : {}),
      ...(complete ? { table: tableOf(season.matches).map((r) => ({ ...r, form: formOf(season.matches, r.team) })) } : {}),
      ...(results[0] ? { resultsTo: results[0].date } : {}),
      missing,
      official: league.official,
      source: { ...SOURCE, at: new Date(season.at).toISOString(), note: 'Public-domain list kept by volunteers' }
    };
    const said = (m: SportsMatch) => `• ${dayWords(m, league.tz)}: ${m.home} ${m.score ? `${m.score[0]}-${m.score[1]}` : 'v'} ${m.away}${m.state === 'postponed' ? ' (postponed)' : ''}`;
    const behind = missing > 0;
    const content =
      `${league.name} ${season.years}${club ? `, ${club}` : ''}. Times are local to the league (${league.tz}); now ${new Date(now).toISOString().slice(0, 16).replace('T', ' ')} UTC.\n` +
      (board.upcoming.length ? `Ahead:\n${board.upcoming.slice(0, 6).map(said).join('\n')}\n` : 'No matches ahead in the list.\n') +
      (board.results.length ? `Results the list has, up to ${board.resultsTo}:\n${board.results.slice(0, 5).map(said).join('\n')}\n` : '') +
      (board.table && want === 'table' ? `Table after these results (ties by goal difference; the league may order them another way, and points taken away as a penalty are not in the list):\n${board.table.slice(0, 20).map((r, i) => `${i + 1}. ${r.team} ${r.points} points, ${r.played} played, goals ${r.scored}:${r.conceded}`).join('\n')}\n` : '') +
      (behind ? `The list has no result yet for ${missing} match${missing === 1 ? '' : 'es'} played since. Never give a score or a place in the table for them from memory.\n` : '') +
      'Kick-off times can still be moved: say so for a match more than two weeks away. (A match card is shown to the user, so do not repeat the list.)';
    const card = { artifacts: [{ type: 'sports_board', data: board }] };
    const citations = [{ url: SOURCE.url, title: 'openfootball, public-domain football data' }, { url: league.official.url, title: league.official.name }];
    if (!behind || want === 'fixtures') return { content, citations, ...card };

    // They asked for what the list is missing: read it where it is official.
    const fresh = await official(`The fixture list has no results after ${board.resultsTo ?? 'the start of the season'}.`, new URL(league.official.url).hostname.replace(/^www\./, ''));
    return { content: `${fresh.content}\n\n${content}`, citations: [...(fresh.citations ?? []), ...citations], ...card, ...(fresh.nextStep ? { nextStep: fresh.nextStep } : {}) };
  }
};

export const SPORTS_TOOLS: ChatTool[] = [sportsMatchesTool];
