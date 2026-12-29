import { afterAll, describe, expect, it, vi } from 'vitest';
import type React from 'react';

// The gallery dates its examples from today when it loads, so today is the day this file tells.
vi.hoisted(() => vi.useFakeTimers({ now: new Date('2026-06-10T12:00:00'), toFake: ['Date'] }));
import { GALLERY_DEMOS } from '../../components/chat/ComponentGallery';
import { SUMMARIZED_TYPES, degrees, failedSummary, move, soundsOutdoors, summarizeTile } from './summarize';

// Some gallery samples are dated from today, so today is this file's day while they are made.
vi.hoisted(() => vi.useFakeTimers({ now: new Date('2026-06-10T12:00:00'), toFake: ['Date'] }));
afterAll(() => void vi.useRealTimers());

const NOW = new Date('2026-06-10T12:00:00');
afterAll(() => void vi.useRealTimers());
const demo = (type: string, title?: string) => {
  const d = GALLERY_DEMOS.find((x) => x.type === type && (!title || x.title.includes(title)));
  return (d!.node as React.ReactElement<{ data: unknown }>).props.data;
};
const say = (type: string, data: unknown = demo(type), tool = 'pinned_artifact') =>
  summarizeTile({ tool, args: {}, label: 'The tile' }, { type, data }, NOW, { fahrenheit: false });

describe('a tile in one line', () => {
  it('says the point of every live card, from the card', () => {
    expect(say('stock_quote', { symbol: 'NVDA', name: 'NVIDIA Corporation', price: 187.4, change: -8.1, changePercent: -4.14, currency: 'USD' }, 'get_stock')).toMatchObject({
      headline: '$187.40, down 4.1%', value: 187.4, changePct: -4.14, urgency: 2, subject: 'NVIDIA'
    });
    expect(say('ticker_tape')).toMatchObject({ headline: '4 of 6 up. Bitcoin up 1.9%', urgency: 0 });
    expect(say('portfolio')).toMatchObject({ headline: '$13,083, up 0.9%', value: 13083.1, private: true });
    expect(say('currency_converter')).toMatchObject({ headline: '1 USD is 146.82 JPY', value: 146.82, subject: 'USD/JPY' });
    expect(say('market_sentiment').headline).toBe('Stocks 62, greed. Crypto 54, neutral');
    expect(say('directions')).toMatchObject({ headline: '10 min by car, 4.8 km', value: 10 });
    expect(say('news_results').published).toHaveLength(4);
    expect(say('places_results').headline).toBe('2 places, nearest Trattoria Bella');
    expect(say('debt_clock').headline).toBe('$37.21T');
    expect(say('yield_curve').headline).toMatch(/^10 years at 4\.19%/);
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
    const e = say('earnings_calendar', undefined, 'get_earnings_calendar');
    expect(e.headline).toBe('Oracle reports tomorrow');
    expect(e.dates![0]).toEqual({ at: '2026-06-11', label: 'Oracle reports earnings', kind: 'earnings', subject: 'ORCL' });
    expect(say('econ_calendar').headline).toBe('FOMC rate decision tomorrow');
    expect(say('trip_countdown').headline).toBe('Kyoto in 12 days, 2 things left to do');
    const trip = say('itinerary');
    expect(trip.headline).toBe('3 days, 22 June to 24 June');
    expect(trip.subject).toBe('Tokyo');
    expect(trip.dates!.filter((d) => d.kind === 'start' || d.kind === 'end').map((d) => d.at)).toEqual(['2026-06-22', '2026-06-24']);
    expect(trip.dates!.find((d) => d.label.startsWith('Sensō-ji'))).toMatchObject({ kind: 'stop', outdoors: true });
    expect(trip.dates!.find((d) => d.label.startsWith('Ichiran'))!.outdoors).toBeUndefined();
  });

  it('keeps mail, calendar, holdings and spending marked as private', () => {
    for (const type of ['calendar_agenda', 'email_inbox', 'portfolio', 'trip_budget', 'boarding_pass']) expect(say(type).private, type).toBe(true);
    expect(say('trip_budget')).toMatchObject({ headline: '$1,240 of $3,000 spent', value: 1240, limit: 3000 });
  });

  it('says what the live tables are about', () => {
    const table = (tool: string, rows: unknown[][]) => say('data_table', { title: 'T', columns: [{ label: 'A' }], rows }, tool).headline;
    expect(table('get_predictions', [[{ value: 'Will it rain in May?' }, 62.4, 1000, '2026-07-01']])).toBe('Will it rain in May?: 62% yes');
    expect(table('get_stablecoins', [[{ value: 'Tether' }, 1e11, 0.9999, -1], [{ value: 'Other' }, 1e9, 0.993, -70]])).toBe('Other is 0.7% under $1');
    expect(table('get_stablecoins', [[{ value: 'Tether' }, 1e11, 0.9999, -1]])).toBe('Tether within 0.3% of $1');
    expect(table('get_funding_rates', [['BTC', 0.01, 10.9, 1, ''], ['SOL', -0.05, -54, 1, '']])).toBe('SOL pays most, -0.05% every 8 hours');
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

  it('never says a move of zero is a rise', () => {
    expect(move(0.02)).toBe('unchanged');
    expect(move(-12.4)).toBe('down 12%');
    expect(soundsOutdoors('Oceanário aquarium by the river')).toBe(false);
  });
});
