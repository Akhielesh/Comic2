import { describe, expect, it } from 'vitest';
import type { ProductItem, ProductRecalls } from '../../../../apiTypes';
import { budgetScale, budgetText, noPrice, offerNotes, peekWords, priceNote, ratingText, recallSentence, recallShort, recallState, unbroken, votesText } from './finderWords';

const item = (over: Partial<ProductItem> = {}): ProductItem => ({ id: 'a', name: 'Sample A', ids: ['gid://shopify/p/a'], offers: [], specs: [], liked: [], disliked: [], pages: [], ...over });
const quote = (text: string, site = 'tests.example') => ({ text, site, url: `https://${site}/` });
const recalls = (over: Partial<ProductRecalls>): ProductRecalls => ({ notices: [], checks: [], checkedAt: '2026-01-01T00:00:00Z', ...over });

describe('words about prices', () => {
  const now = Date.parse('2026-05-02T15:42:00');
  it('says what is true of the shops, and when they answered', () => {
    const readAt = new Date(now - 60_000).toISOString();
    expect(priceNote({ state: 'read', readAt }, now)).toMatch(/^Prices from .*3:41/);
    expect(priceNote({ state: 'old', readAt }, now)).toMatch(/^The prices were from .*3:41/);
    expect(priceNote({ state: 'down', readAt }, now)).toMatch(/not answering\. The last prices were from .*3:41/);
    expect(priceNote({ state: 'down' }, now)).toBe('The shops are not answering, so there are no prices');
    expect(priceNote({ state: 'none' }, now)).toBe('No shop in the list has these right now');
  });
  it('tells a product nobody lists from one with no offer now', () => {
    expect(noPrice(item({ ids: [] }), { state: 'read' }, 'USD')).toBe("Not in the shops' list");
    expect(noPrice(item({ ids: [], unasked: true }), { state: 'read' }, 'USD')).toBe('The shops did not answer about it');
    expect(noPrice(item(), { state: 'read' }, 'USD')).toBe('No offer right now');
    expect(noPrice(item(), { state: 'old' }, 'USD')).toBe('No price right now');
    const offer = { id: 'o', seller: 'Example Shop', url: 'https://shop.example/', price: 10, currency: 'EUR', condition: 'new' as const };
    expect(noPrice(item({ offers: [offer] }), { state: 'read' }, 'USD')).toBe('Only in another currency');
    expect(noPrice(item({ offers: [{ ...offer, currency: 'USD', condition: 'used' }] }), { state: 'read' }, 'USD')).toBe('Only used');
    expect(offerNotes(offer)).toEqual(['stock not listed']);
    expect(offerNotes({ ...offer, inStock: false, condition: 'used' })).toEqual(['used', 'out of stock']);
  });
  it('never says there are no ratings when a number is only missing', () => {
    expect(ratingText(undefined)).toBe('Not rated');
    expect(votesText({ value: 4.5, outOf: 5 })).toBe('number of ratings not listed');
    expect(votesText({ value: 4.5, outOf: 5, count: 1 })).toBe('1 rating');
  });
});

describe('words about recalls', () => {
  const notice = { id: 'cpsc:1', source: 'cpsc' as const, title: 'Sample', url: 'https://recalls.example/', why: 'sample' };
  it('a list that did not answer is never "no recall"', () => {
    expect(recallState(undefined)).toBe('unsure');
    expect(recallSentence(undefined)).toBe('The recall lists could not be checked just now.');
    expect(recallState(recalls({ checks: [{ source: 'cpsc', state: 'missed' }] }))).toBe('unsure');
    expect(recallState(recalls({ checks: [{ source: 'cpsc', state: 'ok' }] }))).toBe('none');
  });
  it('half an answer is not "no recall" either', () => {
    const half = recalls({ checks: [{ source: 'cpsc', state: 'part', why: 'only part of its list came' }] });
    expect(recallState(half)).toBe('unsure');
    expect(recallSentence(half)).toBe('Not every recall list answered in full, so this is not a full check.');
    expect(recallSentence(recalls({}))).toBe('No recall list we can ask covers this kind of thing.');
  });
  it('a notice for the brand is a maybe, one for the model is a match, whatever else failed', () => {
    expect(recallState(recalls({ notices: [{ ...notice, strength: 'brand' }] }))).toBe('close');
    const match = recalls({ notices: [{ ...notice, strength: 'exact' }], checks: [{ source: 'cpsc', state: 'missed' }] });
    expect(recallState(match)).toBe('match');
    expect(recallSentence(match)).toMatch(/names this model/);
    expect(recallShort(match)).not.toBe(recallShort(undefined));
  });
});

describe('the line a product shows on hover', () => {
  it('names the site of every quote', () => {
    expect(peekWords(item({ liked: [quote('Quiet.')], disliked: [quote('Slow.')] }))).toBe('tests.example: “Quiet.” But: “Slow.”');
    expect(peekWords(item({ liked: [quote('Quiet.')], disliked: [quote('Slow.', 'other.example')] }))).toBe('tests.example: “Quiet.”');
    expect(peekWords(item({ disliked: [quote('Slow.')] }))).toBe('tests.example did not like: “Slow.”');
    expect(peekWords(item())).toBeUndefined();
  });
  it('stays short, and shows where it was cut', () => {
    const long = peekWords(item({ liked: [quote('word '.repeat(60).trim())], disliked: [quote('Slow.')] }))!;
    expect(long.length).toBeLessThan(110);
    expect(long).toMatch(/word…”$/);
  });
});

describe('a sentence about products', () => {
  it('keeps a number with its unit and a name with its number', () => {
    const d = { needs: [{ id: 'n', label: 'Noise level', kind: 'number' as const, unit: 'dB' }], products: [item({ name: 'Sample Slim 45' }), item({ name: 'Sample Extraordinary' })] };
    expect(unbroken('The Sample Slim 45 is at 44 dB (not 46 dB). The Sample Extraordinary costs 20 less.', d)).toBe('The Sample Slim\u00a045 is at 44\u00a0dB (not 46\u00a0dB). The Sample Extraordinary costs 20 less.');
  });
});

describe('the budget line', () => {
  it('holds every price and the budget, with room at the far end for no limit', () => {
    const s = budgetScale([419, 529, 649, 879], 700)!;
    expect(s.min).toBeLessThan(419);
    expect(s.max).toBeGreaterThan(879);
    expect((s.max - s.min) / s.step).toBeGreaterThan(15);
    expect((s.max - s.min) % s.step).toBe(0);
    expect(budgetScale([419], 100)!.min).toBeLessThan(100);
  });
  it('works for one price, tiny prices and none', () => {
    const one = budgetScale([10], null)!;
    expect(one.min).toBeLessThan(10);
    expect(one.max).toBeGreaterThan(10);
    expect(one.step).toBeGreaterThanOrEqual(1);
    expect(budgetScale([0.5], null)!.min).toBe(0);
    expect(budgetScale([], 500)).toBeNull();
    expect(budgetScale([Number.NaN], null)).toBeNull();
    expect(budgetText(null, 'USD')).toBe('No limit');
    expect(budgetText(400, 'USD')).toBe('$400');
  });
});
