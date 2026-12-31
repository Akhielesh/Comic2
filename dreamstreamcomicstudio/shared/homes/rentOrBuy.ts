// Renting against buying, month by month, in plain arithmetic. The server uses it for the words it hands the model and
// the card uses it for every move of a slider, so the two can never disagree.
//
// What is compared is what each choice has cost if someone leaves at the end of a year:
//  - renting: the rent paid so far;
//  - buying: what never comes back (fees, interest, tax, insurance, upkeep), less what the home gained, plus what the
//    deposit and any extra each month could have earned instead.
// The difference between the two is exactly the difference in what the person would own at the end, if whatever is not
// spent on one side is saved at the same return on the other (rentOrBuy.test.ts proves it with a second calculation).

export interface HomeInputs {
  price: number;
  /** % of the price. */
  depositPct: number;
  /** % a year. */
  rate: number;
  /** Years to pay the loan back. */
  years: number;
  /** Property tax, % of the home's value a year. */
  taxPct: number;
  /** Home insurance, money a year. */
  insurance: number;
  /** Repairs and upkeep, % of the home's value a year. */
  upkeepPct: number;
  /** Building or association fees, money a month. */
  dues: number;
  /** One-time costs of buying, % of the price. */
  buyPct: number;
  /** Costs of selling, % of the sale price. */
  sellPct: number;
  /** Insurance on the loan itself while more than 80% of the price is owed, % of the loan a year. */
  loanCoverPct: number;
  /** Money a month. */
  rent: number;
  /** % a year, all of them. */
  rentGrowth: number;
  priceGrowth: number;
  /** What savings could earn, after tax. */
  earn: number;
  /** How fast insurance, fees and other bills rise. */
  costGrowth: number;
  /** Extra paid off the loan each month. */
  extra: number;
  /** Years in the home. */
  stay: number;
}
export type HomeField = keyof HomeInputs;

/** Interest is added once a month in most countries, and twice a year in Canada. */
export type Compounding = 'month' | 'half-year';

export interface HomeTax {
  status: 'single' | 'joint' | 'head';
  /** The person's top federal rate, %. */
  topRate: number;
  /** State and local income tax they pay, money a year. */
  stateTax: number;
  /** Other deductions they would list, money a year. */
  other: number;
  /** The calendar year the first year of owning falls in. */
  from: number;
}

export interface HomeRules {
  compounding: Compounding;
  tax?: HomeTax;
}

/** The longest stay that is worked out. */
export const HORIZON = 30;

/** What each figure may be. The card's sliders and the server's reading of a request share these. */
export const LIMITS: Record<HomeField, readonly [min: number, max: number]> = {
  price: [1, 1e10],
  depositPct: [0, 100],
  rate: [0, 25],
  years: [1, 40],
  taxPct: [0, 6],
  insurance: [0, 1e8],
  upkeepPct: [0, 6],
  dues: [0, 1e7],
  buyPct: [0, 20],
  sellPct: [0, 15],
  loanCoverPct: [0, 5],
  rent: [0, 1e8],
  rentGrowth: [-5, 15],
  priceGrowth: [-10, 15],
  earn: [0, 15],
  costGrowth: [-2, 15],
  extra: [0, 1e7],
  stay: [1, HORIZON]
};
/** A figure inside its limits. The sums are told year by year, so a stay is a whole number of them. */
export const within = (field: HomeField, v: number): number => {
  const [min, max] = LIMITS[field];
  return Math.min(max, Math.max(min, field === 'stay' ? Math.round(v) : v));
};

// ------------------------------------------------------------------ the loan ---

/** The interest of one month, as a part of one. */
export const monthRate = (rate: number, how: Compounding = 'month'): number => (how === 'half-year' ? (1 + rate / 200) ** (1 / 6) - 1 : rate / 1200);

/** The fixed monthly payment that clears `loan` in `years`. */
export const loanPayment = (loan: number, rate: number, years: number, how: Compounding = 'month'): number => {
  const n = Math.round(years * 12);
  if (!(loan > 0) || n <= 0) return 0;
  const i = monthRate(rate, how);
  return i === 0 ? loan / n : (loan * i) / (1 - (1 + i) ** -n);
};

/** The loan a monthly payment clears in `years`: the same sum the other way round. */
export const loanFor = (payment: number, rate: number, years: number, how: Compounding = 'month'): number => {
  const n = Math.round(years * 12);
  if (!(payment > 0) || n <= 0) return 0;
  const i = monthRate(rate, how);
  return i === 0 ? payment * n : (payment * (1 - (1 + i) ** -n)) / i;
};

export interface LoanYear {
  year: number;
  interest: number;
  principal: number;
  /** Owed at the end of the year. */
  left: number;
}
export interface LoanPlan {
  payment: number;
  years: LoanYear[];
  interest: number;
  /** Months until nothing is owed. */
  months: number;
}

/** The whole loan, with `extra` paid off it every month. */
export const loanPlan = (loan: number, rate: number, years: number, extra = 0, how: Compounding = 'month'): LoanPlan => {
  const payment = loanPayment(loan, rate, years, how);
  const i = monthRate(rate, how);
  const out: LoanPlan = { payment, years: [], interest: 0, months: 0 };
  let left = Math.max(0, loan);
  const most = Math.round(years * 12);
  for (let m = 1; m <= most && left > 0; m += 1) {
    const interest = left * i;
    // The last payment is whatever is left: no cent goes missing in the rounding of a long sum.
    const principal = m === most ? left : Math.min(left, payment - interest + Math.max(0, extra));
    left -= principal;
    if (left < 0.005) left = 0;
    const at = Math.ceil(m / 12) - 1;
    const row = (out.years[at] ??= { year: at + 1, interest: 0, principal: 0, left: 0 });
    row.interest += interest;
    row.principal += principal;
    row.left = left;
    out.interest += interest;
    out.months = m;
  }
  return out;
};

// -------------------------------------------------------------- US income tax ---

/** The IRS standard deduction for 2027 (Rev. Proc. 2026-35). Later years grow with the cost figure. */
export const STANDARD_2027 = { single: 16_600, joint: 33_200, head: 24_925 } as const;
export const STANDARD_URL = 'https://www.irs.gov/pub/irs-drop/rp-26-35.pdf';
/** Interest counts on this much of the loan. */
const DEBT_LIMIT = 750_000;
/** The most state, local and property tax that counts: 40,000 in 2025, 1% more each year to 2029, then 10,000. */
export const taxCap = (year: number): number => (year >= 2030 ? 10_000 : 40_000 * 1.01 ** Math.max(0, year - 2025));
/** In the highest bracket every income is past the point where that cap is back at its least, and a deduction is worth 35%, not 37% (sections 164 and 68 of the tax code). */
const HIGHEST = 37;
const WORTH = 35 / 37;

/** What a year of owning takes off federal income tax: only the part above what they would deduct anyway. */
export const taxSaved = (tax: HomeTax, at: number, paid: { interest: number; propertyTax: number; owed: number }, costGrowth: number): number => {
  const year = tax.from + at - 1;
  const standard = STANDARD_2027[tax.status] * (1 + costGrowth / 100) ** Math.max(0, year - 2027);
  const top = tax.topRate >= HIGHEST;
  const cap = top ? Math.min(10_000, taxCap(year)) : taxCap(year);
  const listed = (sum: number): number => (top ? sum * WORTH : sum);
  const interest = paid.owed > DEBT_LIMIT ? (paid.interest * DEBT_LIMIT) / paid.owed : paid.interest;
  const state = tax.stateTax;
  const without = Math.max(standard, listed(Math.min(cap, state) + tax.other));
  const withHome = Math.max(standard, listed(Math.min(cap, state + paid.propertyTax) + tax.other + interest));
  return ((withHome - without) * tax.topRate) / 100;
};

// ------------------------------------------------------------ year by year ---

/** What one choice has cost by the end of a year, in parts that add up to `total`. */
export interface BuyParts {
  /** Fees to buy and, if they left now, to sell. */
  fees: number;
  interest: number;
  /** Property tax, insurance, upkeep, building fees and loan insurance. */
  running: number;
  /** Below nothing when owning costs less a month than renting for long enough. */
  missed: number;
  /** Taken off. */
  gain: number;
  taxSaved: number;
  total: number;
}
export interface HomeYear {
  year: number;
  rent: number;
  buy: BuyParts;
  /** What buying has saved by now. Below nothing: what it has cost on top. */
  ahead: number;
  value: number;
  owed: number;
  /** Per month in this year. */
  rentMonth: number;
  ownMonth: number;
}

export interface HomeRun {
  years: HomeYear[];
  deposit: number;
  loan: number;
  payment: number;
  /** Needed on the day: the deposit and the fees to buy. */
  upfront: number;
  /** The first month of owning, in parts. */
  first: { payment: number; tax: number; insurance: number; upkeep: number; dues: number; loanCover: number; total: number };
  /** The first year in which buying has cost no more than renting. */
  ahead: number | null;
  /** After that, a year in which it has cost more again. */
  behindAgain: number | null;
}

/** A grown share of one month: 3% a year is a little under a quarter percent a month. */
const monthly = (yearly: number): number => (1 + yearly / 100) ** (1 / 12);

export const runHome = (h: HomeInputs, rules: HomeRules = { compounding: 'month' }, upTo = HORIZON): HomeRun => {
  const deposit = (h.price * h.depositPct) / 100;
  const loan = h.price - deposit;
  const buyFees = (h.price * h.buyPct) / 100;
  const payment = loanPayment(loan, h.rate, h.years, rules.compounding);
  const i = monthRate(h.rate, rules.compounding);
  const grow = monthly(h.priceGrowth);
  const earn = monthly(h.earn);
  const lastLoanMonth = Math.round(h.years * 12);

  let owed = loan;
  let value = h.price;
  let rentPaid = 0;
  let interest = 0;
  let running = 0;
  let saved = 0;
  // What each side's money would have grown to by now, had it been saved instead.
  let buyFund = deposit + buyFees;
  let rentFund = 0;
  let buyPaid = deposit + buyFees;
  const years: HomeYear[] = [];
  const first: HomeRun['first'] = { payment: 0, tax: 0, insurance: 0, upkeep: 0, dues: 0, loanCover: 0, total: 0 };

  for (let y = 1; y <= Math.max(1, Math.min(HORIZON, Math.round(upTo))); y += 1) {
    const bills = (1 + h.costGrowth / 100) ** (y - 1);
    const rentMonth = h.rent * (1 + h.rentGrowth / 100) ** (y - 1);
    const owedAtStart = owed;
    const year = { interest: 0, tax: 0, out: 0 };
    for (let m = 1; m <= 12; m += 1) {
      const at = (y - 1) * 12 + m;
      const part = {
        interest: owed * i,
        principal: 0,
        tax: (value * h.taxPct) / 1200,
        insurance: (h.insurance * bills) / 12,
        upkeep: (value * h.upkeepPct) / 1200,
        dues: h.dues * bills,
        loanCover: owed > h.price * 0.8 + 0.005 ? (owed * h.loanCoverPct) / 1200 : 0
      };
      part.principal = owed <= 0 ? 0 : at >= lastLoanMonth ? owed : Math.min(owed, payment - part.interest + h.extra);
      const out = part.interest + part.principal + part.tax + part.insurance + part.upkeep + part.dues + part.loanCover;
      if (at === 1) Object.assign(first, { payment: part.interest + part.principal, tax: part.tax, insurance: part.insurance, upkeep: part.upkeep, dues: part.dues, loanCover: part.loanCover, total: out });
      owed -= part.principal;
      if (owed < 0.005) owed = 0;
      interest += part.interest;
      running += part.tax + part.insurance + part.upkeep + part.dues + part.loanCover;
      year.interest += part.interest;
      year.tax += part.tax;
      year.out += out;
      buyFund = buyFund * earn + out;
      rentFund = rentFund * earn + rentMonth;
      buyPaid += out;
      rentPaid += rentMonth;
      value *= grow;
    }
    if (rules.tax) {
      const back = taxSaved(rules.tax, y, { interest: year.interest, propertyTax: year.tax, owed: (owedAtStart + owed) / 2 }, h.costGrowth);
      saved += back;
      buyFund -= back;
      buyPaid -= back;
    }
    const missed = buyFund - buyPaid - (rentFund - rentPaid);
    const fees = buyFees + (value * h.sellPct) / 100;
    const gain = value - h.price;
    const total = fees + interest + running + missed - gain - saved;
    years.push({ year: y, rent: rentPaid, buy: { fees, interest, running, missed, gain, taxSaved: saved, total }, ahead: rentPaid - total, value, owed, rentMonth, ownMonth: year.out / 12 });
  }
  const at = years.findIndex((y) => y.ahead >= 0);
  const again = at < 0 ? -1 : years.findIndex((y, n) => n > at && y.ahead < 0);
  return { years, deposit, loan, payment, upfront: deposit + buyFees, first, ahead: at < 0 ? null : at + 1, behindAgain: again < 0 ? null : again + 1 };
};

/** What buying has saved after `stay` years (below nothing: cost on top). */
export const aheadAt = (h: HomeInputs, rules: HomeRules, stay = h.stay): number => {
  const run = runHome(h, rules, stay);
  return run.years[run.years.length - 1].ahead;
};

// --------------------------------------------------- what moves the answer ---

/** How far each assumption is moved to see what it does: about as far as it could honestly turn out to be off. */
export const STEPS: Partial<Record<HomeField, number>> = {
  priceGrowth: 1, rentGrowth: 1, earn: 1, rate: 1, upkeepPct: 0.5, taxPct: 0.25, sellPct: 1, buyPct: 1, depositPct: 10, costGrowth: 1
};

export interface Pull {
  field: HomeField;
  step: number;
  /** What buying has saved with the figure one step higher and one step lower. */
  up: number;
  down: number;
  /** The first year ahead at each, or null for never. */
  upYear: number | null;
  downYear: number | null;
  /** The larger of the two moves away from the answer now. */
  size: number;
}

/** Every assumption, the one that moves the answer most first. */
export const pulls = (h: HomeInputs, rules: HomeRules): Pull[] => {
  const now = aheadAt(h, rules);
  const at = Math.round(h.stay) - 1;
  return (Object.entries(STEPS) as [HomeField, number][])
    .map(([field, step]): Pull => {
      const up = runHome({ ...h, [field]: within(field, h[field] + step) }, rules);
      const down = runHome({ ...h, [field]: within(field, h[field] - step) }, rules);
      const [a, b] = [up.years[at].ahead, down.years[at].ahead];
      return { field, step, up: a, down: b, upYear: up.ahead, downYear: down.ahead, size: Math.max(Math.abs(a - now), Math.abs(b - now)) };
    })
    .sort((a, b) => b.size - a.size);
};

export interface Tipping {
  /** The figure at which both choices cost the same. */
  at: number;
  /** Buying costs less when the figure is above it. */
  buyAbove: boolean;
}

/** Where one assumption would have to be for the answer to turn, or null when no figure in its range does that. */
export const tippingPoint = (h: HomeInputs, rules: HomeRules, field: HomeField, [min, max]: readonly [number, number] = LIMITS[field]): Tipping | null => {
  const gap = (v: number): number => aheadAt({ ...h, [field]: v }, rules);
  const parts = 24;
  const found: Tipping[] = [];
  let lastAt = min;
  let last = gap(min);
  for (let n = 1; n <= parts; n += 1) {
    const v = min + ((max - min) * n) / parts;
    const g = gap(v);
    if (last < 0 !== g < 0) {
      let [lo, hi] = [lastAt, v];
      const low = last < 0;
      for (let k = 0; k < 40; k += 1) {
        const mid = (lo + hi) / 2;
        if (gap(mid) < 0 === low) lo = mid;
        else hi = mid;
      }
      found.push({ at: (lo + hi) / 2, buyAbove: low });
    }
    [lastAt, last] = [v, g];
  }
  return found.sort((a, b) => Math.abs(a.at - h[field]) - Math.abs(b.at - h[field]))[0] ?? null;
};

// --------------------------------------------------------- what can I afford ---

export interface Affordable {
  price: number;
  loan: number;
  deposit: number;
  fees: number;
  /** The month, in parts that add up to `monthly`. */
  first: HomeRun['first'];
  interest: number;
}

/**
 * The highest price whose first month costs no more than `monthly`, when `cash` pays the fees and the deposit. Insurance
 * moves with the price, as it does in `h`. Null when even the smallest home costs more.
 */
export const affordable = (monthly: number, cash: number, h: HomeInputs, rules: HomeRules = { compounding: 'month' }): Affordable | null => {
  const perPrice = h.price > 0 ? h.insurance / h.price : 0;
  const at = (price: number): { home: HomeInputs; first: HomeRun['first'] } => {
    const deposit = Math.min(price, Math.max(0, cash - (price * h.buyPct) / 100));
    const home = { ...h, price, depositPct: price > 0 ? (deposit / price) * 100 : 0, insurance: price * perPrice, extra: 0 };
    return { home, first: runHome(home, rules, 1).first };
  };
  // Fees that the cash cannot pay leave nothing to put down, and no loan covers them.
  const cashLimit = h.buyPct > 0 ? (cash * 100) / h.buyPct : Infinity;
  let lo = 0;
  let hi = Math.min(cashLimit, monthly * 12 * 200 + cash);
  if (!(monthly > h.dues) || !(hi > 0)) return null;
  if (at(hi).first.total > monthly) {
    for (let k = 0; k < 60; k += 1) {
      const mid = (lo + hi) / 2;
      if (at(mid).first.total <= monthly) lo = mid;
      else hi = mid;
    }
  } else lo = hi;
  const { home, first } = at(lo);
  const deposit = (lo * home.depositPct) / 100;
  const loan = lo - deposit;
  return { price: lo, loan, deposit, fees: (lo * h.buyPct) / 100, first, interest: loanPlan(loan, h.rate, h.years, 0, rules.compounding).interest };
};

// ------------------------------------------------------------- past prices ---

export interface PastPrices {
  /** One index figure a year, oldest first. */
  years: { year: number; index: number }[];
}
export interface PastStretches {
  /** How many stretches of this length there were. */
  count: number;
  low: { rate: number; from: number };
  high: { rate: number; from: number };
  /** Half of the stretches lie between these. */
  quarter: number;
  middle: number;
  threeQuarters: number;
}

const pct = (from: number, to: number, years: number): number => ((to / from) ** (1 / years) - 1) * 100;

/** The average yearly rise over the last `years` years of the list, or null when it does not reach back so far. */
export const pastAverage = (past: PastPrices, years: number): { rate: number; from: number; to: number } | null => {
  const last = past.years[past.years.length - 1];
  const start = last && past.years.find((y) => y.year === last.year - years);
  return start && start.index > 0 ? { rate: pct(start.index, last.index, years), from: start.year, to: last.year } : null;
};

/** What prices did a year in every stretch of `years` years on record, oldest first. */
export const pastRates = (past: PastPrices, years: number): { rate: number; from: number }[] => {
  const by = new Map(past.years.map((y) => [y.year, y.index]));
  return past.years.flatMap((y) => {
    const end = by.get(y.year + years);
    return end && y.index > 0 ? [{ rate: pct(y.index, end, years), from: y.year }] : [];
  });
};

/** The same in five figures, or null when there are too few to say anything. */
export const pastStretches = (past: PastPrices, years: number): PastStretches | null => {
  const all = pastRates(past, years);
  if (all.length < 5) return null;
  all.sort((a, b) => a.rate - b.rate);
  const at = (p: number): number => {
    const x = (all.length - 1) * p;
    const lo = Math.floor(x);
    return all[lo].rate + (all[Math.min(all.length - 1, lo + 1)].rate - all[lo].rate) * (x - lo);
  };
  return { count: all.length, low: all[0], high: all[all.length - 1], quarter: at(0.25), middle: at(0.5), threeQuarters: at(0.75) };
};
