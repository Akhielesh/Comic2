// What a live tile says, in one line, with the few facts the brief and the suggestions read across tiles: its number, how
// it moved, its dates, its forecast. One extractor per card type. Everything here comes from the card; a field the card
// does not carry is left out, never filled in.
import type {
  BoardingPassArtifact, CalendarAgendaArtifact, CentralBankWatchArtifact, CompanyFilingsArtifact, CurrencyConverterArtifact, DataTableArtifact, DebtClockArtifact,
  DirectionsArtifact, EarningsCalendarArtifact, EconCalendarArtifact, EmailInboxArtifact, FlashcardsArtifact, FlightResultsArtifact,
  FlightStatusArtifact, GoalTrackerArtifact, HeatmapArtifact, ItineraryArtifact, LearningPathArtifact, LiveMonitorArtifact, MacroTilesArtifact,
  MapArtifact, MarketSentimentArtifact, MetricBoardArtifact, NewsResultsArtifact, PackingListArtifact, PlacesResultsArtifact, PortfolioArtifact,
  StockComparisonArtifact, StockQuoteArtifact, TickerTapeArtifact, TripBudgetArtifact, TripCountdownArtifact, VideoResultsArtifact,
  WeatherArtifact, WhatsChangedArtifact, WidgetStackArtifact, WorldClocksArtifact, YieldCurveArtifact,
  BookFinderArtifact, EvidenceBoardArtifact, CarChooserArtifact, DepartureBoardArtifact, GameDealsArtifact, LaunchScheduleArtifact, MedicineLeafletArtifact, ProductFinderArtifact, RecallWatchArtifact, RentOrBuyArtifact, ScreenTitleArtifact, SportsBoardArtifact, SportsMatch
} from '../../apiTypes';
import { readTripBoard, tripLine } from './data/tripBoard.js';
import { cityOf } from './places.js';
import { carName } from '../cars/names.js';
import { boardWords, urgentWords } from '../cars/words.js';
import { leadWords, usd, verdictOf } from '../games/deals.js';
import { homeLine } from '../homes/words.js';
import { minutesWords } from '../cook/method.js';
import { designFacts } from '../design3d/facts.js';
import type { CookAlongArtifact } from '../cook/types.js';
import { summarize as weigh, verdictLine } from '../evidence/strength.js';
import { leafletLine } from '../medicines/words.js';
import { rankProducts, startChoices } from '../products/rank.js';
import { bestOf, hoursOf } from '../sky/judge.js';
import type { SkyTonightData } from '../sky/types.js';
import { clockFor } from '../sky/when.js';
import { aheadTitle, leadWords as skyLead } from '../sky/words.js';
import { thingName } from '../recalls/match.js';
import { answerSentence, answerState, answersSentence } from '../recalls/words.js';
import { formatTemp, unitsOf } from '../weather/units.js';
import type { BoardTile, TileDate, TileForecastDay, TileSummary } from './types.js';
import { addDays, dayOf, daysBetween, instantOf, onDay, sayDay, sayIn, sayTime } from './when.js';

export interface TileArtifact {
  type: string;
  data: unknown;
}

export interface SummaryOptions {
  /** Say temperatures in Fahrenheit. Default: what the weather card itself picks for this browser. */
  fahrenheit?: boolean;
}

interface Ctx {
  tile: Pick<BoardTile, 'tool' | 'args' | 'label'>;
  now: Date;
  today: string;
  deg: (celsius: number) => string;
}

/** What an extractor returns: a summary without the parts that are the same for every tile. */
type Said = Omit<TileSummary, 'state' | 'urgency'> & Partial<Pick<TileSummary, 'state' | 'urgency'>>;

// ---------------------------------------------------------------- words and numbers ------

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
const rows = <T>(v: T[] | undefined | null): T[] => (Array.isArray(v) ? v.filter((x) => x !== null && x !== undefined) : []);

/** "$1,240", "€12.50", "¥73,410". Cents only when they matter. */
export const money = (n: number, currency = 'USD'): string => {
  const abs = Math.abs(n);
  const digits = abs >= 1000 || Number.isInteger(n) ? 0 : abs < 1 ? 4 : 2;
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency, currencyDisplay: 'narrowSymbol', minimumFractionDigits: digits > 2 ? 2 : digits, maximumFractionDigits: digits }).format(n);
  } catch {
    return `${n.toLocaleString('en-US', { maximumFractionDigits: digits })} ${currency}`;
  }
};

const number = (n: number, digits = 2): string => n.toLocaleString('en-US', { maximumFractionDigits: digits });
const big = (n: number): string => new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 }).format(n);

/** "up 1.4%", "down 3%", "unchanged". */
export const move = (pct: number): string => {
  const shown = Math.abs(pct) >= 10 ? Math.round(Math.abs(pct)) : Number(Math.abs(pct).toFixed(1));
  return shown === 0 ? 'unchanged' : `${pct > 0 ? 'up' : 'down'} ${shown}%`;
};

const plural = (n: number, one: string, many = `${one}s`): string => `${number(n, 0)} ${n === 1 ? one : many}`;
const clip = (s: string, max: number): string => (s.trim().length <= max ? s.trim() : `${s.trim().slice(0, max - 1).trimEnd()}…`);

/** "NVIDIA Corporation" is NVIDIA. */
export const shortCompany = (name: string): string =>
  name.replace(/,?\s+(inc|corp|corporation|co|company|ltd|limited|plc|sa|ag|nv|n\.v|holdings?|group)\.?$/i, '').replace(/,$/, '').trim() || name;

/** The reader's units are the weather card's, so a line about the weather and the card itself give the same degrees. */
export const usesFahrenheit = (): boolean => unitsOf((globalThis as { navigator?: { language?: string } }).navigator?.language).temp === 'F';

export const degrees = (celsius: number, fahrenheit = usesFahrenheit()): string => formatTemp(celsius, fahrenheit ? 'F' : 'C');

const isCrypto = (tool: string, symbol: string, exchange?: string): boolean => tool === 'crypto_price' || exchange === 'CoinGecko' || /-USD[TC]?$/i.test(symbol);

/** A move this big is worth a look: 3% for a share, 6% for a coin. */
export const BIG_MOVE = { stock: 3, crypto: 6 } as const;
const moveUrgency = (pct: number, crypto: boolean): 0 | 1 | 2 | 3 => {
  const big = crypto ? BIG_MOVE.crypto : BIG_MOVE.stock;
  const abs = Math.abs(pct);
  return abs >= big * 3 ? 3 : abs >= big ? 2 : abs >= big / 2 ? 1 : 0;
};

const byMove = <T extends { changePct: number }>(list: T[]): T[] => [...list].sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct));

type Quote = { symbol?: string; name?: string; changePercent?: number };
const moversOf = (items: Quote[], tool = ''): NonNullable<TileSummary['movers']> =>
  byMove(
    items
      .filter((p) => isText(p.symbol) && isNum(p.changePercent))
      .map((p) => {
        const crypto = isCrypto(tool, p.symbol!);
        return { name: shortCompany(p.name || p.symbol!), symbol: p.symbol!, changePct: p.changePercent!, ...(crypto ? { crypto: true } : {}) };
      })
  );
const worst = (movers: NonNullable<TileSummary['movers']>) => (movers.length ? moveUrgency(movers[0].changePct, !!movers[0].crypto) : 0);

/** "4 of 6 up", "All 6 up". */
export const upCount = (movers: { changePct: number }[]): string => {
  const up = movers.filter((m) => m.changePct > 0).length;
  if (up === movers.length) return `all ${up} up`;
  return movers.every((m) => m.changePct < 0) ? `all ${movers.length} down` : `${up} of ${movers.length} up`;
};

const upcoming = (dates: TileDate[], today: string, max = 12): TileDate[] =>
  dates
    .filter((d) => {
      const day = dayOf(d.at);
      return !!day && day >= today;
    })
    .sort((a, b) => instantOf(a.at) - instantOf(b.at))
    .slice(0, max);

const soonness = (at: string, today: string): 0 | 1 | 2 => {
  const n = daysBetween(today, dayOf(at) ?? today);
  return n <= 1 ? 2 : n <= 7 ? 1 : 0;
};

// ---------------------------------------------------------------- weather ------

/** Rain worth planning around. */
export const RAINY = 60;
const WET_CODES = (code: number) => (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95;

const skyWord = (d: { description?: string; code?: number; precipProb?: number }): string => {
  if (isNum(d.precipProb) && d.precipProb >= RAINY) return isNum(d.code) && d.code >= 71 && d.code <= 86 && !WET_CODES(d.code) ? 'Snow likely' : 'Rain likely';
  if (isText(d.description)) return d.description.trim();
  return isNum(d.precipProb) ? (d.precipProb >= 30 ? 'A chance of rain' : 'Mostly dry') : '';
};

const forecastOf = (daily: { date: string; minC?: number; maxC?: number; description?: string; code?: number; precipProb?: number }[] | undefined): TileForecastDay[] =>
  rows(daily).flatMap((d): TileForecastDay[] => {
    const day = dayOf(d.date);
    if (!day) return [];
    return [
      {
        day,
        label: skyWord(d),
        ...(isNum(d.maxC) ? { highC: d.maxC } : {}),
        ...(isNum(d.minC) ? { lowC: d.minC } : {}),
        ...(isNum(d.precipProb) ? { rain: d.precipProb } : {})
      }
    ];
  });

/** The words that say a stop is in the open air. Used only when a stop has no better sign (its own `outdoors`, its kind). */
const OUTDOOR_RE =
  /\b(park|parks|garden|gardens|beach|hike|hiking|trail|walk|walking|viewpoint|lookout|castle|ruins|harbou?r|island|boat|cruise|kayak|surf|swim|zoo|safari|picnic|vineyard|lake|river|waterfall|mount|mt|cliff|cliffs|coast|bike|cycling|ski|golf|cemetery|bridge|plaza|old town|sunset|sunrise|rooftop|street food|farmers market|flea market|shrine|temple)\b/i;
export const soundsOutdoors = (text: string): boolean => OUTDOOR_RE.test(text) && !/\b(museum|gallery|indoor|aquarium|theatre|theater|cinema)\b/i.test(text);

// ---------------------------------------------------------------- one extractor per card ------

const quote = (d: StockQuoteArtifact, c: Ctx): Said | null => {
  if (!isNum(d.price)) return null;
  const crypto = isCrypto(c.tile.tool, d.symbol ?? '', d.exchange);
  const name = shortCompany(d.name || d.symbol || '');
  const pct = isNum(d.changePercent) ? d.changePercent : undefined;
  return {
    headline: `${money(d.price, d.currency || 'USD')}${pct === undefined ? '' : `, ${move(pct)}`}`,
    value: d.price,
    unit: d.currency || 'USD',
    ...(pct === undefined ? {} : { changePct: pct, movers: [{ name, ...(d.symbol ? { symbol: d.symbol } : {}), changePct: pct, ...(crypto ? { crypto: true } : {}) }], urgency: moveUrgency(pct, crypto) }),
    subject: name || undefined
  };
};

const weather = (d: WeatherArtifact, c: Ctx): Said | null => {
  const now = d.current;
  if (!now || !isNum(now.tempC)) return null;
  const forecast = forecastOf(d.daily);
  const today = forecast.find((f) => f.day === c.today);
  const rain = today?.rain;
  const wet = isNum(rain) && rain >= RAINY;
  const storm = isNum(now.code) && now.code >= 95;
  return {
    headline: `${c.deg(now.tempC)}${isText(now.description) ? `, ${now.description.toLowerCase()}` : ''}${wet ? `, ${Math.round(rain)}% chance of rain today` : ''}`,
    value: now.tempC,
    unit: '°C',
    forecast,
    subject: isText(d.location) ? cityOf(d.location) : undefined,
    urgency: storm ? 2 : wet ? 1 : 0
  };
};

const PHASE: Record<string, string> = { scheduled: 'On time', active: 'In the air', landed: 'Landed', cancelled: 'Cancelled', diverted: 'Diverted', unknown: 'No status yet' };

const flight = (d: FlightStatusArtifact, c: Ctx): Said | null => {
  if (!isText(d.flightNumber)) return null;
  if (d.unavailable || !d.status) return { headline: 'No live status', subject: d.flightNumber, state: 'empty' };
  const late = isNum(d.delayMin) && d.delayMin >= 15 ? Math.round(d.delayMin) : 0;
  const gone = d.status === 'cancelled' || d.status === 'diverted';
  const leaves = d.departure?.estimated || d.departure?.scheduled;
  const lands = d.arrival?.actual || d.arrival?.estimated || d.arrival?.scheduled;
  const when =
    d.status === 'scheduled' && leaves ? `, leaves ${[sayDay(dayOf(leaves) ?? c.today, c.today), sayTime(leaves)].filter(Boolean).join(' at ')}` : d.status === 'active' && lands ? `, lands ${sayTime(lands)}` : '';
  const dates: TileDate[] = [
    ...(leaves ? [{ at: leaves, label: `${d.flightNumber} leaves${d.departure?.code ? ` ${d.departure.code}` : ''}`, kind: 'departure' as const }] : []),
    ...(lands ? [{ at: lands, label: `${d.flightNumber} lands${d.arrival?.code ? ` in ${d.arrival.city || d.arrival.code}` : ''}`, kind: 'arrival' as const }] : [])
  ];
  const over = d.status === 'landed';
  return {
    headline: `${late && !gone ? (over ? `Landed ${late} min late` : `${late} min late`) : PHASE[d.status] ?? 'No status yet'}${gone ? '' : when}`,
    ...(isNum(d.delayMin) ? { value: d.delayMin, unit: 'min late' } : {}),
    dates: upcoming(dates, c.today),
    subject: d.flightNumber,
    urgency: gone ? 3 : late && !over ? (late >= 45 ? 3 : 2) : !over && leaves ? soonness(leaves, c.today) : 0
  };
};

const news = (d: NewsResultsArtifact): Said | null => {
  const items = rows(d.items).filter((i) => isText(i.title));
  if (!items.length) return null;
  return {
    headline: clip(items[0].title, 90),
    published: items.map((i) => i.publishedAt).filter(isText),
    subject: d.query?.trim() || d.topic || undefined
  };
};

const places = (d: PlacesResultsArtifact): Said | null => {
  const list = rows(d.results).filter((p) => isText(p.name));
  if (!list.length) return null;
  const nearest = [...list].filter((p) => isNum(p.distanceKm)).sort((a, b) => a.distanceKm! - b.distanceKm!)[0];
  return {
    headline: nearest ? `${plural(list.length, 'place')}, nearest ${nearest.name}` : `${plural(list.length, 'place')}, first ${list[0].name}`,
    subject: isText(d.near) && !/your location/i.test(d.near) ? cityOf(d.near) : undefined
  };
};

const MODE = { drive: 'by car', walk: 'on foot', bike: 'by bike' } as const;
const directions = (d: DirectionsArtifact): Said | null => {
  const mode = rows(d.modes).find((m) => m.mode === d.defaultMode && m.routes?.length) ?? rows(d.modes).find((m) => m.routes?.length);
  const route = mode?.routes[0];
  if (!mode || !isNum(route?.durationMin)) return null;
  const min = Math.round(route.durationMin);
  const time = min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`;
  return { headline: `${time} ${MODE[mode.mode]}${isNum(route.distanceKm) ? `, ${number(route.distanceKm, 1)} km` : ''}`, value: min, unit: 'min', subject: d.destination?.label };
};

const tape = (d: TickerTapeArtifact, c: Ctx): Said | null => {
  const movers = moversOf(rows(d.items), c.tile.tool);
  if (!movers.length) return null;
  const top = movers[0];
  return {
    headline: movers.length === 1 ? `${top.name} ${move(top.changePct)}` : `${upCount(movers).replace(/^a/, 'A')}. ${top.name} ${move(top.changePct)}`,
    movers,
    urgency: worst(movers)
  };
};

const portfolio = (d: PortfolioArtifact, c: Ctx): Said | null => {
  const movers = moversOf(rows(d.positions), c.tile.tool);
  const total = d.totals?.value;
  const held = rows(d.positions).some((p) => isNum(p.shares));
  const day = d.totals?.dayPnlPercent;
  if (!isNum(total) && !movers.length) return null;
  return {
    headline: isNum(total) && held ? `${money(total, d.currency || 'USD')}${isNum(day) ? `, ${move(day)}` : ''}` : `${upCount(movers).replace(/^a/, 'A')}. ${movers[0].name} ${move(movers[0].changePct)}`,
    ...(isNum(total) && held ? { value: total, unit: d.currency || 'USD' } : {}),
    ...(isNum(day) && held ? { changePct: day } : {}),
    movers,
    urgency: worst(movers),
    // What someone holds is theirs; a list of symbols is not.
    ...(held ? { private: true } : {})
  };
};

const comparison = (d: StockComparisonArtifact): Said | null => {
  const series = rows(d.series);
  if (!series.length) return null;
  const range = d.defaultRange ?? d.ranges?.[0];
  const moved = byMove(
    series.flatMap((s) => {
      const pts = (range && s.ranges?.[range]) || s.series || [];
      const a = pts[0]?.close;
      const b = pts[pts.length - 1]?.close;
      return isNum(a) && isNum(b) && a > 0 && pts.length > 1 ? [{ name: shortCompany(s.name || s.symbol), changePct: ((b - a) / a) * 100 }] : [];
    })
  ).sort((x, y) => y.changePct - x.changePct);
  const names = series.map((s) => shortCompany(s.name || s.symbol));
  return moved.length ? { headline: `${moved[0].name} leads, ${move(moved[0].changePct)}${range ? ` over ${range}` : ''}` } : { headline: names.slice(0, 3).join(', ') };
};

const MARKET = { stocks: 'Stocks', crypto: 'Crypto' } as const;
const sentiment = (d: MarketSentimentArtifact): Said | null => {
  const gauges = rows(d.gauges).filter((g) => isNum(g.score));
  if (!gauges.length) return null;
  const said = gauges.map((g) => `${gauges.length > 1 ? `${MARKET[g.market] ?? g.market} ` : ''}${Math.round(g.score)}${isText(g.rating) ? `, ${g.rating.toLowerCase()}` : ''}`);
  const extreme = gauges.some((g) => g.score <= 20 || g.score >= 80);
  return { headline: said.join('. '), value: Math.round(gauges[0].score), unit: 'of 100', subject: 'Fear and greed', urgency: extreme ? 1 : 0 };
};

const curve = (d: YieldCurveArtifact): Said | null => {
  const ten = rows(d.latest?.points).find((p) => p.label === '10Y')?.yieldPct;
  const spread = d.spread10y2y;
  if (!isNum(ten)) return null;
  const shape = isNum(spread) ? (spread < 0 ? `, ${number(-spread)} points below 2 years` : `, ${number(spread)} points above 2 years`) : '';
  return { headline: `10 years at ${number(ten)}%${shape}`, value: ten, unit: '%', subject: '10-year yield', urgency: isNum(spread) && spread < 0 ? 1 : 0 };
};

const currency = (d: CurrencyConverterArtifact): Said | null => {
  if (!isNum(d.rate) || !isText(d.from) || !isText(d.to)) return null;
  return { headline: `1 ${d.from} is ${number(d.rate, d.rate < 10 ? 4 : 2)} ${d.to}`, value: d.rate, unit: d.to, subject: `${d.from}/${d.to}` };
};

const debt = (d: DebtClockArtifact): Said | null => (isNum(d.amount) ? { headline: `$${big(d.amount)}`, value: d.amount, unit: 'USD', subject: d.label || undefined } : null);

const macro = (d: MacroTilesArtifact, c: Ctx): Said | null => {
  // Only readings that came from their source: old cards may hold remembered ones.
  const tiles = rows(d.tiles).filter((t) => (d.live || t.live) && isText(t.label) && (isNum(t.value) || isText(t.value)));
  if (!tiles.length) return null;
  const say = (t: (typeof tiles)[number]) => `${t.label} ${isNum(t.value) ? number(t.value) : t.value}${t.unit === '%' ? '%' : t.unit ? ` ${t.unit}` : ''}`;
  const dates = upcoming(tiles.filter((t) => isText(t.nextRelease)).map((t) => ({ at: t.nextRelease!, label: `${t.label} is updated`, kind: 'release' as const })), c.today, 4);
  return { headline: tiles.slice(0, 2).map(say).join(', '), dates };
};

const econ = (d: EconCalendarArtifact, c: Ctx): Said | null => {
  const events = d.stamp || d.live ? rows(d.events).filter((e) => isText(e.title) && isText(e.time) && !!dayOf(e.time)) : [];
  if (!events.length) return null;
  // A release known by its day only is ahead until that day is over.
  const ahead = events.filter((e) => (hasClock(e.time) ? instantOf(e.time) >= c.now.getTime() : dayOf(e.time)! >= c.today)).sort((a, b) => instantOf(a.time) - instantOf(b.time));
  const next = ahead.find((e) => e.importance === 3) ?? ahead[0];
  if (!next) return { headline: `${plural(events.length, 'release')}, all out`, dates: [] };
  const day = dayOf(next.time)!;
  return {
    headline: `${clip(next.title, 60)} ${onDay(day, c.today)}`,
    dates: ahead.filter((e) => e.importance === undefined || e.importance >= 2).slice(0, 8).map((e) => ({ at: e.time, label: clip(e.title, 60), kind: 'release' as const })),
    urgency: next.importance === 3 ? soonness(next.time, c.today) : 0
  };
};

const earnings = (d: EarningsCalendarArtifact, c: Ctx): Said | null => {
  const items = d.stamp || d.live ? rows(d.items).filter((i) => isText(i.symbol) && !!dayOf(i.date)) : [];
  if (!items.length) return null;
  const ahead = items.filter((i) => dayOf(i.date)! >= c.today && !isNum(i.epsActual)).sort((a, b) => dayOf(a.date)!.localeCompare(dayOf(b.date)!));
  const name = (i: (typeof items)[number]) => shortCompany(i.name || i.symbol);
  if (!ahead.length) return { headline: `${plural(items.length, 'report')}, all out`, dates: [] };
  return {
    headline: `${name(ahead[0])} reports ${onDay(dayOf(ahead[0].date)!, c.today)}`,
    dates: ahead.slice(0, 12).map((i) => ({ at: dayOf(i.date)!, label: `${name(i)} reports earnings`, kind: 'earnings' as const, subject: i.symbol })),
    urgency: soonness(ahead[0].date, c.today)
  };
};

/** Tables: the four live ones say their point; any other says how many rows it has. */
const table = (d: DataTableArtifact, c: Ctx): Said | null => {
  const list = rows(d.rows).filter((r) => Array.isArray(r) && r.length);
  if (!list.length) return null;
  const cell = (r: unknown[], i: number): unknown => {
    const v = r[i];
    return v && typeof v === 'object' && 'value' in v ? (v as { value: unknown }).value : v;
  };
  const text = (r: unknown[], i: number) => (isText(cell(r, i)) ? (cell(r, i) as string).trim() : '');
  const num = (r: unknown[], i: number) => (isNum(cell(r, i)) ? (cell(r, i) as number) : undefined);
  const strongest = (i: number) => [...list].filter((r) => num(r, i) !== undefined).sort((a, b) => Math.abs(num(b, i)!) - Math.abs(num(a, i)!))[0];
  switch (c.tile.tool) {
    case 'get_predictions': {
      const yes = num(list[0], 1);
      const first = list[0][0];
      // Two names in place of Yes and No: both with their chances stand under the question ("Lakers 62%, Celtics 38%").
      const named = first && typeof first === 'object' && 'sub' in first && isText((first as { sub?: unknown }).sub) ? (first as { sub: string }).sub : '';
      if (yes !== undefined && named) return { headline: `${clip(text(list[0], 0), 70)}: ${clip(named, 60)}`, value: yes, unit: '%' };
      return yes === undefined ? null : { headline: `${clip(text(list[0], 0), 70)}: ${number(yes, 0)}% yes`, value: yes, unit: '%' };
    }
    case 'get_funding_rates': {
      // Contracts pay at their own intervals ("4 h" in the third column): only the yearly figure beside it compares them.
      const spaced = list.some((r) => /^\d+ h$/.test(text(r, 2)));
      const top = strongest(spaced ? 3 : 1);
      const hours = Number(/^(\d+) h$/.exec(top ? text(top, 2) : '')?.[1] ?? 8);
      return top && num(top, 1) !== undefined ? { headline: `${text(top, 0)} pays most, ${number(num(top, 1)!, 4)}% every ${hours === 1 ? 'hour' : `${hours} hours`}` } : null;
    }
    case 'get_stablecoins': {
      const off = strongest(3);
      const bps = off && num(off, 3)!;
      if (bps === undefined) return null;
      const loose = Math.abs(bps) > 30;
      return { headline: loose ? `${text(off!, 0)} is ${number(Math.abs(bps) / 100)}% ${bps < 0 ? 'under' : 'over'} $1` : `${list.length === 1 ? text(off!, 0) : `All ${list.length}`} within 0.3% of $1`, urgency: loose ? 2 : 0 };
    }
    case 'get_cot_positioning': {
      const top = strongest(2);
      return top ? { headline: `${text(top, 0)} moved most, ${num(top, 2)! > 0 ? 'up' : 'down'} ${big(Math.abs(num(top, 2)!))} contracts` } : null;
    }
    default:
      return { headline: `${plural(list.length, 'row')}${text(list[0], 0) ? `, first ${clip(text(list[0], 0), 40)}` : ''}` };
  }
};

const itinerary = (d: ItineraryArtifact, c: Ctx): Said | null => {
  const days = rows(d.days);
  const start = dayOf(d.startDate) ?? dayOf(days.find((x) => dayOf(x.date))?.date);
  const end = dayOf(d.endDate) ?? dayOf([...days].reverse().find((x) => dayOf(x.date))?.date);
  const place = isText(d.destination) ? cityOf(d.destination) : undefined;
  if (!days.length && !start) return null;
  const outdoorKind = (kind?: string, name = '') => (kind === 'food' || kind === 'hotel' || kind === 'flight' || kind === 'train' ? false : soundsOutdoors(name));
  const stops: TileDate[] = days.flatMap((x, i) => {
    const day = dayOf(x.date) ?? (start ? addDays(start, i) : null);
    if (!day) return [];
    return rows(x.stops).filter((s) => isText(s.name)).map((s): TileDate => ({
      at: isText(s.time) && /^\d{2}:\d{2}$/.test(s.time) ? `${day}T${s.time}` : day,
      label: s.name,
      kind: s.kind === 'flight' ? 'departure' : 'stop',
      ...(outdoorKind(s.kind, s.name) ? { outdoors: true } : {}),
      ...(isText(s.address) ? { subject: s.address } : {})
    }));
  });
  const length = start && end && end >= start ? daysBetween(start, end) + 1 : days.length || 1;
  return {
    headline: start ? `${plural(length, 'day')}, ${start === end || !end ? sayDay(start, c.today) : `${sayDay(start, c.today)} to ${sayDay(end, c.today)}`}` : `${plural(days.length, 'day')}, ${plural(days.reduce((n, x) => n + rows(x.stops).length, 0), 'stop')}`,
    dates: [
      ...(start ? [{ at: start, label: place ?? d.title, kind: 'start' as const }] : []),
      ...(end ? [{ at: end, label: place ?? d.title, kind: 'end' as const }] : []),
      ...stops
    ],
    ...(d.weather?.daily ? { forecast: forecastOf(d.weather.daily) } : {}),
    subject: place
  };
};

const countdown = (d: TripCountdownArtifact, c: Ctx): Said | null => {
  const start = dayOf(d.startDate);
  if (!start || !isText(d.destination)) return null;
  const end = dayOf(d.endDate);
  const place = cityOf(d.destination);
  const left = rows(d.checklist).filter((x) => !x.done).length;
  return {
    headline: `${place} ${sayIn(start, c.today)}${left ? `, ${plural(left, 'thing')} left to do` : ''}`,
    dates: [{ at: start, label: place, kind: 'start' }, ...(end ? [{ at: end, label: place, kind: 'end' as const }] : [])],
    ...(d.weather?.daily ? { forecast: forecastOf(d.weather.daily) } : {}),
    subject: place,
    urgency: start >= c.today ? soonness(start, c.today) : 0
  };
};

const budget = (d: TripBudgetArtifact): Said | null => {
  if (!isNum(d.spent) || !isNum(d.total)) return null;
  const cur = d.currency || 'USD';
  const ratio = d.total > 0 ? d.spent / d.total : 0;
  return { headline: `${money(d.spent, cur)} of ${money(d.total, cur)} spent`, value: d.spent, limit: d.total, unit: cur, urgency: ratio >= 1 ? 2 : ratio >= 0.8 ? 1 : 0, private: true };
};

const goal = (d: GoalTrackerArtifact, c: Ctx): Said | null => {
  const steps = rows(d.milestones).filter((m) => isText(m.title));
  const dates = upcoming(steps.filter((m) => dayOf(m.due)).map((m) => ({ at: dayOf(m.due)!, label: m.title, kind: 'deadline' as const })), c.today);
  if (!steps.length) return null;
  return { headline: dates[0] ? `Next: ${clip(dates[0].label, 60)}, ${sayDay(dates[0].at, c.today)}` : plural(steps.length, 'milestone'), dates, subject: d.title, urgency: dates[0] && soonness(dates[0].at, c.today) ? 1 : 0 };
};

const boardingPass = (d: BoardingPassArtifact): Said | null =>
  isText(d.flightNumber)
    ? { headline: [d.gate ? `Gate ${d.gate}` : '', d.seat ? `seat ${d.seat}` : '', d.boardingTime ? `boards ${d.boardingTime}` : ''].filter(Boolean).join(', ') || d.flightNumber, subject: d.flightNumber, private: true }
    : null;

const fares = (d: FlightResultsArtifact, c: Ctx): Said | null => {
  const best = rows(d.offers).filter((o) => isNum(o.price)).sort((a, b) => a.price - b.price)[0];
  const day = dayOf(d.departureDate);
  return best ? { headline: `From ${money(best.price, best.currency || 'USD')}, ${d.origin} to ${d.destination}${day ? `, ${sayDay(day, c.today)}` : ''}`, value: best.price, unit: best.currency || 'USD' } : null;
};

/** Rates as their source published them. A card without one (from before 2027) held remembered figures: nothing is said. */
const banks = (d: CentralBankWatchArtifact, c: Ctx): Said | null => {
  const list = d.stamp ? rows(d.banks).filter((b) => isText(b.name) && isNum(b.ratePct)) : [];
  if (!list.length) return null;
  const moved = list.filter((b) => b.changed && !!dayOf(b.changed.date)).sort((a, b) => b.changed!.date.localeCompare(a.changed!.date))[0];
  const [first] = list;
  return {
    headline: moved?.changed
      ? `${moved.code || moved.name} went ${moved.changed.by < 0 ? 'down' : 'up'} ${number(Math.abs(moved.changed.by))} points to ${number(moved.ratePct)}% ${onDay(dayOf(moved.changed.date)!, c.today)}`
      : `${first.code || first.name} at ${number(first.ratePct)}%`
  };
};

/** What a company last filed. */
const filings = (d: CompanyFilingsArtifact, c: Ctx): Said | null => {
  const [last] = rows(d.filings).filter((f) => isText(f.what) && !!dayOf(f.filed));
  return last && isText(d.name) ? { headline: `${clip(shortCompany(d.name), 50)}: ${last.what.charAt(0).toLowerCase()}${last.what.slice(1)} filed ${onDay(dayOf(last.filed)!, c.today)}`, subject: d.symbol } : null;
};

const heatmap = (d: HeatmapArtifact): Said | null => {
  const cells = [...rows(d.cells), ...rows(d.groups).flatMap((g) => rows((g as { cells?: { label: string; value?: number }[] }).cells))].filter((x) => isText(x.label) && isNum(x.value));
  if (!cells.length || (d.unit && d.unit !== '%')) return null;
  const movers = byMove(cells.map((x) => ({ name: x.label, symbol: x.label, changePct: x.value! })));
  return { headline: `${upCount(movers).replace(/^a/, 'A')}. ${movers[0].name} ${move(movers[0].changePct)}`, movers: movers.slice(0, 12), urgency: worst(movers) };
};

const agenda = (d: CalendarAgendaArtifact, c: Ctx): Said | null => {
  const events = rows(d.events).filter((e) => isText(e.start) && isText(e.title) && e.status !== 'cancelled');
  const ahead = events
    .filter((e) => (e.allDay || !hasClock(e.start!) ? dayOf(e.start)! >= c.today : instantOf(e.end || e.start!) >= c.now.getTime()))
    .sort((a, b) => instantOf(a.start!) - instantOf(b.start!));
  if (!ahead.length) return { headline: 'Nothing coming up', private: true, dates: [] };
  const [next] = ahead;
  const day = dayOf(next.start)!;
  const time = next.allDay ? '' : sayTime(next.start!);
  return {
    headline: `${clip(next.title, 60)} ${sayDay(day, c.today)}${time ? ` at ${time}` : ''}`,
    dates: ahead.slice(0, 20).map((e) => ({ at: e.allDay ? dayOf(e.start)! : e.start!, label: clip(e.title, 60), kind: 'meeting' as const, ...(isText(e.location) ? { subject: e.location } : {}) })),
    urgency: day === c.today ? 1 : 0,
    private: true
  };
};
const hasClock = (s: string) => /T\d{2}:\d{2}/.test(s);

const inbox = (d: EmailInboxArtifact): Said | null => {
  const mail = rows(d.emails);
  const unread = mail.filter((m) => m.unread);
  const key = unread.filter((m) => m.important || m.starred);
  if (!mail.length) return { headline: 'Nothing here', private: true };
  return {
    headline: unread.length ? `${number(unread.length, 0)} unread${key.length ? `, ${key.length} marked important` : ''}` : 'All read',
    value: unread.length,
    unit: 'unread',
    urgency: key.length ? 1 : 0,
    private: true
  };
};

const metrics = (d: MetricBoardArtifact): Said | null => {
  const t = rows(d.tiles).filter((x) => isText(x.label) && (isNum(x.value) || isText(x.value)));
  if (!t.length) return null;
  const say = (x: (typeof t)[number]) => `${x.label} ${isNum(x.value) ? number(x.value) : x.value}${x.unit ? (x.unit === '%' ? '%' : ` ${x.unit}`) : ''}`;
  return { headline: t.slice(0, 2).map(say).join(', '), urgency: t.some((x) => x.status === 'bad') ? 1 : 0 };
};

const pack = (d: PackingListArtifact): Said | null => {
  const n = rows(d.groups).reduce((sum, g) => sum + rows(g.items).length, 0);
  return n ? { headline: `${plural(n, 'thing')} to pack`, subject: isText(d.destination) ? cityOf(d.destination) : undefined } : null;
};

/** What the pinned recipe makes and how long it takes, or how many there are to choose from. */
const cookAlong = (d: CookAlongArtifact): Said | null => {
  const r = d.recipe;
  if (!r) return rows(d.ideas).length ? { headline: `${plural(rows(d.ideas).length, 'recipe')} to choose from` } : null;
  const makes = isNum(r.servings) ? (isText(r.makes) ? `makes ${r.servings} ${r.makes}` : `serves ${r.servings}`) : '';
  return { headline: [r.title, makes, isNum(r.minutes) ? minutesWords(r.minutes) : ''].filter(Boolean).join(', '), subject: r.title };
};

/** A trip pinned as a card has no choices of its own: it says the dates that were asked for, or that they are open. */
const tripCard = (d: unknown, c: Ctx): Said | null => {
  const board = readTripBoard(d);
  if (!board) return null;
  const line = tripLine({ tripId: board.tripId, research: [], choices: [], picks: [], hidden: [], notes: [] }, board, c.today);
  return {
    headline: line.headline, subject: line.subject, ...(line.also ? { also: line.also } : {}),
    ...(line.span ? { dates: [{ at: line.span.start, label: `${line.subject} starts`, kind: 'start' }, { at: line.span.end, label: `${line.subject} ends`, kind: 'end' }] } : {})
  };
};

const dayAndTime = (at: string, today: string): string => {
  const day = dayOf(at);
  return day ? [onDay(day, today), sayTime(at)].filter(Boolean).join(' at ') : '';
};

/** The launch to wait for, or how the last one went. A time is said only as exactly as it is known. */
const launches = (d: LaunchScheduleArtifact, c: Ctx): Said | null => {
  const all = rows(d.launches).filter((l) => isText(l.name) && isText(l.at));
  if (d.when === 'recent') {
    const l = all[0];
    if (!l) return null;
    const went = l.state === 'failure' ? 'failed' : l.state === 'partial' ? 'went partly well' : l.state === 'success' ? 'went well' : 'flew';
    return { headline: `${clip(l.name, 60)} ${went} ${onDay(dayOf(l.at) ?? c.today, c.today)}`, subject: d.about };
  }
  const l = all.find((x) => x.state === 'flying' || (x.known === 'minute' || x.known === 'hour' ? instantOf(x.at) > c.now.getTime() : x.at.slice(0, 10) >= c.today));
  if (!l) return null;
  const at = l.known === 'minute' || l.known === 'hour' ? l.at : l.known === 'day' ? l.at.slice(0, 10) : null;
  const when = at ? dayAndTime(at, c.today) : 'date not set yet';
  return {
    headline: `${clip(l.name, 60)}${l.state === 'flying' ? ' is in flight' : l.state === 'hold' ? ' is on hold' : `, ${when}`}`,
    ...(at ? { dates: upcoming([{ at, label: `${clip(l.name, 60)} launches` }], c.today) } : {}),
    subject: d.about,
    urgency: l.state === 'flying' ? 2 : at ? soonness(at, c.today) : 0
  };
};

const pairing = (m: SportsMatch): string => (m.score ? `${m.home} ${m.score[0]} : ${m.score[1]} ${m.away}` : `${m.home} against ${m.away}`);

const matches = (d: SportsBoardArtifact, c: Ctx): Said | null => {
  const real = (m: SportsMatch) => isText(m.home) && isText(m.away) && isText(m.date);
  const ahead = rows(d.upcoming).filter(real).filter((m) => (m.at ? instantOf(m.at) > c.now.getTime() : m.date >= c.today));
  const next = ahead[0];
  const last = rows(d.results).filter(real)[0];
  if (next) {
    const at = next.at ?? next.date;
    return {
      headline: `${clip(pairing(next), 80)}, ${dayAndTime(at, c.today)}`,
      dates: upcoming(ahead.slice(0, 3).map((m) => ({ at: m.at ?? m.date, label: pairing(m) })), c.today),
      subject: d.team ?? d.league,
      ...(last ? { also: `Last result: ${pairing(last)}` } : {}),
      urgency: d.team ? soonness(at, c.today) : 0
    };
  }
  return last ? { headline: `${clip(pairing(last), 80)}, ${dayAndTime(last.date, c.today)}`, subject: d.team ?? d.league } : null;
};

/** What leaves next, by the station's own clock. */
const departures = (d: DepartureBoardArtifact, c: Ctx): Said | null => {
  const at = (x: { planned?: string; expected?: string }) => x.expected ?? x.planned;
  const next = rows(d.departures).find((x) => !x.cancelled && isText(x.line) && isText(at(x)) && instantOf(at(x)!) >= c.now.getTime());
  if (!next) return isText(d.station) ? { headline: 'Nothing listed to leave soon', state: 'empty', subject: d.station } : null;
  let clock: string;
  try {
    clock = new Date(instantOf(at(next)!)).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', timeZone: d.tz });
  } catch {
    clock = sayTime(at(next)!);
  }
  return { headline: `${clip(next.line, 20)}${isText(next.to) ? ` to ${clip(next.to, 50)}` : ''} at ${clock}${next.platform ? `, platform ${next.platform}` : ''}`, subject: d.station };
};

const screenTitle = (d: ScreenTitleArtifact, c: Ctx): Said | null => {
  if (!isText(d.title)) return null;
  const at = d.next?.at;
  if (at && (dayOf(at) ?? '') >= c.today) {
    return {
      headline: `Next episode ${dayAndTime(at, c.today)}`,
      dates: upcoming([{ at, label: `${d.title}: next episode` }], c.today),
      subject: d.title
    };
  }
  return { headline: `${clip(d.title, 70)}${isText(d.status) ? `. ${d.status}` : isText(d.years) ? `, ${d.years}` : ''}`, subject: d.title };
};

const books = (d: BookFinderArtifact): Said | null => {
  const all = rows(d.books).filter((b) => isText(b?.title));
  const first = all[0];
  if (!first) return null;
  const by = rows(first.by)[0];
  return { headline: clip(`${first.title}${by ? ` by ${by}` : ''}${all.length > 1 ? `, and ${plural(all.length - 1, 'more book')}` : ''}`, 90), subject: d.ask?.subject || d.ask?.author || first.title };
};

/** The model that fits best, never what it costs: this line is saved, and a shop's price may not be (products/keep.ts). */
const products = (d: ProductFinderArtifact): Said | null => {
  const [first, ...rest] = rankProducts(d, startChoices(d)).list;
  if (!first) return null;
  const { name } = first.item;
  const named = [first, ...rest].filter((p) => p.recalled);
  if (named.length) return { headline: `A safety recall names the ${clip(named[0].item.name, 60)}`, subject: d.need, urgency: 2 };
  return { headline: clip(rest.length ? `${name} fits best of the ${rest.length + 1} compared` : name, 90), subject: d.need };
};

/** What the check said, never "no recalls" for a list that did not answer. The list a person keeps is not in the card's data. */
const recalls = (d: RecallWatchArtifact): Said | null => {
  const all = rows(d.answers).filter((a) => isText(a?.thing?.product));
  if (!all.length) return d.mine ? { headline: 'Your list of things to check for recalls' } : null;
  const states = all.map((a) => ({ name: thingName(a.thing), state: answerState(a) }));
  return {
    headline: clip(all.length === 1 ? answerSentence(all[0], all[0].notices, d.since) : answersSentence(states), 90),
    subject: all.length === 1 ? states[0].name : undefined,
    ...(states.some((s) => s.state === 'match') ? { urgency: 2 } : {})
  };
};

/** Which costs least to run at the official test's own driving. A recall that says not to drive it comes first. */
const cars = (d: CarChooserArtifact): Said | null => {
  const all = rows(d.cars).filter((c) => isText(c?.model));
  if (!all.length) return Array.isArray(d.cars) ? { headline: 'No car was found', state: 'empty' } : null;
  const said = boardWords({ ...d, cars: all, driving: {} });
  if (!said) return null;
  const urgent = all.find((c) => urgentWords(c));
  return { headline: clip(urgent ? `Recall of the ${carName(urgent)}: ${urgentWords(urgent)[0].toLowerCase()}${urgentWords(urgent).slice(1)}` : said, 120), subject: all.length === 1 ? carName(all[0]) : undefined, ...(urgent ? { urgency: 2 } : {}) };
};

/** The sentence the card opens with, from the figures it came with. Private: it can name what a person pays or has saved. */
const homes = (d: RentOrBuyArtifact): Said | null =>
  d.figures && typeof d.figures.price === 'number' ? { headline: homeLine(d, { compounding: d.halfYear ? 'half-year' : 'month', ...(d.tax?.on ? { tax: d.tax } : {}) }), subject: d.place, private: true } : null;

const games = (d: GameDealsArtifact): Said | null => {
  const all = rows(d.games).filter((g) => isText(g?.title) && Array.isArray(g.stores));
  const [first] = all;
  if (!first) return d.asks === 'mine' ? { headline: 'Your list of games' } : null;
  const { now } = verdictOf(first);
  return { headline: clip(all.length > 1 ? leadWords({ games: all }) : `${first.title}${now === undefined ? '' : `, ${usd(now)}`}. ${leadWords({ games: all })}`, 90), subject: all.length === 1 ? first.title : undefined };
};

/** What was found, in the words the card itself uses. The claim is named, so that "this" is never read alone. */
const evidence = (d: EvidenceBoardArtifact): Said | null => (isText(d.claim) ? { headline: verdictLine(weigh(rows(d.findings), d.about)), subject: clip(d.claim, 90) } : null);

/** What kind of card it is, never which medicine: this line is kept with a board and read out in its summary. */
const medicines = (d: MedicineLeafletArtifact): Said | null => (Array.isArray(d.medicines) ? { headline: leafletLine({ medicines: d.medicines, pairs: rows(d.pairs), mine: d.mine }, false) } : null);

/** The best hour of the night, and the eclipses and showers to come. */
const sky = (d: SkyTonightData, c: Ctx): Said | null => {
  const { night, place } = d;
  if (!night?.lowest || !place?.tz) return null;
  const hours = hoursOf(night, place, d.cloud);
  const now = c.now.getTime();
  const best = bestOf(night, place, hours, now > night.from && now < night.to ? now : undefined);
  const special = rows(d.ahead).filter((a) => a.kind === 'shower' || a.kind === 'lunar_eclipse' || a.kind === 'solar_eclipse');
  return {
    headline: skyLead(night, place, best, hours, clockFor(place.tz)).replace(/\.$/, ''),
    subject: isText(place.label) ? place.label : undefined,
    dates: upcoming(special.map((a) => ({ at: new Date(a.at).toISOString(), label: aheadTitle(a) })), c.today, 4),
    urgency: night.showers.some((s) => s.best) || special.some((a) => a.kind !== 'shower' && a.at >= night.from && a.at < night.to) ? 1 : 0
  };
};

/** What was designed, in the figures its card leads with. */
const design = (d: unknown): Said | null => {
  const facts = designFacts(d);
  return facts ? { headline: `${facts.parts}, ${facts.size}, ${facts.mass}`, subject: clip(facts.title, 80) } : null;
};

const embedded = (a: { type?: string; data?: unknown } | undefined, c: Ctx): Said | null => (a && typeof a.type === 'string' ? extract({ type: a.type, data: a.data }, c) : null);

const EXTRACTORS: Record<string, (data: never, c: Ctx) => Said | null> = {
  stock_quote: quote,
  weather,
  flight_status: flight,
  news_results: news,
  places_results: places,
  directions,
  ticker_tape: tape,
  portfolio,
  stock_comparison: comparison,
  market_sentiment: sentiment,
  yield_curve: curve,
  currency_converter: currency,
  debt_clock: debt,
  macro_tiles: macro,
  econ_calendar: econ,
  earnings_calendar: earnings,
  data_table: table,
  map: (d: MapArtifact) => (rows(d.markers).length ? { headline: `${plural(rows(d.markers).length, 'place')}${isText(d.title) ? ` on ${clip(d.title, 50)}` : ' on the map'}` } : null),
  video_results: (d: VideoResultsArtifact) => (rows(d.results).length ? { headline: `${plural(rows(d.results).length, 'video')} on ${clip(d.query || 'this', 50)}`, subject: d.query || undefined } : null),
  // Cards pinned from a chat, and the connected-account tiles.
  itinerary,
  trip_board: tripCard,
  trip_countdown: countdown,
  trip_budget: budget,
  goal_tracker: goal,
  packing_list: pack,
  cook_along: cookAlong,
  boarding_pass: boardingPass,
  flight_results: fares,
  central_bank_watch: banks,
  company_filings: filings,
  market_heatmap: heatmap,
  metric_board: metrics,
  calendar_agenda: agenda,
  email_inbox: inbox,
  email_unread: inbox,
  launch_schedule: launches,
  sports_board: matches,
  departure_board: departures,
  screen_title: screenTitle,
  book_finder: books,
  product_finder: products,
  recall_watch: recalls,
  evidence_board: evidence,
  medicine_leaflet: medicines,
  sky_tonight: sky,
  car_chooser: cars,
  rent_or_buy: homes,
  game_deals: games,
  design_3d: design,
  whats_changed: (d: WhatsChangedArtifact) => {
    const top = [...rows(d.changes)].filter((x) => isText(x.title)).sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0))[0];
    return top ? { headline: clip(top.title, 90) } : null;
  },
  learning_path: (d: LearningPathArtifact) => (rows(d.modules).length ? { headline: plural(rows(d.modules).length, 'module'), subject: d.topic || d.title } : null),
  flashcards: (d: FlashcardsArtifact) => (rows(d.cards).length ? { headline: plural(rows(d.cards).length, 'card'), subject: d.topic || d.title } : null),
  world_clocks: (d: WorldClocksArtifact) => (rows(d.zones).length ? { headline: rows(d.zones).slice(0, 3).map((z) => z.label).join(', ') } : null),
  live_monitor: (d: LiveMonitorArtifact, c) => (d.artifact ? embedded(d.artifact, c) : { headline: 'No reading yet', state: 'empty' }),
  widget_stack: (d: WidgetStackArtifact, c) => {
    const said = rows(d.items).map((i) => embedded(i, c)).filter((x): x is Said => !!x);
    return said.sort((a, b) => (b.urgency ?? 0) - (a.urgency ?? 0))[0] ?? null;
  }
};

/** The card types a tile can speak for. */
export const SUMMARIZED_TYPES: readonly string[] = Object.keys(EXTRACTORS);

const extract = (artifact: TileArtifact, c: Ctx): Said | null => {
  const read = EXTRACTORS[artifact.type] as ((data: unknown, c: Ctx) => Said | null) | undefined;
  if (!read || !artifact.data || typeof artifact.data !== 'object') return null;
  try {
    return read(artifact.data, c);
  } catch {
    // A card in a shape nobody expected still shows on the board; it just has nothing to add up here.
    return null;
  }
};

const drop = <T extends object>(o: T): T => {
  const out = { ...o };
  for (const k of Object.keys(out) as (keyof T)[]) if (out[k] === undefined) delete out[k];
  return out;
};

/** A live tile's card, in one line. A type with no extractor gives the label and nothing else. */
export const summarizeTile = (tile: Pick<BoardTile, 'tool' | 'args' | 'label'>, artifact: TileArtifact | null, now: Date, opts: SummaryOptions = {}): TileSummary => {
  const label = tile.label ?? '';
  if (!artifact) return { headline: label, state: 'empty', urgency: 0 };
  const said = extract(artifact, { tile, now, today: dayOf(now)!, deg: (x) => degrees(x, opts.fahrenheit ?? usesFahrenheit()) });
  if (!said) return { headline: label, state: 'ok', urgency: 0 };
  return drop({ state: 'ok', urgency: 0, ...said }) as TileSummary;
};

/** A tile whose read failed. `message` is the tool's own reason. */
export const failedSummary = (message: string): TileSummary => ({ headline: clip(message || 'Could not load', 120), state: 'error', urgency: 1 });
