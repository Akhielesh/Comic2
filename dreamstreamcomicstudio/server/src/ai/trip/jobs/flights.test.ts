// The flights specialist with every service replaced. Fare answers follow the documented shapes (see the connector
// tests in lib/travel); pages are short made-up texts in the style of a fare tracker. No figure here is a real fare.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { soldWith } from '../../../../../shared/trip/way.js';
import { fillLink, priceForMonth } from '../../../../../shared/trip/when.js';
import type { TripBrief, TripPlace } from '../../../../../shared/trip/types.js';
import type { Fare, FareLeg } from '../../../lib/travel/fares.js';
import { SourceBook } from '../book.js';
import { sanePrice } from '../check.js';
import type { TripEnv, TripJobResult } from '../contract.js';
import { createPull, type PullDoc } from '../pull.js';

const svc = vi.hoisted(() => ({
  on: { ignav: false, seen: false },
  ignavFares: vi.fn(), ignavCalendar: vi.fn(), seenFares: vi.fn(), seenByMonth: vi.fn()
}));
vi.mock('../../../lib/travel/ignav.js', () => ({
  IGNAV_DAYS_AHEAD: 365, IGNAV_CALENDAR_DAYS_AHEAD: 329, ignavOn: () => svc.on.ignav, ignavFares: svc.ignavFares, ignavCalendar: svc.ignavCalendar
}));
vi.mock('../../../lib/travel/travelpayouts.js', () => ({ travelpayoutsOn: () => svc.on.seen, seenFares: svc.seenFares, seenByMonth: svc.seenByMonth }));

const { aboutRoute, flightsJob, monthGoesWithPrice, monthsToCheck, pickFares, pointsOf, reportedMonths, seriesOf } = await import('./flights.js');

const place = (key: string, name: string, countryCode: string, lat: number, lng: number, iata?: string, nights?: number): TripPlace => ({
  key, name, countryCode, lat, lng, ...(iata ? { airport: { iata, name: iata } } : {}), ...(nights ? { nights } : {}), ...(countryCode === 'US' ? { currency: 'USD' } : {})
});
const chicago = place('home', 'Chicago', 'US', 41.88, -87.63, 'ORD');
const lisbon = place('lisbon', 'Lisbon', 'PT', 38.72, -9.14, 'LIS', 6);
const brief = (over: Partial<TripBrief> = {}): TripBrief => ({
  title: 'T', origin: chicago, stops: [lisbon], windowFrom: '2027-03-01', windowTo: '2027-08-31', nights: 6, adults: 2, diet: [], pace: 'steady', interests: [], mustDo: [], avoid: [], assumed: [], ...over
});

const makeEnv = (b: TripBrief, opts: { fares?: PullDoc[]; routes?: PullDoc[]; ask?: (system: string, user: string) => string; status?: 'ok' | 'empty' | 'error' } = {}) => {
  const book = new SourceBook('f', () => new Date('2026-12-30T12:00:00Z'));
  const research = vi.fn(async (q: string) => ({ docs: (/price by month/.test(q) ? opts.fares : opts.routes) ?? [], status: opts.status ?? ('ok' as const) }));
  const env: TripEnv = {
    brief: b, when: { start: '2027-04-12', nights: b.nights }, today: '2026-12-30', book, signal: new AbortController().signal,
    search: async () => ({ results: [], status: 'empty' }), read: async () => null, research, pull: createPull(async (s, u) => opts.ask?.(s, u) ?? null, book)
  };
  return { env, research, book };
};
/** Every fact on the board must lead to a source that exists. */
const checkSources = (r: TripJobResult, book: SourceBook) => {
  const all: string[][] = [];
  (r.patch.legs ?? []).forEach((l) => l.options.forEach((o) => all.push(o.src, ...o.pros.map((p) => p.src), ...o.cons.map((c) => c.src), ...(o.price ? [o.price.src] : []))));
  (r.patch.monthPrices ?? []).forEach((p) => all.push(p.src));
  expect(all.length).toBeGreaterThan(0);
  for (const src of all) {
    expect(src.length).toBeGreaterThan(0);
    src.forEach((k) => expect(book.get(k)?.snippet).toBeTruthy());
  }
};

const leg = (airline: string, code: string, stops: [string, string, string, string][], minutes: number): FareLeg => ({
  airline, airlineCode: code, minutes, stops: stops.length - 1,
  segments: stops.map(([from, departs, to, arrives], i) => ({ flight: `${code}${i + 1}${from}`, from, to, departs, arrives }))
});
const direct = leg('TAP Air Portugal', 'TP', [['ORD', '2027-04-12T18:05:00', 'LIS', '2027-04-13T08:25:00']], 500);
const directBack = leg('TAP Air Portugal', 'TP', [['LIS', '2027-04-18T12:00:00', 'ORD', '2027-04-18T15:00:00']], 540);
const slow = leg('Iberia', 'IB', [['ORD', '2027-04-12T17:00:00', 'MAD', '2027-04-13T22:00:00'], ['MAD', '2027-04-14T07:00:00', 'LIS', '2027-04-14T07:20:00']], 1460);
const slowBack = leg('Iberia', 'IB', [['LIS', '2027-04-18T05:10:00', 'MAD', '2027-04-18T07:30:00'], ['MAD', '2027-04-18T08:10:00', 'ORD', '2027-04-18T23:40:00']], 1100);
const fare = (total: number, legs: FareLeg[], over: Partial<Fare> = {}): Fare => ({ total, currency: 'USD', confirmed: true, legs, ...over });
const ok = <T extends object>(v: T) => ({ ok: true as const, checkedAt: '2026-12-30T12:00:00.000Z', ...v });

beforeEach(() => {
  svc.on = { ignav: false, seen: false };
  [svc.ignavFares, svc.ignavCalendar, svc.seenFares, svc.seenByMonth].forEach((f) => f.mockReset());
});

describe('with live fares', () => {
  beforeEach(() => {
    svc.on.ignav = true;
    svc.ignavFares.mockResolvedValue(ok({ fares: [fare(1040, [slow, slowBack], { bags: { cabin: 1, checked: 0 } }), fare(1500, [direct, directBack])] }));
    svc.ignavCalendar.mockImplementation(async (a: { start: string }) => ok({ days: [{ depart: `${a.start.slice(0, 8)}20`, total: 1300, currency: 'USD' }, { depart: `${a.start.slice(0, 8)}11`, total: 1000, currency: 'USD' }] }));
  });

  it('gives fares both ways, one share each, with what is good and bad about them', async () => {
    const { env, book, research } = makeEnv(brief());
    const r = await flightsJob.run(env);
    expect(r.state).toBe('ready');
    const [out, home] = r.patch.legs!;
    expect(out).toMatchObject({ key: 'leg-out', kind: 'main', from: 'home', to: 'lisbon', fromName: 'Chicago (ORD)', toName: 'Lisbon (LIS)' });
    const [cheap, quick] = out.options;
    expect(cheap).toMatchObject({ name: 'Iberia', stops: 1, minutes: 1460, minutesBasis: 'live' });
    expect(cheap.price).toMatchObject({ low: 520, currency: 'USD', per: 'person', basis: 'live', covers: 'round trip, economy, one share of the price for 2 adults', when: '2027-04-12' });
    expect(cheap.pros.map((p) => p.text)).toContain('Lowest fare found for these dates');
    expect(cheap.cons.map((p) => p.text)).toEqual(['Overnight stop of 9 h in Madrid (MAD)', 'No checked bag in this price']);
    expect(quick.pros.map((p) => p.text)).toEqual(['Nonstop', 'Quickest found, there and back']);
    // A person plans the day by the clock, the flight number and the wait, not by the length alone.
    expect(cheap).toMatchObject({ departs: expect.stringMatching(/^2027-04-1\dT\d\d:\d\d$/), arrives: expect.stringMatching(/^2027-04-1\dT\d\d:\d\d$/), layovers: [{ at: 'MAD', name: 'Madrid', minutes: 540 }] });
    expect(cheap.flights).toHaveLength(2);
    expect(quick.layovers).toBeUndefined();
    expect(cheap.withOut).toBeUndefined();
    expect(home.options.every((o) => o.withOut && o.departs)).toBe(true);
    // The way home carries no price of its own, so nobody adds it twice.
    expect(home.options.every((o) => !o.price)).toBe(true);
    expect(home.options[0].cons.map((p) => p.text)).toEqual(['Only 40 min to change in Madrid (MAD)', 'Leaves at 05:10', 'Lands at 23:40', 'No checked bag in this price']);
    expect(home.options[1].pros.map((p) => p.text)).toContain('On one ticket with TP1ORD out');
    expect(fillLink(cheap.links[0], { start: '2027-05-01', nights: 4 }, brief())).toContain('2027-05-01%20through%202027-05-05');
    checkSources(r, book);
    expect(research).not.toHaveBeenCalled();
  });

  it('ties a way home to every way out it is sold with', async () => {
    svc.ignavFares.mockResolvedValue(ok({ fares: [fare(1040, [slow, directBack]), fare(1500, [direct, directBack])] }));
    const [out, home] = (await flightsJob.run(makeEnv(brief()).env)).patch.legs!;
    expect(home.options).toHaveLength(1);
    expect(home.options[0].pros.map((p) => p.text)).toContain('On one ticket with IB1ORD and IB2MAD, or with TP1ORD out');
    // Both fares stand on the one line, so whichever way out they take, this is its way home.
    for (const o of out.options) expect(home.options[0].src).toEqual(expect.arrayContaining(o.src));
  });

  /** One flight with a number of its own, by a named airline. */
  const flown = (airline: string, flight: string, minutes: number, back = false): FareLeg => {
    const [from, to, on, till] = back ? ['LIS', 'ORD', '2027-04-18T12:00:00', '2027-04-18T18:00:00'] : ['ORD', 'LIS', '2027-04-12T18:00:00', '2027-04-13T08:00:00'];
    return { airline, airlineCode: flight.slice(0, 2), minutes, stops: 0, segments: [{ flight, from, to, departs: on, arrives: till }] };
  };
  it('keeps the price of a way out that is sold with two ways home, once for each', async () => {
    const out = flown('United Airlines', 'UA881', 500);
    svc.ignavFares.mockResolvedValue(ok({ fares: [
      fare(2200, [out, flown('United Airlines', 'UA882', 600, true)]), fare(2360, [flown('Japan Airlines', 'JL9', 520), flown('Japan Airlines', 'JL10', 640, true)]), fare(3300, [out, flown('All Nippon Airways', 'NH112', 540, true)])
    ] }));
    const { env, book } = makeEnv(brief());
    const r = await flightsJob.run(env);
    const [there, home] = r.patch.legs!;
    const united = there.options.filter((o) => o.flights?.join() === 'UA881');
    expect(united.map((o) => o.price!.low)).toEqual([1100, 1650]);
    expect(new Set(there.options.map((o) => o.key)).size).toBe(there.options.length);
    expect(united.map((o) => o.pros.map((p) => p.text).find((t) => t.startsWith('This fare')))).toEqual(['This fare flies home with UA882', 'This fare flies home with NH112']);
    // Each way home stands on the ticket it belongs to, and that ticket says what it costs.
    const nippon = home.options.find((o) => o.flights?.join() === 'NH112')!;
    expect(soldWith(nippon, { brief: brief(), legs: r.patch.legs! }).map((o) => o.price!.low)).toEqual([1650]);
    checkSources(r, book);
  });
  it('names every flight out a way home is sold with, also when one number begins like another', async () => {
    const back = flown('All Nippon Airways', 'NH112', 540, true);
    svc.ignavFares.mockResolvedValue(ok({ fares: [fare(2000, [flown('All Nippon Airways', 'NH111', 520), back]), fare(2400, [flown('Air Canada', 'NH11', 500), back])] }));
    const [, home] = (await flightsJob.run(makeEnv(brief()).env)).patch.legs!;
    expect(home.options).toHaveLength(1);
    expect(home.options[0].pros.map((p) => p.text)).toContain('On one ticket with NH111, or with NH11 out');
  });

  it('asks by the ages of the children when it knows them, and says so when it does not', async () => {
    const family = { adults: 2, children: 2 };
    const known = await flightsJob.run(makeEnv(brief({ ...family, childAges: [1, 9] })).env);
    expect(svc.ignavFares.mock.calls[0][0]).toMatchObject({ adults: 2, children: 2, childAges: [1, 9] });
    // Four people travel, and one of them on a lap: each has a quarter of what the four pay.
    expect(known.patch.legs![0].options[0].price).toMatchObject({ low: 260, covers: 'round trip, economy, one share of the price for 2 adults and 2 children aged 1 and 9, 1 of them on a lap' });
    expect(known.patch.gaps!.some((g) => g.key === 'gap-fly-ages')).toBe(false);
    svc.ignavFares.mockClear();
    const unknown = await flightsJob.run(makeEnv(brief(family)).env);
    expect(svc.ignavFares.mock.calls[0][0]).not.toHaveProperty('childAges');
    expect(unknown.patch.gaps!.find((g) => g.key === 'gap-fly-ages')!.text).toContain('no ages are known');
    const when = { start: '2027-04-12', nights: 6 };
    expect(flightsJob.key(brief({ ...family, childAges: [1, 9] }), when)).not.toBe(flightsJob.key(brief(family), when));
  });

  it('asks four months at most, and says which', async () => {
    const { env } = makeEnv(brief());
    const r = await flightsJob.run(env);
    expect(svc.ignavCalendar).toHaveBeenCalledTimes(4);
    expect(svc.ignavCalendar.mock.calls.map(([a]) => a.start)).toEqual(['2027-03-01', '2027-04-01', '2027-06-01', '2027-08-01']);
    // A trip of six nights must be home by the last day of the window.
    expect(svc.ignavCalendar.mock.calls[3][0]).toMatchObject({ end: '2027-08-25', nights: 6, adults: 2, market: 'US' });
    expect(r.note).toContain('checked March, April, June and August 2027 day by day');
    const months = r.patch.monthPrices!;
    expect(months.map((p) => [p.month, p.low, p.high])).toEqual([['2027-03', 500, 650], ['2027-04', 500, 650], ['2027-06', 500, 650], ['2027-08', 500, 650]]);
    expect(new Set(months.map((p) => `${p.basis}|${p.covers}`)).size).toBe(1);
    // The cheapest and the dearest day of a month are no fare for the day they fly.
    expect(months[1]).toMatchObject({ basis: 'estimate', when: '2027-04', how: 'The cheapest day of the month is 11 April 2027, the dearest 20 April 2027.' });
    expect(months.every((p) => sanePrice(p, [], true, 6_400))).toBe(true);
    expect(priceForMonth(months, 'flight', '2027-05')).toBeNull();
    // Nobody asked about the other two, so nobody can say that they have no fares.
    expect(r.patch.gaps!.find((g) => g.key === 'gap-fly-months')!.text).toBe('The fares of May and July 2027 were not looked up. Move the dates there and open the link to see one.');
  });

  it('fills the months left over with fares travellers have seen, and says so', async () => {
    svc.on.seen = true;
    svc.seenByMonth.mockResolvedValue(ok({
      fares: [
        { price: 410, currency: 'USD', depart: '2027-05-04', back: '2027-05-11', url: 'https://www.aviasales.com/search/x' },
        { price: 90, currency: 'USD', depart: '2027-07-04' },
        { price: 100, currency: 'USD', depart: '2027-07-04', back: '2027-07-30' },
        { price: 200, currency: 'USD', depart: '2027-04-04', back: '2027-04-10' }
      ]
    }));
    svc.seenFares.mockResolvedValue(ok({ fares: [] }));
    const { env, book } = makeEnv(brief());
    const r = await flightsJob.run(env);
    const may = r.patch.monthPrices!.find((p) => p.month === '2027-05')!;
    expect(may).toMatchObject({ low: 410, basis: 'reported', when: '2027-05-04' });
    expect(may.covers).toContain('a traveller has seen');
    // July had only a one-way ticket and a trip of 26 nights; April is already known from the calendar.
    expect(r.patch.monthPrices!.some((p) => p.month === '2027-07')).toBe(false);
    expect(r.patch.monthPrices!.find((p) => p.month === '2027-04')!.basis).toBe('estimate');
    checkSources(r, book);
  });

  it('flies home from the last stop when it is far from the first, and prices the two as one ticket', async () => {
    const faro = place('madeira', 'Funchal', 'PT', 32.65, -16.91, 'FNC', 2);
    const { env } = makeEnv(brief({ stops: [{ ...lisbon, nights: 4 }, faro] }));
    const r = await flightsJob.run(env);
    expect(svc.ignavFares.mock.calls[0][0].legs).toEqual([{ from: 'ORD', to: 'LIS', date: '2027-04-12' }, { from: 'FNC', to: 'ORD', date: '2027-04-18' }]);
    expect(r.patch.legs![0].options[0].price!.covers).toContain('there and home from FNC');
    expect(r.note).toContain('flying home from Funchal can cost more or less');
    // The hop between the stops is looked up for the day they move on.
    expect(svc.ignavFares.mock.calls[1][0].legs).toEqual([{ from: 'LIS', to: 'FNC', date: '2027-04-16' }]);
    const hop = r.patch.legs!.find((l) => l.kind === 'between')!;
    expect(hop).toMatchObject({ from: 'lisbon', to: 'madeira' });
    expect(fillLink(hop.options[0].links[0], env.when, env.brief)).toContain('2027-04-16');
  });

  it('prices each way alone when the service cannot sell them together', async () => {
    svc.ignavFares.mockImplementation(async (a: { legs: { from: string }[] }) =>
      a.legs.length === 2 ? { ok: false, why: 'refused' } : ok({ fares: [fare(600, [a.legs[0].from === 'ORD' ? direct : directBack])] }));
    svc.ignavCalendar.mockResolvedValue({ ok: false, why: 'busy' });
    const { env } = makeEnv(brief({ stops: [{ ...lisbon, nights: 4 }, place('porto', 'Porto', 'PT', 41.15, -8.61, 'OPO', 2)] }));
    const r = await flightsJob.run(env);
    expect(r.patch.legs!.map((l) => l.options[0].price!.covers)).toEqual(['one way, economy, one share of the price for 2 adults', 'one way, economy, one share of the price for 2 adults']);
    // Half a journey is not the price of the month.
    expect(r.patch.monthPrices).toEqual([]);
  });

  it('uses the exact fare for the opening month when the calendar does not answer', async () => {
    svc.ignavCalendar.mockResolvedValue({ ok: false, why: 'busy' });
    const r = await flightsJob.run(makeEnv(brief()).env);
    expect(r.patch.monthPrices).toHaveLength(1);
    expect(r.patch.monthPrices![0]).toMatchObject({ month: '2027-04', low: 520, basis: 'live' });
    expect(r.patch.monthPrices![0].covers).toContain('for these exact dates only');
  });

  it('reads pages for who flies there when only month fares came back', async () => {
    svc.ignavFares.mockResolvedValue({ ok: false, why: 'busy' });
    const { env, research } = makeEnv(brief());
    const r = await flightsJob.run(env);
    expect(research).toHaveBeenCalledTimes(2);
    expect(r.patch.monthPrices).toHaveLength(4);
    expect(r.patch.legs![0].options.map((o) => o.name)).toEqual(['Flights ORD to LIS, any airline']);
    expect(r.patch.gaps![0].text).toContain('Only the lowest fares of a month could be checked');
    expect(r.state).toBe('partial');
  });

  it('does not ask about days further off than the service looks', async () => {
    const { env } = makeEnv(brief({ windowFrom: '2028-03-01', windowTo: '2028-05-31' }));
    const r = await flightsJob.run({ ...env, when: { start: '2028-04-12', nights: 6 } });
    expect(svc.ignavFares).not.toHaveBeenCalled();
    expect(svc.ignavCalendar).not.toHaveBeenCalled();
    expect(r.patch.gaps![0].text).toContain('more than a year away');
  });
});

describe('a bare dollar sign', () => {
  const page = (host: string): PullDoc => ({ url: `https://${host}/bgi-lis`, title: 'Cheap flights from Bridgetown to Lisbon', text: 'Round trip flights from Bridgetown (BGI) to Lisbon (LIS) cost from $900 in March.' });
  const read = async (host: string, currency: string) => {
    const home = { ...place('home', 'Bridgetown', 'BB', 13.1, -59.6, 'BGI'), currency };
    const { env } = makeEnv(brief({ origin: home }), { fares: [page(host)], ask: () => JSON.stringify({ items: [{ page: 1, quote: 'Round trip flights from Bridgetown (BGI) to Lisbon (LIS) cost from $900 in March', month: 'March', price: '$900', way: 'round trip' }] }) });
    return (await flightsJob.run(env)).patch.monthPrices!.map((p) => p.currency);
  };
  it('on a page of no country is US dollars, wherever the reader pays with another dollar', async () => {
    for (const own of ['BBD', 'XCD', 'FJD', 'NAD', 'TWD', 'COP', 'ARS', 'TTD', 'CAD']) expect(await read('www.example.com', own)).toEqual(['USD']);
    expect(await read('www.example.com.au', 'BBD')).toEqual(['AUD']);
  });
});

describe('without a fare service', () => {
  const tracker: PullDoc = {
    url: 'https://www.momondo.com/flights/chicago/lisbon', title: 'Cheap flights from Chicago to Lisbon',
    text: 'Round trip flights from Chicago (ORD) to Lisbon (LIS) cost from $512 in March. Round trip flights cost $890 to $1,150 from June to August. One way tickets in May start at $240. Save $80 when you fly in April.'
  };
  const guide: PullDoc = {
    url: 'https://guide.example.com/ord-lis', title: 'Chicago to Lisbon flight guide',
    text: 'TAP Air Portugal flies nonstop from Chicago to Lisbon in 7 hours 45 minutes. United Airlines has 1 stop. KAYAK compares nonstop flights.'
  };
  const backwards: PullDoc = { url: 'https://www.kayak.com/lis-ord', title: 'Flights from Lisbon to Chicago', text: 'Round trip flights cost €300 in March from Lisbon to Chicago.' };
  const ask = (_: string, user: string) =>
    /Air fares/.test(user)
      ? JSON.stringify({
          items: [
            { page: 1, quote: 'Round trip flights from Chicago (ORD) to Lisbon (LIS) cost from $512 in March', month: 'March', price: '$512', way: 'round trip' },
            { page: 1, quote: 'Round trip flights cost $890 to $1,150 from June to August', month: 'June to August', price: '$890 to $1,150', way: 'round trip' },
            { page: 1, quote: 'One way tickets in May start at $240', month: 'May', price: '$240', way: 'one way' },
            { page: 1, quote: 'Save $80 when you fly in April', month: 'April', price: '$80' },
            { page: 1, quote: 'Round trip flights cost $400 in April', month: 'April', price: '$400' }
          ]
        })
      : JSON.stringify({
          items: [
            { page: 1, quote: 'TAP Air Portugal flies nonstop from Chicago to Lisbon in 7 hours 45 minutes', airline: 'TAP Air Portugal', stops: 'nonstop', duration: '7 hours 45 minutes' },
            { page: 1, quote: 'United Airlines has 1 stop', airline: 'United Airlines', stops: '1 stop', duration: '' },
            { page: 1, quote: 'KAYAK compares nonstop flights', airline: 'KAYAK', stops: 'nonstop', duration: '' },
            { page: 1, quote: 'Delta flies nonstop every day', airline: 'Delta', stops: 'nonstop', duration: '' }
          ]
        });

  it('reads fares by month off pages, keeps only what they say, and links to the exact dates', async () => {
    const { env, book, research } = makeEnv(brief(), { fares: [backwards, tracker], routes: [guide], ask });
    const r = await flightsJob.run(env);
    expect(research.mock.calls[0][0]).toBe('cheap flights Chicago (ORD) to Lisbon (LIS) average price by month');
    expect(r.state).toBe('partial');
    expect(r.patch.monthPrices!.map((p) => [p.month, p.low, p.high, p.basis])).toEqual([['03', 512, undefined, 'reported'], ['06', 890, 1150, 'reported'], ['07', 890, 1150, 'reported'], ['08', 890, 1150, 'reported']]);
    expect(r.patch.monthPrices![0].covers).toBe('round trip, as the page reports it');
    // One way in May, a saving in April and a sentence that is not on the page are not fares.
    expect(priceForMonth(r.patch.monthPrices!, 'flight', '2027-04')).toBeNull();
    const out = r.patch.legs![0];
    expect(out.options.map((o) => o.name)).toEqual(['TAP Air Portugal', 'United Airlines', 'Flights ORD to LIS, any airline']);
    expect(out.options[0]).toMatchObject({ stops: 0, minutes: 465, minutesBasis: 'reported' });
    expect(out.options.every((o) => !o.price)).toBe(true);
    const exact = r.patch.gaps!.find((g) => g.key === 'gap-fly-exact')!;
    expect(exact.text).toContain('one click away');
    expect(exact.links.map((l) => l.provider)).toEqual(['Google Flights', 'Skyscanner', 'Kayak', 'Momondo']);
    checkSources(r, book);
  });

  it('gives links, not figures, when nothing could be read, and says whether it could look', async () => {
    const none = await flightsJob.run(makeEnv(brief(), { status: 'empty' }).env);
    expect(none.patch.monthPrices).toEqual([]);
    expect(none.patch.legs![0].options).toHaveLength(1);
    expect(none.patch.legs![0].options[0].km).toBeGreaterThan(6000);
    expect(none.patch.gaps!.map((g) => g.text)).toEqual(['No fare could be checked here. These open live fares for your dates.', 'No source with fares by month was found for this route.']);
    const down = await flightsJob.run(makeEnv(brief(), { status: 'error' }).env);
    expect(down.patch.gaps![1].text).toBe('Fares by month could not be checked just now.');
  });
});

describe('seen fares for the exact dates', () => {
  it('names the airline, the date it was seen for, and that it is not live', async () => {
    svc.on.seen = true;
    svc.seenByMonth.mockResolvedValue({ ok: false, why: 'busy' });
    svc.seenFares.mockImplementation(async (a: { depart: string }) =>
      ok({ fares: a.depart === '2027-04-12' ? [{ price: 610, currency: 'USD', airlineCode: 'TP', flight: 'TP218', depart: '2027-04-12', back: '2027-04-18', stops: 0, minutes: 500, url: 'https://www.aviasales.com/search/y' }] : [] }));
    const { env, book } = makeEnv(brief());
    const r = await flightsJob.run(env);
    const [o] = r.patch.legs![0].options;
    expect(o).toMatchObject({ name: 'TAP Air Portugal', stops: 0, price: { low: 610, basis: 'reported', per: 'person' } });
    expect(o.links[0]).toMatchObject({ provider: 'Aviasales', note: 'Opens 12 April 2027, the date this fare was seen for.' });
    expect(r.state).toBe('partial');
    checkSources(r, book);
  });
});

describe('when flying is not the question', () => {
  it('leaves a short trip to the ground', async () => {
    const r = await flightsJob.run(makeEnv(brief({ stops: [place('mke', 'Milwaukee', 'US', 43.04, -87.91, 'MKE')] })).env);
    expect(r).toMatchObject({ state: 'none', patch: { gaps: [] } });
    expect(r.note).toMatch(/Chicago and Milwaukee are 1\d\d km apart: too near/);
  });
  it('respects a no to flying and asks where they start', async () => {
    expect((await flightsJob.run(makeEnv(brief({ refuse: ['flight'] })).env)).note).toContain('no flights');
    const r = await flightsJob.run(makeEnv(brief({ origin: undefined })).env);
    expect(r.state).toBe('none');
    expect(r.patch.gaps![0].links).toHaveLength(1);
  });
  it('uses the airport people use when a town has none, and says how far it is', async () => {
    const r = await flightsJob.run(makeEnv(brief({ stops: [place('ac', 'Aguas Calientes', 'PE', -13.155, -72.525)] })).env);
    expect(r.patch.legs![0].toName).toBe('Aguas Calientes (CUZ)');
    expect(r.patch.legs![0].options[0].cons[0].text).toBe('CUZ is 76 km from Aguas Calientes in a straight line');
  });
});

describe('small rules', () => {
  it('spreads the months it asks for around the opening one', () => {
    const year = Array.from({ length: 10 }, (_, i) => `2027-${String(i + 1).padStart(2, '0')}`);
    expect(monthsToCheck(year, '2027-05')).toEqual(['2027-01', '2027-03', '2027-05', '2027-10']);
    expect(monthsToCheck(year.slice(0, 3), '2027-02')).toHaveLength(3);
  });
  it('keeps the cheapest, the quickest and other airlines', () => {
    const more = [fare(1040, [slow, slowBack]), fare(1100, [slow, slowBack]), fare(1500, [direct, directBack])];
    expect(pickFares(more).map((f) => f.total)).toEqual([1040, 1500]);
    expect(pickFares([])).toEqual([]);
  });
  it('says a change of airport out loud', () => {
    const l = leg('BA', 'BA', [['ORD', '2027-04-12T08:00:00', 'LHR', '2027-04-12T21:00:00'], ['LGW', '2027-04-13T00:30:00', 'LIS', '2027-04-13T03:10:00']], 900);
    Object.assign(l.segments[0], { arrivesUtc: '2027-04-12T20:00:00Z' });
    Object.assign(l.segments[1], { departsUtc: '2027-04-12T23:30:00Z' });
    expect(pointsOf(l, undefined, ['f1']).cons.map((c) => c.text)).toEqual(['Change of airport: lands at LHR, goes on from LGW after 3 h 30 min', 'Lands at 03:10']);
  });
  it('takes a price for a month only when the two belong together', () => {
    const q = 'March from $520, July from $960';
    expect(monthGoesWithPrice(q, 'March', '$520')).toBe(true);
    expect(monthGoesWithPrice(q, 'July', '$520')).toBe(false);
    expect(monthGoesWithPrice('$520 in March, $960 in July', 'July', '$960')).toBe(true);
    expect(monthGoesWithPrice('Fares in March run from $410 to $900', 'March', '$410')).toBe(true);
    expect(monthGoesWithPrice('January, March and July: $410 or $900', 'March', '$410')).toBe(false);
  });
  it('dates a month only when the page names a year, and forgets old ones', () => {
    expect(reportedMonths('March', 'fares in March', '2026-12-30')).toEqual({ months: ['03'] });
    expect(reportedMonths('March', 'fares in March 2027', '2026-12-30')).toEqual({ months: ['2027-03'] });
    expect(reportedMonths('March', 'fares in March 2026', '2026-12-30')).toEqual({ months: ['03'], when: '2026-03' });
    expect(reportedMonths('March', 'fares in March 2023', '2026-12-30')).toBeNull();
    expect(reportedMonths('all year', 'fares all year', '2026-12-30')).toBeNull();
  });
  it('lets the page with most months lead, and others only fill holes', () => {
    const f = (url: string, month: string, low: number, way: 'round trip' | null = 'round trip') => ({ url, months: [month], low, currency: 'USD', way, src: [url] });
    const series = seriesOf([f('a', '03', 300), f('b', '03', 500), f('b', '04', 520), f('c', '05', 90, null)], ['2027-03', '2027-04', '2027-05']);
    expect(series.map((p) => [p.month, p.low, p.src[0]])).toEqual([['03', 500, 'b'], ['04', 520, 'b'], ['05', 90, 'c']]);
    expect(series[2].covers).toContain('does not say one way or round trip');
  });
  it('knows a page about the way back from one about the way there', () => {
    const text = 'Chicago Lisbon';
    expect(aboutRoute({ title: 'Cheap flights from Chicago to Lisbon', text }, ['Chicago', 'ORD'], ['Lisbon', 'LIS'])).toBe(true);
    expect(aboutRoute({ title: 'Flights from Lisbon to Chicago', text }, ['Chicago', 'ORD'], ['Lisbon', 'LIS'])).toBe(false);
    expect(aboutRoute({ title: 'Flights to Lisbon', text: 'from Boston' }, ['Chicago', 'ORD'], ['Lisbon', 'LIS'])).toBe(false);
  });
  it('shares an answer only between trips that ask the same of it', () => {
    const when = { start: '2027-04-12', nights: 6 };
    const key = flightsJob.key(brief(), when);
    expect(flightsJob.key(brief({ diet: ['vegan'], interests: ['art'] }), when)).toBe(key);
    expect(flightsJob.key(brief({ adults: 3 }), when)).not.toBe(key);
    expect(flightsJob.key(brief(), { ...when, start: '2027-04-13' })).not.toBe(key);
  });
});
