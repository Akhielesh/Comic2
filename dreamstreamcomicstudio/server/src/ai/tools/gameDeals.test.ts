import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameDealsArtifact } from '../../../../apiTypes.js';
import { __resetHostPace } from '../../lib/hostPace.js';
import { __resetProviderUsage } from '../../lib/providerUsage.js';
import { DEALS, deal, LOOKUP, NAMES, STORES } from './__fixtures__/gamePrices.js';
import { makeGameDealsTool } from './gameDeals.js';
import { __resetGamePrices, artOf, dealUrl, nearGames, otherWriting, pickGame, readDeals, readLookup, readStores, titleFit } from './gamePrices.js';

let sent: URL[] = [];
let answers: Record<string, unknown> = {};
const reply = (u: URL): Response => {
  const key = Object.keys(answers).find((k) => decodeURIComponent(u.href.replace(/\+/g, ' ')).includes(k));
  const v = key === undefined ? [] : answers[key];
  if (v instanceof Response) return v.clone();
  return new Response(typeof v === 'string' ? v : JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } });
};
beforeEach(() => {
  __resetGamePrices();
  __resetHostPace();
  // A test in which the list is down must not leave it resting for the next one.
  __resetProviderUsage();
  sent = [];
  answers = { '/stores': STORES, 'deals?title=Lantern Keep 2': [], 'deals?title=Lantern Keep II': DEALS.slice(0, 4), 'deals?title=Salt Harbor': DEALS.slice(4), '/deals?': DEALS, 'games?ids=': LOOKUP, 'games?title=': [] };
  vi.stubGlobal('fetch', vi.fn(async (input: unknown) => {
    const u = new URL(String(input));
    sent.push(u);
    return reply(u);
  }));
});
afterEach(() => vi.unstubAllGlobals());

const run = async (args: Record<string, unknown>, said = '') => {
  const out = await makeGameDealsTool({ said }).execute(args, new AbortController().signal);
  return { out, data: out.artifacts?.[0]?.data as GameDealsArtifact };
};

describe('reading the price list', () => {
  const stores = readStores(STORES);
  it('puts the stores of a game together, cheapest first, without closed ones', () => {
    const [game] = readDeals(DEALS, stores);
    expect(game.stores.map((s) => [s.store, s.price, s.full])).toEqual([['Fanatical', 12.74, 29.99], ['Steam', 14.99, 29.99]]);
    expect(game).toMatchObject({ players: { percent: 91, count: 18_234, words: 'Very Positive' }, critics: { score: 88, url: 'https://www.metacritic.com/game/lantern-keep-ii/' }, released: '2024-05-07' });
  });
  it('leaves out ratings nobody gave and dates it does not know', () => {
    const ost = readDeals(DEALS, stores).find((g) => g.id === '1002')!;
    expect(ost.players).toBeUndefined();
    expect(ost.critics).toBeUndefined();
    expect(ost.released).toBeUndefined();
  });
  it('reads the lowest price ever with its day', () => {
    const all = readLookup(LOOKUP, stores);
    expect(all.get('1001')!.lowest).toEqual({ price: 11.99, on: '2024-11-20' });
    expect(all.get('1003')!.lowest).toEqual({ price: 0 });
  });
  it('survives rows of another shape and refuses an answer that is none', () => {
    expect(readDeals([null, 4, {}, { gameID: 'x', title: 'No' }, deal({ salePrice: 'soon' }), deal({ dealID: 'a b' })], stores)).toEqual([]);
    expect(() => readDeals({ error: 'busy' }, stores)).toThrow();
    expect(() => readLookup([], stores)).toThrow();
    expect(readLookup({ '5': { info: {} }, x: 1 }, stores).size).toBe(0);
    expect(readStores('no').size).toBe(0);
  });
  it('shows a store it has no name for without inventing one', () => {
    expect(readDeals([deal({ storeID: '77' })], stores)[0].stores[0].store).toBeUndefined();
  });
  it('links through its own redirect only, and shows pictures from stores only', () => {
    expect(dealUrl('ab%2BcD1x%3D')).toBe('https://www.cheapshark.com/redirect?dealID=ab%2BcD1x%3D');
    expect(dealUrl('ab+cD1x=')).toBe('https://www.cheapshark.com/redirect?dealID=ab%2BcD1x%3D');
    expect(dealUrl('"><script>')).toBeUndefined();
    expect(artOf('http://evil.example/x.jpg')).toBeUndefined();
    expect(artOf('https://steamstatic.com.evil.example/x.jpg')).toBeUndefined();
    expect(artOf('/img/x.jpg')).toBe('https://www.cheapshark.com/img/x.jpg');
  });
});

describe('finding the game that was meant', () => {
  it('takes numbers and extras seriously', () => {
    expect(titleFit('Hades 2', 'Hades II')).toBe(1);
    expect(titleFit('Hades', 'Hades II')).toBe(0);
    expect(titleFit('Hades II', 'Hades')).toBe(0);
    expect(titleFit("Baldur's Gate 3", 'Baldurs Gate 3')).toBe(1);
    expect(titleFit('The Witcher 3', 'The Witcher 3: Wild Hunt')).toBeGreaterThan(titleFit('The Witcher 3', 'The Witcher 3: Wild Hunt Soundtrack'));
    expect(titleFit('Celeste', 'Celestial Command')).toBe(0);
    expect(pickGame('Lantern Keep 2', [{ title: 'Lantern Keep II Soundtrack' }, { title: 'Lantern Keep II' }])?.title).toBe('Lantern Keep II');
    expect(pickGame('Lantern', [{ title: 'Other' }])).toBeUndefined();
  });
  const pick = (asked: string, titles: string[]) => pickGame(asked, titles.map((title) => ({ title })))?.title;
  it('never takes another game, or an add-on, for the one that was named', () => {
    expect(pick('Minecraft', ['Minecraft Dungeons', 'Minecraft Legends'])).toBeUndefined();
    expect(pick('Minecraft', ['Minecraft Dungeons'])).toBeUndefined();
    expect(pick('Cyberpunk 2077', ['Cyberpunk 2077: Phantom Liberty'])).toBeUndefined();
    expect(pick('Portal', ['Portal Knights'])).toBeUndefined();
    expect(pick('Doom', ['DOOM Eternal'])).toBeUndefined();
    expect(pick('Elden Ring', ['ELDEN RING NIGHTREIGN', 'ELDEN RING Shadow of the Erdtree'])).toBeUndefined();
    expect(pick('Hades', ['Hades Original Soundtrack'])).toBeUndefined();
    expect(pick('Elden Ring', ['ELDEN RING NIGHTREIGN', 'ELDEN RING'])).toBe('ELDEN RING');
  });
  it('takes an edition of it, and a longer title only when it can be no other', () => {
    expect(pick('Control', ['Control Ultimate Edition', 'Control Craft'])).toBe('Control Ultimate Edition');
    expect(pick('Divinity Original Sin 2', ['Divinity: Original Sin 2 - Definitive Edition'])).toBe('Divinity: Original Sin 2 - Definitive Edition');
    expect(pick('The Witcher 3', ['The Witcher 3: Wild Hunt - Complete Edition', 'The Witcher 3: Wild Hunt'])).toBe('The Witcher 3: Wild Hunt');
    expect(pick('Civilization 6', ["Sid Meier's Civilization VI: Rise and Fall", "Sid Meier's Civilization VI"])).toBe("Sid Meier's Civilization VI");
    expect(pick('Final Fantasy 7', ['FINAL FANTASY VII REMAKE', 'FINAL FANTASY VII REBIRTH'])).toBeUndefined();
  });
  it('offers the games with a name like it', () => {
    const list = ['Minecraft Dungeons', 'Minecraft Dungeons Soundtrack', 'Minecraft Legends', 'Mine'].map((title, i) => ({ id: String(i), title }));
    expect(nearGames('Minecraft', list).map((g) => g.title)).toEqual(['Minecraft Dungeons', 'Minecraft Legends']);
  });
  it('knows another way to write a number', () => {
    expect(otherWriting('Hades 2')).toBe('Hades II');
    expect(otherWriting('Hades II')).toBe('Hades 2');
    expect(otherWriting('Celeste')).toBeUndefined();
  });
});

describe('find_game_deals', () => {
  it('answers for a named game with every store and the lowest price ever', async () => {
    const { out, data } = await run({ games: ['Lantern Keep 2'] }, 'is lantern keep 2 cheap right now?');
    expect(data).toMatchObject({ asks: 'games', state: 'read', games: [{ id: '1001', lowest: { price: 11.99 }, players: { percent: 91 } }] });
    expect(data.games[0].stores).toHaveLength(3);
    expect(data.picked).toBeUndefined();
    expect(out.content).toContain('$12.74 at Fanatical, 57% off $29.99; lowest ever $11.99 on 20 November 2024');
    expect(out.content).toContain('Never predict a sale');
    // Another writing of the title, then one question for the lowest price.
    expect(sent.map((u) => u.pathname + u.search)).toHaveLength(4);
  });
  it('says which titles it does not have, and which are its own picks', async () => {
    const { out, data } = await run({ games: ['Salt Harbor', 'Nowhere Game'], max_price: 20 }, 'good co-op games under 20');
    expect(data).toMatchObject({ missing: ['Nowhere Game'], picked: true, most: 20 });
    expect(out.content).toContain('Not in this list');
    expect(out.content).toContain('say that they are your picks');
    expect(out.content).toContain('It is free right now');
  });
  it('looks for the very title before it takes a longer one from the deals', async () => {
    const other = deal({ gameID: '7001', title: 'Quiet Harbor Racing', dealID: 'zzzzzz1' });
    const own = { gameID: '7000', external: 'Quiet Harbor', thumb: '' };
    answers = { ...answers, 'deals?title=Quiet': [other], 'games?title=Quiet': [{ gameID: '7001', external: 'Quiet Harbor Racing' }, own], 'games?ids=7000': { 7000: { info: { title: 'Quiet Harbor' }, cheapestPriceEver: { price: '4.99', date: 1_700_000_000 }, deals: [{ storeID: '1', dealID: 'yyyyyy1', price: '9.99', retailPrice: '19.99' }] } } };
    answers = { 'deals?title=Quiet': answers['deals?title=Quiet'], 'games?title=Quiet': answers['games?title=Quiet'], 'games?ids=7000': answers['games?ids=7000'], ...answers };
    const { data } = await run({ games: ['Quiet Harbor'] });
    expect(data.games).toMatchObject([{ id: '7000', title: 'Quiet Harbor', stores: [{ price: 9.99 }] }]);
    expect(data.games[0].asked).toBeUndefined();
  });
  it('says so when it has another edition, and offers other games instead of taking one', async () => {
    const only = (title: string, id: string) => [deal({ gameID: id, title, dealID: `x${id}xxx` })];
    answers = { 'deals?title=Beacon': only('Beacon Ultimate Edition', '7100'), 'deals?title=Blockland': only('Blockland Dungeons', '7200'), ...answers };
    const { out, data } = await run({ games: ['Beacon', 'Blockland'] });
    expect(data.games).toMatchObject([{ title: 'Beacon Ultimate Edition', asked: 'Beacon' }]);
    expect(data).toMatchObject({ missing: ['Blockland'], near: [{ asked: 'Blockland', games: [{ id: '7200', title: 'Blockland Dungeons' }] }] });
    expect(out.content).toContain('They asked for "Beacon". What the list has for it is "Beacon Ultimate Edition"');
    expect(out.content).toContain('Never give their price for it');
    const { out: none } = await run({ games: ['Blockland'] });
    expect(none).toMatchObject({ failure: 'empty', content: expect.stringContaining('Blockland Dungeons') });
  });
  it('orders a sale the way it was asked for, and tells the card', async () => {
    const at = async (sort?: string) => {
      const { data } = await run({ ...(sort ? { sort } : {}) });
      return [data.order, data.games.map((g) => g.stores[0]?.price)] as const;
    };
    const [cheap, prices] = await at('cheapest');
    expect(cheap).toBe('cheap');
    expect(prices).toEqual([...prices].sort((a, b) => (a ?? 0) - (b ?? 0)));
    expect((await at('biggest_cut'))[0]).toBe('cut');
    expect((await at())[0]).toBe('liked');
  });
  it('calls no price the lowest when the store names did not come', async () => {
    answers['/stores'] = { error: 'busy' };
    const { out, data } = await run({ games: ['Lantern Keep II'] });
    expect(data).toMatchObject({ state: 'part', why: expect.stringContaining('may be from a store that has closed') });
    expect(out.content).not.toMatch(/lowest price on record\. It has never|lowest price ever/);
    expect(out.notice?.level).toBe('warn');
  });
  it('finds a game that is in no deal list by its name', async () => {
    answers = { '/stores': STORES, 'deals?title=': [], 'games?title=': NAMES, 'games?ids=': {} };
    const { data } = await run({ games: ['Paper Moons'] });
    expect(data).toMatchObject({ state: 'part', games: [{ id: '1009', title: 'Paper Moons', stores: [] }] });
  });
  it('shows what is on sale within the limits', async () => {
    const { data } = await run({ max_price: 15, min_rating: 80 });
    expect(data).toMatchObject({ asks: 'sale', most: 15, rating: 80 });
    expect(data.games.map((g) => g.id)).toEqual(['1001']);
    const q = sent.find((u) => u.pathname.endsWith('/deals'))!.searchParams;
    expect([q.get('upperPrice'), q.get('steamRating'), q.get('onSale'), q.get('pageSize')]).toEqual(['15', '80', '1', '60']);
  });
  it('keeps the prices when the lowest ever does not come, and says so', async () => {
    answers['games?ids='] = new Response('busy', { status: 429 });
    const { out, data } = await run({ games: ['Lantern Keep II'] });
    expect(data.state).toBe('part');
    expect(data.why).toContain('lowest prices on record');
    expect(data.games[0].stores).toHaveLength(2);
    expect(out.content).toContain('lowest ever not listed');
    expect(out.notice?.level).toBe('warn');
  });
  it('says the list is down instead of answering from memory', async () => {
    answers = { cheapshark: new Response('no', { status: 503 }) };
    const { out } = await run({ games: ['Lantern Keep II'] });
    expect(out.failure).toBe('provider');
    expect(out.artifacts).toBeUndefined();
    __resetGamePrices();
    expect((await run({})).out.failure).toBe('provider');
  });
  it('is no answer when nothing is found or nothing fits', async () => {
    expect((await run({ games: ['Nowhere Game'] })).out.failure).toBe('empty');
    answers['/deals?'] = [];
    expect((await run({ max_price: 1 })).out.failure).toBe('empty');
  });
  it('asks again for a list with one question, and is told no target', async () => {
    const { data } = await run({ ids: ['1003', '1001', 'x'] });
    expect(data.games.map((g) => g.id)).toEqual(['1003', '1001']);
    expect(sent.map((u) => decodeURIComponent(u.search))).toEqual(['', '?ids=1001,1003']);
  });
  it('opens their own list without asking anyone', async () => {
    const { out, data } = await run({ mine: true });
    expect(data).toMatchObject({ asks: 'mine', games: [] });
    expect(sent).toHaveLength(0);
    expect(out.content).toContain('you cannot see it');
  });
  it('asks once for the same thing within a quarter of an hour', async () => {
    await run({ ids: ['1001'] });
    const calls = sent.length;
    await run({ ids: ['1001'] });
    expect(sent).toHaveLength(calls);
  });
});
