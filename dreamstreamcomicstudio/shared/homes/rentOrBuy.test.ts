import { describe, expect, it } from 'vitest';
import {
  affordable, aheadAt, HORIZON, loanFor, loanPayment, loanPlan, monthRate, pastAverage, pastStretches, pulls, runHome, taxCap, taxSaved, tippingPoint, within,
  type HomeInputs, type HomeRules
} from './rentOrBuy';

const HOME: HomeInputs = {
  price: 400_000, depositPct: 20, rate: 6.5, years: 30, taxPct: 1.1, insurance: 2_000, upkeepPct: 1, dues: 0, buyPct: 3, sellPct: 6, loanCoverPct: 0.6,
  rent: 2_200, rentGrowth: 3, priceGrowth: 3, earn: 5, costGrowth: 2.5, extra: 0, stay: 7
};
const PLAIN: HomeRules = { compounding: 'month' };

describe('the limits', () => {
  it('counts a stay in whole years, at least one', () => {
    expect([2.5, 0.5, 0, 7.4, 99].map((v) => within('stay', v))).toEqual([3, 1, 1, 7, 30]);
    expect(within('rate', 6.125)).toBe(6.125);
  });
});

describe('the loan', () => {
  it('matches the worked examples in every textbook table', () => {
    expect(loanPayment(200_000, 6, 30)).toBeCloseTo(1_199.1, 2);
    expect(loanPayment(100_000, 7, 30)).toBeCloseTo(665.3, 2);
    expect(loanPayment(400_000, 7, 30)).toBeCloseTo(2_661.21, 2);
    expect(loanPayment(250_000, 5, 15)).toBeCloseTo(1_976.98, 2);
  });
  it('adds up the interest of the whole loan', () => {
    expect(loanPlan(200_000, 6, 30).interest).toBeCloseTo(231_676.38, 1);
    const plan = loanPlan(200_000, 6, 30);
    expect(plan.months).toBe(360);
    expect(plan.years).toHaveLength(30);
    expect(plan.years.reduce((s, y) => s + y.principal, 0)).toBeCloseTo(200_000, 6);
    expect(plan.years.reduce((s, y) => s + y.interest, 0)).toBeCloseTo(plan.interest, 6);
    expect(plan.years[29].left).toBe(0);
    // The first month of a 6% loan is one half percent of it.
    expect(plan.years[0].left).toBeCloseTo(197_543.98, 1);
  });
  it('splits a loan without interest into equal parts', () => {
    expect(loanPayment(120_000, 0, 10)).toBe(1_000);
    const plan = loanPlan(120_000, 0, 10);
    expect(plan.interest).toBe(0);
    expect(plan.months).toBe(120);
    expect(loanFor(1_000, 0, 10)).toBe(120_000);
  });
  it('adds interest twice a year in Canada', () => {
    expect(monthRate(6, 'half-year')).toBeCloseTo(0.00493862, 7);
    expect(loanPayment(100_000, 6, 25, 'half-year')).toBeCloseTo(639.81, 2);
  });
  it('is nothing for no loan, and one month for a loan of one month', () => {
    expect(loanPayment(0, 6, 30)).toBe(0);
    expect(loanPlan(0, 6, 30)).toEqual({ payment: 0, years: [], interest: 0, months: 0 });
    expect(loanPayment(1_000, 12, 1 / 12)).toBeCloseTo(1_010, 6);
  });
  it('ends early with extra payments', () => {
    const plain = loanPlan(200_000, 6, 30);
    const faster = loanPlan(200_000, 6, 30, 200);
    expect(faster.months).toBe(252);
    expect(faster.interest).toBeLessThan(plain.interest);
    expect(faster.years.reduce((s, y) => s + y.principal, 0)).toBeCloseTo(200_000, 4);
    expect(faster.years).toHaveLength(21);
  });
  it('reads a payment back to its loan', () => {
    for (const how of ['month', 'half-year'] as const) expect(loanFor(loanPayment(321_000, 5.35, 25, how), 5.35, 25, how)).toBeCloseTo(321_000, 4);
    expect(loanFor(0, 5, 30)).toBe(0);
  });
});

/** The same question asked another way: what would this person own at the end of each choice? */
const owned = (h: HomeInputs, stay: number): { renting: number; buying: number } => {
  const earn = (1 + h.earn / 100) ** (1 / 12);
  const deposit = (h.price * h.depositPct) / 100;
  let owed = h.price - deposit;
  const pay = loanPayment(owed, h.rate, h.years);
  let value = h.price;
  let side = deposit + (h.price * h.buyPct) / 100; // the renter keeps what the buyer hands over
  let buyer = 0;
  for (let m = 0; m < stay * 12; m += 1) {
    const y = Math.floor(m / 12);
    const interest = (owed * h.rate) / 1200;
    const principal = Math.min(owed, m >= h.years * 12 - 1 ? owed : pay - interest);
    const own = interest + principal + (value * (h.taxPct + h.upkeepPct)) / 1200 + (h.insurance * (1 + h.costGrowth / 100) ** y) / 12 + h.dues * (1 + h.costGrowth / 100) ** y;
    owed -= principal;
    const rent = h.rent * (1 + h.rentGrowth / 100) ** y;
    side = side * earn + Math.max(0, own - rent);
    buyer = buyer * earn + Math.max(0, rent - own);
    value *= (1 + h.priceGrowth / 100) ** (1 / 12);
  }
  return { renting: side, buying: buyer + value * (1 - h.sellPct / 100) - owed };
};

describe('renting against buying', () => {
  it('says the same as adding up what the person would own', () => {
    for (const change of [{}, { rate: 0 }, { rent: 4_000 }, { depositPct: 100 }, { priceGrowth: -4 }, { years: 10, stay: 20 }, { dues: 350, earn: 0 }] as Partial<HomeInputs>[]) {
      const h = { ...HOME, ...change };
      for (const stay of [1, 7, 30]) {
        const o = owned(h, stay);
        expect(aheadAt(h, PLAIN, stay)).toBeCloseTo(o.buying - o.renting, 3);
      }
    }
  });
  it('adds every year up from its parts', () => {
    const run = runHome({ ...HOME, depositPct: 10, dues: 120 }, { compounding: 'month', tax: { status: 'single', topRate: 24, stateTax: 9_000, other: 4_000, from: 2027 } });
    expect(run.years).toHaveLength(HORIZON);
    for (const y of run.years) {
      const b = y.buy;
      expect(b.fees + b.interest + b.running + b.missed - b.gain - b.taxSaved).toBeCloseTo(b.total, 6);
      expect(y.rent - b.total).toBeCloseTo(y.ahead, 6);
    }
    const f = run.first;
    expect(f.payment + f.tax + f.insurance + f.upkeep + f.dues + f.loanCover).toBeCloseTo(f.total, 9);
    expect(f.loanCover).toBeCloseTo((360_000 * 0.006) / 12, 6);
  });
  it('works out one year by hand', () => {
    // No interest, no growth, no return: 12 payments of 1,000 to the home, 1% tax, and 5% to sell.
    const h: HomeInputs = { ...HOME, price: 120_000, depositPct: 0, rate: 0, years: 10, taxPct: 1, insurance: 600, upkeepPct: 0, buyPct: 2, sellPct: 5, loanCoverPct: 0, rent: 900, rentGrowth: 0, priceGrowth: 0, earn: 0, costGrowth: 0, stay: 1 };
    const run = runHome(h, PLAIN, 1);
    expect(run.payment).toBe(1_000);
    expect(run.upfront).toBe(2_400);
    expect(run.first.total).toBe(1_150);
    expect(run.years[0]).toMatchObject({ rent: 10_800, owed: 108_000, value: 120_000, ownMonth: 1_150 });
    expect(run.years[0].buy.fees).toBeCloseTo(8_400, 6);
    expect(run.years[0].buy.running).toBeCloseTo(1_800, 6);
    expect(run.years[0].buy.total).toBeCloseTo(10_200, 6);
    expect(run.years[0].ahead).toBeCloseTo(600, 6);
    expect(run.ahead).toBe(1);
  });
  it('finds the first year buying comes out ahead, and only calls it ahead from there', () => {
    const run = runHome(HOME, PLAIN);
    expect(run.ahead).not.toBeNull();
    for (const y of run.years) expect(y.ahead >= 0).toBe(y.year >= run.ahead!);
    expect(run.behindAgain).toBeNull();
  });
  it('says never when renting stays cheaper', () => {
    expect(runHome({ ...HOME, rent: 900 }, PLAIN).ahead).toBeNull();
    expect(runHome({ ...HOME, rent: 0 }, PLAIN).ahead).toBeNull();
  });
  it('says when it falls behind again', () => {
    const run = runHome({ ...HOME, rent: 4_500, rentGrowth: -5, priceGrowth: 1, earn: 9, stay: 30 }, PLAIN);
    expect(run.ahead).not.toBeNull();
    expect(run.behindAgain).toBeGreaterThan(run.ahead!);
  });
  it('drops the loan insurance once a fifth of the price is paid', () => {
    const run = runHome({ ...HOME, depositPct: 19 }, PLAIN);
    const without = runHome({ ...HOME, depositPct: 19, loanCoverPct: 0 }, PLAIN);
    expect(run.first.loanCover).toBeGreaterThan(0);
    const extra = run.years.map((y, i) => y.buy.running - without.years[i].buy.running);
    expect(extra[5]).toBeCloseTo(extra[29], 6);
    expect(runHome(HOME, PLAIN).first.loanCover).toBe(0);
  });
});

describe('US income tax', () => {
  it('counts nothing until the deductions pass the standard one', () => {
    const tax = { status: 'joint' as const, topRate: 22, stateTax: 5_000, other: 0, from: 2027 };
    expect(taxSaved(tax, 1, { interest: 20_000, propertyTax: 4_400, owed: 320_000 }, 0)).toBe(0);
    // 40,000 + 9,400 is 16,200 over 33,200; without the home they would take the standard deduction.
    expect(taxSaved(tax, 1, { interest: 40_000, propertyTax: 4_400, owed: 600_000 }, 0)).toBeCloseTo(16_200 * 0.22, 6);
  });
  it('counts interest on 750,000 of the loan and the capped part of local taxes', () => {
    const tax = { status: 'single' as const, topRate: 35, stateTax: 30_000, other: 0, from: 2030 };
    const standard = 16_600 * 1.02 ** 3;
    expect(taxSaved(tax, 1, { interest: 90_000, propertyTax: 20_000, owed: 1_500_000 }, 2)).toBeCloseTo((10_000 + 45_000 - Math.max(standard, 10_000)) * 0.35, 6);
  });
  it('gives the highest bracket the least cap and 35% of each deduction', () => {
    const tax = { status: 'single' as const, topRate: 37, stateTax: 60_000, other: 0, from: 2027 };
    // (10,000 + 50,000) at 35% against the standard deduction at 37%.
    expect(taxSaved(tax, 1, { interest: 50_000, propertyTax: 12_000, owed: 700_000 }, 0)).toBeCloseTo(60_000 * 0.35 - 16_600 * 0.37, 6);
  });
  it('knows the cap on state and local tax by year', () => {
    expect(taxCap(2027)).toBeCloseTo(40_804, 6);
    expect(Math.round(taxCap(2029))).toBe(41_624);
    expect(taxCap(2030)).toBe(10_000);
  });
});

describe('what moves the answer', () => {
  it('ranks every assumption by how far one step moves it', () => {
    const all = pulls(HOME, PLAIN);
    expect(all[0].field).toBe('priceGrowth');
    for (let i = 1; i < all.length; i += 1) expect(all[i].size).toBeLessThanOrEqual(all[i - 1].size);
    const growth = all[0];
    expect(growth.up).toBeCloseTo(aheadAt({ ...HOME, priceGrowth: 4 }, PLAIN), 6);
    expect(growth.down).toBeLessThan(growth.up);
    expect(growth.upYear!).toBeLessThanOrEqual(runHome(HOME, PLAIN).ahead!);
  });
  it('finds the figure where the answer turns', () => {
    const t = tippingPoint(HOME, PLAIN, 'priceGrowth', [-4, 10])!;
    expect(t.buyAbove).toBe(true);
    expect(aheadAt({ ...HOME, priceGrowth: t.at }, PLAIN)).toBeCloseTo(0, 1);
    const rate = tippingPoint(HOME, PLAIN, 'rate', [0, 15]);
    if (rate) expect(rate.buyAbove).toBe(false);
    expect(tippingPoint({ ...HOME, rent: 0 }, PLAIN, 'sellPct', [0, 10])).toBeNull();
  });
  it('keeps a figure inside its limits', () => {
    expect(within('rate', 90)).toBe(25);
    expect(within('priceGrowth', -40)).toBe(-10);
  });
});

describe('what someone can afford', () => {
  it('spends exactly the monthly figure', () => {
    const a = affordable(3_000, 80_000, HOME)!;
    expect(a.first.total).toBeCloseTo(3_000, 2);
    expect(a.deposit + a.fees).toBeCloseTo(80_000, 2);
    expect(a.loan + a.deposit).toBeCloseTo(a.price, 6);
    expect(a.first.payment).toBeCloseTo(loanPayment(a.loan, HOME.rate, HOME.years), 6);
  });
  it('is the plain loan sum when nothing else is paid', () => {
    const bare = { ...HOME, taxPct: 0, insurance: 0, upkeepPct: 0, buyPct: 0, loanCoverPct: 0 };
    expect(affordable(1_199.1, 0, bare)!.price).toBeCloseTo(loanFor(1_199.1, 6.5, 30), 2);
    expect(affordable(1_199.1, 50_000, bare)!.price).toBeCloseTo(loanFor(1_199.1, 6.5, 30) + 50_000, 2);
  });
  it('never asks for fees the cash cannot pay', () => {
    const a = affordable(20_000, 9_000, HOME)!;
    expect(a.price).toBeCloseTo(300_000, 4);
    expect(a.deposit).toBeCloseTo(0, 4);
  });
  it('is nothing when the building fees alone cost more', () => {
    expect(affordable(300, 50_000, { ...HOME, dues: 400 })).toBeNull();
    expect(affordable(300, 0, HOME)).toBeNull();
  });
});

describe('past prices', () => {
  const past = { years: Array.from({ length: 21 }, (_, i) => ({ year: 2000 + i, index: 100 * (i < 10 ? 1.02 ** i : 1.02 ** 10 * 1.06 ** (i - 10)) })) };
  it('averages over a number of years', () => {
    expect(pastAverage(past, 10)).toMatchObject({ from: 2010, to: 2020 });
    expect(pastAverage(past, 10)!.rate).toBeCloseTo(6, 6);
    expect(pastAverage(past, 40)).toBeNull();
    expect(pastAverage({ years: [] }, 10)).toBeNull();
  });
  it('looks at every stretch as long as the stay', () => {
    const s = pastStretches(past, 7)!;
    expect(s.count).toBe(14);
    expect(s.low.rate).toBeCloseTo(2, 6);
    expect(s.high.rate).toBeCloseTo(6, 6);
    expect(s.middle).toBeGreaterThan(s.quarter);
    expect(pastStretches(past, 18)).toBeNull();
  });
});
