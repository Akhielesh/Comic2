// Every sentence a rent or buy card says, written from the figures by plain code. The model reads the same sentences.

import type { HomeFigureSource } from '../../apiTypes.js';
import { affordable, aheadAt, HORIZON, loanPlan, runHome, tippingPoint, type HomeField, type HomeInputs, type HomeRules, type HomeRun, type Pull, within } from './rentOrBuy.js';

const formats = new Map<string, Intl.NumberFormat>();
const formatOf = (currency: string): Intl.NumberFormat => {
  let f = formats.get(currency);
  if (!f) {
    try {
      f = new Intl.NumberFormat('en-US', { style: 'currency', currency, currencyDisplay: 'narrowSymbol', maximumFractionDigits: 0 });
    } catch {
      f = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
    }
    formats.set(currency, f);
  }
  return f;
};
/** "$2,528". Below nothing keeps its minus. */
export const money = (n: number, currency: string): string => formatOf(currency).format(Math.round(n) || 0);
/** The same for a sentence: "$41,000", not a figure that pretends to know the last dollar years ahead. */
export const about = (n: number, currency: string): string => {
  const size = Math.abs(n);
  const to = size >= 1_000_000 ? 10_000 : size >= 10_000 ? 1_000 : size >= 1_000 ? 100 : 10;
  return money(Math.round(n / to) * to, currency);
};
/** "$1.2M", "$480k" for the side of a chart. */
export const short = (n: number, currency: string): string => {
  const size = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  const symbol = formatOf(currency).formatToParts(0).find((p) => p.type === 'currency')?.value ?? '';
  if (size >= 1e6) return `${sign}${symbol}${Number((size / 1e6).toFixed(size >= 1e7 ? 0 : 1))}M`;
  if (size >= 1e3) return `${sign}${symbol}${Number((size / 1e3).toFixed(size >= 1e4 ? 0 : 1))}k`;
  return `${sign}${symbol}${Math.round(size)}`;
};
/** "6.5%", "0.25%", "3%". */
export const percent = (n: number): string => `${Number(n.toFixed(2))}%`;
export const yearsWords = (n: number): string => (n === 1 ? '1 year' : `${n} years`);

export interface FieldWords {
  label: string;
  unit: 'money' | 'month' | 'year' | 'percent' | 'yearly' | 'years';
  /** What it covers, in one line. */
  about: string;
}
export const FIELD_WORDS: Record<HomeField, FieldWords> = {
  price: { label: 'Home price', unit: 'money', about: 'What the home costs today.' },
  depositPct: { label: 'Deposit', unit: 'percent', about: 'The part of the price you pay yourself.' },
  rate: { label: 'Loan rate', unit: 'yearly', about: 'The yearly rate, taken as fixed for the whole loan.' },
  years: { label: 'Loan length', unit: 'years', about: 'How long you take to pay the loan back.' },
  taxPct: { label: 'Property tax', unit: 'yearly', about: 'A share of the home’s value, every year.' },
  insurance: { label: 'Home insurance', unit: 'year', about: 'For the building, every year.' },
  upkeepPct: { label: 'Upkeep', unit: 'yearly', about: 'Repairs and replacements, as a share of the home’s value.' },
  dues: { label: 'Building fees', unit: 'month', about: 'Association or service charges, every month.' },
  buyPct: { label: 'Costs to buy', unit: 'percent', about: 'Fees and taxes on the day, as a share of the price.' },
  sellPct: { label: 'Costs to sell', unit: 'percent', about: 'Agents and fees when you leave, as a share of the sale price.' },
  loanCoverPct: { label: 'Loan insurance', unit: 'yearly', about: 'Counted while you owe more than 80% of the price.' },
  rent: { label: 'Rent', unit: 'month', about: 'For a home you would be as happy in.' },
  rentGrowth: { label: 'Rent goes up', unit: 'yearly', about: 'How fast your rent rises.' },
  priceGrowth: { label: 'Home prices go up', unit: 'yearly', about: 'Nobody knows this one. Past years do not say what comes next.' },
  earn: { label: 'Savings earn', unit: 'yearly', about: 'What the deposit could earn elsewhere, after tax.' },
  costGrowth: { label: 'Other bills go up', unit: 'yearly', about: 'Insurance and building fees.' },
  extra: { label: 'Extra each month', unit: 'month', about: 'Paid off the loan on top of the payment.' },
  stay: { label: 'You stay', unit: 'years', about: 'How long until you would move on.' }
};
/** "$480,000", "6.5% a year", "7 years". */
export const fieldValue = (field: HomeField, v: number, currency: string): string => {
  const unit = FIELD_WORDS[field].unit;
  if (unit === 'money') return money(v, currency);
  if (unit === 'month') return `${money(v, currency)} a month`;
  if (unit === 'year') return `${money(v, currency)} a year`;
  if (unit === 'years') return yearsWords(v);
  return unit === 'yearly' ? `${percent(v)} a year` : percent(v);
};

// ------------------------------------------------------------- the answer ---

/** When buying comes out ahead, in one sentence. */
export const answerWords = (run: Pick<HomeRun, 'ahead' | 'behindAgain'>): string => {
  if (run.ahead === null) return `Renting costs less in every year up to ${HORIZON}.`;
  const from = run.ahead === 1 ? 'Buying comes out ahead from the first year' : `Buying comes out ahead from year ${run.ahead}`;
  return run.behindAgain === null ? `${from}.` : `${from}, and renting is ahead again from year ${run.behindAgain}.`;
};

/**
 * Outside the United States the loan rate a card starts from stands for no country in particular, and it turns the answer
 * around by itself. Until someone gives one, no year is named: the card says at which rate the answer turns.
 */
export const needsRate = (country: string | undefined, rate: HomeFigureSource | undefined): boolean => country !== undefined && country !== 'US' && rate?.from !== 'person' && !rate?.filled;
export const RATE_FIRST = 'Your loan rate decides this one.';
export const rateGuessed = (rate: number): string => `The loan rate of ${percent(rate)} is a guess: put in the one a lender offers you.`;
/** "For 7 years, buying only costs less if the loan rate is 4.1% or less." */
export const rateWords = (h: HomeInputs, rules: HomeRules): string => {
  const most = TIPPING_RANGE.rate![1];
  return tippingWords(h, rules, 'rate', true) ?? `For ${yearsWords(Math.round(h.stay))}, ${aheadAt(h, rules) >= 0 ? 'buying' : 'renting'} costs less at any loan rate up to ${percent(most)}.`;
};

/** What that means for the stay someone has in mind. */
export const stayWords = (run: HomeRun, stay: number, currency: string): string => {
  const { ahead } = run.years[Math.min(run.years.length, Math.max(1, Math.round(stay))) - 1];
  const leave = `If you leave after ${yearsWords(Math.round(stay))}`;
  if (Math.abs(ahead) < 500 && Math.abs(ahead) < run.years[0].rent * 0.05) return `${leave}, both cost about the same.`;
  return ahead > 0 ? `${leave}, buying has cost about ${about(ahead, currency)} less.` : `${leave}, renting has cost about ${about(-ahead, currency)} less.`;
};

const half = (n: number): string => (n === 0.5 ? 'half a point' : n === 0.25 ? 'a quarter point' : n === 1 ? '1 point' : `${n} points`);
/** One assumption moved by its step, as the start of a sentence: "If home prices rise 1 point a year faster". */
export const stepWords = (field: HomeField, step: number, up: boolean): string => {
  const by = half(step);
  switch (field) {
    case 'priceGrowth': return `home prices rise ${by} a year ${up ? 'faster' : 'slower'}`;
    case 'rentGrowth': return `rent rises ${by} a year ${up ? 'faster' : 'slower'}`;
    case 'costGrowth': return `other bills rise ${by} a year ${up ? 'faster' : 'slower'}`;
    case 'earn': return `savings earn ${by} a year ${up ? 'more' : 'less'}`;
    case 'depositPct': return `the deposit is ${by} ${up ? 'larger' : 'smaller'}`;
    case 'upkeepPct': return `upkeep costs ${by} ${up ? 'more' : 'less'}`;
    case 'sellPct': return `selling costs ${by} ${up ? 'more' : 'less'}`;
    case 'buyPct': return `buying costs ${by} ${up ? 'more' : 'less'}`;
    default: return `the ${FIELD_WORDS[field].label.toLowerCase()} is ${by} ${up ? 'higher' : 'lower'}`;
  }
};
const yearTurn = (from: number | null, to: number | null): string =>
  to === from ? '' : to === null ? ', and buying no longer comes out ahead' : from === null ? `, and buying comes out ahead from year ${to}` : `, and the year it comes out ahead moves from ${from} to ${to}`;

/** What one step does: "If home prices rise 1 point a year faster, buying comes out about $38,000 better after 7 years, and …" */
export const pullWords = (p: Pull, now: { ahead: number; year: number | null }, stay: number, currency: string, up = true): string => {
  const move = (up ? p.up : p.down) - now.ahead;
  const what = Math.abs(move) < 50 ? 'nothing much changes' : `buying comes out about ${about(Math.abs(move), currency)} ${move > 0 ? 'better' : 'worse'}`;
  return `If ${stepWords(p.field, p.step, up)}, ${what} after ${yearsWords(Math.round(stay))}${yearTurn(now.year, up ? p.upYear : p.downYear)}.`;
};

/** The same with the figure it would then be: "At 4.6% a year, buying comes out about $44,000 better, ahead from year 5." */
export const pullShort = (p: Pull, now: { ahead: number; year: number | null }, value: number, currency: string, up = true): string => {
  const move = (up ? p.up : p.down) - now.ahead;
  const year = up ? p.upYear : p.downYear;
  const then = fieldValue(p.field, within(p.field, value + (up ? p.step : -p.step)), currency);
  const turn = year === now.year ? '' : year === null ? ', and never ahead' : `, ahead from year ${year}`;
  return `At ${then}, buying comes out ${Math.abs(move) < 50 ? 'about the same' : `about ${about(Math.abs(move), currency)} ${move > 0 ? 'better' : 'worse'}`}${turn}.`;
};

/** How often the past did what buying needs: "In 12 of the 44 stretches of 7 years since 1975, prices in Ohio rose that much." */
export const pastWords = (rates: readonly { rate: number; from: number }[], need: number, stay: number, area: string): string | null => {
  if (rates.length < 5) return null;
  const shown = Math.round(need * 10) / 10;
  const enough = rates.filter((r) => r.rate >= shown).length;
  return `Prices in ${area} rose ${percent(shown)} a year or more in ${enough === rates.length ? `all ${rates.length}` : `${enough} of the ${rates.length}`} stretches of ${yearsWords(stay)} since ${rates[0].from}.`;
};

/** The figures at which the answer turns are looked for in these ranges: past them the sentence would help nobody. */
export const TIPPING_RANGE: Partial<Record<HomeField, readonly [number, number]>> = {
  priceGrowth: [-5, 10], rentGrowth: [-3, 10], earn: [0, 12], rate: [0, 15], upkeepPct: [0, 4], taxPct: [0, 4], sellPct: [0, 12], buyPct: [0, 12], depositPct: [0, 100], costGrowth: [0, 10]
};
/**
 * "For 7 years, buying costs less as long as home prices go up 2.1% a year or more." Null when nothing in range turns it.
 * `unknown`: the figure itself is not known yet, so which side it is on is not said.
 */
export const tippingWords = (h: HomeInputs, rules: HomeRules, field: HomeField, unknown = false): string | null => {
  const range = TIPPING_RANGE[field];
  const t = range && tippingPoint(h, rules, field, range);
  if (!t) return null;
  const at = percent(Math.round(t.at * 10) / 10);
  const more = t.buyAbove ? 'or more' : 'or less';
  const is: Partial<Record<HomeField, string>> = {
    priceGrowth: `home prices go up ${at} a year ${more}`,
    rentGrowth: `rent goes up ${at} a year ${more}`,
    costGrowth: `other bills go up ${at} a year ${more}`,
    earn: `savings earn ${at} a year ${more}`,
    rate: `the loan rate is ${at} ${more}`,
    depositPct: `the deposit is ${at} ${more}`,
    upkeepPct: `upkeep is ${at} a year ${more}`,
    taxPct: `property tax is ${at} a year ${more}`,
    sellPct: `selling costs ${at} ${more}`,
    buyPct: `the costs to buy are ${at} ${more}`
  };
  return `For ${yearsWords(Math.round(h.stay))}, buying ${!unknown && aheadAt(h, rules) >= 0 ? 'costs less as long as' : 'only costs less if'} ${is[field]}.`;
};

// ------------------------------------------------- the other two questions ---

export const affordWords = (price: number | undefined, monthly: number, currency: string): string =>
  price === undefined ? `${money(monthly, currency)} a month and these savings do not reach a home.` : `${money(monthly, currency)} a month pays for a home of about ${about(price, currency)}.`;
export const paymentWords = (loan: number, payment: number, currency: string): string =>
  loan > 0 ? `The payment is ${money(payment, currency)} a month.` : 'There is no loan: the deposit pays for all of it.';

/** A question about a home as one line, for a tile or a board: the sentence its card leads with. */
export const homeLine = (d: { asks: 'compare' | 'afford' | 'loan'; figures: HomeInputs; monthly: number; cash: number; currency: string; country?: string; from?: { rate?: HomeFigureSource } }, rules: HomeRules): string => {
  const f = d.figures;
  if (d.asks === 'afford') return affordWords(affordable(d.monthly, d.cash, f, rules)?.price, d.monthly, d.currency);
  if (d.asks === 'compare') return needsRate(d.country, d.from?.rate) ? rateWords(f, rules) : answerWords(runHome(f, rules));
  const loan = f.price * (1 - f.depositPct / 100);
  return paymentWords(loan, loanPlan(loan, f.rate, f.years, 0, rules.compounding).payment, d.currency);
};
