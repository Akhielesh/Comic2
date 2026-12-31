import { afterAll, describe, expect, it, vi } from 'vitest';
import type React from 'react';

// The gallery dates its examples from today when it loads, so today is the day this file tells.
vi.hoisted(() => vi.useFakeTimers({ now: new Date('2026-06-10T12:00:00'), toFake: ['Date'] }));
import { GALLERY_DEMOS } from '../../components/chat/ComponentGallery';
import { SUMMARIZED_TYPES, degrees, failedSummary, move, soundsOutdoors, summarizeTile } from './summarize';

const NOW = new Date('2026-06-10T12:00:00');
afterAll(() => void vi.useRealTimers());
const demo = (type: string, title?: string) => {
  const d = GALLERY_DEMOS.find((x) => x.type === type && (!title || x.title.includes(title)));
  return (d!.node as React.ReactElement<{ data: unknown }>).props.data;
};
const say = (type: string, data: unknown = demo(type), tool = 'pinned_artifact') =>
  summarizeTile({ tool, args: {}, label: 'The tile' }, { type, data }, NOW, { fahrenheit: false });

/** Cards for the exact words below. The gallery's samples may change with their cards, so they are only read for sense. */
const CARDS: Record<string, unknown> = {
  ticker_tape: { items: [['BTC-USD', 'Bitcoin', 1.9], ['NVDA', 'NVIDIA Corporation', 1.2], ['AAPL', 'Apple Inc.', 0.4], ['MSFT', 'Microsoft Corporation', 0.3], ['TSLA', 'Tesla, Inc.', -0.8], ['KO', 'Coca-Cola', -0.1]].map(([symbol, name, changePercent]) => ({ symbol, name, price: 100, changePercent })) },
  portfolio: { currency: 'USD', positions: [{ symbol: 'AAPL', name: 'Apple Inc.', shares: 10, price: 200, changePercent: 0.5 }], totals: { value: 13083.1, dayPnlPercent: 0.9 } },
  currency_converter: { from: 'USD', to: 'JPY', rate: 156.22, amount: 1 },
  market_sentiment: { gauges: [{ market: 'stocks', score: 62, rating: 'Greed' }, { market: 'crypto', score: 54, rating: 'Neutral' }] },
  directions: { defaultMode: 'drive', modes: [{ mode: 'drive', routes: [{ durationMin: 10.2, distanceKm: 4.8 }] }], destination: { label: 'The station' } },
  news_results: { items: [{ title: 'A first headline', publishedAt: '2026-06-10T08:00:00Z' }, { title: 'A second one', publishedAt: '2026-06-09T08:00:00Z' }] },
  places_results: { near: 'Lisbon, Portugal', results: [{ name: 'Far Table', distanceKm: 2.4 }, { name: 'Trattoria Bella', distanceKm: 0.3 }] },
  debt_clock: { amount: 37.21e12, label: 'US national debt' },
  yield_curve: { latest: { points: [{ label: '2Y', yieldPct: 3.9 }, { label: '10Y', yieldPct: 4.19 }] }, spread10y2y: 0.29 },
  earnings_calendar: { stamp: { source: 'Sample calendar' }, live: true, items: [{ symbol: 'NKE', name: 'Nike, Inc.', date: '2026-06-09', epsActual: 0.7 }, { symbol: 'ORCL', name: 'Oracle Corporation', date: '2026-06-11' }, { symbol: 'KO', date: '2026-06-18' }] },
  econ_calendar: { stamp: { source: 'Sample calendar' }, live: true, events: [{ time: '2026-06-10T18:00:00', title: 'Fuel stocks', importance: 1 }, { time: '2026-06-11T14:00:00', title: 'FOMC rate decision', importance: 3 }] },
  trip_countdown: { destination: 'Kyoto, Japan', startDate: '2026-06-16', endDate: '2026-06-20', checklist: [true, false, false, false, false].map((done, i) => ({ label: `Thing ${i}`, done })) },
  itinerary: {
    title: 'Three days in Tokyo', destination: 'Tokyo, Japan', startDate: '2026-06-22', endDate: '2026-06-24',
    days: [{ date: '2026-06-22', stops: [{ name: 'Sensō-ji temple garden', time: '09:00', kind: 'sight' }, { name: 'Ichiran ramen', time: '12:30', kind: 'food' }] }, { date: '2026-06-23', stops: [] }, { date: '2026-06-24', stops: [] }]
  },
  trip_budget: { total: 3000, spent: 1312, currency: 'USD', categories: [] }
};
const card = (type: string, tool?: string) => say(type, CARDS[type], tool);

describe('a tile in one line', () => {
  it('says the point of every live card, from the card', () => {
    expect(say('stock_quote', { symbol: 'NVDA', name: 'NVIDIA Corporation', price: 187.4, change: -8.1, changePercent: -4.14, currency: 'USD' }, 'get_stock')).toMatchObject({
      headline: '$187.40, down 4.1%', value: 187.4, changePct: -4.14, urgency: 2, subject: 'NVIDIA'
    });
    expect(card('ticker_tape')).toMatchObject({ headline: '4 of 6 up. Bitcoin up 1.9%', urgency: 0 });
    expect(card('portfolio')).toMatchObject({ headline: '$13,083, up 0.9%', value: 13083.1, private: true });
    expect(card('currency_converter')).toMatchObject({ headline: '1 USD is 156.22 JPY', value: 156.22, subject: 'USD/JPY' });
    expect(card('market_sentiment').headline).toBe('Stocks 62, greed. Crypto 54, neutral');
    expect(card('directions')).toMatchObject({ headline: '10 min by car, 4.8 km', value: 10 });
    expect(card('news_results').published).toHaveLength(2);
    expect(card('places_results').headline).toBe('2 places, nearest Trattoria Bella');
    expect(card('debt_clock').headline).toBe('$37.21T');
    expect(card('yield_curve').headline).toMatch(/^10 years at 4\.19%/);
  });

  it('says nothing about figures no source stands behind', () => {
    expect(say('macro_tiles', { tiles: [{ label: 'Inflation', value: 3.4, unit: '%' }] }, 'get_macro_tiles').headline).toBe('The tile');
    expect(say('econ_calendar', { events: [{ time: '2026-06-11', title: 'Jobs report' }] }, 'get_econ_calendar').headline).toBe('The tile');
    expect(say('earnings_calendar', { items: [{ symbol: 'ACME', date: '2026-06-11' }] }, 'get_earnings_calendar').headline).toBe('The tile');
    expect(say('central_bank_watch', { banks: [{ name: 'Sample Bank', ratePct: 3.4, nextMeeting: '2026-06-18' }] }).headline).toBe('The tile');
  });

  it('says a bank’s last move and a company’s last filing', () => {
    const stamp = { source: 'Sample rates', at: '2026-06-09', timing: 'daily' };
    expect(say('central_bank_watch', { stamp, banks: [{ name: 'Bank One', ratePct: 2 }, { name: 'Bank Two', ratePct: 3.75, changed: { date: '2026-06-04', by: -0.25 } }] }).headline).toMatch(/^Bank Two went down 0\.25 points to 3\.75% /);
    expect(say('company_filings', { name: 'Acme Tools', symbol: 'ACME', facts: [], filings: [{ form: '10-Q', what: 'Quarterly report', filed: '2026-06-09' }] })).toMatchObject({ headline: expect.stringMatching(/^Acme Tools: quarterly report filed /), subject: 'ACME' });
  });

  it('keeps a release known only by its day ahead until that day is over', () => {
    const s = say('econ_calendar', { stamp: { source: 'Sample calendar' }, events: [{ time: '2026-06-10', title: 'Jobs report' }] }, 'get_econ_calendar');
    expect(s.headline).toContain('Jobs report');
    expect(s.headline).not.toMatch(/all out|\d:\d\d/);
  });

  it('gives a coin more room than a share before it counts as a big move', () => {
    const q = { symbol: 'BTC', name: 'Bitcoin', price: 100000, change: -4000, changePercent: -4, currency: 'USD', exchange: 'CoinGecko' };
    expect(say('stock_quote', q, 'crypto_price').urgency).toBe(1);
    expect(say('stock_quote', { ...q, exchange: 'NASDAQ', symbol: 'ACME' }, 'get_stock').urgency).toBe(2);
  });

  it('reads the forecast by day, and says when today is wet', () => {
    const wet = {
      location: 'Lisbon, Portugal',
      current: { tempC: 17.6, tempF: 64, description: 'Overcast', code: 3 },
      daily: [
        { date: '2026-06-10', minC: 13, maxC: 19, description: 'Rain', code: 61, precipProb: 85 },
        { date: '2026-06-11', minC: 14, maxC: 22, description: 'Clear', code: 0 }
      ]
    };
    const s = say('weather', wet, 'get_weather');
    expect(s.headline).toBe('18°, overcast, 85% chance of rain today');
    expect(s.forecast).toEqual([
      { day: '2026-06-10', label: 'Rain likely', highC: 19, lowC: 13, rain: 85 },
      { day: '2026-06-11', label: 'Clear', highC: 22, lowC: 14 }
    ]);
    expect(degrees(20, true)).toBe('68°');
  });

  it('says how a flight stands, and raises a delay or a cancellation', () => {
    const base = { flightNumber: 'UA2402', departure: { code: 'SFO', scheduled: '2026-06-11T09:15:00' }, arrival: { code: 'HND', city: 'Tokyo', scheduled: '2026-06-12T13:05:00' } };
    expect(say('flight_status', { ...base, status: 'scheduled' })).toMatchObject({ headline: expect.stringMatching(/^On time, leaves tomorrow at 9:15/), urgency: 2 });
    expect(say('flight_status', { ...base, status: 'scheduled', delayMin: 50 })).toMatchObject({ headline: expect.stringMatching(/^50 min late/), urgency: 3 });
    expect(say('flight_status', { ...base, status: 'cancelled' })).toMatchObject({ headline: 'Cancelled', urgency: 3 });
    expect(say('flight_status', { flightNumber: 'UA2402', unavailable: true })).toMatchObject({ headline: 'No live status', state: 'empty', urgency: 0 });
  });

  it('puts dates in the words a person would use', () => {
    const e = card('earnings_calendar', 'get_earnings_calendar');
    expect(e.headline).toBe('Oracle reports tomorrow');
    expect(e.dates![0]).toEqual({ at: '2026-06-11', label: 'Oracle reports earnings', kind: 'earnings', subject: 'ORCL' });
    expect(card('econ_calendar').headline).toBe('FOMC rate decision tomorrow');
    expect(card('trip_countdown').headline).toBe('Kyoto in 6 days, 4 things left to do');
    const trip = card('itinerary');
    expect(trip.headline).toBe('3 days, 22 June to 24 June');
    expect(trip.subject).toBe('Tokyo');
    expect(trip.dates!.filter((d) => d.kind === 'start' || d.kind === 'end').map((d) => d.at)).toEqual(['2026-06-22', '2026-06-24']);
    expect(trip.dates!.find((d) => d.label.startsWith('Sensō-ji'))).toMatchObject({ kind: 'stop', outdoors: true });
    expect(trip.dates!.find((d) => d.label.startsWith('Ichiran'))!.outdoors).toBeUndefined();
  });

  it('keeps mail, calendar, holdings and spending marked as private', () => {
    for (const type of ['calendar_agenda', 'email_inbox', 'portfolio', 'trip_budget', 'boarding_pass']) expect(say(type).private, type).toBe(true);
    expect(card('trip_budget')).toMatchObject({ headline: '$1,312 of $3,000 spent', value: 1312, limit: 3000 });
  });

  it('says what the live tables are about', () => {
    const table = (tool: string, rows: unknown[][]) => say('data_table', { title: 'T', columns: [{ label: 'A' }], rows }, tool).headline;
    expect(table('get_predictions', [[{ value: 'Will it rain in May?' }, 62.4, 1000, '2026-07-01']])).toBe('Will it rain in May?: 62% yes');
    expect(table('get_predictions', [[{ value: 'Lakers vs. Celtics', sub: 'Lakers 62%, Celtics 38%' }, 62, 1000, '2026-07-01']])).toBe('Lakers vs. Celtics: Lakers 62%, Celtics 38%');
    expect(table('get_stablecoins', [[{ value: 'Tether' }, 1e11, 0.9999, -1], [{ value: 'Other' }, 1e9, 0.993, -70]])).toBe('Other is 0.7% under $1');
    expect(table('get_stablecoins', [[{ value: 'Tether' }, 1e11, 0.9999, -1]])).toBe('Tether within 0.3% of $1');
    expect(table('get_funding_rates', [['BTC', 0.01, 10.9, 1, ''], ['SOL', -0.05, -54, 1, '']])).toBe('SOL pays most, -0.05% every 8 hours');
    // 0.01% an hour is more than 0.05% every eight.
    expect(table('get_funding_rates', [['ABC', 0.01, '1 h', 87.6, ''], ['SOL', -0.05, '8 h', -54.8, '']])).toBe('ABC pays most, 0.01% every hour');
  });
});

describe('what is next', () => {
  const source = { name: 'A list', url: 'https://example.com', at: '2026-06-10T11:00:00.000Z' };
  const at = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000).toISOString();

  it('names the launch to wait for, and never one whose time has passed', () => {
    const launch = (name: string, hours: number, more = {}) => ({ id: name, name, at: at(hours), known: 'minute', state: 'go', ...more });
    const said = say('launch_schedule', { when: 'upcoming', launches: [launch('Relay 6', -5), launch('Relay 7', 20)], source });
    expect(said).toMatchObject({ headline: expect.stringMatching(/^Relay 7, tomorrow at 8:00/), urgency: 2, dates: [{ label: 'Relay 7 launches' }] });
    expect(say('launch_schedule', { when: 'upcoming', launches: [launch('Moon Post', 24 * 60, { known: 'month' })], source })).toMatchObject({ headline: 'Moon Post, date not set yet', urgency: 0 });
    expect(say('launch_schedule', { when: 'upcoming', launches: [launch('Relay 8', 20, { state: 'hold' })], source }).headline).toBe('Relay 8 is on hold');
    expect(say('launch_schedule', { when: 'recent', launches: [launch('Test 3', -24, { state: 'failure' })], source }).headline).toBe('Test 3 failed yesterday');
  });

  it('names the next match, with the last result beside it', () => {
    const board = {
      league: 'Sample League', season: '2025-26', team: 'Riverside', missing: 0, official: { name: 'a', url: 'https://example.com' }, source,
      upcoming: [{ date: '2026-06-12', home: 'Riverside', away: 'Old Mill', state: 'ahead' }],
      results: [{ date: '2026-06-06', home: 'Northgate', away: 'Riverside', score: [1, 2], state: 'played' }]
    };
    expect(say('sports_board', board)).toMatchObject({ headline: 'Riverside against Old Mill, on Friday', also: 'Last result: Northgate 1 : 2 Riverside', subject: 'Riverside', urgency: 1 });
    expect(say('sports_board', { ...board, upcoming: [] }).headline).toBe('Northgate 1 : 2 Riverside, last Saturday');
  });

  it('names what leaves next by the clock of the station, and passes over a cancelled train', () => {
    const board = {
      station: 'Harbour Central', tz: 'UTC', source,
      departures: [
        { line: 'S3', mode: 'train', to: 'Eastbrook', planned: at(0.1), cancelled: true },
        { line: 'S12', mode: 'train', to: 'Old Mill', planned: at(0.2), expected: at(0.5), platform: '7' }
      ]
    };
    const clock = new Date(at(0.5)).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
    expect(say('departure_board', board)).toMatchObject({ headline: `S12 to Old Mill at ${clock}, platform 7`, subject: 'Harbour Central' });
    expect(say('departure_board', { ...board, departures: [] })).toMatchObject({ headline: 'Nothing listed to leave soon', state: 'empty' });
  });

  it('says when the next episode is', () => {
    const series = { kind: 'series', title: 'The Tide Office', genres: [], links: [], status: 'Ended', source };
    expect(say('screen_title', { ...series, next: { season: 1, at: '2026-06-11' } }).headline).toBe('Next episode tomorrow');
    expect(say('screen_title', series).headline).toBe('The Tide Office. Ended');
  });
});

describe('nothing is made up', () => {
  const demos = GALLERY_DEMOS.filter((d) => SUMMARIZED_TYPES.includes(d.type));

  it('has a demo for every type it reads', () => {
    const shown = new Set(demos.map((d) => d.type));
    expect(SUMMARIZED_TYPES.filter((t) => !shown.has(t))).toEqual([]);
  });

  it.each(demos.map((d) => [d.title, d] as const))('%s', (_title, d) => {
    const data = (d.node as React.ReactElement<{ data: unknown }>).props.data;
    const s = say(d.type, data);
    expect(s.headline).not.toMatch(/undefined|NaN|null|Infinity|\[object/);
    expect(s.headline.length).toBeLessThan(140);
    if (s.state === 'ok') expect(s.headline, d.type).not.toBe('The tile');
  });

  it('says so when a card that keeps watch has had no answer yet', () => {
    expect(say('live_monitor', { tool: 'get_stock', label: 'NVDA' })).toMatchObject({ headline: 'No reading yet', state: 'empty', urgency: 0 });
    expect(say('widget_stack', { items: [] }).headline).not.toMatch(/undefined|null/);
  });

  it.each(SUMMARIZED_TYPES.map((t) => [t]))('%s with nothing in it gives no number', (type) => {
    for (const data of [{}, null, { items: [null], rows: [[]], positions: [{}], daily: [{}], current: {}, events: [{}], gauges: [{}] }]) {
      const s = say(type, data);
      expect(s.headline).not.toMatch(/\d/);
      expect(s.value).toBe(type.startsWith('email') ? s.value : undefined);
      expect(s.changePct).toBeUndefined();
    }
  });

  it('falls back to the label for a card it does not read, and to the reason for a failure', () => {
    expect(say('poem', { title: 'x' })).toEqual({ headline: 'The tile', state: 'ok', urgency: 0 });
    expect(summarizeTile({ tool: 'get_news', args: {}, label: 'News' }, null, NOW)).toEqual({ headline: 'News', state: 'empty', urgency: 0 });
    expect(failedSummary('No quote found')).toEqual({ headline: 'No quote found', state: 'error', urgency: 1 });
  });

  it('says how a recall check came out, and never "no recalls" for a list that was silent', () => {
    const check = (o: Record<string, unknown>) => ({ thing: { product: 'crib', brand: 'Northbay' }, kind: 'product', notices: [], found: { exact: 0, brand: 0, similar: 0 }, checks: [{ source: 'cpsc', state: 'ok' }], checkedAt: '2026-06-10T08:00:00Z', ...o });
    const named = check({ notices: [{ id: 'a', source: 'cpsc', title: 'x', url: '', strength: 'exact', why: '' }], found: { exact: 1, brand: 0, similar: 0 } });
    const silent = check({ thing: { product: 'kettle' }, checks: [{ source: 'cpsc', state: 'missed' }] });
    expect(say('recall_watch', { answers: [named] })).toMatchObject({ headline: '1 recall names your Northbay crib.', urgency: 2 });
    expect(say('recall_watch', { answers: [silent] })).toMatchObject({ headline: expect.stringMatching(/^Could not check kettle just now/), urgency: 0 });
    expect(say('recall_watch', { answers: [named, silent] }).headline).toContain('Recalls found for Northbay crib. 1 could not be checked: kettle.');
    expect(say('recall_watch', { answers: [], mine: true }).headline).toBe('Your list of things to check for recalls');
  });

  it('says that a card holds medicine labels, and never which medicine', () => {
    const m = (name: string) => ({ asked: name, name, state: 'found', labels: [{ id: name, ingredients: [name], groups: [], url: '', parts: [] }] });
    expect(say('medicine_leaflet', { medicines: [m('Zolprin')], pairs: [] }).headline).toBe('A medicine label');
    expect(say('medicine_leaflet', { medicines: [m('Zolprin'), m('Corvanta')], pairs: [{ a: 0, b: 1, shared: [], mentions: [] }] }).headline).toBe('2 medicine labels side by side');
    expect(say('medicine_leaflet', { medicines: [], pairs: [], mine: true }).headline).toBe('Your own list of medicines');
  });

  it('says which car costs least to run with no figure of money, and a recall that cannot wait before that', () => {
    const car = (model: string, mpg: number, urgent?: string) => ({ id: model, make: 'Aurelo', model, year: 2024, years: [], checks: [], recalls: urgent ? [{ id: 'r', title: 'Battery', url: '', urgent }] : [], use: { id: model, version: model, url: '', fuel: 'regular', mpg: { city: mpg, highway: mpg, combined: mpg } } });
    const card = (cars: unknown[]) => ({ id: 'c', cars, driving: {}, prices: { fuel: { regular: 3 } }, checkedAt: '' });
    expect(say('car_chooser', card([car('Pilgrim', 30), car('Linden', 40)])).headline).toBe('The Linden costs least to run of the 2');
    expect(say('car_chooser', card([car('Pilgrim', 30), car('Linden', 40, 'Park it outside until it is fixed.')]))).toMatchObject({ headline: 'Recall of the 2024 Aurelo Linden: park it outside until it is fixed.', urgency: 2 });
    expect(say('car_chooser', card([]))).toMatchObject({ headline: 'No car was found', state: 'empty' });
  });

  it('says what was found for a claim in the card\u2019s own words, and names the claim', () => {
    const f = (id: string, side?: string) => ({ id, side, quote: 'q', url: `https://${id}.example`, title: id, site: `${id}.example`, readAt: '', kind: 'news' });
    const card = (findings: unknown[]) => ({ id: 'e', claim: 'The night bus was cancelled', about: 'event', findings, pages: [], checks: {} });
    expect(say('evidence_board', card([f('a', 'for'), f('b', 'against')]))).toMatchObject({ headline: 'The evidence found points both ways.', subject: 'The night bus was cancelled' });
    expect(say('evidence_board', card([])).headline).toBe('Nothing usable was found on this.');
  });

  it('opens a home question with the sentence of its card, in words the figures decide', () => {
    const figures = { price: 400_000, depositPct: 20, rate: 6, years: 30, taxPct: 1, insurance: 1_800, upkeepPct: 1, dues: 0, buyPct: 3, sellPct: 6, loanCoverPct: 0, rent: 2_200, rentGrowth: 3, priceGrowth: 3, earn: 5, costGrowth: 3, extra: 0, stay: 8 };
    const home = (over: Record<string, unknown>) => say('rent_or_buy', { id: 'h', asks: 'compare', currency: 'USD', figures, monthly: 3_000, cash: 60_000, from: {}, startYear: 2027, readAt: '', ...over }).headline;
    expect(home({})).toMatch(/^Buying comes out ahead from year \d+|^Renting /);
    expect(home({ asks: 'afford' })).toMatch(/^\$3,000 a month pays for a home of about \$\d{3},000\.$/);
    expect(home({ asks: 'loan' })).toBe('The payment is $1,919 a month.');
    expect(say('rent_or_buy').private).toBe(true);
    expect(home({ figures: undefined })).toBe('The tile');
  });

  it('says where a game price stands, and nothing about a list nobody can see', () => {
    const game = (title: string, price: number, lowest?: number) => ({ id: title, title, stores: [{ store: 'Sample Store', price, full: 40, url: 'https://x.example' }], ...(lowest ? { lowest: { price: lowest } } : {}) });
    const card = (games: unknown[], asks = 'games') => ({ id: 'g', asks, games, state: 'read', checkedAt: '' });
    expect(say('game_deals', card([game('Emberfall', 10, 10)]))).toMatchObject({ headline: expect.stringMatching(/^Emberfall, \$10\.00\. .*lowest/), subject: 'Emberfall' });
    expect(say('game_deals', card([game('Emberfall', 10, 10), game('Long Orbit', 20, 5)])).headline).toBe('1 of these 2 is at the lowest price ever.');
    // A price without the name of its store is not called the lowest.
    expect(say('game_deals', card([{ ...game('Emberfall', 10, 10), stores: [{ price: 10, full: 40, url: 'https://x.example' }] }])).headline).toMatch(/without the name of its store/);
    expect(say('game_deals', card([], 'mine')).headline).toBe('Your list of games');
    expect(say('game_deals', card([])).headline).toBe('The tile');
  });

  it('names the product that fits best and never its price, and a recall before anything else', () => {
    expect(say('product_finder')).toMatchObject({ headline: 'Halvor S5 fits best of the 5 compared', urgency: 0 });
    const product = (name: string, strength?: string) => ({ id: name, name, ids: [], offers: [], specs: [], liked: [], disliked: [], pages: [], ...(strength ? { recalls: { notices: [{ id: 'a', source: 'cpsc', title: 'x', url: '', strength, why: '' }], checks: [], checkedAt: '2026-06-10T08:00:00Z' } } : {}) });
    const card = (products: unknown[]) => ({ id: 'x', need: 'a kettle', currency: 'USD', needs: [], products, prices: { state: 'down', readAt: '2026-06-10T08:00:00Z' } });
    expect(say('product_finder', card([product('Sample A'), product('Sample B', 'exact')]))).toMatchObject({ headline: 'A safety recall names the Sample B', urgency: 2 });
    expect(say('product_finder', card([product('Sample A', 'brand')]))).toMatchObject({ headline: 'Sample A', urgency: 0 });
    expect(say('product_finder', card([])).headline).toBe('The tile');
  });

  it('never says a move of zero is a rise', () => {
    expect(move(0.02)).toBe('unchanged');
    expect(move(-12.4)).toBe('down 12%');
    expect(soundsOutdoors('Oceanário aquarium by the river')).toBe(false);
  });
});
