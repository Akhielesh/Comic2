import { describe, expect, it } from 'vitest';
import { moneyBeside } from './money';

describe('the money an amount was said in', () => {
  it.each<[string, number, string, string | undefined]>([
    ['tv under €700', 700, 'USD', 'EUR'],
    ['tv under 700€', 700, 'USD', 'EUR'],
    ['is £450 a good price', 450, 'USD', 'GBP'],
    ['laptop, 1.500 euros', 1500, 'USD', 'EUR'],
    ['laptop, 1,500 EUR', 1500, 'USD', 'EUR'],
    ['laptop under 1.5k', 1500, 'USD', undefined],
    ['laptop under $1.5k', 1500, 'EUR', 'USD'],
    ['tv under $700', 700, 'CAD', 'CAD'],
    ['tv under US$700', 700, 'USD', 'USD'],
    ['tv under 700', 700, 'EUR', undefined],
    ['a €50 stand for a tv under 700', 700, 'USD', undefined],
    ['450 quid', 450, 'EUR', 'GBP'],
    ['a kettle of 2 pounds weight under 90', 90, 'USD', undefined]
  ])('%s, %d in a %s country: %s', (text, amount, here, money) => expect(moneyBeside(text, amount, here)).toBe(money));
});
