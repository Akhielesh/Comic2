import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RentOrBuyArtifact } from '../../../../apiTypes.js';
import { __resetHostPace } from '../../lib/hostPace.js';
import { __resetProviderUsage } from '../../lib/providerUsage.js';
import { __resetHomeTables, areaFor, readIndex, readRents, yearlyIndex } from './homeTables.js';
import { makeRentOrBuyTool } from './rentOrBuy.js';

/** The index file as the agency describes it: state, year, quarter, index, without a header row. Figures are made up. */
const indexFile = (areas: string[], header = ''): string =>
  header +
  areas.flatMap((a, n) => Array.from({ length: 4 * 40 + 3 }, (_, i) => {
    const [year, quarter] = [1986 + Math.floor(i / 4), (i % 4) + 1];
    return `${a},${year},${quarter},${(100 * (1.04 + n * 0.01) ** (i / 4)).toFixed(2)}`;
  })).join('\n');
/** `statedata/{state}` of the HUD API, as documented. Figures are made up. */
const RENTS = {
  data: {
    year: '2027',
    metroareas: [
      { metro_name: 'Columbus, OH HUD Metro FMR Area', code: 'METRO18140M18140', Efficiency: 1010, 'One-Bedroom': 1105, 'Two-Bedroom': 1362, 'Three-Bedroom': 1640, 'Four-Bedroom': 1820, 'FMR Percentile': 40, statename: 'Ohio', smallarea_status: '0' },
      { metro_name: 'Dayton-Kettering, OH MSA', code: 'METRO19380M19380', Efficiency: '801', 'One-Bedroom': '880', 'Two-Bedroom': '1,120', 'Three-Bedroom': '1,460', 'Four-Bedroom': '1,650' }
    ],
    counties: [{ county_name: 'Adams County', fips_code: '3900199999', Efficiency: 640, 'One-Bedroom': 650, 'Two-Bedroom': 850, 'Three-Bedroom': 1100, 'Four-Bedroom': 1200 }]
  }
};

let sent: { url: string; auth?: string }[] = [];
let answers: Record<string, string | Response> = {};
beforeEach(() => {
  __resetHomeTables();
  __resetHostPace();
  __resetProviderUsage();
  vi.stubEnv('HUD_API_TOKEN', '');
  sent = [];
  answers = { hpi_at_state: indexFile(['CA', 'OH']), hpi_at_us: indexFile(['USA']), statedata: JSON.stringify(RENTS) };
  vi.stubGlobal('fetch', vi.fn(async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    const auth = new Headers(init?.headers).get('authorization');
    sent.push({ url, ...(auth ? { auth } : {}) });
    const v = Object.entries(answers).find(([k]) => url.includes(k))?.[1];
    return v instanceof Response ? v.clone() : new Response(v ?? '', { status: v === undefined ? 404 : 200 });
  }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const run = async (args: Record<string, unknown>, said?: string, more = {}) => {
  const out = await makeRentOrBuyTool({ ...(said !== undefined ? { said } : {}), location: { country: 'US' }, ...more }).execute(args, new AbortController().signal);
  return { out, data: out.artifacts?.[0]?.data as RentOrBuyArtifact };
};

describe('the price index file', () => {
  it('reads it with and without a header row, whatever the order of the columns', () => {
    expect(readIndex(indexFile(['OH'])).get('OH')).toHaveLength(163);
    expect(readIndex(indexFile(['OH'], 'state,yr,qtr,index_nsa\n')).get('OH')).toHaveLength(163);
    const other = ['"place_name"\t"place_id"\t"yr"\t"period"\t"index_nsa"\t"index_sa"', ...Array.from({ length: 60 }, (_, i) => `Ohio\tOH\t${2000 + Math.floor(i / 4)}\t${(i % 4) + 1}\t${100 + i}\t`)].join('\r\n');
    expect(readIndex(other).get('OH')![0]).toEqual({ year: 2000, quarter: 1, index: 100 });
  });
  it('refuses a page that is not the file', () => {
    expect(() => readIndex('<html><body>Not found</body></html>')).toThrow();
    expect(() => readIndex('')).toThrow();
    expect(() => readIndex('state,yr,qtr,price\nOH,2020,1,5')).toThrow();
  });
  it('takes the same quarter of every year and stops at a gap', () => {
    const y = yearlyIndex(readIndex(indexFile(['OH'])).get('OH')!)!;
    expect(y.asOf).toBe('third quarter of 2026');
    expect(y.years).toHaveLength(41);
    expect(y.years[40].index / y.years[39].index).toBeCloseTo(1.04, 3);
    const gap = Array.from({ length: 30 }, (_, i) => ({ year: 1990 + i, quarter: 4, index: 100 + i })).filter((r) => r.year !== 2010);
    expect(yearlyIndex(gap)!.years[0].year).toBe(2011);
    expect(yearlyIndex([])).toBeNull();
  });
});

describe('the rent table', () => {
  it('reads every size and finds the area of a city', () => {
    const t = readRents(RENTS);
    expect(t.year).toBe(2027);
    expect(areaFor('Kettering', t.areas)?.rents.find((r) => r.bedrooms === 2)?.rent).toBe(1_120);
    expect(areaFor('Adams', t.areas)?.name).toBe('Adams County');
    expect(areaFor('Springfield', t.areas)).toBeUndefined();
    expect(t.areas[0].rents.map((r) => r.bedrooms)).toEqual([0, 1, 2, 3, 4]);
  });
  it('refuses anything else', () => {
    expect(() => readRents({ data: {} })).toThrow();
    expect(() => readRents('no')).toThrow();
    expect(() => readRents({ data: { year: 2027, counties: [{ county_name: 'X' }] } })).toThrow();
  });
});

describe('rent_or_buy', () => {
  it('uses their figures, and the official index for past prices', async () => {
    const { out, data } = await run({ price: 480_000, rent: 2_400, place: 'Columbus, Ohio', stay_years: 8 }, 'We pay 2,400 in Columbus, Ohio. Is buying at 480k worth it if we stay 8 years?');
    expect(data).toMatchObject({ asks: 'compare', currency: 'USD', place: 'Columbus, Ohio', figures: { price: 480_000, rent: 2_400, stay: 8, priceGrowth: 5 }, from: { price: { from: 'person' }, rent: { from: 'person' }, rate: { from: 'guess' }, priceGrowth: { from: 'table', asOf: 'third quarter of 2026' } } });
    expect(data.past).toMatchObject({ area: 'Ohio' });
    expect(sent.map((s) => s.url)).toEqual(['https://www.fhfa.gov/hpi/download/quarterly_datasets/hpi_at_state.csv']);
    expect(out.content).toMatch(/Buying comes out ahead from year \d|Renting costs less/);
    expect(out.content).toContain('They said: home price $480,000, rent $2,400 a month, you stay 8 years.');
    expect(out.content).toContain('do not tell them to buy or to rent');
    expect(out.citations?.[0].title).toContain('Source: Federal Housing Finance Agency');
  });
  it('drops a figure the person never wrote, and says so', async () => {
    const { out, data } = await run({ price: 525_000, rate: 6.1, rent: 2_400 }, 'should I buy or keep renting for 2400?');
    expect(data.figures.price).toBe(400_000);
    expect(data.from.price?.from).toBe('guess');
    expect(data.figures.rate).toBe(6.5);
    expect(out.content).toContain('Not used, because they did not write it themselves: home price 525000, loan rate 6.1');
    expect(out.content).toContain('Ask for the price');
  });
  it('keeps the figures when their words did not travel, and does not call them theirs', async () => {
    const { data } = await run({ price: 525_000 });
    expect(data.figures.price).toBe(525_000);
    expect(data.from.price).toEqual({ from: 'guess', filled: true, note: 'Filled in for you. Check it.' });
  });
  it('names a card after every figure in the question, so the same home at another rate is another card', async () => {
    const ask = async (rate: number) => (await run({ price: 480_000, rent: 2_400, rate }, `480k or 2400 rent at ${rate}%`)).data.id;
    expect(await ask(6.5)).not.toBe(await ask(5.5));
    const same = { price: 480_000, rent: 2_400 };
    const ids = [same, { ...same, stay_years: 3 }, { ...same, deposit: 60_000 }, { ...same, ask: 'afford', monthly_budget: 3_000 }, { ...same, ask: 'afford', monthly_budget: 3_000, yearly_income: 90_000 }];
    expect(new Set(await Promise.all(ids.map(async (a) => (await run(a)).data.id))).size).toBe(ids.length);
  });
  it('counts whole years and says when it rounded, instead of failing on two and a half', async () => {
    const { out, data } = await run({ price: 480_000, rent: 2_400, stay_years: 2.5 }, 'rent 2400 or buy at 480k, we stay two and a half years');
    expect(out.failure).toBeUndefined();
    expect(data.figures.stay).toBe(3);
    expect(data.from.stay).toEqual({ from: 'person', note: 'You said 2.5 years. The sums count whole years, so this is 3 years.' });
    expect(out.content).toContain('so this is 3 years');
    const short = await run({ price: 480_000, rent: 2_400, stay_years: 0.5 }, '480k or 2400, for 6 months');
    expect(short.data.figures.stay).toBe(1);
    expect(short.data.from.stay?.note).toContain('You said 0.5 years');
  });
  it('reads the country people name, and asks when it cannot', async () => {
    const where = async (args: Record<string, unknown>) => (await run({ price: 480_000, rent: 2_400, ...args })).data;
    expect(await where({ country: 'UK' })).toMatchObject({ country: 'GB', currency: 'GBP' });
    expect(await where({ country: 'Dubai' })).toMatchObject({ country: 'AE', currency: 'AED' });
    expect(await where({ country: 'Deutschland' })).toMatchObject({ country: 'DE', currency: 'EUR' });
    expect(await where({ place: 'London, Ontario' })).toMatchObject({ country: 'CA', currency: 'CAD', halfYear: true });
    expect(await where({ place: 'Vancouver, BC' })).toMatchObject({ country: 'CA' });
    expect(await where({ place: 'London, UK' })).toMatchObject({ country: 'GB' });
    expect(await where({ place: 'Toronto, CA' })).toMatchObject({ country: 'CA' });
    expect(await where({ place: 'Berlin, DE' })).toMatchObject({ country: 'DE' });
    expect(await where({ place: 'Fresno, CA' })).toMatchObject({ country: 'US', place: 'Fresno, California' });
    expect(await where({ place: 'Wilmington, DE' })).toMatchObject({ country: 'US' });
    expect(await where({ place: 'Unheardof, Portugal' })).toMatchObject({ country: 'PT' });
    const unread = await run({ price: 480_000, rent: 2_400, country: 'Atlantis' });
    expect(unread.out.failure).toBe('input');
    expect(unread.out.content).toContain('Ask which country');
    expect(unread.out.artifacts).toBeUndefined();
    // A small town in no list: worked out for where they are, and that is said on the card and to the model.
    const small = await run({ price: 480_000, rent: 2_400, place: 'Unheardofville' });
    expect(small.data).toMatchObject({ country: 'US', place: 'Unheardofville, United States' });
    expect(small.out.content).toContain('"Unheardofville" is not in the list of larger cities');
  });
  it('reads figures as they are written in other languages and in words', async () => {
    const theirs = async (args: Record<string, unknown>, said: string) => (await run({ country: 'Germany', ...args }, said)).data.from;
    expect((await theirs({ price: 1_200_000, rent: 2_100 }, 'Kaufen für 1,2 Mio. Euro oder für 2.100 € mieten?')).price?.from).toBe('person');
    expect((await run({ country: 'Japan', price: 50_000_000, rent: 180_000 }, '5000万円の家を買うか、家賃18万円で借りるか')).data.from).toMatchObject({ price: { from: 'person' }, rent: { from: 'person' } });
    expect((await run({ country: 'India', price: 5_000_000, rent: 20_000 }, '50 लाख का घर या 20 हज़ार किराया')).data.from).toMatchObject({ price: { from: 'person' }, rent: { from: 'person' } });
    expect((await run({ price: 400_000, stay_years: 1.5 }, 'a four hundred thousand dollar house for a year and a half')).data.from).toMatchObject({ price: { from: 'person' }, stay: { from: 'person' } });
  });
  it('keeps a figure it could not find in another language, marked for them to check', async () => {
    const { out, data } = await run({ country: 'Spain', price: 300_000, rent: 1_100 }, '¿Alquilar por 1100 o comprar por trescientos mil euros?');
    expect(data.figures.price).toBe(300_000);
    expect(data.from.price).toMatchObject({ from: 'guess', filled: true });
    expect(data.from.rent).toEqual({ from: 'person' });
    expect(out.content).toContain('not found in their words: home price 300000');
    expect(out.content).not.toContain('did not write it themselves');
    expect(out.content).not.toContain('Ask for the price');
  });
  it('takes a yearly figure said by the month or the week', async () => {
    const monthly = async (args: Record<string, unknown>, said: string) => (await run({ ask: 'afford', ...args }, said)).data;
    expect((await monthly({ yearly_income: 96_000 }, 'I make 8,000 a month, what home can I afford')).monthly).toBe(2_250);
    expect((await monthly({ yearly_income: 104_000 }, 'I earn 2,000 a week, what home can I afford')).monthly).toBe(2_450);
    const { data } = await run({ price: 480_000, rent: 2_400, insurance_a_year: 1_800 }, '480k or 2400 rent, insurance is 150 a month');
    expect(data).toMatchObject({ figures: { insurance: 1_800 }, from: { insurance: { from: 'person' } } });
  });
  it('tells what past years did as a guess, never as an official figure', async () => {
    const { out, data } = await run({ price: 480_000, rent: 2_400, place: 'Columbus, Ohio' }, '480k or 2400 rent in Columbus, Ohio');
    expect(data.from.priceGrowth).toMatchObject({ past: true, note: expect.stringContaining('with the general rise in prices in it') });
    expect(out.content).not.toContain('From official tables');
    expect(out.content).toMatch(/A guess for the years ahead, set to the past: home prices go up 5% a year/);
  });
  it('names no year outside the United States until they give a loan rate', async () => {
    const abroad = { country: 'United Kingdom', price: 320_000, rent: 1_450, stay_years: 7 };
    const { out, data } = await run(abroad, '320k or 1450 rent, staying 7 years, UK');
    expect(data.from.rate?.from).toBe('guess');
    expect(data.figures.taxPct).toBe(0);
    expect(out.content).toMatch(/For 7 years, buying only costs less if the loan rate is [\d.]+% or less\./);
    expect(out.content).toContain('ask for the rate a lender offers them in United Kingdom');
    expect(out.content).not.toMatch(/from year \d|for all 30 years/);
    const withRate = await run({ ...abroad, rate: 4.6 }, '320k or 1450 rent, staying 7 years, UK, at 4.6%');
    expect(withRate.out.content).toMatch(/from year \d|Renting costs less/);
    // The rule of a share of income is one that US lenders use.
    const income = await run({ ask: 'afford', country: 'Germany', yearly_income: 72_000 }, 'I earn 72,000 a year in Germany, what can I afford');
    expect(income.data.from.monthly?.note).toContain('lenders where you live have their own rule');
    expect(income.out.content).not.toContain('28%');
  });
  it('still works when the index is down, and says which table is missing', async () => {
    answers.hpi_at_us = new Response('x', { status: 503 });
    const { out, data } = await run({ price: 300_000, rent: 1_500 }, '300k or 1500 rent');
    expect(data.past).toBeUndefined();
    expect(data.missed).toEqual([{ what: 'past home prices', why: 'an error on its side (503)' }]);
    expect(data.from.priceGrowth?.from).toBe('guess');
    expect(out.content).toContain('Could not be read just now: past home prices');
    expect(out.artifacts).toHaveLength(1);
  });
  it('leaves a table that is down alone for a while, so the calls of the day are not spent on it', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    answers.hpi_at_us = new Response('x', { status: 503 });
    const ask = async () => (await run({ price: 300_000, rent: 1_500 }, '300k or 1500 rent')).data;
    for (let i = 0; i < 6; i += 1) expect((await ask()).missed?.[0].why).toBe('an error on its side (503)');
    const calls = sent.length;
    expect(calls).toBeLessThan(6);
    answers.hpi_at_us = indexFile(['USA']);
    vi.advanceTimersByTime(21 * 60_000);
    expect((await ask()).past?.area).toBe('the United States');
    // A month later it is down again: the copy from before still stands, with its own date.
    answers.hpi_at_us = new Response('x', { status: 503 });
    vi.advanceTimersByTime(30 * 86_400_000);
    expect(await ask()).toMatchObject({ past: { asOf: 'third quarter of 2026' } });
  });
  it('takes the rent benchmark for a city when there is a token and no rent', async () => {
    vi.stubEnv('HUD_API_TOKEN', 'test-token');
    const { data } = await run({ price: 300_000, place: 'Columbus, Ohio', bedrooms: 3 }, 'buying for 300k in Columbus, Ohio');
    expect(data.figures.rent).toBe(1_640);
    expect(data.from.rent).toMatchObject({ from: 'table', asOf: '2027' });
    expect(data.rents?.area).toBe('Columbus, OH');
    expect(sent.find((s) => s.url.includes('huduser'))).toMatchObject({ url: 'https://www.huduser.gov/hudapi/public/fmr/statedata/OH', auth: 'Bearer test-token' });
    __resetHomeTables();
    sent = [];
    await run({ price: 300_000, rent: 1_500, place: 'Columbus, Ohio' }, '300k in Columbus, Ohio or 1,500 rent');
    expect(sent.some((s) => s.url.includes('huduser'))).toBe(false);
  });
  it('answers what a monthly figure can pay for', async () => {
    const { out, data } = await run({ ask: 'afford', monthly_budget: 3_000, deposit: 80_000 }, 'what can I afford on 3000 a month with 80k saved?');
    expect(data).toMatchObject({ asks: 'afford', monthly: 3_000, cash: 80_000, from: { monthly: { from: 'person' }, cash: { from: 'person' } } });
    expect(out.content).toMatch(/A home of about \$\d{3},000/);
    expect(sent).toHaveLength(0);
    const income = await run({ ask: 'afford', yearly_income: 120_000 }, 'I make 120k a year, what house can I afford');
    expect(income.data.monthly).toBe(2_800);
    expect(income.data.from.monthly?.from).toBe('guess');
    expect(income.out.content).toContain('28% of $120,000');
  });
  it('works out one loan on its own', async () => {
    const { out, data } = await run({ ask: 'loan', loan_amount: 400_000, rate: 7, loan_years: 30, extra_a_month: 200 }, 'payment on a 400k loan at 7% for 30 years, and if I add 200?');
    expect(data).toMatchObject({ loanOnly: true, figures: { price: 400_000, depositPct: 0, extra: 200 } });
    expect(out.content).toContain('$2,661 a month');
    expect(out.content).toMatch(/paid off \d+ years and \d+ months sooner/);
  });
  it('claims no local table outside the United States, and uses the Canadian way of adding interest', async () => {
    const { data } = await run({ price: 650_000, rent: 2_300 }, '650k or 2300 rent', { location: { country: 'CA' } });
    expect(sent).toHaveLength(0);
    expect(data).toMatchObject({ currency: 'CAD', halfYear: true, figures: { years: 25 } });
    expect(data.tax).toBeUndefined();
  });
  it('asks for a figure instead of inventing a price in money of another size', async () => {
    const { out } = await run({ country: 'Japan' }, 'rent or buy in Japan?');
    expect(out.failure).toBe('input');
    expect(out.content).toContain('JPY');
  });
  it('works in US tax only when they gave their status and rate', async () => {
    expect((await run({ price: 480_000 }, '480k')).data.tax).toMatchObject({ on: false });
    const { data, out } = await run({ price: 900_000, us_tax_status: 'joint', us_top_tax_rate: 32 }, '900k home, we file jointly and pay 32%');
    expect(data.tax).toMatchObject({ on: true, status: 'joint', topRate: 32 });
    expect(out.citations?.some((c) => c.url.includes('irs.gov'))).toBe(true);
  });
});
