// plan_trip's engine. It makes the brief whole, sends every specialist out at once, puts what each brings back on
// the board as it lands, and then does the parts that need all of them: the days, the budget, the last check and
// the words for the chat.
//
// One slow or broken specialist never holds or sinks the rest: it is cut at its time, its section says so, and a
// link stands where the answer would have been. Everything that leaves here, half-done boards too, has been through
// check.ts.

import { randomUUID } from 'node:crypto';
import {
  emptyTripBoard, TRIP_SECTIONS, type TripBoardData, type TripBrief, type TripGap, type TripLeg, type TripLink, type TripOption, type TripSectionKey, type TripSectionState, type TripSectionStatus, type TripSource, type TripWhen
} from '../../../../shared/trip/types.js';
import { roomsTaken } from '../../../../shared/trip/when.js';
import { dietSearchWords, foodRules } from '../../lib/travel/diet.js';
import { slug } from '../../lib/travel/names.js';
import { roadLines, type roadTimes } from '../../lib/travel/osrm.js';
import { TtlCache } from '../../lib/cache.js';
import { latestRates } from '../tools/fx.js';
import { readBrief, type BriefContext } from './brief.js';
import { composeBudget } from './budget.js';
import { accessGaps } from './access.js';
import { checkBoard, sourceKeysIn } from './check.js';
import { NOT_ANSWERED, type TripJob, type TripJobResult, type TripPatch, type TripRun, type TripRunDeps } from './contract.js';
import { drawRoads, planDays, roughDays } from './days.js';
import { digestOf, keptDigestOf } from './digest.js';
import { createTripEnvs, createTripMemory, orStop, type TripEnvOptions } from './env.js';
import { TRIP_JOBS } from './jobs/index.js';
import { transitGap } from './transit.js';
import { moreRates } from './jobs/money.js';
import { roomsForTheirNights } from './jobs/stays.js';
import { flightLinks, groundLinks, mapLink, placeWords, stayLinks } from './links.js';

/** The whole run, from the question to the finished board. */
const TOTAL_MS = 32_000;
/** Kept at the end for the days, the budget and the words. */
const COMPOSE_MS = 3_500;
/** Between two boards sent to the screen: at most two a second. */
const EMIT_GAP_MS = 500;
/** A finished answer is reused this long, by anyone who asks for the same thing. */
const REUSE_MS = 30 * 60_000;

/** What one specialist brought, with the sources it stands on, so it can be used again as it is. */
interface Landed extends TripJobResult {
  sources: TripSource[];
  asOf: string;
}
const finished = new TtlCache<Landed>(REUSE_MS, 150);
/** Worth using again: it brought something, and everybody it asked answered. A source that was down is asked anew. */
const isWhole = (l: Landed): boolean => l.state !== 'none' && broughtSomething(l) && ![l.note, ...(l.patch.gaps ?? []).map((g) => g.text)].some((t) => NOT_ANSWERED.test(t));
/** A specialist that has to look again (one more night in Porto) finds most of its pages here. */
let memory = createTripMemory();
/** Test hook. */
export const __resetTrips = (): void => {
  finished.clear();
  memory = createTripMemory();
};

/** Tests replace what reaches out of the process. */
export interface EngineTools {
  find?: BriefContext['find'];
  roads?: typeof roadTimes;
  lines?: typeof roadLines;
  rates?: typeof latestRates;
  search?: TripEnvOptions['search'];
  readPage?: TripEnvOptions['readPage'];
  totalMs?: number;
}

const LATE = 'Took too long, so this part is missing.';
const FAILED = 'This part could not be looked up just now.';
const STOPPED: TripRun = { ok: false, say: 'The person stopped the research. Do not plan from memory; offer to run it again.' };

const todayAt = (now: Date, timezone: string | undefined): string => {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: timezone || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
};

// ----------------------------------------------------------------- merge ------

/** `key` made different from the ones before it: a day names its items by key. */
const unique = <T extends { key: string }>(list: T[], used: Set<string>): T[] =>
  list.map((x) => {
    let key = x.key;
    for (let n = 2; used.has(key); n += 1) key = `${x.key}-${n}`;
    used.add(key);
    return key === x.key ? x : { ...x, key };
  });

const LEG_ORDER: Record<TripLeg['kind'], number> = { main: 0, between: 1, local: 2 };
const OF_THESE = /(?<=^(?:Fastest|Lowest fare)) of these$/;
/** Flights and trains between the same two places are one journey with several ways of doing it. */
const joinLegs = (legs: TripLeg[]): TripLeg[] => {
  const out: TripLeg[] = [];
  for (const leg of legs) {
    const same = leg.kind === 'local' ? undefined : out.find((l) => l.kind !== 'local' && l.from === leg.from && l.to === leg.to);
    if (!same) out.push({ ...leg, options: unique(leg.options, new Set()) });
    else {
      same.options = unique([...same.options, ...leg.options], new Set());
      if (leg.kind === 'main') same.kind = 'main';
      // A train does not leave from the airport: with other ways beside the flight, the journey is from town to town.
      if (leg.options.some((o) => o.mode !== 'flight')) Object.assign(same, { fromName: leg.fromName, toName: leg.toName });
    }
  }
  // The ways on the ground were weighed against each other only. Beside a flight that is what the words must say.
  const weighed = (o: TripOption): TripOption => ({ ...o, pros: o.pros.map((p) => (OF_THESE.test(p.text) ? { ...p, text: p.text.replace(OF_THESE, ' on the ground') } : p)) });
  for (const l of out) if (l.options.some((o) => o.mode === 'flight') && l.options.some((o) => o.mode !== 'flight')) l.options = l.options.map((o) => (o.mode === 'flight' ? o : weighed(o)));
  return out.sort((a, b) => LEG_ORDER[a.kind] - LEG_ORDER[b.kind]);
};

/** A gap that says a page has nothing: true only of pages that were read. What a register or a timetable said stands. */
const FOUND_NOTHING = /^(?:No|None|Nothing)\b(?=.*\b(?:pages?|read|named|says?|found|source|published|guide)\b)(?!.*\b(?:airport|on sale)\b)/;
const SOME_UNREAD = 'Some pages could not be read just now.';
const soFar = (text: string): string => `Some pages could not be read just now, so ask again in a few minutes. So far, ${text[0].toLowerCase()}${text.slice(1)}`;
/** "Nothing found" of a specialist whose pages were not read becomes "could not be read": the two are never told as one. */
const withoutReading = (r: TripJobResult): TripJobResult => {
  const gaps = (r.patch.gaps ?? []).map((g) => (FOUND_NOTHING.test(g.text) ? { ...g, text: soFar(g.text) } : g));
  const note = r.state === 'none' ? 'The pages could not be read just now. Ask again in a few minutes.' : `${r.note.replace(/\.$/, '')}. ${SOME_UNREAD}`;
  return { patch: { ...r.patch, ...(r.patch.gaps ? { gaps } : {}) }, state: r.state === 'ready' ? 'partial' : r.state, note };
};

/** A wish that is a time of the year and no place ("cherry blossom") is answered by its dates, not by a sight. */
const answeredByDates = (g: TripGap, board: Pick<TripBoardData, 'brief' | 'events'>): boolean => {
  if (g.section !== 'sights' || !g.key.startsWith('gap-sight-')) return false;
  const words = (t: string) => t.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && w !== 'the' && w !== 'season').map((w) => w.replace(/s$/, ''));
  const wish = [...board.brief.mustDo, ...board.brief.interests].find((w) => g.key === `gap-sight-${slug(w)}`);
  const asked = wish ? words(wish) : [];
  return asked.length > 0 && board.events.some((e) => { const said = words(e.name); return asked.every((w) => said.includes(w)); });
};

const merge = (base: TripBoardData, results: Landed[], gaps: TripGap[]): TripBoardData => {
  const all = <K extends Exclude<keyof TripPatch, 'phrase'>>(k: K): NonNullable<TripPatch[K]> => results.flatMap((r) => (r.patch[k] ?? []) as unknown[]) as unknown as NonNullable<TripPatch[K]>;
  const used = new Set<string>();
  const phrase = results.find((r) => r.patch.phrase)?.patch.phrase;
  const events = unique(all('events'), new Set());
  return {
    ...base,
    sources: results.flatMap((r) => r.sources),
    climate: all('climate'),
    forecast: all('forecast'),
    legs: unique(joinLegs(all('legs')), used),
    monthPrices: all('monthPrices'),
    stays: unique(all('stays'), used),
    food: unique(all('food'), used),
    sights: unique(all('sights'), used),
    notes: unique(all('notes'), used),
    events,
    moods: all('moods'),
    rates: all('rates'),
    news: unique(all('news'), new Set()),
    photos: all('photos'),
    ...(phrase ? { phrase } : {}),
    gaps: unique([...gaps, ...all('gaps')], new Set()).filter((g) => !answeredByDates(g, { brief: base.brief, events }))
  };
};

/** The money of every price on the board. */
const currenciesIn = (b: TripBoardData): string[] => [
  ...b.legs.flatMap((l) => l.options.map((o) => o.price?.currency)), ...[...b.stays, ...b.food, ...b.sights].map((x) => x.price?.currency), ...b.monthPrices.map((m) => m.currency)
].filter((c): c is string => !!c);

// ------------------------------------------------------------ when it fails ------

const search = (words: string): TripLink => ({ label: 'Search the web', provider: 'Google', template: `https://www.google.com/search?q=${encodeURIComponent(words)}` });
const guide = (name: string): TripLink => ({ label: `Read about ${name}`, provider: 'Wikivoyage', template: `https://en.wikivoyage.org/w/index.php?search=${encodeURIComponent(name)}` });

/** Where a person can look up themselves what a failed specialist did not bring. */
const helpFor = (section: TripSectionKey, brief: TripBrief): TripLink[] => {
  const [first] = brief.stops;
  const where = placeWords(first);
  const country = first.country ?? first.name;
  switch (section) {
    case 'flights': {
      const links = brief.origin?.airport && first.airport ? flightLinks(brief.origin.airport.iata, first.airport.iata) : [];
      return links.length ? links.slice(0, 2) : [search(`flights to ${where}`)];
    }
    case 'ground':
      return brief.stops.length > 1 ? groundLinks(first, brief.stops[1]).slice(0, 2) : brief.origin ? groundLinks(brief.origin, first).slice(0, 2) : [guide(first.name)];
    case 'stays':
      return stayLinks(first, { children: brief.children, rooms: roomsTaken(brief) }).slice(0, 2);
    case 'food':
      return brief.stops.slice(0, 3).map((stop) => ({ ...mapLink(`${dietSearchWords(foodRules(brief).rules)} restaurants in ${placeWords(stop)}`.trim()), label: `Restaurants in ${stop.name} on the map` }));
    case 'sights':
      return [guide(first.name), mapLink(`sights in ${where}`)];
    case 'climate':
      return [search(`${where} weather by month`)];
    case 'calendar':
      return [search(`${country} public holidays and festivals`)];
    case 'entry':
      return [{ label: 'Entry rules and advice', provider: 'GOV.UK', template: 'https://www.gov.uk/foreign-travel-advice', note: 'Written for British travellers. Check your own government too.' }, search(`${country} visa requirements official`)];
    case 'money':
      return [guide(country)];
    case 'news':
      return [{ label: 'Latest news', provider: 'Google News', template: `https://news.google.com/search?q=${encodeURIComponent(where)}` }];
    default:
      return [];
  }
};
const LOST: Partial<Record<TripSectionKey, string>> = {
  flights: 'Flights and fares could not be looked up just now.', ground: 'Trains, buses and rides could not be looked up just now.', stays: 'Places to stay could not be looked up just now.',
  food: 'Places to eat could not be looked up just now.', sights: 'Sights could not be looked up just now.', climate: 'Past weather could not be read just now.', calendar: 'Holidays and festivals could not be looked up just now.',
  entry: 'Entry rules could not be looked up just now. Check them before you book.', money: 'Exchange rates and money advice could not be looked up just now.', news: 'Local news could not be read just now.'
};

/** A section that says "found" while the last check left nothing of it says so instead. */
const LISTS: Partial<Record<TripSectionKey, (b: TripBoardData) => number>> = {
  climate: (b) => b.climate.length + b.forecast.length,
  flights: (b) => b.monthPrices.filter((p) => p.what === 'flight').length + b.legs.filter((l) => l.options.some((o) => o.mode === 'flight')).length,
  ground: (b) => b.legs.filter((l) => l.options.some((o) => o.mode !== 'flight')).length,
  stays: (b) => b.stays.length + b.monthPrices.filter((p) => p.what === 'stay').length,
  food: (b) => b.food.length + (b.phrase ? 1 : 0),
  sights: (b) => b.sights.length,
  calendar: (b) => b.events.length + b.moods.length,
  entry: (b) => b.notes.length,
  money: (b) => b.rates.length + b.notes.length,
  news: (b) => b.news.length,
  photos: (b) => b.photos.length
};
const honest = (board: TripBoardData): TripBoardData => ({
  ...board,
  status: board.status.map((s) => ((s.state === 'ready' || s.state === 'partial') && LISTS[s.key]?.(board) === 0 ? { ...s, state: 'none', note: 'What was found had no source that could be checked, so it is left out.' } : s))
});

// ------------------------------------------------------------------- run ------

/** What the days are made of, the holidays that close a door included. They are planned as soon as these are in, while the rest still works. */
const DAY_PARTS: ReadonlySet<TripSectionKey> = new Set<TripSectionKey>(['flights', 'ground', 'stays', 'food', 'sights', 'calendar']);
/** From here up the health advice of the entry rules belongs on the first day there, so the days wait for it too. */
const HIGH_M = 2_500;
/** For the roads on the map, after the plan is already on the screen. */
const LINES_MS = 7_000;
/** What it takes to know when they land and which rooms have a price: then the rooms can be asked for once more. */
const NIGHT_PARTS: ReadonlySet<TripSectionKey> = new Set<TripSectionKey>(['flights', 'ground', 'stays']);
/** For the prices of the nights they really sleep there. */
const NIGHTS_MS = 10_000;
/** A rate for a price in a currency nobody expected. */
const RATES_MS = 1_800;
/** The helpers are done, and what the trip adds up to is not on the board yet. */
const ADDING_UP = 'Adding up what was priced.';
const ROUGH_NOTE = 'A first order from what is in. It settles when the journeys are known.';

/** More than a note and a few links to look for oneself. */
const broughtSomething = (landed: Landed | undefined): boolean =>
  !!landed && Object.entries(landed.patch).some(([k, v]) => k !== 'gaps' && (Array.isArray(v) ? v.length > 0 : !!v));

interface Running {
  job: TripJob;
  done: boolean;
  state: TripSectionState;
  note?: string;
  ms?: number;
  landed?: Landed;
  /** Set when it brought nothing because it failed: its section then gets a link. */
  failed?: true;
}

export const runTripWith = async (args: Record<string, unknown>, deps: TripRunDeps, tools: EngineTools = {}): Promise<TripRun> => {
  const began = Date.now();
  const totalMs = tools.totalMs ?? TOTAL_MS;
  const composeMs = Math.min(COMPOSE_MS, totalMs / 4);
  const now = deps.now ?? (() => new Date());
  const left = () => totalMs - (Date.now() - began);

  // `person` stops everything. `run` also ends when the time is up. `field` ends the specialists a little earlier.
  const person = deps.signal ?? new AbortController().signal;
  const run = new AbortController();
  const field = new AbortController();
  const outOfTime = () => new DOMException('Out of time', 'TimeoutError');
  const onStop = () => {
    run.abort(person.reason);
    field.abort(person.reason);
  };
  if (person.aborted) return STOPPED;
  person.addEventListener('abort', onStop, { once: true });
  const timers = [setTimeout(() => run.abort(outOfTime()), totalMs), setTimeout(() => field.abort(outOfTime()), totalMs - composeMs)];

  let emitTimer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  try {
    // --- the brief ---
    const today = todayAt(now(), deps.home?.timezone);
    const answer = await orStop(readBrief(args, { today, home: deps.home, base: deps.base?.brief, find: tools.find }), field.signal);
    if (answer.ok === false) return answer;
    const { brief, when, homeCurrency } = answer;
    const start = emptyTripBoard(brief, { tripId: deps.base?.tripId ?? randomUUID(), runId: randomUUID(), asOf: now().toISOString() });

    // --- the board so far ---
    const running: Running[] = (deps.jobs ?? TRIP_JOBS).map((job) => ({ job, done: false, state: 'waiting' }));
    const dayStatus: TripSectionStatus = { key: 'days', state: 'waiting' };
    let days: TripBoardData['days'] = [];
    let dayGaps: TripGap[] = [];
    let planned = false;

    const statusOf = (key: TripSectionKey): TripSectionStatus => {
      if (key === 'days') return { ...dayStatus };
      const mine = running.filter((r) => r.job.section === key);
      // Two specialists may fill one section; the one named after it speaks for it.
      const main = mine.find((r) => r.job.step === `trip_${key}`) ?? mine[0];
      if (!main) return { key, state: 'none', note: 'Not looked up for this trip.' };
      const helped = main.done && main.state === 'none' && mine.some((r) => r !== main && broughtSomething(r.landed));
      return { key, state: helped ? 'partial' : main.state, ...(main.note ? { note: main.note } : {}), ...(main.ms !== undefined ? { ms: main.ms } : {}), ...(main.landed ? { asOf: main.landed.asOf } : {}) };
    };
    const gapsNow = (): TripGap[] => [
      ...answer.gaps,
      ...running.flatMap((r): TripGap[] => {
        const { section, step } = r.job;
        const text = LOST[section];
        return r.failed && step === `trip_${section}` && text ? [{ key: `lost-${section}`, section, text, links: helpFor(section, brief) }] : [];
      }),
      ...dayGaps
    ];
    /** What nobody could know was needed before the first answers were in: rates, and the prices of the true nights. */
    const late: Landed[] = [];
    const board = (): TripBoardData => ({ ...merge(start, [...running.flatMap((r) => r.landed ?? []), ...late], gapsNow()), days, status: TRIP_SECTIONS.map(statusOf) });

    /**
     * Every helper may be done while the cost and what is missing for the whole trip are still to come. Until the last board
     * something is always open on it: a page keeps a finished board, and would keep one without them.
     */
    const unfinished = (b: TripBoardData): TripBoardData =>
      b.status.some((s) => s.state === 'waiting' || s.state === 'working') ? b : { ...b, status: b.status.map((s) => (s.key === 'money' ? { ...s, state: 'working', note: ADDING_UP } : s)) };
    /** The board as it can be shown now. With the sights in there are days to look at, long before the last fare. */
    const shown = (): TripBoardData => {
      const { board: clean } = checkBoard(board());
      if (planned || !clean.sights.length) return unfinished(honest(clean));
      try {
        const rough = roughDays(clean, when);
        return honest({ ...clean, days: rough, status: clean.status.map((s) => (s.key === 'days' ? { ...s, state: 'working', note: ROUGH_NOTE } : s)) });
      } catch {
        return unfinished(honest(clean));
      }
    };

    let sentAt = 0;
    const send = (b: TripBoardData): void => {
      clearTimeout(emitTimer);
      emitTimer = undefined;
      sentAt = Date.now();
      try {
        deps.onBoard?.(b);
      } catch {
        // A screen that has gone away does not end the research.
      }
    };
    const emit = (): void => {
      if (closed || emitTimer) return;
      const wait = sentAt + EMIT_GAP_MS - Date.now();
      if (wait <= 0) send(shown());
      else {
        emitTimer = setTimeout(() => {
          emitTimer = undefined;
          if (!closed) send(shown());
        }, wait);
      }
    };
    const step = (e: Parameters<NonNullable<TripRunDeps['onStep']>>[0]): void => {
      if (closed) return;
      try {
        deps.onStep?.(e);
      } catch {
        // As above.
      }
    };
    emit();

    // --- the specialists ---
    const envs = createTripEnvs({ brief, when, today, ask: deps.ask, signal: run.signal, now, memory, tier: deps.tier, search: tools.search, readPage: tools.readPage });
    // Two towns of one name are two places, whatever a specialist puts into its key.
    const where = brief.stops.map((s) => `${s.lat.toFixed(1)},${s.lng.toFixed(1)}`).join(' ');

    const work = async (job: TripJob): Promise<Landed> => {
      const key = `${deps.tier ?? ''}|${job.step}|${where}|${job.key(brief, when)}`;
      const known = finished.get(key);
      if (known) return structuredClone(known);
      const own = new AbortController();
      const cut = () => own.abort(field.signal.reason);
      if (field.signal.aborted) cut();
      else field.signal.addEventListener('abort', cut, { once: true });
      const timer = setTimeout(() => own.abort(outOfTime()), job.ms);
      try {
        // Named after its step, so its source keys stay its own when the answer is used again in another trip.
        const env = envs.envFor(`${job.step.replace(/^trip_/, '')}-`, own.signal);
        const told = await orStop((async () => job.run(env))(), own.signal);
        const missed = env.unanswered();
        const result = missed.reading ? withoutReading(told) : told;
        const landed: Landed = { ...result, sources: env.book.only(sourceKeysIn(result.patch)), asOf: now().toISOString() };
        // An answer in a shape the check cannot read fails here, on its own, and never the whole board.
        checkBoard(merge(start, [landed], []));
        if (!missed.search && !missed.reading && isWhole(landed)) finished.set(key, structuredClone(landed));
        return landed;
      } finally {
        clearTimeout(timer);
        field.signal.removeEventListener('abort', cut);
        // A specialist that was cut, or left something running behind it, stops here.
        own.abort(outOfTime());
      }
    };

    const sendOut = async (r: Running): Promise<void> => {
      const from = Date.now();
      r.state = 'working';
      step({ phase: 'start', step: r.job.step });
      try {
        r.landed = await work(r.job);
        r.state = r.landed.state;
        r.note = r.landed.note;
      } catch (err) {
        r.failed = true;
        r.state = 'none';
        r.note = err instanceof DOMException && err.name === 'TimeoutError' ? LATE : FAILED;
      }
      r.done = true;
      r.ms = Date.now() - from;
      if (person.aborted) return;
      step({ phase: 'end', step: r.job.step, ok: r.state !== 'none', summary: r.note });
      emit();
    };

    /** The days, from what is in by now. */
    const plan = async (): Promise<void> => {
      if (person.aborted) return;
      const from = Date.now();
      dayStatus.state = 'working';
      emit();
      const { board: clean } = checkBoard(board());
      const time = Math.max(0, left() - 700);
      try {
        const made = await planDays(clean, when, { signal: run.signal, ask: deps.ask, roads: tools.roads, askMs: Math.min(6_000, time), roadMs: Math.min(5_000, time) });
        days = made.days;
        dayGaps = made.gaps;
        dayStatus.state = made.state;
        dayStatus.note = made.note;
      } catch {
        dayStatus.state = 'none';
        dayStatus.note = 'The days could not be put together.';
      }
      dayStatus.ms = Date.now() - from;
      dayStatus.asOf = now().toISOString();
      planned = true;
      // Read, moved and booked from without them: the roads on the map come last.
      const lines = tools.lines ?? (tools.roads ? null : roadLines);
      const forLines = Math.min(LINES_MS, left() - 700);
      if (!lines || forLines < 500 || !days.some((d) => d.items.some((i) => i.hop))) return;
      emit();
      days = await drawRoads(days, clean, lines, AbortSignal.any([run.signal, AbortSignal.timeout(forLines)])).catch(() => days);
    };

    /** After a night flight the first night is not slept there: the prices of the rooms are asked for once more, without it. */
    const trueNights = async (): Promise<void> => {
      if (person.aborted) return;
      const env = envs.envFor('nights-', field.signal);
      const again = await roomsForTheirNights(env, checkBoard(board()).board, Math.min(NIGHTS_MS, left() - composeMs)).catch(() => []);
      if (!again.length || person.aborted) return;
      const mine = again.map((a) => ({ ...a, sources: env.book.only(new Set(a.price.src)) })).filter((a) => a.sources.length);
      for (const r of running) {
        if (!r.landed?.patch.stays) continue;
        r.landed.patch.stays = r.landed.patch.stays.map((s) => ({ ...s, price: mine.find((a) => a.placeKey === s.placeKey && a.name === s.name)?.price ?? s.price }));
      }
      late.push({ patch: {}, state: 'ready', note: '', sources: mine.flatMap((a) => a.sources), asOf: now().toISOString() });
      emit();
    };

    const high = brief.stops.some((s) => (s.elevationM ?? 0) >= HIGH_M);
    const forDays = (r: Running) => DAY_PARTS.has(r.job.section) || (high && r.job.section === 'entry');
    const sent = running.map((r) => ({ r, done: sendOut(r) }));
    await orStop(
      Promise.all([
        ...sent.map((s) => s.done),
        Promise.all(sent.filter((s) => forDays(s.r)).map((s) => s.done)).then(plan),
        Promise.all(sent.filter((s) => NIGHT_PARTS.has(s.r.job.section)).map((s) => s.done)).then(trueNights)
      ]),
      person
    );
    if (person.aborted) return STOPPED;

    // --- the last look ---
    const askRates = tools.rates ?? (tools.roads ? null : latestRates);
    if (askRates && left() > 1_500) {
      const env = envs.envFor('fx-', run.signal);
      const so = checkBoard(board()).board;
      const rates = await moreRates(env, [...(homeCurrency ? [homeCurrency] : []), ...currenciesIn(so)], so.rates, Math.min(RATES_MS, left() - 1_000), askRates).catch(() => []);
      if (rates.length) late.push({ patch: { rates }, state: 'ready', note: '', sources: env.book.only(sourceKeysIn({ rates })), asOf: now().toISOString() });
    }
    const { board: clean } = checkBoard(board());
    const budget = composeBudget(clean, when, homeCurrency);
    const border = transitGap(clean);
    const wholeTripGaps = [...accessGaps(clean), ...(border ? [border] : [])];
    const final = honest(checkBoard({ ...clean, ...(budget ? { budget } : {}), ...(wholeTripGaps.length ? { gaps: [...wholeTripGaps, ...clean.gaps] } : {}) }).board);
    const digest = digestOf(final, when);
    // The last board is always sent, and never sooner than half a second after the one before it.
    const wait = sentAt + EMIT_GAP_MS - Date.now();
    clearTimeout(emitTimer);
    if (deps.onBoard && wait > 0) await orStop(new Promise((resolve) => (emitTimer = setTimeout(resolve, wait))), person);
    if (person.aborted) return STOPPED;
    send(final);
    return { ok: true, board: final, digest, kept: keptDigestOf(final, when) };
  } catch (err) {
    if (person.aborted) return STOPPED;
    if (field.signal.aborted) return { ok: false, say: 'Nothing was planned: looking up the places took too long. Say so in one line and offer to try again. Do not plan from memory.', down: true };
    throw err;
  } finally {
    closed = true;
    clearTimeout(emitTimer);
    timers.forEach(clearTimeout);
    person.removeEventListener('abort', onStop);
    // Whatever still runs has nobody waiting for it.
    field.abort(outOfTime());
    run.abort(outOfTime());
  }
};

export const runTrip = (args: Record<string, unknown>, deps: TripRunDeps): Promise<TripRun> => runTripWith(args, deps);
