import { describe, expect, it } from 'vitest';
import { pastRates, pulls, runHome, type HomeInputs } from './rentOrBuy';
import { startFrom } from './start';
import { about, affordWords, answerWords, fieldValue, homeLine, money, pastWords, paymentWords, pullShort, pullWords, rateWords, short, stayWords, stepWords, tippingWords } from './words';

const HOME: HomeInputs = { ...startFrom('US', 480_000).figures, rent: 2_400 };
const RULES = { compounding: 'month' as const };

describe('what a rent or buy card says', () => {
  it('writes money for a table and for a sentence', () => {
    expect(money(2_527.6, 'USD')).toBe('$2,528');
    expect(money(-0.2, 'USD')).toBe('$0');
    expect(about(41_240, 'USD')).toBe('$41,000');
    expect(about(1_236_000, 'EUR')).toBe('€1,240,000');
    expect(short(1_240_000, 'USD')).toBe('$1.2M');
    expect(short(-41_240, 'GBP')).toBe('-£41k');
    expect(money(12, 'not a currency')).toBe('12');
    expect(fieldValue('rate', 6.5, 'USD')).toBe('6.5% a year');
    expect(fieldValue('stay', 1, 'USD')).toBe('1 year');
  });
  it('says when buying comes out ahead', () => {
    expect(answerWords({ ahead: 7, behindAgain: null })).toBe('Buying comes out ahead from year 7.');
    expect(answerWords({ ahead: 1, behindAgain: null })).toBe('Buying comes out ahead from the first year.');
    expect(answerWords({ ahead: null, behindAgain: null })).toBe('Renting costs less in every year up to 30.');
    expect(answerWords({ ahead: 5, behindAgain: 22 })).toBe('Buying comes out ahead from year 5, and renting is ahead again from year 22.');
  });
  it('says what a stay costs, and only calls it a draw when it is one', () => {
    const run = runHome(HOME, RULES);
    expect(stayWords(run, 1, 'USD')).toMatch(/^If you leave after 1 year, renting has cost about \$\d+,000 less\.$/);
    const even = { ...run, years: run.years.map((y) => ({ ...y, ahead: 20 })) };
    expect(stayWords(even, 7, 'USD')).toBe('If you leave after 7 years, both cost about the same.');
  });
  it('says what one step does, with the direction the sums found', () => {
    const run = runHome(HOME, RULES);
    const all = pulls(HOME, RULES);
    const now = { ahead: run.years[6].ahead, year: run.ahead };
    const growth = all.find((p) => p.field === 'priceGrowth')!;
    expect(pullWords(growth, now, 7, 'USD')).toMatch(/^If home prices rise 1 point a year faster, buying comes out about \$[\d,]+ better after 7 years/);
    expect(pullWords(growth, now, 7, 'USD', false)).toContain('slower, buying comes out about');
    const rate = all.find((p) => p.field === 'rate')!;
    expect(pullWords(rate, now, 7, 'USD')).toContain('the loan rate is 1 point higher, buying comes out about');
    expect(pullWords(rate, now, 7, 'USD')).toContain('worse');
    expect(stepWords('upkeepPct', 0.5, true)).toBe('upkeep costs half a point more');
  });
  it('names the figure at which the answer turns, or nothing', () => {
    expect(tippingWords(HOME, RULES, 'priceGrowth')).toMatch(/^For 7 years, buying (?:only costs less if|costs less as long as) home prices go up -?[\d.]+% a year or more\.$/);
    expect(tippingWords({ ...HOME, rent: 0 }, RULES, 'sellPct')).toBeNull();
    expect(tippingWords(HOME, RULES, 'price')).toBeNull();
  });
  it('says the same step with the figure it would then be', () => {
    const p = { field: 'priceGrowth' as const, step: 1, up: 40_000, down: -60_000, upYear: 5, downYear: null, size: 56_000 };
    expect(pullShort(p, { ahead: -4_000, year: 7 }, 3.6, 'USD')).toBe('At 4.6% a year, buying comes out about $44,000 better, ahead from year 5.');
    expect(pullShort(p, { ahead: -4_000, year: 7 }, 3.6, 'USD', false)).toBe('At 2.6% a year, buying comes out about $56,000 worse, and never ahead.');
    expect(pullShort({ ...p, up: -3_990, upYear: 7 }, { ahead: -4_000, year: 7 }, 3.6, 'USD')).toBe('At 4.6% a year, buying comes out about the same.');
  });
  it('counts how often the past did what buying needs, and is silent on a short record', () => {
    // Prices double over the first ten years and stand still after.
    const years = Array.from({ length: 21 }, (_, i) => ({ year: 2000 + i, index: 100 * 2 ** (Math.min(i, 10) / 10) }));
    const rates = pastRates({ years }, 5);
    expect(rates).toHaveLength(16);
    expect(rates[0]).toMatchObject({ from: 2000 });
    expect(rates[0].rate).toBeCloseTo((2 ** 0.1 - 1) * 100, 6);
    expect(pastWords(rates, 7, 5, 'Sample State')).toBe('Prices in Sample State rose 7% a year or more in 6 of the 16 stretches of 5 years since 2000.');
    expect(pastWords(rates, 0, 5, 'Sample State')).toContain('in all 16 stretches of 5 years');
    expect(pastWords(rates.slice(0, 4), 7, 5, 'Sample State')).toBeNull();
  });
  it('names no year for a country whose loan rate is a guess, and says at which rate the answer turns', () => {
    const f = { ...startFrom('DE', 420_000).figures, rent: 1_400, stay: 7 };
    const d = { asks: 'compare' as const, figures: f, monthly: 2_000, cash: 80_000, currency: 'EUR', country: 'DE' };
    expect(homeLine({ ...d, from: { rate: { from: 'guess' } } }, { compounding: 'month' })).toMatch(/loan rate/);
    expect(homeLine({ ...d, from: { rate: { from: 'person' } } }, { compounding: 'month' })).toMatch(/year \d|30 years/);
    expect(homeLine({ ...d, country: 'US', from: { rate: { from: 'guess' } } }, { compounding: 'month' })).toMatch(/year \d|30 years/);
    // Nothing turns it: renting is cheaper even with free money.
    expect(rateWords({ ...f, rent: 10, priceGrowth: 0 }, { compounding: 'month' })).toBe('For 7 years, renting costs less at any loan rate up to 15%.');
  });
  it('says the other two questions in one line', () => {
    const q = { figures: { ...HOME, rate: 0, years: 30, depositPct: 25 }, monthly: 3_000, cash: 90_000, currency: 'USD' };
    expect(homeLine({ ...q, asks: 'loan' }, RULES)).toBe('The payment is $1,000 a month.');
    expect(homeLine({ ...q, asks: 'compare' }, RULES)).toBe(answerWords(runHome(q.figures, RULES)));
    expect(homeLine({ ...q, asks: 'afford', monthly: 0 }, RULES)).toBe(affordWords(undefined, 0, 'USD'));
    expect(paymentWords(0, 0, 'USD')).toMatch(/^There is no loan/);
  });
});
