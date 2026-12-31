// What a small tile says: one number (or the first lines of a list) taken straight from the card's own data.
// Pure. A type it does not know gives null, and the tile shows the card's compact layout instead.
import type {
  BookFinderArtifact, ChatArtifact, EvidenceBoardArtifact, CookAlongArtifact, CurrencyConverterArtifact, DebtClockArtifact, Design3DArtifact, FlightPhase, FlightStatusArtifact, MarketSentimentArtifact, MetricBoardArtifact,
  NewsResultsArtifact, PlacesResultsArtifact, MedicineLeafletArtifact, ProductFinderArtifact, RecallWatchArtifact, StockQuoteArtifact, TickerTapeArtifact, WeatherArtifact, YieldCurveArtifact
} from '../../../apiTypes';
import { readTripBoard, researchOf, tripFacts } from '../../../shared/board/data/tripBoard';
import type { TripBoardSaved } from '../../../shared/board/data/types';
import { dayOf } from '../../../shared/board/when';
import { minutesWords } from '../../../shared/cook/method';
import { rankIdeas } from '../../../shared/cook/pantry';
import { designFacts } from '../../../shared/design3d/facts';
import { pricesFresh } from '../../../shared/products/keep';
import { priceText, rankProducts } from '../../../shared/products/rank';
import { wholeBoard } from '../../../shared/evidence/whole';
import { applyMoves, KIND_NAMES, SIDE_NAMES, summarize } from '../../../shared/evidence/strength';
import { partName } from '../../../shared/medicines/parts';
import { byWeight, labelName, pairWords } from '../../../shared/medicines/words';
import { recallWords, useWords as carUse, namesOf as carNames } from '../../../shared/cars/words';
import { unitsFor } from '../../../shared/cars/units';
import { thingName } from '../../../shared/recalls/match';
import { answerState, dayWords, stateName } from '../../../shared/recalls/words';
import { formatTemp, tempIn, unitsOf } from '../../../shared/weather/units';
import { formatPrice } from '../artifacts/kit/format';
import type { CarChooserArtifact, GameDealsArtifact, RentOrBuyArtifact } from '../../../apiTypes';
import type { SkyTonightArtifact } from '../../../apiTypes';
import { bestOf, hoursOf } from '../../../shared/sky/judge';
import { clockFor } from '../../../shared/sky/when';
import { listed, planetsUp } from '../../../shared/sky/words';
import { orderGames, fits, usd, verdictOf, verdictShort } from '../../../shared/games/deals';
import { affordable, loanPlan, runHome, tippingPoint } from '../../../shared/homes/rentOrBuy';
import { about, money, percent, TIPPING_RANGE } from '../../../shared/homes/words';
import { keptChoices as gameChoices } from '../artifacts/games/useGames';
import { plannedHome } from '../artifacts/homes/usePlan';
import { keptMoves } from '../artifacts/evidence/useMoves';
import { keptChoices } from '../artifacts/products/choices';
import { staleAt, stampWords } from '../artifacts/marketWords';

export type Direction = 'up' | 'down' | 'flat';

export interface FaceRow {
  label: string;
  value?: string;
  /** Market moves only: inked with the up and down tones, and always worded with a sign. */
  move?: { text: string; direction: Direction };
  meta?: string;
  /** Open-Meteo weather code, drawn as an icon. */
  weather?: number;
}

export interface TileFace {
  /** The number people came for, ready to read. */
  value?: string;
  /** The same number, for telling whether it moved. */
  raw?: number;
  /** How to word a move between two reads: a percentage, or a plain difference with this unit. */
  moveBy?: 'percent' | { one: string; many: string; digits: number };
  caption?: string;
  move?: { text: string; direction: Direction };
  weather?: { code: number; isDay: boolean };
  /** 0 to 100, drawn as a bar with its two ends named. */
  gauge?: { score: number; low: string; high: string };
  spark?: number[];
  rows?: FaceRow[];
  /** Something is happening right now: a market is open, a flight is in the air. */
  live?: string;
}

const dir = (n: number): Direction => (n > 0 ? 'up' : n < 0 ? 'down' : 'flat');
const signed = (n: number, digits: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(digits)}`;
const num = (n: number, min: number, max: number) => new Intl.NumberFormat(undefined, { minimumFractionDigits: min, maximumFractionDigits: max }).format(n);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** The card's own price format, with more digits below one so a small coin never reads as zero. */
const price = (n: number, currency = 'USD'): string => {
  if (n === 0 || Math.abs(n) >= 1) return formatPrice(n, currency);
  const digits = Math.abs(n) >= 0.01 ? 4 : 8;
  return formatPrice(1, currency).replace(/1(\.0+)?/, num(n, 2, digits));
};

/** The weather card's own units, so the small tile and the full card never disagree. */
const readerTemp = () => unitsOf(typeof navigator === 'undefined' ? undefined : navigator.language).temp;

const weekday = (iso: string) => {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(undefined, { weekday: 'short' });
};

const clock = (iso?: string) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : undefined;
};

const FLIGHT_WORDS: Record<FlightPhase, string> = {
  scheduled: 'On schedule',
  active: 'In the air',
  landed: 'Landed',
  cancelled: 'Cancelled',
  diverted: 'Diverted',
  unknown: 'Status not known'
};

const today = () => dayOf(new Date())!;
/** A saved trip: its dates, how soon, the price and the picks. Null when its research cannot be read here. */
export const tripFace = (saved: TripBoardSaved, day: string = today()): TileFace | null => {
  const board = researchOf(saved);
  return board ? { rows: tripFacts(saved, board, day) } : null;
};

const faces: Partial<Record<ChatArtifact['type'] | 'trip_board', (data: never) => TileFace | null>> = {
  stock_quote: (d: StockQuoteArtifact) => {
    if (!isNum(d.price)) return null;
    // When the price is from, once a card says so: "Delayed 15 min, 3:42 PM".
    const caption = d.stamp ? stampWords(d.stamp) : d.marketState === 'pre' ? 'Before the open' : d.marketState === 'after' ? 'After hours' : d.marketState === 'closed' ? 'Market closed' : 'Today';
    return {
      value: price(d.price, d.currency || 'USD'),
      raw: d.price,
      moveBy: 'percent',
      ...(isNum(d.changePercent) ? { move: { text: `${signed(d.changePercent, 2)}%`, direction: dir(d.changePercent) } } : {}),
      caption,
      spark: d.series?.map((p) => p.close).filter(isNum),
      // A live mark only on a price that is: not on a delayed one, nor on one read a while ago.
      ...(d.marketState === 'open' && (!d.stamp || (d.stamp.timing === 'live' && (staleAt(d.stamp) ?? 0) > Date.now())) ? { live: 'Market open' } : {})
    };
  },
  currency_converter: (d: CurrencyConverterArtifact) => {
    if (!isNum(d.rate)) return null;
    return {
      value: num(d.rate, 2, d.rate < 10 ? 4 : 2),
      raw: d.rate,
      moveBy: 'percent',
      caption: `${d.to} for 1 ${d.from}`,
      ...(isNum(d.vsAvgPct) ? { move: { text: `${signed(d.vsAvgPct, 1)}% vs 30 days`, direction: dir(d.vsAvgPct) } } : {}),
      spark: d.series?.map((p) => p.rate).filter(isNum)
    };
  },
  weather: (d: WeatherArtifact) => {
    if (!isNum(d.current?.tempC)) return null;
    const today = d.daily?.[0];
    const unit = readerTemp();
    return {
      value: formatTemp(d.current.tempC, unit),
      raw: Math.round(tempIn(d.current.tempC, unit)),
      moveBy: { one: 'degree', many: 'degrees', digits: 0 },
      caption: [d.current.description, today ? `${formatTemp(today.minC, unit)} to ${formatTemp(today.maxC, unit)}` : ''].filter(Boolean).join(', '),
      weather: { code: d.current.code, isDay: d.current.isDay },
      rows: (d.daily ?? []).slice(1, 6).map((day) => ({ label: weekday(day.date), value: formatTemp(day.maxC, unit), meta: formatTemp(day.minC, unit), weather: day.code }))
    };
  },
  market_sentiment: (d: MarketSentimentArtifact) => {
    const [first, second] = d.gauges ?? [];
    if (!first || !isNum(first.score)) return null;
    const name = (m: string) => (m === 'crypto' ? 'Crypto' : 'Stocks');
    return {
      value: String(Math.round(first.score)),
      raw: Math.round(first.score),
      moveBy: { one: 'point', many: 'points', digits: 0 },
      caption: `${name(first.market)}: ${first.rating.toLowerCase()}`,
      gauge: { score: first.score, low: 'Fear', high: 'Greed' },
      ...(second && isNum(second.score) ? { rows: [{ label: name(second.market), value: String(Math.round(second.score)), meta: second.rating.toLowerCase() }] } : {})
    };
  },
  debt_clock: (d: DebtClockArtifact) =>
    isNum(d.amount)
      ? {
          value: `$${(d.amount / 1e12).toFixed(2)}T`,
          raw: d.amount,
          moveBy: 'percent',
          caption: d.previous && isNum(d.previous.amount) ? `${signed((d.amount - d.previous.amount) / 1e9, 0)}B since ${new Date(`${d.previous.date.slice(0, 10)}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : 'US national debt'
        }
      : null,
  flight_status: (d: FlightStatusArtifact) => {
    if (d.unavailable || !d.status) return null;
    const route = d.departure && d.arrival ? `${d.departure.code} to ${d.arrival.code}` : d.flightNumber;
    const lands = clock(d.arrival?.actual ?? d.arrival?.estimated ?? d.arrival?.scheduled);
    const leaves = clock(d.departure?.actual ?? d.departure?.estimated ?? d.departure?.scheduled);
    const inAir = d.status === 'active';
    const status = FLIGHT_WORDS[d.status];
    const late = isNum(d.delayMin) && d.delayMin > 0 ? `${d.delayMin} min late` : '';
    return {
      value: route,
      caption: [d.statusNote || status, late, inAir ? lands && `lands ${lands}` : leaves && `leaves ${leaves}`].filter(Boolean).join(', '),
      ...(inAir ? { live: 'In the air' } : {}),
      rows: [
        { label: 'Leaves', value: leaves ?? 'No time yet', meta: d.departure?.gate ? `Gate ${d.departure.gate}` : undefined },
        { label: 'Lands', value: lands ?? 'No time yet', meta: d.arrival?.gate ? `Gate ${d.arrival.gate}` : undefined }
      ]
    };
  },
  yield_curve: (d: YieldCurveArtifact) => {
    const points = d.latest?.points ?? [];
    const of = (years: number) => points.find((p) => p.years === years)?.yieldPct;
    const ten = of(10);
    const two = of(2);
    if (!isNum(ten)) return null;
    return {
      value: `${ten.toFixed(2)}%`,
      raw: ten,
      moveBy: { one: 'percentage point', many: 'percentage points', digits: 2 },
      caption: isNum(two) ? `10-year. ${ten >= two ? 'Above' : 'Below'} the 2-year by ${Math.abs(ten - two).toFixed(2)}` : '10-year Treasury',
      spark: points.map((p) => p.yieldPct).filter(isNum)
    };
  },
  ticker_tape: (d: TickerTapeArtifact) => {
    const rows = (d.items ?? []).filter((i) => isNum(i.price)).slice(0, 8).map((i): FaceRow => ({
      label: i.name || i.symbol,
      value: price(i.price, i.currency),
      ...(isNum(i.changePercent) ? { move: { text: `${signed(i.changePercent, 2)}%`, direction: dir(i.changePercent) } } : {})
    }));
    return rows.length ? { rows } : null;
  },
  metric_board: (d: MetricBoardArtifact) => {
    const rows = (d.tiles ?? []).slice(0, 6).map((t): FaceRow => ({ label: t.label, value: `${typeof t.value === 'number' ? num(t.value, 0, 2) : t.value}${t.unit ? ` ${t.unit}` : ''}` }));
    return rows.length ? { rows } : null;
  },
  news_results: (d: NewsResultsArtifact) => {
    const rows = (d.items ?? []).slice(0, 4).map((i): FaceRow => ({ label: i.title, meta: i.source }));
    return rows.length ? { rows } : null;
  },
  places_results: (d: PlacesResultsArtifact) => {
    const rows = (d.results ?? []).slice(0, 4).map((p): FaceRow => ({ label: p.name, meta: isNum(p.distanceKm) ? (p.distanceKm < 1 ? `${Math.round(p.distanceKm * 1000)} m away` : `${p.distanceKm.toFixed(1)} km away`) : p.category }));
    return rows.length ? { rows } : null;
  },
  book_finder: (d: BookFinderArtifact) => {
    const rows = (d.books ?? []).slice(0, 4).map((b): FaceRow => ({ label: b.title, meta: isNum(b.pages) ? `${b.pages} pages` : b.by?.[0] }));
    return rows.length ? { rows } : null;
  },
  /** One recipe: how long it takes and who it feeds. Several: the ones that miss the least first. */
  cook_along: (d: CookAlongArtifact) => {
    const r = d.recipe;
    const feeds = r && isNum(r.servings) ? (r.makes ? `Makes ${r.servings} ${r.makes}` : `Serves ${r.servings}`) : undefined;
    if (r) return isNum(r.minutes) ? { value: minutesWords(r.minutes), caption: feeds ?? r.title } : { rows: r.ingredients.slice(0, 4).map((i): FaceRow => ({ label: i.item })) };
    const rows = rankIdeas(d.ideas ?? [], d.have ?? []).slice(0, 4).map(({ recipe, missing }): FaceRow => ({ label: recipe.title, meta: !d.have?.length ? undefined : missing.length ? `${missing.length} missing` : 'Nothing missing' }));
    return rows.length ? { rows } : null;
  },
  /** In the order this person's own choices give. A price only while it may be shown; after that the names stand alone. */
  product_finder: (d: ProductFinderArtifact) => {
    const fresh = pricesFresh(d.prices);
    const rows = rankProducts(d, keptChoices(d)).list.slice(0, 4).map(({ item, offer, recalled }): FaceRow => ({
      label: item.name,
      ...(fresh && offer ? { value: priceText(offer.price, offer.currency) } : {}),
      ...(recalled ? { meta: 'Safety recall' } : {})
    }));
    return rows.length ? { rows } : null;
  },
  /** One thing: its closest notices. Several: how each one stands. A list that did not answer reads "Not checked". */
  recall_watch: (d: RecallWatchArtifact) => {
    const [first, ...more] = d.answers ?? [];
    if (!first) return null;
    if (more.length) return { rows: [first, ...more].slice(0, 6).map((a): FaceRow => ({ label: thingName(a.thing), meta: stateName(answerState(a), a.kind) })) };
    const close = first.notices.filter((n) => n.strength !== 'similar' || !first.thing.brand);
    const rows = close.slice(0, 4).map((n): FaceRow => ({ label: n.title, meta: dayWords(n.date) || 'No date listed' }));
    return { rows: rows.length ? rows : [{ label: thingName(first.thing), meta: stateName(answerState(first), first.kind) }] };
  },
  /** The sides by separate source, as this person sorted them. */
  evidence_board: (d: EvidenceBoardArtifact) => {
    const board = wholeBoard(d);
    const { sides } = summarize(applyMoves(board.findings, keptMoves(board)), board.about);
    const rows = (['for', 'against', 'unclear'] as const).filter((s) => sides[s].origins).map((s): FaceRow => ({ label: SIDE_NAMES[s], value: String(sides[s].origins), meta: `Strongest: ${KIND_NAMES[sides[s].lead[0].kind].one.toLowerCase()}` }));
    return rows.length ? { rows } : null;
  },
  /** Each car's official fuel use, and its recalls. No cost: that follows the person's own driving, which is on the card. */
  car_chooser: (d: CarChooserArtifact) => {
    const cars = d.cars ?? [];
    const names = carNames(cars);
    const rows = cars.slice(0, 4).map((c): FaceRow => {
      const use = carUse(c.use, unitsFor(d));
      return { label: names[c.id], ...(use ? { value: use } : {}), meta: c.checks.find((k) => k.source === 'recalls')?.state === 'missed' ? 'Recalls not checked' : recallWords(c).replace(/^None listed$/, 'No recalls listed').replace(/^Only checked in part$/, 'Recalls only checked in part') };
    });
    return rows.length ? { rows } : null;
  },
  /** The one figure the card leads with, from the figures this person set. */
  rent_or_buy: (d: RentOrBuyArtifact) => {
    const { asks, figures: f, monthly, cash, currency, rules, needsRate } = plannedHome(d);
    if (asks === 'afford') {
      const a = affordable(monthly, cash, f, rules);
      return { value: a ? about(a.price, currency) : 'No home', caption: a ? `for ${money(monthly, currency)} a month` : `reached with ${money(monthly, currency)} a month` };
    }
    if (asks === 'loan') return { value: money(loanPlan(f.price * (1 - f.depositPct / 100), f.rate, f.years, 0, rules.compounding).payment, currency), caption: 'a month on the loan' };
    if (needsRate) {
      const turn = tippingPoint(f, rules, 'rate', TIPPING_RANGE.rate);
      return turn ? { value: percent(Math.round(turn.at * 10) / 10), caption: 'loan rate up to which buying costs less' } : { value: 'Your loan rate', caption: 'decides whether buying costs less' };
    }
    const { ahead } = runHome(f, rules);
    return ahead === null ? { value: 'Renting', caption: 'costs less for 30 years' } : { value: `Year ${ahead}`, caption: 'Buying comes out ahead' };
  },
  /** Their choices and order. How the price compares is said in words. */
  game_deals: (d: GameDealsArtifact) => {
    const own = gameChoices(d);
    const rows = orderGames((d.games ?? []).filter((g) => fits(g, own)), own.order).slice(0, 4).map((g): FaceRow => {
      const v = verdictOf(g);
      return { label: g.title, ...(v.now !== undefined ? { value: usd(v.now) } : {}), meta: verdictShort(v) };
    });
    return rows.length ? { rows } : null;
  },
  /** One label: its strongest warnings in its own words. Several: how each pair stands, in words and with no verdict. */
  medicine_leaflet: (d: MedicineLeafletArtifact) => {
    if (d.pairs?.length) return { rows: byWeight(d.pairs).slice(0, 6).map((p): FaceRow => ({ label: `${d.medicines[p.a].name}, ${d.medicines[p.b].name}`, meta: pairWords(p) })) };
    const l = d.medicines?.[0]?.labels[0];
    if (!l) return d.medicines?.[0] ? { rows: [{ label: d.medicines[0].name, meta: d.medicines[0].state === 'missed' ? 'Not checked' : 'No US label found' }] } : null;
    const rows = l.parts.filter((p) => ['boxed', 'avoid', 'mixing'].includes(p.id)).map((p): FaceRow => ({ label: partName(p.id), meta: p.texts[0].lines[0].replace(/^\u2022 /, '') }));
    return { rows: rows.length ? rows : [{ label: labelName(l), meta: l.date ? `Label from ${dayWords(l.date)}` : 'No date listed' }] };
  },
  /** The best hour of that night and what is up in it. A night with no good hour says why. */
  sky_tonight: ({ night, place, cloud }: SkyTonightArtifact) => {
    if (night.kind === 'sun_up') return { value: 'No night', caption: 'The Sun does not set here' };
    const now = Date.now();
    const best = bestOf(night, place, hoursOf(night, place, cloud), now > night.from && now < night.to ? now : undefined);
    if (!best) return { value: 'No good hour', caption: `in ${place.label} on this night` };
    const up = planetsUp(night, place).filter((p) => p.view.from <= best.at + 2_700_000 && p.view.to >= best.at + 900_000).map((p) => p.body.name);
    const what = best.spoiled === 'cloud' ? 'Best chance between the clouds' : 'Best hour';
    return { value: clockFor(place.tz)(best.at), caption: up.length ? `${what}, with ${listed(up)}` : `${what} in ${place.label}` };
  },
  /** A design made in the chat: how many parts, how big and how heavy, as its card says it. */
  design_3d: (d: Design3DArtifact) => {
    const facts = designFacts(d);
    return facts ? { value: facts.parts, caption: `${facts.size}, ${facts.mass}` } : null;
  },
  /** Pinned as a picture of the answer: nobody has chosen or picked anything on it. */
  trip_board: (d: unknown) => {
    const board = readTripBoard(d);
    return board ? { rows: tripFacts({ tripId: board.tripId, research: [], choices: [], picks: [], hidden: [], notes: [] }, board, today()).filter((r) => r.label !== 'Picked') } : null;
  }
};

export const faceOf = (artifact: { type: string; data: unknown } | null | undefined): TileFace | null => {
  if (!artifact) return null;
  const build = faces[artifact.type as ChatArtifact['type']];
  if (!build) return null;
  try {
    return build(artifact.data as never);
  } catch {
    // A card saved by an older version may lack a field; the compact card copes with that better.
    return null;
  }
};

export interface TileChange {
  text: string;
  direction: Direction;
}

const newsUrls = (a: { type: string; data: unknown }) => (a.type === 'news_results' ? ((a.data as NewsResultsArtifact).items ?? []).map((i) => i.url) : null);

/** When the earlier data was read, as people say it: "9:12", or the day when it was not today. */
export const sinceWords = (iso: string, now: Date): string => {
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return 'last time';
  if (then.toDateString() === now.toDateString()) return then.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const days = (now.getTime() - then.getTime()) / 86_400_000;
  return days < 6 ? then.toLocaleDateString(undefined, { weekday: 'long' }) : then.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

/** What moved between two reads of the same thing. Null when nothing a person would notice did. */
export const changeBetween = (
  before: { artifact: { type: string; data: unknown }; asOf: string },
  after: { type: string; data: unknown },
  now: Date
): TileChange | null => {
  if (before.artifact.type !== after.type) return null;
  const since = sinceWords(before.asOf, now);
  const old = newsUrls(before.artifact);
  const fresh = newsUrls(after);
  if (old && fresh) {
    const added = fresh.filter((u) => !old.includes(u)).length;
    return added ? { text: `${added} new ${added === 1 ? 'story' : 'stories'} since ${since}`, direction: 'flat' } : null;
  }
  const a = faceOf(before.artifact);
  const b = faceOf(after);
  if (!isNum(a?.raw) || !isNum(b?.raw) || a.raw === b.raw || !b.moveBy) return null;
  const up = b.raw > a.raw;
  const word = up ? 'Up' : 'Down';
  if (b.moveBy === 'percent') {
    if (a.raw === 0) return null;
    const pct = Math.abs((b.raw - a.raw) / a.raw) * 100;
    if (pct < 0.005) return null;
    return { text: `${word} ${pct < 0.1 ? pct.toFixed(2) : pct.toFixed(1)}% since ${since}`, direction: up ? 'up' : 'down' };
  }
  const by = Math.abs(b.raw - a.raw).toFixed(b.moveBy.digits);
  if (Number(by) === 0) return null;
  return { text: `${word} ${by} ${Number(by) === 1 ? b.moveBy.one : b.moveBy.many} since ${since}`, direction: up ? 'up' : 'down' };
};
