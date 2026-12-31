// Sample homes for the gallery: a made-up place with made-up past prices, and round figures nobody gave. The sums on the
// card are the real ones, run from these.
import React from 'react';
import type { HomeFigureSource, HomePastPrices, RentOrBuyArtifact } from '../../../apiTypes';
import { startFrom } from '../../../shared/homes/start';
import { RentOrBuyCard } from '../artifacts/RentOrBuyCard';

const thisYear = new Date().getFullYear();
const readAt = new Date(Date.now() - 3 * 60_000).toISOString();
const theirs: HomeFigureSource = { from: 'person' };

/** Fifty years of a made-up index: slow growth with two booms and one long fall, so past stretches differ. */
const past: HomePastPrices = (() => {
  const years: HomePastPrices['years'] = [];
  let index = 100;
  for (let i = 0; i <= 50; i += 1) {
    years.push({ year: thisYear - 1 - 50 + i, index: Math.round(index * 10) / 10 });
    index *= 1 + 0.034 + 0.03 * Math.sin(i / 3.1) + (i >= 31 && i <= 35 ? -0.055 : 0);
  }
  return { area: 'Sample State', years, asOf: `end of ${thisYear - 1}`, url: 'https://www.fhfa.gov/data/hpi', readAt };
})();

const start = startFrom('US', 480_000);
const compare: RentOrBuyArtifact = {
  id: 'sample-homes', asks: 'compare', currency: 'USD', country: 'US', countryName: 'United States', place: 'Sample City',
  figures: { ...start.figures, rent: 2_600, rate: 6.4, priceGrowth: 3.6, stay: 8 },
  monthly: 3_000, cash: 96_000,
  from: {
    ...start.from, price: theirs, rent: theirs, depositPct: theirs, rate: theirs, stay: theirs,
    priceGrowth: { from: 'table', past: true, note: `The average from ${thisYear - 31} to ${thisYear - 1} in Sample State, with the general rise in prices in it. It says nothing about the next years.`, name: 'Sample index', asOf: `end of ${thisYear - 1}` },
    monthly: { from: 'guess', note: 'An example. Put in what you can pay each month.' }, cash: theirs
  },
  tax: { status: 'joint', topRate: 22, stateTax: 0, other: 0, from: thisYear, on: false },
  past, startYear: thisYear, readAt, example: true
};

const bare = startFrom('US', 400_000);
const noTables: RentOrBuyArtifact = {
  id: 'sample-homes-bare', asks: 'compare', currency: 'USD', country: 'US', countryName: 'United States', figures: bare.figures, monthly: 2_500, cash: 80_000,
  from: { ...bare.from, monthly: { from: 'guess', note: 'An example. Put in what you can pay each month.' }, cash: { from: 'guess', note: 'An example. Put in what you have saved.' } },
  tax: { status: 'single', topRate: 22, stateTax: 0, other: 0, from: thisYear, on: false },
  missed: [{ what: 'past home prices', why: 'no answer in time' }], startYear: thisYear, readAt, example: true
};

const afford: RentOrBuyArtifact = {
  ...compare, id: 'sample-homes-afford', asks: 'afford', monthly: 3_200, cash: 70_000, place: 'Sample City',
  from: { ...compare.from, monthly: theirs, cash: theirs, price: bare.from.price, rent: bare.from.rent }
};

const loan: RentOrBuyArtifact = {
  id: 'sample-homes-loan', asks: 'loan', loanOnly: true, currency: 'USD', country: 'US', countryName: 'United States',
  figures: { ...startFrom('US', 350_000).figures, depositPct: 0, rate: 6.25, extra: 300 }, monthly: 2_500, cash: 0,
  from: { ...bare.from, price: theirs, depositPct: theirs, rate: theirs, extra: theirs }, startYear: thisYear, readAt, example: true
};

/** Outside the United States, before a loan rate is given: no year is named, only the rate at which the answer turns. */
const abroad = startFrom('GB', 320_000);
const noRate: RentOrBuyArtifact = {
  id: 'sample-homes-no-rate', asks: 'compare', currency: 'GBP', country: 'GB', countryName: 'United Kingdom', place: 'Sample Town',
  figures: { ...abroad.figures, rent: 1_450, stay: 7 }, monthly: 1_800, cash: 64_000,
  from: { ...abroad.from, price: theirs, rent: theirs, stay: theirs, monthly: { from: 'guess', note: 'An example. Put in what you can pay each month.' }, cash: { from: 'guess', note: 'An example. Put in what you have saved.' } },
  startYear: thisYear, readAt, example: true
};

export const HOME_DEMOS: { title: string; type: string; category: 'Finance'; state?: true; node: React.ReactNode }[] = [
  { title: 'Rent or buy (drag how long you stay · both paths and the year they cross · what decides it)', type: 'rent_or_buy', category: 'Finance', node: <RentOrBuyCard data={compare} /> },
  { title: 'Rent or buy · what a monthly figure pays for', type: 'rent_or_buy', category: 'Finance', state: true, node: <RentOrBuyCard data={afford} /> },
  { title: 'Rent or buy · the loan on its own', type: 'rent_or_buy', category: 'Finance', state: true, node: <RentOrBuyCard data={loan} /> },
  { title: 'Rent or buy · only starting guesses, one table did not answer', type: 'rent_or_buy', category: 'Finance', state: true, node: <RentOrBuyCard data={noTables} /> },
  { title: 'Rent or buy · another country, before a loan rate is given', type: 'rent_or_buy', category: 'Finance', state: true, node: <RentOrBuyCard data={noRate} /> }
];
export const SAMPLE_HOMES = { compare, afford, loan, noTables, noRate };
