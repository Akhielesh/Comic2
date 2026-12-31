import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetFxCache, FX_OPEN_SOURCE, FX_SOURCE, fxRows, latestRates, openFileRows, rateHistory } from './fx.js';
import { currencyConverterTool, rateLines } from './marketWidgets.js';
import { FINANCE2_TOOLS } from './finance2.js';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const urls = (spy: ReturnType<typeof vi.spyOn>) => (spy.mock.calls as unknown[][]).map((c) => String(c[0]));

beforeEach(() => __resetFxCache());
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('fxRows', () => {
  it('reads the v2 list, the v1 day and the v1 period, and drops anything malformed', () => {
    expect(fxRows([{ date: '2026-12-29', base: 'USD', quote: 'PEN', rate: 3.41 }, { date: 'x', quote: 'EUR', rate: 1 }, null])).toEqual([
      { date: '2026-12-29', quote: 'PEN', rate: 3.41 }
    ]);
    expect(fxRows({ date: '2026-12-29', base: 'USD', rates: { EUR: 0.87 } })).toEqual([{ date: '2026-12-29', quote: 'EUR', rate: 0.87 }]);
    expect(fxRows({ rates: { '2026-12-28': { EUR: 0.86 }, '2026-12-29': { EUR: 0.87 } } })).toHaveLength(2);
    expect(fxRows({ message: 'not found' })).toEqual([]);
    expect(fxRows('nope')).toEqual([]);
  });
});

describe('openFileRows', () => {
  it('reads money only: a coin under three letters is not a currency', () => {
    expect(openFileRows({ date: '2026-12-30', usd: { eur: 0.87, sol: 0.005, ada: 8, usdt: 1, all: 83.9, jpy: 'x' } }, 'USD')).toEqual([
      { date: '2026-12-30', quote: 'EUR', rate: 0.87 },
      { date: '2026-12-30', quote: 'ALL', rate: 83.9 }
    ]);
    expect(openFileRows({ date: 'today', usd: { eur: 1 } }, 'USD')).toEqual([]);
    expect(openFileRows(null, 'USD')).toEqual([]);
  });
});

describe('latestRates', () => {
  it('asks the new address, and keeps the answer', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json([{ date: '2026-12-29', base: 'USD', quote: 'PEN', rate: 3.41 }]));
    expect(await latestRates('USD', ['PEN'])).toEqual({
      base: 'USD', date: '2026-12-29', rates: { PEN: 3.41 }, dates: { PEN: '2026-12-29' }, sources: { PEN: FX_SOURCE }, missing: [], kept: []
    });
    await latestRates('USD', ['PEN']);
    expect(urls(spy)).toEqual(['https://api.frankfurter.dev/v2/rates?base=USD&quotes=PEN']);
  });

  it('falls back to v1 when v2 fails', async () => {
    const spy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(json({ message: 'down' }, 503))
      .mockResolvedValueOnce(json({ date: '2026-12-29', base: 'USD', rates: { EUR: 0.87 } }));
    expect((await latestRates('USD', ['EUR'])).rates).toEqual({ EUR: 0.87 });
    expect(urls(spy)[1]).toBe('https://api.frankfurter.dev/v1/latest?base=USD&symbols=EUR');
  });

  it('uses the last known rate, with its own date, while the service is down', async () => {
    vi.useFakeTimers({ now: Date.parse('2026-12-29T12:00:00Z'), toFake: ['Date'] });
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json([{ date: '2026-12-29', base: 'USD', quote: 'EUR', rate: 0.87 }]));
    await latestRates('USD', ['EUR']);
    spy.mockImplementation(async () => json({}, 500));
    vi.setSystemTime(Date.parse('2026-12-30T12:00:00Z'));
    expect(await latestRates('USD', ['EUR'])).toMatchObject({ date: '2026-12-29', rates: { EUR: 0.87 }, kept: ['EUR'], missing: [] });
    vi.setSystemTime(Date.parse('2027-01-10T12:00:00Z'));
    await expect(latestRates('USD', ['EUR'])).rejects.toThrow(/500/);
  });

  it('takes the newest row of a pair, and names a code that is no currency without asking for it', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      json([
        { date: '2026-12-28', base: 'USD', quote: 'EUR', rate: 0.86 },
        { date: '2026-12-29', base: 'USD', quote: 'EUR', rate: 0.87 }
      ])
    );
    expect(await latestRates('USD', ['EUR', 'XXX'])).toMatchObject({ base: 'USD', date: '2026-12-29', rates: { EUR: 0.87 }, missing: ['XXX'] });
    expect(urls(spy)).toEqual(['https://api.frankfurter.dev/v2/rates?base=USD&quotes=EUR']);
  });

  it('asks the backups only for what the first source left out, with one day and one source per rate', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/v2/')) return json([{ date: '2026-12-30', base: 'USD', quote: 'EUR', rate: 0.87 }]);
      if (url.includes('symbols=')) return json({ date: '2026-12-29', base: 'USD', rates: { SEK: 9.4 } });
      return json({ date: '2026-12-28', usd: { sek: 1, ern: 15, sol: 0.005 } });
    });
    const fx = await latestRates('USD', ['EUR', 'SEK', 'ERN', 'KPW']);
    expect(urls(spy)).toEqual([
      'https://api.frankfurter.dev/v2/rates?base=USD&quotes=ERN,EUR,KPW,SEK',
      'https://api.frankfurter.dev/v1/latest?base=USD&symbols=ERN,KPW,SEK',
      'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.min.json'
    ]);
    expect(fx).toMatchObject({
      rates: { EUR: 0.87, SEK: 9.4, ERN: 15 },
      dates: { EUR: '2026-12-30', SEK: '2026-12-29', ERN: '2026-12-28' },
      sources: { EUR: FX_SOURCE, SEK: FX_SOURCE, ERN: FX_OPEN_SOURCE },
      missing: ['KPW']
    });
    // Everything was settled, the gap too: the same question again asks nobody.
    await latestRates('USD', ['EUR', 'SEK', 'ERN', 'KPW']);
    expect(spy).toHaveBeenCalledTimes(3);
  });

  it('still answers from the open files when the first host is down, trying the second file host', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) =>
      String(input).includes('pages.dev') ? json({ date: '2026-12-30', eur: { usd: 1.15 } }) : json({}, 502)
    );
    expect(await latestRates('EUR', ['USD'])).toMatchObject({ rates: { USD: 1.15 }, dates: { USD: '2026-12-30' }, sources: { USD: FX_OPEN_SOURCE } });
    expect(urls(spy)[3]).toBe('https://latest.currency-api.pages.dev/v1/currencies/eur.min.json');
  });
});

describe('the currency tools', () => {
  it('convert_currency draws the card from the shared rates', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) =>
      String(input).includes('from=')
        ? json([
            { date: '2026-12-01', base: 'USD', quote: 'PEN', rate: 3.4 },
            { date: '2026-12-29', base: 'USD', quote: 'PEN', rate: 3.6 }
          ])
        : json([{ date: '2026-12-29', base: 'USD', quote: 'PEN', rate: 3.6 }])
    );
    const out = await currencyConverterTool.execute({ from: 'usd', to: 'pen', amount: 100 });
    expect(out.artifacts?.[0]).toMatchObject({ type: 'currency_converter', data: { from: 'USD', to: 'PEN', rate: 3.6, converted: 360, date: '2026-12-29', avg30d: 3.5 } });
    expect((out.artifacts?.[0].data as { series: unknown[] }).series).toHaveLength(2);
  });

  it('keeps the year as one point a week, with its true highest and lowest day, and asks for it once', async () => {
    const days = Array.from({ length: 366 }, (_, i) => ({
      date: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10), base: 'USD', quote: 'PEN', rate: i === 100 ? 5 : i === 201 ? 2 : 3 + i / 1000
    }));
    const { month, year } = rateLines(days);
    expect(month).toHaveLength(31);
    expect(year!.length).toBeLessThan(58);
    expect(Math.max(...year!.map((p) => p.rate))).toBe(5);
    expect(Math.min(...year!.map((p) => p.rate))).toBe(2);
    expect(year![year!.length - 1].date).toBe('2027-01-01');
    expect(rateLines(days.slice(-40)).year).toBeUndefined();
    expect(rateLines([])).toEqual({});

    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => json(String(input).includes('from=') ? days : [days[365]]));
    const out = await currencyConverterTool.execute({ from: 'USD', to: 'PEN' });
    expect(urls(spy)).toHaveLength(2);
    expect(out.content).toContain('Over the past year it was between 2 and 5.');
    expect((out.artifacts?.[0].data as { year: unknown[] }).year).toEqual(year!.map(({ date, rate }) => ({ date, rate })));
  });

  it('exchange_rate multiplies the published rate itself', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      json([
        { date: '2026-12-29', base: 'USD', quote: 'EUR', rate: 0.87 },
        { date: '2026-12-29', base: 'USD', quote: 'PEN', rate: 3.4 }
      ])
    );
    const tool = FINANCE2_TOOLS.find((t) => t.name === 'exchange_rate')!;
    const { content } = await tool.execute({ from: 'USD', to: 'EUR, pen', amount: 10 });
    expect(content).toContain('10 USD = 8.7 EUR');
    expect(content).toContain('10 USD = 34 PEN');
    expect(content).toContain('2026-12-29');
  });
});

describe('rateHistory', () => {
  it('asks for nothing when the pair or the day is not valid', async () => {
    const spy = vi.spyOn(globalThis, 'fetch');
    expect(await rateHistory('USD', 'USD', '2026-12-01')).toEqual([]);
    expect(await rateHistory('USD', 'EUR', 'yesterday')).toEqual([]);
    expect(spy).not.toHaveBeenCalled();
  });
});
