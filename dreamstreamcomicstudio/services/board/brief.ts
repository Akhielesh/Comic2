// The line at the top of a board: what matters now and what changed since the person was last here, read off the tiles.
// Every sentence is built from something a tile says, so it is true or it is not there.
import { viewOf } from '../../shared/board/tileKinds';
import { currencyName } from '../../shared/board/places';
import { purposeOf } from '../../shared/board/purpose';
import { BIG_MOVE, RAINY, degrees, money, move, soundsOutdoors, upCount, usesFahrenheit } from '../../shared/board/summarize';
import type { Board, BoardPurpose, BoardTile, TileDate, TileSummaries, TileSummary } from '../../shared/board/types';
import { dayOf, daysBetween, instantOf, onDay, saySince, sayDay, sayIn, sayTime } from '../../shared/board/when';
import { lastVisitAt, valueAtLastVisit, type BoardSignals } from './signals';
import { forecastFor, homeCurrency, spentOf, tileName, tripStop } from './suggest';

export interface BriefPart {
  text: string;
  /** The tile this came from. */
  tileId?: string;
}

export interface BoardBriefText {
  /** One to three short sentences. */
  lead: string;
  /** The same sentences, each with its tile. */
  parts: BriefPart[];
  /** Up to three more facts, each about one tile. */
  facts: { text: string; tileId: string }[];
  /** False while there is nothing to go on yet. */
  hasNews: boolean;
}

export interface BriefOptions {
  fahrenheit?: boolean;
  homeCurrency?: string | null;
}

/** One thing worth saying: a whole sentence for the lead, a short form for a chip. */
interface Point {
  /** Two points on one subject never both appear. */
  about: string;
  say: string;
  chip: string;
  tileId: string;
  rank: number;
  /** It is about the time since the last visit. */
  since?: true;
}

const LEAD_CHARS = 170;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const sentence = (s: string) => (/[.?!…]$/.test(s) ? cap(s) : `${cap(s)}.`);
const than = (at: string, now: Date) => {
  const w = saySince(at, now);
  return /^(earlier|yesterday|your)/.test(w) ? w : `on ${w}`;
};
const nearest = (n: number) => (n <= 0 ? 18 : n === 1 ? 14 : n <= 3 ? 9 : n <= 7 ? 5 : 0);

interface Ctx {
  board: Board;
  tiles: { tile: BoardTile; said: TileSummary }[];
  signals: BoardSignals;
  now: Date;
  today: string;
  purpose: BoardPurpose | null;
  deg: (c: number) => string;
  home: string | null;
}

// ---------------------------------------------------------------- what the board is for ------

const purposeLine = (c: Ctx): string => {
  const { board, purpose, today } = c;
  if (purpose?.kind === 'trip') {
    const place = purpose.subject;
    const start = dayOf(purpose.start);
    const end = dayOf(purpose.end);
    if (!start) return place ? `Your trip to ${place}.` : 'Your trip.';
    const n = daysBetween(today, start);
    if (n > 0) return `${place ?? 'Your trip'} ${sayIn(start, today)}.`;
    if (end && end > start && today <= end) return `Day ${1 - n} of ${daysBetween(start, end) + 1}${place ? ` in ${place}` : ''}.`;
    if (n === 0) return `${place ?? 'Your trip'} today.`;
    return `${place ?? 'Your trip'} ended ${sayDay(end ?? start, today)}.`;
  }
  if (board.reason) return sentence(board.reason);
  switch (purpose?.kind) {
    case 'markets': return 'The markets you follow.';
    case 'money': return 'Your money this month.';
    case 'kitchen': return 'What to cook and what to buy.';
    case 'study': return purpose.subject ? `${purpose.subject}, and what to study next.` : 'What to study next.';
    case 'inbox': return 'Your mail in one place.';
    case 'health': return 'Your habits.';
    case 'day': return 'Your day in one place.';
    default: return '';
  }
};

// ---------------------------------------------------------------- the points ------

const tripRange = (p: BoardPurpose | null): { start: string; end: string } | null => {
  const start = p?.kind === 'trip' ? dayOf(p.start) : null;
  return start ? { start, end: dayOf(p!.end) ?? start } : null;
};

/** Weather read against the days that matter: arrival, today, or a day with something planned outside. */
const weatherPoints = (c: Ctx): Point[] => {
  const out: Point[] = [];
  const trip = tripRange(c.purpose);
  const place = c.purpose?.kind === 'trip' ? tripStop(c.tiles, c.today) ?? c.purpose.subject : undefined;
  const forecast = forecastFor(c.tiles, place);
  const source = c.tiles.find((t) => t.said.forecast === forecast);
  if (!source || !forecast.length) return out;
  const tileId = source.tile.id;
  const over = trip ? c.today > trip.end : false;
  const planned = c.tiles
    .flatMap((t) => (t.said.dates ?? []).map((d) => ({ d, tileId: t.tile.id })))
    .filter(({ d }) => d.kind !== 'start' && d.kind !== 'end' && (d.outdoors ?? soundsOutdoors(d.label)));
  for (const f of forecast) {
    if (f.day < c.today || (f.rain ?? 0) < RAINY || over || (trip && f.day > trip.end)) continue;
    const plan = planned.find(({ d }) => dayOf(d.at) === f.day);
    if (!plan) continue;
    out.push({
      about: 'weather',
      say: `Rain is likely ${onDay(f.day, c.today)}, the day of ${plan.d.label}.`,
      chip: `${Math.round(f.rain!)}% rain ${sayDay(f.day, c.today)}`,
      tileId,
      rank: 34 + nearest(daysBetween(c.today, f.day))
    });
    break;
  }
  const inside = trip && c.today >= trip.start && !over;
  const day = trip && !inside ? trip.start : c.today;
  const f = over ? undefined : forecast.find((x) => x.day === day);
  if (f) {
    const wet = (f.rain ?? 0) >= RAINY;
    const when = trip && !inside && f.day !== c.today ? 'on arrival day' : 'today';
    const high = f.highC === undefined ? '' : `, high of ${c.deg(f.highC)}`;
    if (f.label) out.push({ about: 'weather', say: `${cap(f.label)} ${when}${high}.`, chip: `${cap(f.label)} ${when}${high}`, tileId, rank: trip ? 26 : wet ? 24 : 12 });
  }
  return out;
};

const datePoint = (c: Ctx, tile: BoardTile, d: TileDate): Point | null => {
  const day = dayOf(d.at);
  if (!day || day < c.today) return null;
  const n = daysBetween(c.today, day);
  const time = sayTime(d.at);
  if (time && instantOf(d.at) < c.now.getTime()) return null;
  const at = `${sayDay(day, c.today)}${time ? ` at ${time}` : ''}`;
  const point = (say: string, chip: string, base: number): Point => ({ about: `date:${d.label}:${day}`, say: sentence(say), chip: cap(chip), tileId: tile.id, rank: base + nearest(n) });
  switch (d.kind) {
    case 'bill':
      return n > 7 ? null : point(`${d.label} is due ${at}`, `${d.label} due ${at}`, 20);
    case 'exam':
      return n > 30 ? null : point(`${d.label} is ${n <= 1 ? sayDay(day, c.today) : sayIn(day, c.today)}`, `${d.label} ${sayIn(day, c.today)}`, 21);
    case 'deadline':
      return n > 14 ? null : point(`${d.label} is due ${at}`, `${d.label} due ${at}`, 17);
    case 'meal':
      return n > 1 ? null : point(`${d.label} is planned for ${n === 0 ? 'today' : 'tomorrow'}`, `${d.label} ${sayDay(day, c.today)}`, 14);
    case 'meeting':
      return n > 1 ? null : point(`Next is ${d.label}, ${at}`, `${d.label} ${at}`, 14);
    case 'stop':
      return n > 0 || !time ? null : point(`Next is ${d.label} at ${time}`, `${d.label} at ${time}`, 20);
    case 'departure':
      return n > 3 ? null : point(`${d.label} ${at}`, `${d.label} ${at}`, 20);
    case 'earnings':
    case 'release':
      return n > 7 ? null : point(`${d.label} ${at}`, `${d.label} ${at}`, 10);
    default:
      return null;
  }
};

const movePoints = (c: Ctx): Point[] => {
  const all = new Map<string, { name: string; pct: number; tileId: string; own: boolean; crypto: boolean }>();
  for (const { tile, said } of c.tiles) {
    for (const m of said.movers ?? []) {
      const key = (m.symbol ?? m.name).toUpperCase();
      const own = said.movers!.length === 1;
      if (!all.has(key) || (own && !all.get(key)!.own)) all.set(key, { name: m.name, pct: m.changePct, tileId: tile.id, own, crypto: !!m.crypto });
    }
  }
  const list = [...all.entries()].map(([key, v]) => ({ key, ...v })).sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct));
  if (!list.length) return [];
  const loud = list.filter((m) => Math.abs(m.pct) >= (m.crypto ? BIG_MOVE.crypto : BIG_MOVE.stock));
  const points = loud.slice(0, 4).map((m, i): Point => ({
    about: `sym:${m.key}`,
    say: `${m.name} is ${move(m.pct)}${i === 0 && list.length > 2 ? ', the biggest move here' : ''}.`,
    chip: `${m.name} ${move(m.pct)}`,
    tileId: m.tileId,
    rank: 30 + Math.min(8, Math.abs(m.pct) / 2) - i
  }));
  const top = list[0];
  // A count over everything belongs to the tile that shows the most of it.
  const widest = [...c.tiles].sort((a, b) => (b.said.movers?.length ?? 0) - (a.said.movers?.length ?? 0))[0].tile.id;
  if (!loud.length && list.length >= 3)
    points.push({
      about: 'market',
      say: `Quiet here: ${top.name} moved most, ${move(top.pct)}.`,
      chip: cap(upCount(list.map((m) => ({ changePct: m.pct })))),
      tileId: top.tileId,
      rank: 11
    });
  else if (!loud.length) for (const m of list) points.push({ about: `sym:${m.key}`, say: `${m.name} is ${move(m.pct)}.`, chip: `${m.name} ${move(m.pct)}`, tileId: m.tileId, rank: 9 });
  else if (list.length >= 3) points.push({ about: 'market', say: `${cap(upCount(list.map((m) => ({ changePct: m.pct }))))}.`, chip: cap(upCount(list.map((m) => ({ changePct: m.pct })))), tileId: widest, rank: 8 });
  return points;
};

/** What moved since the person was last here. */
const changePoints = (c: Ctx): Point[] => {
  const last = lastVisitAt(c.signals);
  if (!last) return [];
  const out: Point[] = [];
  for (const { tile, said } of c.tiles) {
    if (said.published?.length) {
      const fresh = said.published.filter((p) => instantOf(p) > Date.parse(last)).length;
      if (fresh > 0) {
        const topic = said.subject ? ` about ${said.subject}` : '';
        out.push({ about: `tile:${tile.id}`, say: `${fresh} new ${fresh === 1 ? 'story' : 'stories'}${topic} since ${saySince(last, c.now)}.`, chip: `${fresh} new ${fresh === 1 ? 'story' : 'stories'}${topic}`, tileId: tile.id, rank: 13 });
      }
    }
    const before = valueAtLastVisit(c.signals, tile.id);
    if (!before || typeof said.value !== 'number' || !before.v) continue;
    const pct = ((said.value - before.v) / Math.abs(before.v)) * 100;
    const when = than(before.at, c.now);
    if (tile.tool === 'convert_currency' || tile.tool === 'exchange_rate') {
      const [from, to] = (said.subject ?? '').split('/');
      if (!from || !to || Math.abs(pct) < 0.5) continue;
      // The rate is how much of `to` one `from` buys, so a higher rate means a stronger `from`.
      const aboutFrom = to === c.home;
      const name = currencyName(aboutFrom ? from : to);
      const stronger = aboutFrom ? pct > 0 : pct < 0;
      const by = Math.abs(pct).toFixed(1).replace(/\.0$/, '');
      out.push({ about: `tile:${tile.id}`, say: `${cap(name)} is ${by}% ${stronger ? 'stronger' : 'weaker'} than ${when}.`, chip: `${cap(name.replace(/^the /, ''))} ${by}% ${stronger ? 'stronger' : 'weaker'}`, tileId: tile.id, rank: 16 + Math.min(6, Math.abs(pct)) });
    } else if (tile.tool === 'get_stock' || tile.tool === 'crypto_price') {
      if (Math.abs(pct) < 2) continue;
      const name = said.subject || tileName(tile);
      const by = Math.abs(pct) >= 10 ? Math.round(Math.abs(pct)) : Number(Math.abs(pct).toFixed(1));
      out.push({ about: `sym:${(said.movers?.[0]?.symbol ?? name).toUpperCase()}`, say: `${name} is ${by}% ${pct > 0 ? 'higher' : 'lower'} than ${when}.`, chip: `${name} ${by}% ${pct > 0 ? 'higher' : 'lower'} than ${when}`, tileId: tile.id, rank: 18 + Math.min(8, Math.abs(pct) / 2) });
    } else if (tile.tool === 'my_holdings' || tile.tool === 'build_portfolio') {
      if (Math.abs(pct) < 1 || !said.private) continue;
      out.push({ about: `tile:${tile.id}`, say: `Your holdings are worth ${Math.abs(pct).toFixed(1)}% ${pct > 0 ? 'more' : 'less'} than ${when}.`, chip: `Holdings ${pct > 0 ? 'up' : 'down'} ${Math.abs(pct).toFixed(1)}%`, tileId: tile.id, rank: 20 });
    }
  }
  return out.map((p) => ({ ...p, since: true }));
};

/** What single tiles have to say for themselves. */
const tilePoints = (c: Ctx): Point[] => {
  const out: Point[] = [];
  for (const { tile, said } of c.tiles) {
    const [dated] = (said.dates ?? []).map((d) => datePoint(c, tile, d)).filter((p): p is Point => !!p);
    if (dated) out.push(dated);
    const own = (say: string, rank: number, chip = say.replace(/\.$/, '')): void => void out.push({ about: `tile:${tile.id}`, say: sentence(say), chip: cap(chip), tileId: tile.id, rank });
    if (tile.tool === 'my_money' || tile.snapshot?.type === 'trip_budget') {
      const m = spentOf(said);
      const overall = tile.tool !== 'my_money' || viewOf(tile) === 'month';
      if (m && overall) {
        const cur = said.unit && /^[A-Z]{3}$/.test(said.unit) ? said.unit : 'USD';
        const known = typeof said.limit === 'number';
        // Without the plain numbers, the tile's own words are the ones that are right about the currency.
        if (known) own(`You have spent ${money(m.spent, cur)} of ${money(m.limit, cur)}${tile.tool === 'my_money' ? ' this month' : ''}`, 23 + (m.spent >= m.limit ? 8 : 0), `${money(m.spent, cur)} of ${money(m.limit, cur)} spent`);
        else own(said.headline, 23);
      } else if (said.headline && overall) own(said.headline, 15);
    } else if (tile.tool === 'email_inbox' || tile.tool === 'important_mail') {
      if (said.value !== 0) own(said.headline, 8 + said.urgency * 5, tile.tool === 'important_mail' || /unread/.test(said.headline) ? said.headline : `${tileName(tile)}: ${said.headline}`);
    } else if (tile.tool === 'get_flight_status' && said.urgency >= 2 && !/^On time/.test(said.headline)) {
      own(`${said.subject ?? tileName(tile)} is ${said.headline.replace(/,.*$/, '').toLowerCase()}`, 36 + said.urgency * 2);
    } else if (tile.tool === 'my_pad' && viewOf(tile) === 'note') {
      // A note is there to be read, not read out.
    } else if (tile.tool === 'trip_board') {
      // The line above already says where and how soon, so this says the rest: the price, the picks, or that the dates are open.
      if (said.also) own(said.also, 22);
    } else if (tile.tool.startsWith('my_') && said.headline && (viewOf(tile) === 'packing' || (!dated && !(tile.tool === 'my_trip' && c.purpose?.kind === 'trip')))) {
      own(said.headline, 10 + said.urgency * 5);
    } else if (said.urgency >= 2 && !said.dates?.length && !said.movers?.length && !said.forecast) {
      own(`${tileName(tile)}: ${said.headline}`, 14 + said.urgency * 4);
    }
  }
  return out;
};

const failurePoint = (c: Ctx, all: TileSummaries): Point[] => {
  const down = c.board.tiles.filter((t) => all[t.id]?.state === 'error');
  if (!down.length) return [];
  const text = down.length === 1 ? `${tileName(down[0])} did not load` : `${down.length} tiles did not load`;
  return [{ about: 'down', say: `${text}.`, chip: text, tileId: down[0].id, rank: down.length === c.board.tiles.length ? 40 : 7 }];
};

// ---------------------------------------------------------------- the whole line ------

export const composeBrief = (board: Board, summaries: TileSummaries, signals: BoardSignals, now: Date, opts: BriefOptions = {}): BoardBriefText => {
  const c: Ctx = {
    board,
    tiles: board.tiles.flatMap((tile) => {
      const said = summaries[tile.id];
      return said && (said.state === 'ok' || said.state === 'stale') ? [{ tile, said }] : [];
    }),
    signals,
    now,
    today: dayOf(now)!,
    purpose: purposeOf(board, summaries, now),
    deg: (x) => degrees(x, opts.fahrenheit ?? usesFahrenheit()),
    home: opts.homeCurrency === undefined ? homeCurrency() : opts.homeCurrency
  };
  const intro = purposeLine(c);
  const ranked = [...weatherPoints(c), ...movePoints(c), ...changePoints(c), ...tilePoints(c), ...failurePoint(c, summaries)].sort((a, b) => b.rank - a.rank);
  const seen = new Set<string>();
  const points = ranked.filter((p) => !seen.has(p.about) && seen.add(p.about));

  const trip = c.purpose?.kind === 'trip';
  const parts: BriefPart[] = trip && intro ? [{ text: intro }] : [];
  let length = parts.reduce((n, p) => n + p.text.length + 1, 0);
  const used = new Set<Point>();
  for (const p of points) {
    if (parts.length >= (trip ? 3 : 2) || length + p.say.length > LEAD_CHARS) break;
    // A second sentence has to earn its place; the rest is for the chips.
    if (used.size && p.rank < 12) break;
    parts.push({ text: p.say, tileId: p.tileId });
    used.add(p);
    length += p.say.length + 1;
  }
  if (!parts.length) {
    const plain = c.tiles.find((t) => t.said.headline && t.said.headline !== t.tile.label);
    // What a tile says beats a line about what the board is for.
    if (!plain && intro) parts.push({ text: intro });
    else if (plain) parts.push({ text: sentence(`${(plain.tile.tool === 'get_weather' && plain.said.subject) || tileName(plain.tile)}: ${plain.said.headline}`), tileId: plain.tile.id });
  }
  const left = points.filter((p) => !used.has(p));
  // On a day full of things due, what changed while they were away still gets one place: it is why they came back.
  const changed = [...used].some((p) => p.since) ? undefined : left.find((p) => p.since);
  const facts = (changed ? [changed, ...left.filter((p) => p !== changed)] : left).slice(0, 3).map((p) => ({ text: p.chip, tileId: p.tileId }));
  return { lead: parts.map((p) => p.text).join(' '), parts, facts, hasNews: used.size > 0 };
};

