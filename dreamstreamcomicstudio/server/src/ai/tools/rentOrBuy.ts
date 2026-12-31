// Rent or buy, year by year, and what a monthly figure can pay for.
//
// Every sum is shared/homes/rentOrBuy.ts, which the card runs again for each move of a slider. The model passes on what
// the person said and nothing else: each figure is looked up in their own words first (shared/homes/said.ts), and one
// that is not there is left out and named, so the model can say so. The rest starts from an official table with its date
// (homeTables.ts) or from a guess that says it is one (shared/homes/start.ts).

import type { HomeFigureSource, RentOrBuyArtifact } from '../../../../apiTypes.js';
import { affordable, loanPlan, pastAverage, pulls, runHome, STANDARD_URL, within, type HomeField, type HomeRules, type HomeTax } from '../../../../shared/homes/rentOrBuy.js';
import { allRead, figuresIn, wasSaid, type HowSaid } from '../../../../shared/homes/said.js';
import { EXAMPLE_PRICE, FILLED, guess, hasExample, startFrom } from '../../../../shared/homes/start.js';
import { about, answerWords, FIELD_WORDS, fieldValue, money, needsRate, percent, pullWords, rateWords, stayWords, tippingWords, yearsWords } from '../../../../shared/homes/words.js';
import { findCity, inCanada, usStateName, usStateOf } from '../../lib/geo/cities.js';
import { countryInAnyLanguage } from '../trip/languages.js';
import { countryCodeOf, countryName, currencyOfCountry } from '../trip/place.js';
import { pastPrices, rentsReady, rentTable, FHFA_PAGE, HUD_PAGE } from './homeTables.js';
import { failureReason } from './http.js';
import type { ChatTool, ToolContext, ToolExecResult } from './types.js';

/** The figures the model may pass on, and how each may have been said. */
const FROM_ARGS: readonly [arg: string, field: HomeField, how: HowSaid][] = [
  ['price', 'price', { large: true }],
  ['deposit_percent', 'depositPct', {}],
  ['rate', 'rate', {}],
  ['loan_years', 'years', { time: true }],
  ['property_tax_percent', 'taxPct', {}],
  ['insurance_a_year', 'insurance', { year: true }],
  ['building_fees_a_month', 'dues', { month: true }],
  ['rent', 'rent', { month: true }],
  ['extra_a_month', 'extra', { month: true }],
  ['stay_years', 'stay', { time: true }]
];

const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/[\u0000-\u001f<>]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const figure = (v: unknown): number | undefined => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /\d/.test(v) ? Number(v.replace(/[^\d.-]/g, '')) : NaN;
  return Number.isFinite(n) && n >= 0 && n <= 1e10 ? n : undefined;
};
const slug = (s: string): string => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

interface Where {
  country: string;
  state?: string;
  city?: string;
  /** As it is written on the card. */
  name?: string;
  /** Their words name no country and no place in the list: it was taken to be in the country they are in. */
  assumed?: true;
}
/** A country by its name in any language, or by its two letters. "UK" is what people write for GB. */
const countryOf = (words: string | undefined): string | undefined => {
  const cc = words ? countryCodeOf(words) ?? countryInAnyLanguage(words) ?? (/^[A-Za-z]{2}$/.test(words) ? words.toUpperCase() : undefined) : undefined;
  return cc && currencyOfCountry(cc) ? cc : undefined;
};
const inState = (state: string, city?: string): Where => ({ country: 'US', state, ...(city ? { city } : {}), name: city ? `${city}, ${usStateName(state)}` : usStateName(state) });

/** Where a place is by its own words. Undefined when they do not say. */
const placed = (said: string, code: string | undefined): Where | undefined => {
  const parts = said.split(',').map((s) => s.trim()).filter(Boolean);
  const last = parts.length > 1 ? parts[parts.length - 1] : undefined;
  // "Berlin, DE" and "Toronto, CA": two letters that are a state as well as the country of a well-known city.
  const known = last && /^[A-Za-z]{2}$/.test(last) ? findCity(parts[0])?.city : undefined;
  if (known && known.countryCode === last!.toUpperCase() && (!code || code === known.countryCode)) return { country: known.countryCode, name: said };
  if (!code && inCanada(last ?? said)) return { country: 'CA', name: said };
  const state = usStateOf(last ?? said);
  const city = findCity(said)?.city;
  if (city && (!code || city.countryCode === code) && (!state || city.state === state || city.countryCode !== 'US')) {
    return city.state ? inState(city.state, city.name) : { country: city.countryCode, city: city.name, name: said };
  }
  if (state) return inState(state, last ? parts[0] : undefined);
  const named = countryOf(last ?? said) ?? (last ? findCity(parts[0])?.city.countryCode : undefined);
  return named && !code ? { country: named, name: said } : undefined;
};

/** The country decides the money and the rules, so one that was named and cannot be read is asked for, never replaced. */
const whereIs = (args: Record<string, unknown>, ctx?: ToolContext): Where | { unread: string } => {
  const said = text(args.place, 60);
  const given = text(args.country, 40);
  // A state, a province or a large city in the country's field still says which country it is.
  const code = countryOf(given) ?? (given ? placed(given, undefined)?.country : undefined);
  const at = said && (!code || code === 'US') ? placed(said, code) : undefined;
  if (at) return at;
  if (code) return { country: code, ...(said ? { name: said } : {}) };
  if (given) return { unread: given };
  const home = ctx?.location?.country?.toUpperCase();
  const spoken = /^[a-z]{2,3}-([A-Za-z]{2})\b/.exec(ctx?.locale ?? '')?.[1]?.toUpperCase();
  const country = [home, spoken].find((c): c is string => Boolean(c && currencyOfCountry(c))) ?? 'US';
  // Where they are, when nothing was named: the state is enough for the price table.
  const here = !said && country === 'US' && home === 'US' ? usStateOf(ctx?.location?.region) : undefined;
  return { country, ...(here ? { state: here } : {}), ...(said ? { name: `${said}, ${countryName(country) ?? country}`, assumed: true as const } : {}) };
};

const STATUS: Record<string, HomeTax['status']> = { single: 'single', joint: 'joint', married: 'joint', head: 'head', head_of_household: 'head' };
const FEDERAL = [10, 12, 22, 24, 32, 35, 37];

const DESCRIPTION =
  'Whether renting or buying a home costs less, worked out year by year on the card: loan, deposit, tax, upkeep, fees, rent, and what the deposit could earn instead. It shows the first year buying comes out ahead and which assumptions decide it, and the person can drag every figure. Also answers "what house can I afford on 3,000 a month" and "what does this loan cost me, and what if I pay extra". ' +
  'Use for "should I rent or buy", "is buying worth it if we stay 5 years", "how much house can I afford", "mortgage payment on 400k at 6.5%". ' +
  'Pass only figures the person wrote themselves: anything else is dropped, and the card starts from an official table or a guess it names. ' +
  'Not for finding homes or flats, not for what a certain home is worth, not for today’s mortgage rates (search the web), and not for renting a car or for other loans.';

export const makeRentOrBuyTool = (ctx?: ToolContext): ChatTool => ({
  name: 'rent_or_buy',
  description: DESCRIPTION,
  parameters: {
    type: 'object',
    properties: {
      ask: { type: 'string', enum: ['compare', 'afford', 'loan'], description: 'compare: rent against buy (default). afford: what a monthly figure or an income can pay for. loan: one loan on its own.' },
      price: { type: 'number', description: 'Home price they gave, as a full number: 480000.' },
      rent: { type: 'number', description: 'Their rent a month.' },
      deposit: { type: 'number', description: 'Deposit or savings as an amount of money.' },
      deposit_percent: { type: 'number', description: 'Deposit as a percent of the price.' },
      loan_amount: { type: 'number', description: 'For ask loan: what they borrow, when they gave that and not a home price.' },
      rate: { type: 'number', description: 'Loan rate in percent a year, only if they said one.' },
      loan_years: { type: 'number' },
      stay_years: { type: 'number', description: 'How long they expect to stay.' },
      monthly_budget: { type: 'number', description: 'What they can pay each month for a home, for afford.' },
      yearly_income: { type: 'number', description: 'Income a year before tax, for afford when they gave no monthly figure.' },
      building_fees_a_month: { type: 'number' },
      property_tax_percent: { type: 'number' },
      insurance_a_year: { type: 'number' },
      extra_a_month: { type: 'number', description: 'Extra they want to pay off the loan each month.' },
      bedrooms: { type: 'integer', minimum: 0, maximum: 4 },
      place: { type: 'string', description: 'City and state or country: "Columbus, Ohio".' },
      country: { type: 'string', description: 'Only when they name a country other than where they are.' },
      us_tax_status: { type: 'string', enum: ['single', 'joint', 'head_of_household'], description: 'Only if they said how they file US taxes and their top rate.' },
      us_top_tax_rate: { type: 'number', description: 'Their top federal tax rate in percent, only if they said it.' }
    }
  },
  execute: async (args, signal): Promise<ToolExecResult> => {
    const a = args ?? {};
    const where = whereIs(a, ctx);
    if ('unread' in where) return { content: `Ask which country the home is in: "${where.unread}" was not recognised as one. The country decides the money and the rules, so nothing was worked out yet.`, failure: 'input' };
    const { country } = where;
    const currency = currencyOfCountry(country) ?? 'USD';
    const asks: RentOrBuyArtifact['asks'] = a.ask === 'afford' || a.ask === 'loan' ? a.ask : 'compare';

    // Their own words, when this turn has them. Without any there is nothing to check against, and the card says so.
    const words = ctx?.said ?? ctx?.asked;
    const said = words === undefined ? null : figuresIn(words);
    // Numbers written out in another language are not read here: such a figure stays, marked for the person to check.
    const readAll = words === undefined || allRead(words);
    const dropped: string[] = [];
    const unsure: string[] = [];
    const theirs: HomeFigureSource = { from: 'person' };
    /** Where a figure that was passed on came from. */
    const sources = new Map<string, HomeFigureSource>();
    const sourceOf = (arg: string): HomeFigureSource => sources.get(arg) ?? FILLED;
    const take = (arg: string, label: string, how: HowSaid): number | undefined => {
      const v = figure(a[arg]);
      if (v === undefined) return undefined;
      if (said && wasSaid(v, said, how)) sources.set(arg, theirs);
      else if (said && readAll) {
        dropped.push(`${label} ${v}`);
        return undefined;
      } else if (said) unsure.push(`${label} ${v}`);
      return v;
    };

    const given = new Map<HomeField, number>();
    const fieldFrom = new Map<HomeField, HomeFigureSource>();
    for (const [arg, field, how] of FROM_ARGS) {
      const v = take(arg, FIELD_WORDS[field].label.toLowerCase(), how);
      if (v === undefined || !(v > 0 || field === 'depositPct' || field === 'rate')) continue;
      given.set(field, within(field, v));
      // The sums count whole years: two and a half are told as three, never silently.
      fieldFrom.set(field, field === 'stay' && given.get(field) !== v ? { ...sourceOf(arg), note: `You said ${yearsWords(v)}. The sums count whole years, so this is ${yearsWords(given.get(field)!)}.` } : sourceOf(arg));
    }
    const deposit = take('deposit', 'deposit', { large: true });
    const budget = take('monthly_budget', 'monthly budget', { month: true });
    const income = take('yearly_income', 'income', { year: true, large: true });

    // A loan on its own: what is borrowed stands in for the price, with nothing put down.
    const loan = asks === 'loan' ? take('loan_amount', 'loan', { large: true }) : undefined;
    if (loan !== undefined && loan > 0) {
      given.set('price', within('price', loan));
      given.set('depositPct', 0);
      for (const f of ['price', 'depositPct'] as const) fieldFrom.set(f, sourceOf('loan_amount'));
    }
    const price = given.get('price');
    if (!hasExample(currency) && (asks === 'afford' ? budget === undefined && income === undefined : price === undefined)) {
      return {
        content: `Ask for ${asks === 'afford' ? 'the amount a month they can pay' : asks === 'loan' ? 'the price or the loan' : 'the price of the home and their rent'} in ${currency}: there is nothing to start from yet.${dropped.length ? ` Not used, because they did not write it: ${dropped.join(', ')}.` : ''}`,
        failure: 'input'
      };
    }

    const start = startFrom(country, price ?? EXAMPLE_PRICE);
    const figures = { ...start.figures };
    const from: RentOrBuyArtifact['from'] = { ...start.from };
    for (const [field, v] of given) {
      figures[field] = v;
      from[field] = fieldFrom.get(field) ?? FILLED;
    }
    if (deposit !== undefined && !given.has('depositPct') && price !== undefined) {
      figures.depositPct = within('depositPct', Math.round((deposit / price) * 10_000) / 100);
      const filled = sourceOf('deposit').filled;
      from.depositPct = { ...sourceOf('deposit'), note: `${money(deposit, currency)} of ${money(price, currency)}${filled ? '. Filled in for you, check it' : ''}` };
    }

    // The two tables, side by side. A table that does not come costs a line, never the card.
    const missed: { what: string; why: string }[] = [];
    const orMiss = async <T>(what: string, read: () => Promise<T | null>): Promise<T | null> => {
      try {
        const got = await read();
        if (!got) missed.push({ what, why: 'nothing is listed for this place' });
        return got;
      } catch (err) {
        if (signal?.aborted) throw err;
        missed.push({ what, why: failureReason(err) });
        return null;
      }
    };
    const us = country === 'US';
    const beds = Number.isInteger(a.bedrooms) ? Math.min(4, Math.max(0, a.bedrooms as number)) : 2;
    const wantsRent = us && asks === 'compare' && !given.has('rent') && !!where.state && !!where.city && rentsReady();
    const [past, rents] = await Promise.all([
      us && asks === 'compare' ? orMiss('past home prices', () => pastPrices(where.state, signal)) : null,
      wantsRent ? orMiss('the rent table', () => rentTable(where.state!, where.city!, beds, signal)) : null
    ]);
    const average = past ? pastAverage(past, 30) ?? pastAverage(past, 20) ?? pastAverage(past, 10) : null;
    if (past && average) {
      figures.priceGrowth = Math.round(average.rate * 10) / 10;
      from.priceGrowth = { from: 'table', past: true, note: `The average from ${average.from} to ${average.to} in ${past.area}, with the general rise in prices in it. It says nothing about the next years.`, name: 'Federal Housing Finance Agency, House Price Index', url: FHFA_PAGE, asOf: past.asOf };
    }
    const listed = rents?.rents.find((r) => r.bedrooms === beds);
    if (rents && listed) {
      figures.rent = listed.rent;
      from.rent = { from: 'table', note: `A yearly benchmark for a modest ${beds === 0 ? 'studio' : `${beds} bedroom home`} in ${rents.area}, not an asking price.`, name: 'HUD USER, Fair Market Rents', url: HUD_PAGE, asOf: String(rents.year) };
    }

    // 28% is what lenders in the United States start from. Other countries have rules of their own, so there it is an example.
    const share = us ? 28 : 30;
    const monthly = budget ?? (income !== undefined ? Math.round((income * share) / 1200 / 50) * 50 : hasExample(currency) ? 2_500 : Math.round(figures.rent * 1.5));
    from.monthly =
      budget !== undefined
        ? sourceOf('monthly_budget')
        : income !== undefined
          ? guess(`${share}% of ${money(income, currency)} a year before tax, ${us ? 'a rule of thumb many US lenders start from.' : 'as an example: lenders where you live have their own rule. Put in what you can pay each month.'}`)
          : guess('An example. Put in what you can pay each month.');
    const cash = deposit ?? Math.round((figures.price * figures.depositPct) / 100);
    from.cash = deposit !== undefined ? sourceOf('deposit') : guess('An example. Put in what you have saved.');

    const now = new Date();
    // From the autumn on, the first year of owning is the next one.
    const startYear = now.getUTCMonth() >= 8 ? now.getUTCFullYear() + 1 : now.getUTCFullYear();
    const status = STATUS[String(a.us_tax_status ?? '')];
    const top = take('us_top_tax_rate', 'top tax rate', {});
    const taxKnown = us && !!status && top !== undefined && FEDERAL.includes(top);
    const tax: RentOrBuyArtifact['tax'] = us ? { status: status ?? 'single', topRate: taxKnown ? top : 22, stateTax: 0, other: 0, from: startYear, on: taxKnown } : undefined;

    const d: RentOrBuyArtifact = {
      // Every figure that was given is in it: the same home at another rate is another question.
      id: [asks, country, where.name ?? '', ...[...given].map(([field, v]) => `${field}-${v}`), ...Object.entries({ deposit, budget, income, loan }).flatMap(([k, v]) => (v === undefined ? [] : [`${k}-${v}`]))].map((x) => slug(x)).filter(Boolean).join('_'),
      asks,
      ...(loan !== undefined && loan > 0 ? { loanOnly: true as const } : {}),
      currency,
      country,
      ...(countryName(country) ? { countryName: countryName(country) } : {}),
      ...(where.name ? { place: where.name } : {}),
      figures,
      monthly,
      cash,
      from,
      ...(country === 'CA' ? { halfYear: true as const } : {}),
      ...(tax ? { tax } : {}),
      ...(past ? { past } : {}),
      ...(rents ? { rents } : {}),
      ...(missed.length ? { missed } : {}),
      startYear,
      readAt: now.toISOString()
    };
    return {
      content: contentOf(d, { dropped, unsure, ...(where.assumed ? { assumed: text(a.place, 60) } : {}) }),
      artifacts: [{ type: 'rent_or_buy', data: d }],
      citations: [
        ...(past ? [{ url: FHFA_PAGE, title: `House Price Index, ${past.asOf}. Source: Federal Housing Finance Agency` }] : []),
        ...(rents ? [{ url: HUD_PAGE, title: `Fair Market Rents ${rents.year}, HUD USER` }] : []),
        ...(tax?.on ? [{ url: STANDARD_URL, title: 'IRS Revenue Procedure 2026-35: standard deduction for 2027' }] : [])
      ]
    };
  }
});

/** The figures each question turns on. The others are on the card and would only be noise here. */
const FIELDS_OF: Record<RentOrBuyArtifact['asks'], readonly HomeField[]> = {
  compare: ['price', 'rent', 'depositPct', 'rate', 'years', 'stay', 'taxPct', 'insurance', 'upkeepPct', 'dues', 'buyPct', 'sellPct', 'loanCoverPct', 'priceGrowth', 'rentGrowth', 'earn', 'costGrowth', 'extra'],
  afford: ['rate', 'years', 'taxPct', 'insurance', 'upkeepPct', 'dues', 'buyPct', 'loanCoverPct'],
  loan: ['price', 'depositPct', 'rate', 'years', 'extra']
};

interface Doubts {
  /** Left out: their words were read and do not hold it. */
  dropped: readonly string[];
  /** Kept and marked: their words could not be read well enough to tell. */
  unsure: readonly string[];
  /** The place that was named and is in no list. */
  assumed?: string;
}
/** What the model reads: the same sentences the card shows, and where every figure came from. */
const contentOf = (d: RentOrBuyArtifact, { dropped, unsure, assumed }: Doubts): string => {
  const f = d.figures;
  const rules: HomeRules = { compounding: d.halfYear ? 'half-year' : 'month', ...(d.tax?.on ? { tax: d.tax } : {}) };
  const m = (n: number): string => money(n, d.currency);
  const fields = FIELDS_OF[d.asks];
  const named = (k: HomeField): string => `${d.loanOnly && k === 'price' ? 'the loan' : FIELD_WORDS[k].label.toLowerCase()} ${fieldValue(k, f[k], d.currency)}`;
  const listed = (which: (s: HomeFigureSource, k: HomeField) => boolean): HomeField[] => fields.filter((k) => d.from[k] && which(d.from[k]!, k) && !(d.loanOnly && k === 'depositPct'));
  const theirs = listed((s) => s.from === 'person').map((k) => `${named(k)}${k === 'stay' && d.from.stay?.note ? ` (${d.from.stay.note})` : ''}`);
  // What past years did is official; that the next ones will do the same is a guess, so it is never told as an official figure.
  const tables = listed((s) => s.from === 'table' && !s.past).map((k) => `${named(k)} (${d.from[k]!.name}, ${d.from[k]!.asOf})`);
  const past = listed((s) => s.past === true).map((k) => `${named(k)} (what they did on average before: ${d.from[k]!.note} ${d.from[k]!.name}, ${d.from[k]!.asOf})`);
  const guesses = listed((s, k) => s.from === 'guess' && !s.filled && !(k === 'extra' || k === 'dues' || (k === 'loanCoverPct' && f.depositPct >= 20))).map(named);
  const noRate = d.asks === 'compare' && needsRate(d.country, d.from.rate);
  const lines: string[] = [];
  if (d.asks === 'afford') {
    const a = affordable(d.monthly, d.cash, f, rules);
    lines.push(
      `What ${m(d.monthly)} a month can pay for, with ${m(d.cash)} saved (${d.currency}). ${a ? `A home of about ${about(a.price, d.currency)}: a loan of ${m(a.loan)} after a deposit of ${m(a.deposit)} and ${m(a.fees)} of fees. The month: loan ${m(a.first.payment)}, tax, insurance, upkeep and fees ${m(a.first.total - a.first.payment)}.` : 'No home: the fees and running costs alone take more than this.'}`,
      d.from.monthly?.from === 'person' ? '' : `The monthly figure is not theirs: ${d.from.monthly?.note ?? ''}`,
      d.from.cash?.from === 'person' ? '' : 'The savings are an example: ask what they have.'
    );
  } else if (d.asks === 'loan') {
    const loan = f.price * (1 - f.depositPct / 100);
    const plan = loanPlan(loan, f.rate, f.years, 0, rules.compounding);
    const faster = f.extra > 0 ? loanPlan(loan, f.rate, f.years, f.extra, rules.compounding) : null;
    lines.push(`A loan of ${m(loan)} at ${percent(f.rate)} over ${yearsWords(f.years)} (${d.currency}): ${m(plan.payment)} a month, ${m(plan.interest)} of interest in all.${faster ? ` With ${m(f.extra)} extra a month it is paid off ${Math.floor((plan.months - faster.months) / 12)} years and ${(plan.months - faster.months) % 12} months sooner and saves ${m(plan.interest - faster.interest)} of interest.` : ''}`);
  } else {
    const run = runHome(f, rules);
    const now = { ahead: run.years[f.stay - 1].ahead, year: run.ahead };
    const top = pulls(f, rules).filter((p) => d.from[p.field]?.from !== 'person').slice(0, 3);
    lines.push(
      ...(noRate
        ? [
            `Rent or buy (${d.currency}). ${rateWords(f, rules)}`,
            `They gave no loan rate, and the ${percent(f.rate)} the card starts from stands for no country: name no year in which buying comes out ahead, and ask for the rate a lender offers them in ${d.countryName ?? 'their country'}, and for what taxes and fees come to there.`
          ]
        : [
            `Rent or buy, year by year (${d.currency}). ${answerWords(run)} ${stayWords(run, f.stay, d.currency)}`,
            `First month: rent ${m(f.rent)}, owning ${m(run.first.total)} (loan payment ${m(run.first.payment)}). Needed on the day: ${m(run.upfront)}.`,
            `What moves the answer most: ${top.map((p) => pullWords(p, now, f.stay, d.currency)).join(' ')}`,
            top[0] ? tippingWords(f, rules, top[0].field) ?? '' : ''
          ])
    );
  }
  const missing = (['price', 'rent'] as const).filter((k) => d.from[k]?.from !== 'person' && !d.from[k]?.filled).map((k) => (k === 'price' ? 'the price' : 'their rent'));
  lines.push(
    assumed ? `"${assumed}" is not in the list of larger cities, so this is worked out for ${d.countryName ?? d.country}. If the home is elsewhere, ask for the country.` : '',
    `They said: ${[d.asks === 'afford' && d.from.monthly?.from === 'person' ? `${m(d.monthly)} a month` : '', d.asks === 'afford' && d.from.cash?.from === 'person' ? `${m(d.cash)} saved` : '', ...theirs].filter(Boolean).join(', ') || 'none of the figures'}.`,
    unsure.length ? `Used as you passed them, but not found in their words: ${unsure.join(', ')}. The card marks them as filled in: ask if they are right.` : '',
    tables.length ? `From official tables: ${tables.join('; ')}.` : '',
    past.length ? `A guess for the years ahead, set to the past: ${past.join('; ')}. Nobody knows the next years: never say an office expects this.` : '',
    guesses.length ? `Starting guesses, not facts: ${guesses.join(', ')}.` : '',
    d.missed?.length ? `Could not be read just now: ${d.missed.map((x) => `${x.what} (${x.why})`).join(', ')}.` : '',
    dropped.length ? `Not used, because they did not write it themselves: ${dropped.join(', ')}. Do not claim it was. They can type it on the card.` : '',
    d.asks === 'compare' && missing.length ? `Ask for ${missing.join(' and ')}: without it this is only an example.` : '',
    'Answer in one or two sentences: the result, and the guess that matters most. It is an estimate, not advice: do not tell them to buy or to rent, and add no figure of your own.'
  );
  return lines.filter(Boolean).join('\n');
};
