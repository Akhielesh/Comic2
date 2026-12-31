// The figures a rent or buy card starts from when nobody gave one. They are guesses to change and are always shown as such:
// no source stands behind them, so each says what to look up instead.

import type { HomeFigureSource } from '../../apiTypes.js';
import { type HomeField, type HomeInputs, within } from './rentOrBuy.js';

export const guess = (note: string): HomeFigureSource => ({ from: 'guess', note });
/** A figure the model passed on that could not be found in the person's own words. */
export const FILLED: HomeFigureSource = { from: 'guess', filled: true, note: 'Filled in for you. Check it.' };

/** Countries whose money is about the size of a dollar: an example price in it makes sense. */
const LIKE_A_DOLLAR = new Set(['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'NZD', 'CHF', 'SGD']);
export const hasExample = (currency: string): boolean => LIKE_A_DOLLAR.has(currency);
export const EXAMPLE_PRICE = 400_000;

const nice = (n: number, to: number): number => Math.max(to, Math.round(n / to) * to);
/** Round to the size of the money: 5% of a price in yen is not a figure to the last yen. */
const step = (n: number): number => (n >= 100_000 ? 1_000 : n >= 10_000 ? 100 : 50);

export interface StartingPoint {
  figures: HomeInputs;
  from: Partial<Record<HomeField, HomeFigureSource>>;
}
export const startFrom = (country: string | undefined, price: number): StartingPoint => {
  const us = country === 'US';
  // Council tax is paid by whoever lives in the home, tenant or owner: it is the same on both sides.
  const uk = country === 'GB';
  const rent = price * 0.005;
  const insurance = price * (us ? 0.005 : 0.002);
  return {
    figures: {
      price,
      depositPct: 20,
      rate: us ? 6.5 : 5,
      years: us ? 30 : 25,
      taxPct: us ? 1.1 : uk ? 0 : 0.5,
      insurance: nice(insurance, step(insurance)),
      upkeepPct: 1,
      dues: 0,
      buyPct: us ? 3 : 4,
      sellPct: us ? 6 : 3,
      loanCoverPct: us ? 0.6 : 0,
      rent: nice(rent, step(rent)),
      rentGrowth: 3,
      priceGrowth: 3,
      earn: 5,
      costGrowth: 2.5,
      extra: 0,
      stay: 7
    },
    from: {
      price: guess('An example. Put in the price of the home you have in mind.'),
      depositPct: guess('A fifth of the price is common, and many people put down less.'),
      rate: guess(us ? 'Put in the rate a lender offers you.' : 'Rates differ a lot by country. Put in the one a lender offers you.'),
      years: guess('A common length.'),
      taxPct: guess(uk ? 'Council tax is left out: whoever lives in the home pays it, rented or owned.' : 'It differs a lot by place. The listing or the tax office has the figure.'),
      insurance: guess('Ask for a quote. Homes near floods, fire or storms cost far more.'),
      upkeepPct: guess('A common rule of thumb: 1% of the value a year.'),
      dues: guess('Many flats have them, and the listing says how much.'),
      buyPct: guess(us ? 'Fees and taxes on the day differ by place. A lender lists them.' : 'Taxes, notary and agent come to 2% in some countries and over 10% in others. Look up yours.'),
      sellPct: guess('Agents and fees. Ask what is usual where you live.'),
      loanCoverPct: guess('Asked for by many lenders when the deposit is under 20%.'),
      rent: guess('Worked from the price, not from your market. Put in what you pay.'),
      rentGrowth: guess('Look at how your own rent has moved.'),
      priceGrowth: guess('Nobody knows it. Move it to see how much it matters.'),
      earn: guess('What the deposit could earn if you did not buy, after tax.'),
      costGrowth: guess('Close to how prices in general have moved.'),
      extra: guess('What you would add to pay the loan off sooner.'),
      stay: guess('Put in how long you expect to stay.')
    }
  };
};

/** A card's figures, all of them there and inside their limits: one that was saved long ago may lack some or hold half a year. */
export const soundFigures = (raw: Partial<HomeInputs> | undefined, country: string | undefined): HomeInputs => {
  const known = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  const start = startFrom(country, known(raw?.price) ? raw.price : EXAMPLE_PRICE).figures;
  return Object.fromEntries((Object.keys(start) as HomeField[]).map((k) => [k, within(k, known(raw?.[k]) ? raw[k] : start[k])])) as unknown as HomeInputs;
};
