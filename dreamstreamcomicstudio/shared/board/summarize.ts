// What a live tile says, in one line, with the few facts the brief and the suggestions read across tiles: its number, how
// it moved, its dates, its forecast. One extractor per card type. Everything here comes from the card; a field the card
// does not carry is left out, never filled in.
import type {
  BoardingPassArtifact, CalendarAgendaArtifact, CentralBankWatchArtifact, CurrencyConverterArtifact, DataTableArtifact, DebtClockArtifact,
  DirectionsArtifact, EarningsCalendarArtifact, EconCalendarArtifact, EmailInboxArtifact, FlashcardsArtifact, FlightResultsArtifact,
  FlightStatusArtifact, GoalTrackerArtifact, HeatmapArtifact, ItineraryArtifact, LearningPathArtifact, LiveMonitorArtifact, MacroTilesArtifact,
  MapArtifact, MarketSentimentArtifact, MetricBoardArtifact, NewsResultsArtifact, PackingListArtifact, PlacesResultsArtifact, PortfolioArtifact,
  StockComparisonArtifact, StockQuoteArtifact, TickerTapeArtifact, TripBudgetArtifact, TripCountdownArtifact, VideoResultsArtifact,
  WeatherArtifact, WhatsChangedArtifact, WidgetStackArtifact, WorldClocksArtifact, YieldCurveArtifact
} from '../../apiTypes';
import { cityOf } from './places.js';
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

export const usesFahrenheit = (): boolean => {
  const lang = (globalThis as { navigator?: { language?: string } }).navigator?.language ?? '';
  return ['US', 'LR', 'MM'].includes(lang.split('-')[1]?.toUpperCase() ?? '');
};

export const degrees = (celsius: number, fahrenheit = usesFahrenheit()): string => `${Math.round(fahrenheit ? (celsius * 9) / 5 + 32 : celsius)}°`;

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
  const tiles = rows(d.tiles).filter((t) => isText(t.label) && (isNum(t.value) || isText(t.value)));
  if (!tiles.length) return null;
  const say = (t: (typeof tiles)[number]) => `${t.label} ${isNum(t.value) ? number(t.value) : t.value}${t.unit === '%' ? '%' : t.unit ? ` ${t.unit}` : ''}`;
  const dates = upcoming(tiles.filter((t) => isText(t.nextRelease)).map((t) => ({ at: t.nextRelease!, label: `${t.label} is updated`, kind: 'release' as const })), c.today, 4);
  return { headline: tiles.slice(0, 2).map(say).join(', '), dates };
};

const econ = (d: EconCalendarArtifact, c: Ctx): Said | null => {
  const events = rows(d.events).filter((e) => isText(e.title) && isText(e.time));
  if (!events.length) return null;
  const ahead = events.filter((e) => instantOf(e.time) >= c.now.getTime()).sort((a, b) => instantOf(a.time) - instantOf(b.time));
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
  const items = rows(d.items).filter((i) => isText(i.symbol) && !!dayOf(i.date));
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
      return yes === undefined ? null : { headline: `${clip(text(list[0], 0), 70)}: ${number(yes, 0)}% yes`, value: yes, unit: '%' };
    }
    case 'get_funding_rates': {
      const top = strongest(1);
      return top ? { headline: `${text(top, 0)} pays most, ${number(num(top, 1)!, 4)}% every 8 hours` } : null;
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

const banks = (d: CentralBankWatchArtifact, c: Ctx): Said | null => {
  const list = rows(d.banks).filter((b) => isText(b.name));
  if (!list.length) return null;
  const dates = upcoming(list.filter((b) => dayOf(b.nextMeeting)).map((b) => ({ at: dayOf(b.nextMeeting)!, label: `${b.code || b.name} decides`, kind: 'release' as const })), c.today);
  return { headline: dates[0] ? `${dates[0].label} ${onDay(dates[0].at, c.today)}` : `${list[0].code || list[0].name} at ${number(list[0].ratePct)}%`, dates, urgency: dates[0] ? soonness(dates[0].at, c.today) : 0 };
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
  trip_countdown: countdown,
  trip_budget: budget,
  goal_tracker: goal,
  packing_list: pack,
  boarding_pass: boardingPass,
  flight_results: fares,
  central_bank_watch: banks,
  market_heatmap: heatmap,
  metric_board: metrics,
  calendar_agenda: agenda,
  email_inbox: inbox,
  email_unread: inbox,
  whats_changed: (d: WhatsChangedArtifact) => {
    const top = [...rows(d.changes)].filter((x) => isText(x.title)).sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0))[0];
    return top ? { headline: clip(top.title, 90) } : null;
  },
  learning_path: (d: LearningPathArtifact) => (rows(d.modules).length ? { headline: plural(rows(d.modules).length, 'module'), subject: d.topic || d.title } : null),
  flashcards: (d: FlashcardsArtifact) => (rows(d.cards).length ? { headline: plural(rows(d.cards).length, 'card'), subject: d.topic || d.title } : null),
  world_clocks: (d: WorldClocksArtifact) => (rows(d.zones).length ? { headline: rows(d.zones).slice(0, 3).map((z) => z.label).join(', ') } : null),
  live_monitor: (d: LiveMonitorArtifact, c) => embedded(d.artifact, c),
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
