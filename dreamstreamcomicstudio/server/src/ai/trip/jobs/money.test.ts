import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TripBrief, TripPlace } from '../../../../../shared/trip/types.js';
import { convert } from '../../../../../shared/trip/when.js';
import { FX_OPEN_SOURCE, FX_SOURCE, type FxLatest } from '../../tools/fx.js';
import { SourceBook } from '../book.js';
import type { TripEnv } from '../contract.js';
import { createPull } from '../pull.js';

const svc = vi.hoisted(() => ({ fetchGuide: vi.fn(), ukAdvice: vi.fn(), latestRates: vi.fn() }));
vi.mock('../../../lib/travel/wikivoyage.js', async (real) => ({ ...(await real<object>()), fetchGuide: svc.fetchGuide }));
vi.mock('../../../lib/travel/advisories.js', async (real) => ({ ...(await real<object>()), ukAdvice: svc.ukAdvice }));
vi.mock('../../tools/fx.js', async (real) => ({ ...(await real<object>()), latestRates: svc.latestRates }));
const { currenciesOf, moneyJob } = await import('./money.js');

const place = (key: string, country: string, countryCode: string, currency?: string): TripPlace => ({ key, name: key, country, countryCode, lat: 0, lng: 0, ...(currency ? { currency } : {}) });
const brief = (over: Partial<TripBrief> = {}): TripBrief => ({
  title: 'T', origin: place('Berlin', 'Germany', 'DE', 'EUR'), stops: [place('Cusco', 'Peru', 'PE', 'PEN')], windowFrom: '2027-06-01', windowTo: '2027-08-31', nights: 5, adults: 2, diet: [], pace: 'steady', interests: [], mustDo: [], avoid: [], assumed: [], ...over
});
const makeEnv = (b: TripBrief, items: Record<string, string>[] = []) => {
  const book = new SourceBook('m');
  const env: TripEnv = {
    brief: b, when: { start: b.windowFrom, nights: b.nights }, today: '2026-12-30', book, signal: new AbortController().signal,
    search: async () => ({ results: [], status: 'empty' }), read: async () => null, research: async () => ({ docs: [], status: 'empty' }),
    pull: createPull(async () => JSON.stringify({ items: items.map((i) => ({ page: 1, ...i })) }), book)
  };
  return { env, book };
};
const fx = (base: string, rates: Record<string, number>, missing: string[] = []): FxLatest => ({
  base, date: '2026-12-29', rates, dates: Object.fromEntries(Object.keys(rates).map((k) => [k, '2026-12-29'])), sources: Object.fromEntries(Object.keys(rates).map((k) => [k, k === 'PEN' ? FX_OPEN_SOURCE : FX_SOURCE])), missing, kept: []
});

beforeEach(() => {
  svc.fetchGuide.mockReset().mockResolvedValue(null);
  svc.ukAdvice.mockReset().mockResolvedValue(null);
  svc.latestRates.mockReset().mockResolvedValue(fx('EUR', { PEN: 3.9123, USD: 1.1 }));
});

describe('moneyJob', () => {
  it('asks for every currency of the trip and US dollars, from the one they think in', () => {
    expect(currenciesOf(brief())).toEqual({ base: 'EUR', others: ['PEN', 'USD'] });
    expect(currenciesOf(brief({ budget: { amount: 1, currency: 'GBP', per: 'group' } }))).toEqual({ base: 'GBP', others: ['PEN', 'EUR', 'USD'] });
    expect(currenciesOf(brief({ origin: undefined }))).toEqual({ base: 'USD', others: ['PEN'] });
  });

  it('gives each rate its own day and source, and the board can convert with them', async () => {
    const { env, book } = makeEnv(brief());
    const r = await moneyJob.run(env);
    expect(r).toMatchObject({ state: 'ready', note: 'Rates for PEN and USD, 29 December 2026' });
    expect(r.patch.rates).toMatchObject([{ from: 'EUR', to: 'PEN', rate: 3.9123, date: '2026-12-29' }, { from: 'EUR', to: 'USD', rate: 1.1 }]);
    expect(book.get(r.patch.rates![0].src[0])).toMatchObject({ url: FX_OPEN_SOURCE.url, snippet: '1 EUR = 3.912 PEN, reference rate of 2026-12-29. Cards and exchange offices give a little less.' });
    expect(book.get(r.patch.rates![1].src[0])!.url).toBe(FX_SOURCE.url);
    expect(convert(39.123, 'PEN', 'USD', r.patch.rates!)).toBeCloseTo(11, 5);
  });

  it('copies what the guide says about cash and cards', async () => {
    const text = 'Small shops and markets in Peru take cash only.';
    svc.fetchGuide.mockImplementation(async (p: { name: string }) => (p.name === 'Peru' ? { url: 'https://en.wikivoyage.org/wiki/Peru', title: 'Peru', listings: [], sections: { Buy: `${text}\nWeavings are lovely.` } } : null));
    const { env, book } = makeEnv(brief(), [{ quote: text, text }, { quote: 'Weavings are lovely', text: 'Weavings are lovely' }, { quote: 'Cards work everywhere in Peru', text: 'Cards work everywhere in Peru' }]);
    const r = await moneyJob.run(env);
    expect(r.patch.notes).toEqual([{ key: 'money-peru-1', topic: 'money', text, src: expect.any(Array) }]);
    expect(book.get(r.patch.notes![0].src[0])!.credit).toBe('Wikivoyage, CC BY-SA 4.0');
  });

  it('names a currency without a rate, and never fills it in', async () => {
    svc.latestRates.mockResolvedValue(fx('EUR', { USD: 1.1 }, ['PEN']));
    const r = await moneyJob.run(makeEnv(brief()).env);
    expect(r.state).toBe('partial');
    expect(r.patch.rates!.map((x) => x.to)).toEqual(['USD']);
    expect(r.patch.gaps![0].text).toBe('No source we use publishes a rate from EUR to PEN.');
    svc.latestRates.mockRejectedValue(new Error('down'));
    expect(await moneyJob.run(makeEnv(brief()).env)).toMatchObject({ state: 'none', patch: { gaps: [{ text: 'The exchange rates could not be read just now.' }] } });
  });

  it('needs nothing for a trip in one currency', async () => {
    const r = await moneyJob.run(makeEnv(brief({ origin: place('Boston', 'United States', 'US', 'USD'), stops: [place('Reno', 'United States', 'US', 'USD')] })).env);
    expect(r).toMatchObject({ state: 'ready', note: 'The whole trip is in one currency' });
    expect(svc.latestRates).not.toHaveBeenCalled();
  });
});
