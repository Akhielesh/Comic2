import { describe, expect, it } from 'vitest';
import type { GameDeal, GameStorePrice } from '../../apiTypes';
import { blankData } from '../board/data/shapes';
import { fits, fullPrice, leadWords, orderGames, priceCeiling, sureRating, usd, verdictOf, verdictPeek, verdictShort, verdictWords } from './deals';
import { addWish, dropWish, isMet, keepSeen, lastCheck, orderWishes, setTarget, suggestTarget } from './wishes';

const shop = (price: number, full = 29.99, store = 'Shop A'): GameStorePrice => ({ store, price, full, url: `https://www.cheapshark.com/redirect?dealID=${store}${price}` });
const game = (o: Partial<GameDeal> = {}): GameDeal => ({ id: '1', title: 'Lantern Keep', stores: [shop(14.99)], lowest: { price: 11.99, on: '2024-03-14' }, ...o });

describe('how good a price is', () => {
  it('measures now between the lowest ever and the full price', () => {
    const v = verdictOf(game());
    expect(v).toMatchObject({ kind: 'sale', now: 14.99, full: 29.99, off: 50 });
    expect(v.over).toBeCloseTo(3, 6);
    expect(v.at).toBeCloseTo(3 / 18, 6);
    expect(verdictWords(game())).toBe('On sale, but it has been $11.99, in March 2024. Waiting has paid before.');
  });
  it('calls the lowest price what it is, also when the record is behind', () => {
    expect(verdictOf(game({ stores: [shop(11.99)] })).kind).toBe('lowest');
    const under = verdictOf(game({ stores: [shop(9.99)] }));
    expect(under).toMatchObject({ kind: 'lowest', over: 0, at: 0 });
    expect(verdictOf(game({ stores: [shop(12.74)] })).kind).toBe('near');
    expect(verdictWords(game({ stores: [shop(12.74)] }))).toBe('Only $0.75 above the lowest price on record, from March 2024.');
  });
  it('is not fooled by a full price or a giveaway', () => {
    expect(verdictWords(game({ stores: [shop(29.99)] }))).toBe('Not on sale now, and it has been $11.99, in March 2024. Waiting has paid before.');
    expect(verdictOf(game({ stores: [shop(29.99)], lowest: { price: 29.99 } })).kind).toBe('full');
    expect(verdictWords(game({ stores: [shop(29.99)], lowest: { price: 29.99 } }))).toBe('Not on sale now, and no lower price is on record.');
    expect(verdictWords(game({ lowest: { price: 0, on: '2023-12-20' } }))).toBe('On sale, but it was given away for free in December 2023. Waiting has paid before.');
    expect(verdictOf(game({ stores: [shop(0)] })).kind).toBe('free');
    // A dollar over a one dollar game is not close.
    expect(verdictOf(game({ stores: [shop(1.99, 9.99)], lowest: { price: 0.99 } })).kind).toBe('sale');
  });
  it('never calls a price the lowest when its store has no name and may have closed', () => {
    const { store: _name, ...nameless } = shop(9.99);
    const unnamed = game({ stores: [nameless] });
    expect(verdictOf(unnamed)).toMatchObject({ kind: 'unsure', now: 9.99 });
    expect([verdictWords(unnamed), verdictShort(verdictOf(unnamed)), verdictPeek(unnamed)].join(' ')).not.toMatch(/lowest price|free/i);
    expect(leadWords({ games: [unnamed, game()] })).toContain('none is called the lowest');
  });
  it('says what is not known', () => {
    expect(verdictWords(game({ lowest: undefined }))).toBe('50% off the full price. Its lowest price ever is not listed.');
    expect(verdictWords(game({ lowest: undefined, stores: [shop(29.99)] }))).toBe('Not on sale now. Its lowest price ever is not listed.');
    expect(verdictWords(game({ stores: [] }))).toBe('No store in this list sells it now, but it has been $11.99, in March 2024.');
    expect(verdictShort(verdictOf(game({ stores: [], lowest: undefined })))).toBe('Not sold in these stores now');
  });
  it('adds the one thing a row does not say, from what is known', () => {
    const low = { price: 9.99, on: '2024-03-14' };
    expect(verdictPeek(game({ stores: [shop(14.99)], lowest: low }))).toBe('Lantern Keep has been $9.99, in March 2024.');
    expect(verdictPeek(game({ stores: [shop(10.49)], lowest: low }))).toBe('Lantern Keep is $0.50 above its lowest, March 2024.');
    expect(verdictPeek(game({ stores: [shop(9.99)], lowest: low }))).toBe('Lantern Keep has never been cheaper in these stores.');
    expect(verdictPeek(game({ title: 'A title far too long for one line', stores: [shop(14.99)], lowest: low }))).toBe('This one has been $9.99, in March 2024.');
    expect(verdictPeek(game({ stores: [shop(14.99)], lowest: undefined }))).toBe('Lantern Keep has no lowest price listed.');
    expect(verdictPeek(game({ stores: [shop(14.99)], lowest: { price: 0 } }))).toBe('Lantern Keep was given away for free once.');
  });
  it('takes the full price most stores name, the lower of two', () => {
    expect(fullPrice([shop(5, 20), shop(6, 20), shop(7, 60)])).toBe(20);
    expect(fullPrice([shop(5, 20), shop(7, 60)])).toBe(20);
    expect(fullPrice([])).toBe(0);
    expect(verdictOf({ stores: [shop(19.95, 19.99)], lowest: { price: 5 } })).toMatchObject({ kind: 'full', off: 0 });
  });
  it('writes money plainly', () => {
    expect([usd(0), usd(0.99), usd(59.9), usd(1200)]).toEqual(['Free', '$0.99', '$59.90', '$1,200']);
  });
});

describe('filters and order', () => {
  const few = game({ id: 'few', players: { percent: 96, count: 25 }, stores: [shop(4.99)] });
  const many = game({ id: 'many', players: { percent: 93, count: 40_000 }, stores: [shop(19.99)] });
  const unrated = game({ id: 'unrated', stores: [shop(2.99)] });
  const gone = game({ id: 'gone', stores: [], players: { percent: 99, count: 90_000 } });
  it('trusts a rating with many votes over a higher one with few', () => {
    expect(sureRating(many.players)).toBeGreaterThan(sureRating(few.players));
    expect(sureRating({ percent: 100, count: 0 })).toBe(0);
    expect(orderGames([few, unrated, gone, many], 'liked').map((g) => g.id)).toEqual(['many', 'few', 'unrated', 'gone']);
    expect(orderGames([many, few, unrated, gone], 'cheap').map((g) => g.id)).toEqual(['unrated', 'few', 'many', 'gone']);
    expect(orderGames([many, few], 'low')[0].id).toBe('few');
  });
  it('lets nothing pass a limit it cannot meet', () => {
    expect(fits(few, { most: 5, rating: 90 })).toBe(true);
    expect(fits(many, { most: 5, rating: 0 })).toBe(false);
    expect(fits(unrated, { most: null, rating: 50 })).toBe(false);
    expect(fits(gone, { most: 60, rating: 0 })).toBe(false);
    expect(fits(gone, { most: null, rating: 0 })).toBe(true);
    expect(priceCeiling([few, many])).toBe(20);
    expect(priceCeiling([])).toBe(5);
  });
  it('leads with one true sentence', () => {
    const low = game({ stores: [shop(11.99)] });
    expect(leadWords({ games: [low, many] })).toBe('1 of these 2 is at the lowest price ever.');
    expect(leadWords({ games: [low, low] })).toBe('Both are at their lowest price ever.');
    expect(leadWords({ games: [many, many, many] })).toBe('Every one of these has been cheaper before.');
    // A lowest price nobody listed is never turned into "cheaper before".
    expect(leadWords({ games: [many, { ...many, lowest: undefined }] })).toBe('Both are on sale now.');
    expect(leadWords({ games: [] })).toBe('No game in the list fits this.');
  });
});

describe('the list of games someone wants', () => {
  const start = blankData('games');
  it('adds a game once, with what was seen, and changes its target', () => {
    let d = addWish(start, game(), 'w1', '2026-12-01', 12);
    d = addWish(d, game(), 'w2', '2026-12-02');
    expect(d.wishes).toHaveLength(1);
    expect(d.wishes[0]).toMatchObject({ game: '1', target: 12, seen: { price: 14.99, on: '2026-12-01', store: 'Shop A', lowest: 11.99 } });
    expect(isMet(d.wishes[0])).toBe(false);
    d = setTarget(d, '1', 14.999);
    expect(d.wishes[0].target).toBe(15);
    expect(isMet(d.wishes[0])).toBe(true);
    expect(setTarget(d, '1', undefined).wishes[0]).not.toHaveProperty('target');
    expect(dropWish(d, '1').wishes).toEqual([]);
  });
  it('never meets a target with a price from a store without a name', () => {
    const { store: _name, ...nameless } = shop(1.99);
    const d = addWish(start, game(), 'w1', '2026-12-01', 5);
    const after = keepSeen(d, { games: [game({ stores: [nameless] })] }, '2026-12-05');
    expect(after.wishes[0].seen).toMatchObject({ price: 14.99, on: '2026-12-01' });
    expect(isMet(after.wishes[0])).toBe(false);
  });
  it('writes a check beside each game and keeps the rest', () => {
    let d = addWish(addWish(start, game({ id: '2', title: 'Salt Harbor' }), 'b', '2026-12-01', 5), game(), 'a', '2026-12-01', 12);
    d = keepSeen(d, { games: [game({ stores: [shop(9.99)] })] }, '2026-12-20');
    expect(d.wishes.map((w) => [w.game, w.seen?.price, w.seen?.on])).toEqual([['1', 9.99, '2026-12-20'], ['2', 14.99, '2026-12-01']]);
    expect(orderWishes(d).map((w) => w.game)).toEqual(['1', '2']);
    expect(lastCheck(d)).toBe('2026-12-01');
    const gone = keepSeen(d, { games: [game({ stores: [] })] }, '2026-12-21');
    expect(gone.wishes[0]).toMatchObject({ gone: '2026-12-21' });
    expect(isMet(gone.wishes[0])).toBe(false);
    expect(lastCheck(start)).toBeNull();
  });
  it('suggests the lowest price ever as the first target', () => {
    expect(suggestTarget(game())).toBe(11.99);
    expect(suggestTarget(game({ lowest: undefined, stores: [shop(20)] }))).toBe(15);
    expect(suggestTarget(game({ lowest: { price: 0 }, stores: [] }))).toBeUndefined();
  });
});
