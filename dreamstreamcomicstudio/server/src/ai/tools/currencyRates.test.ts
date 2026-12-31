// The two currency tools ask the ECB rates service at the address and in the form it answers today.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FRANKFURTER_API, exchangeRateTool } from './finance2.js';
import { currencyConverterTool } from './marketWidgets.js';
import type { CurrencyConverterArtifact } from '../../../../apiTypes.js';

const calls: string[] = [];
const answer = (reply: (url: string) => unknown, status = 200) =>
  vi.stubGlobal('fetch', vi.fn(async (input: unknown) => {
    const url = String(input);
    calls.push(url);
    return new Response(JSON.stringify(reply(url)), { status, headers: { 'content-type': 'application/json' } });
  }));

afterEach(() => {
  calls.length = 0;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('asks the service at its current address', () => {
  expect(FRANKFURTER_API).toBe('https://api.frankfurter.dev/v1');
});

describe('exchange_rate', () => {
  it('asks for one unit and works out the amount from the rate', async () => {
    answer(() => ({ amount: 1, base: 'USD', date: '2026-06-10', rates: { EUR: 0.92 } }));
    const out = await exchangeRateTool.execute({ from: 'usd', to: 'eur', amount: 250 });
    expect(calls).toEqual(['https://api.frankfurter.dev/v1/latest?base=USD&symbols=EUR']);
    expect(out.content).toBe('250 USD = 230 EUR\n(ECB reference rates, 2026-06-10)');
  });

  it('sends several currencies however they were written, without the base itself', async () => {
    answer(() => ({ amount: 1, base: 'USD', date: '2026-06-10', rates: { EUR: 0.92, GBP: 0.79 } }));
    const out = await exchangeRateTool.execute({ from: 'USD', to: 'eur, GBP USD' });
    expect(calls).toEqual(['https://api.frankfurter.dev/v1/latest?base=USD&symbols=EUR,GBP']);
    expect(out.content).toContain('1 USD = 0.92 EUR\n1 USD = 0.79 GBP');
  });

  it('keeps a very small rate instead of rounding it away', async () => {
    answer(() => ({ amount: 1, base: 'IDR', date: '2026-06-10', rates: { USD: 0.000061234 } }));
    const out = await exchangeRateTool.execute({ from: 'IDR', to: 'USD' });
    expect(out.content).toContain('1 IDR = 0.000061234 USD');
  });

  it('asks nothing without two real currency codes', async () => {
    answer(() => ({}));
    for (const to of ['', 'euros', 'USD']) {
      expect((await exchangeRateTool.execute({ from: 'USD', to })).content).toMatch(/valid 3-letter currency codes/);
    }
    expect(calls).toEqual([]);
  });

  it('says so when the service does not know the pair', async () => {
    answer(() => ({ message: 'not found' }), 404);
    expect((await exchangeRateTool.execute({ from: 'USD', to: 'XXX' })).content).toMatch(/Exchange rate lookup failed/);
    answer(() => ({ amount: 1, base: 'USD', date: '2026-06-10', rates: {} }));
    expect((await exchangeRateTool.execute({ from: 'USD', to: 'XXX' })).content).toBe('No exchange rate available for USD → XXX.');
  });
});

describe('convert_currency', () => {
  const service = (url: string) =>
    url.includes('/latest')
      ? { amount: 1, base: 'USD', date: '2026-06-10', rates: { EUR: 0.9 } }
      : { amount: 1, base: 'USD', start_date: '2026-05-07', end_date: '2026-06-10', rates: { '2026-06-10': { EUR: 0.9 }, '2026-05-07': { EUR: 1.1 } } };

  it('reads the latest rate and the last weeks in one go, and fills the card', async () => {
    vi.useFakeTimers({ now: new Date('2026-06-11T12:00:00Z'), toFake: ['Date'] });
    answer(service);
    const out = await currencyConverterTool.execute({ from: 'USD', to: 'EUR', amount: 200 });
    expect(calls).toEqual([
      'https://api.frankfurter.dev/v1/latest?base=USD&symbols=EUR',
      'https://api.frankfurter.dev/v1/2026-05-07..?base=USD&symbols=EUR'
    ]);
    const card = out.artifacts?.[0];
    expect(card?.type).toBe('currency_converter');
    expect(card?.data as CurrencyConverterArtifact).toMatchObject({
      from: 'USD', to: 'EUR', rate: 0.9, amount: 200, converted: 180, date: '2026-06-10', avg30d: 1, vsAvgPct: -10,
      series: [{ date: '2026-05-07', rate: 1.1 }, { date: '2026-06-10', rate: 0.9 }]
    });
    expect(out.content).toContain('200 USD = 180 EUR (1 USD = 0.9 EUR, ECB 2026-06-10)');
    expect(out.citations?.[0].url).toBe('https://frankfurter.dev');
  });

  it('still shows the rate when the past weeks do not load', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: unknown) =>
      String(input).includes('/latest')
        ? new Response(JSON.stringify(service(String(input))), { status: 200 })
        : new Response('{"message":"not found"}', { status: 404 })));
    const out = await currencyConverterTool.execute({ from: 'USD', to: 'EUR' });
    const data = out.artifacts?.[0].data as CurrencyConverterArtifact;
    expect(data.rate).toBe(0.9);
    expect(data.series).toBeUndefined();
  });

  it('shows no card when the service does not answer', async () => {
    answer(() => ({ message: 'not found' }), 404);
    const out = await currencyConverterTool.execute({ from: 'USD', to: 'EUR' });
    expect(out.artifacts).toBeUndefined();
    expect(out.notice?.message).toBe('Live exchange rates are unavailable right now.');
  });
});
