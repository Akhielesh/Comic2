// @vitest-environment node
// The whole specialist with a pretend web. The map answers in the Overpass shape with the diet tags of
// wiki.openstreetmap.org/wiki/Key:diet:*; pages, dishes and guests are made up.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyTripBoard, type DietMatch, type TripBrief, type TripPlace } from '../../../../../shared/trip/types.js';
import { __resetProviderUsage } from '../../../lib/providerUsage.js';
import { __resetOverpass } from '../../../lib/travel/overpass.js';
import { checkBoard, sourceKeysIn } from '../check.js';
import type { TripEnv, TripPatch } from '../contract.js';
import { createTripEnvs } from '../env.js';
import { foodRules } from '../../../lib/travel/diet.js';
import { dishFits, foodJob, judge, mealsOf, pick, rulesOf, type Meal } from './food.js';

const cusco: TripPlace = { key: 'cusco', name: 'Cusco', country: 'Peru', countryCode: 'PE', lat: -13.517, lng: -71.979, currency: 'PEN' };
const brief = (over: Partial<TripBrief> = {}): TripBrief => ({
  title: 'Cusco', stops: [cusco], windowFrom: '2027-05-01', windowTo: '2027-07-31', nights: 4, adults: 2, diet: ['vegetarian', 'eggless'], pace: 'steady', interests: [], mustDo: [], avoid: [], assumed: [], ...over
});
const when = { start: '2027-05-10', nights: 4 };

const GUIDE = {
  url: 'https://eats.example/vegan-cusco',
  title: 'The best vegan restaurants in Cusco',
  text: `1. Green Point
Everything on the menu is vegan. Order the quinoa risotto. Mains cost S/ 45. Guests rate it 4.7/5 (2,310 reviews). Service is slow at weekends.
2. Morning House
They make vegan pancakes without eggs. The coffee is strong.
3. Grill Palace
There are no vegan options here. The steak is famous.`
};
const LOCAL = { url: 'https://eats.example/local-cusco', title: 'Best local restaurants in Cusco', text: `1. Grill Palace\nLocals love the steak. The room is loud.` };
const search = async (q: string) => {
  const d = /vegan/.test(q) ? GUIDE : /local/.test(q) ? LOCAL : null;
  return { results: d ? [{ url: d.url, title: d.title, snippet: '' }] : [], provider: 'test', status: d ? 'ok' : 'empty' } as never;
};
const ask = async (_s: string, user: string): Promise<string> => {
  const items = user.includes('Everything on the menu is vegan')
    ? [
        { page: 1, place: 'Green Point', kind: 'dish', words: 'the quinoa risotto', quote: 'Order the quinoa risotto.' },
        { page: 1, place: 'Green Point', kind: 'price', words: 'S/ 45', quote: 'Mains cost S/ 45.' },
        { page: 1, place: 'Green Point', kind: 'rating', words: '4.7/5', quote: 'Guests rate it 4.7/5 (2,310 reviews).' },
        { page: 1, place: 'Green Point', kind: 'complaint', words: 'Service is slow at weekends', quote: 'Service is slow at weekends.' },
        { page: 1, place: 'Morning House', kind: 'liked', words: 'The coffee is strong', quote: 'The coffee is strong.' },
        { page: 1, place: 'Grill Palace', kind: 'dish', words: 'The steak', quote: 'The steak is famous.' },
        { page: 1, place: 'Grill Palace', kind: 'liked', words: 'The steak is famous', quote: 'The steak is famous.' }
      ]
    : user.includes('Locals love the steak')
      ? [
          { page: 1, place: 'Grill Palace', kind: 'dish', words: 'the steak', quote: 'Locals love the steak.' },
          { page: 1, place: 'Grill Palace', kind: 'complaint', words: 'The room is loud', quote: 'The room is loud.' }
        ]
      : [];
  return JSON.stringify({ items });
};

const eat = (id: number, name: string, tags: Record<string, string>, lat = -13.516) => ({ type: 'node', id, lat, lon: -71.977, tags: { amenity: 'restaurant', name, ...tags } });
const around = [
  eat(1, 'Green Point', { 'diet:vegan': 'only', cuisine: 'peruvian;vegan', opening_hours: 'Mo-Su 12:00-22:00', website: 'https://greenpoint.example/' }),
  eat(2, 'Herb Kitchen', { 'diet:vegan': 'yes', 'diet:vegetarian': 'only', opening_hours: 'Mo-Sa 18:00-23:00' }),
  eat(3, 'Garden Table', { 'diet:vegetarian': 'only' }),
  eat(4, 'Grill Palace', { cuisine: 'steak_house' }),
  eat(5, 'Bone House', { 'diet:vegetarian': 'no' }),
  eat(6, 'Closed Door', { 'diet:vegan': 'only', opening_hours: 'closed' }),
  eat(7, 'Plain Diner', {})
];
const far = [eat(20, 'Morning House', { amenity: 'cafe', opening_hours: 'Mo-Su 07:00-15:00' }, -13.53)];
let mapAnswer: (query: string) => Response;
let queries: string[];
const json = (elements: object[]) => new Response(JSON.stringify({ elements }));
const envFor = (b: TripBrief, find: typeof search = search): TripEnv =>
  createTripEnvs({ brief: b, when, today: '2026-12-30', ask, signal: new AbortController().signal, search: find as never, readPage: (async (url: string) => [GUIDE, LOCAL].find((d) => d.url === url)?.text ?? null) as never }).envFor('fd', new AbortController().signal);

/** The board's own gate: what it drops, and how many sources the section takes. */
const checked = (b: TripBrief, env: TripEnv, patch: TripPatch) => {
  const sources = env.book.only(sourceKeysIn(patch));
  const { dropped } = checkBoard({ ...emptyTripBoard(b, { tripId: 't', runId: 'r', asOf: '2026-12-30T00:00:00Z' }), ...patch, sources });
  return { dropped, sources: sources.length };
};

beforeEach(() => {
  __resetProviderUsage();
  __resetOverpass();
  queries = [];
  // The second query looks up names the walk around the centre did not find.
  mapAnswer = (q) => json(q.includes('->.all;') ? far : around);
  vi.stubGlobal('fetch', async (_u: string, init?: RequestInit) => {
    const q = decodeURIComponent(String(init?.body ?? '')).replace(/^data=/, '');
    queries.push(q);
    return mapAnswer(q);
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('places to eat for somebody who eats no meat and no eggs', () => {
  it('puts the surest kitchens first and says who says so', async () => {
    const env = envFor(brief());
    const { patch, note } = await foodJob.run(env);
    const by = Object.fromEntries(patch.food!.map((f) => [f.name, f]));
    expect(patch.food![0].name).toBe('Green Point');
    expect(by['Green Point']).toMatchObject({
      match: 'all', hours: 'Mo-Su 12:00-22:00', cuisine: 'Peruvian, vegan', price: { low: 45, currency: 'PEN', per: 'meal', covers: 'a main course' }, rating: { value: 4.7, outOf: 5, count: 2310 }
    });
    expect(by['Green Point'].matchWhy).toBe('OpenStreetMap: diet:vegan=only. The map has no egg-free tag; vegan food has no eggs.');
    expect(by['Green Point'].pros.map((p) => p.text)).toEqual(['To order: quinoa risotto']);
    expect(by['Green Point'].cons[0].text).toBe('Service is slow at weekends');
    expect(by['Herb Kitchen'].match).toBe('marked');
    // Said by a page, found on the map a little further out.
    expect(by['Morning House']).toMatchObject({ match: 'said', lat: -13.53, hours: 'Mo-Su 07:00-15:00' });
    expect(by['Morning House'].matchWhy).toBe('eats.example: "They make vegan pancakes without eggs"');
    expect(env.book.get(by['Morning House'].src[0])?.snippet).toContain('without eggs');
    // A vegetarian kitchen may cook with eggs.
    expect(by['Garden Table'].match).toBe('ask');
    expect(Object.keys(by)).not.toContain('Bone House');
    expect(Object.keys(by)).not.toContain('Closed Door');
    if (by['Grill Palace']) {
      expect(by['Grill Palace'].match).toBe('ask');
      expect(by['Grill Palace'].cons[0].text).toBe('There are no vegan options here.');
      expect(by['Grill Palace'].pros.some((p) => /order/i.test(p.text))).toBe(false);
    }
    expect(note).toContain('1 where everything fits');
    expect(queries).toHaveLength(2);
    for (const f of patch.food!) for (const k of f.src) expect(env.book.get(k)?.url).toMatch(/^https:/);
    expect(checked(brief(), env, patch).dropped).toEqual([]);
  });

  it('an allergy always ends with the kitchen', async () => {
    const { patch } = await foodJob.run(envFor(brief({ diet: ['vegan'], dietNote: 'severe nut allergy' })));
    const green = patch.food!.find((f) => f.name === 'Green Point')!;
    // The kitchen is vegan; nobody says a word about nuts.
    expect(green.match).toBe('ask');
    expect(green.matchWhy).toContain('Nothing about nut free: ask. Confirm with the kitchen before you order.');
    expect(patch.gaps![0].text).toContain('vegan food and food without nuts');
  });

  it('the map is down: pages still answer, and the place is marked as unchecked', async () => {
    mapAnswer = () => new Response('', { status: 504 });
    const { patch, state, note } = await foodJob.run(envFor(brief()));
    const green = patch.food!.find((f) => f.name === 'Green Point')!;
    expect(green).toMatchObject({ match: 'said', note: 'The map did not answer, so where it stands is not checked.' });
    expect(green.lat).toBeUndefined();
    expect(state).toBe('partial');
    expect(note).toContain('the map did not answer');
  });

  it('no search and no map: could not check, with a link that helps', async () => {
    mapAnswer = () => new Response('', { status: 504 });
    const out = await foodJob.run(envFor(brief(), (async () => ({ results: [], provider: 'none', status: 'error' })) as never));
    expect(out).toMatchObject({ state: 'none', note: 'Places to eat could not be checked just now.' });
    expect(out.patch.gaps![0].links[0]).toMatchObject({ label: 'Vegan restaurants on the map' });
  });

  it('everything hangs: it still ends in its own time, with what it has', async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal('fetch', (_u: string, init?: RequestInit) => new Promise((_, no) => init?.signal?.addEventListener('abort', () => no(new DOMException('aborted', 'AbortError')))));
      const from = Date.now();
      let took = 0;
      const run = foodJob.run(envFor(brief(), (() => new Promise(() => undefined)) as never)).then((r) => ((took = Date.now() - from), r));
      for (let i = 0; i < 40 && !took; i += 1) await vi.advanceTimersByTimeAsync(1_000);
      expect(took).toBeLessThan(foodJob.ms);
      expect((await run).state).toBe('none');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('places to eat without a rule', () => {
  it('starts from what people love, and says nothing about diets', async () => {
    const { patch } = await foodJob.run(envFor(brief({ diet: [] })));
    const grill = patch.food!.find((f) => f.name === 'Grill Palace')!;
    expect(grill.pros[0].text).toBe('To order: steak');
    expect(grill.cons[0].text).toBe('The room is loud');
    expect(grill.matchWhy).toBeUndefined();
    // The list is short, so the map fills it, and says that nobody was heard about these.
    expect(patch.food!.find((f) => f.name === 'Green Point')!.note).toContain('no reviews');
  });
  it('a rule we have no name for makes every kitchen one to ask', async () => {
    const { patch } = await foodJob.run(envFor(brief({ diet: [], dietNote: 'no shellfish' })));
    expect(patch.food!.every((f) => f.match === 'ask' && f.matchWhy!.includes('"no shellfish"'))).toBe(true);
  });
});

describe('food rules in their own words', () => {
  const VEGAN = { 'diet:vegan': 'only' };
  const on = (diet: TripBrief['diet'], dietNote: string, tags: Record<string, string> = VEGAN) => judge(tags, null, rulesOf({ diet, dietNote }), { dietNote })!;
  it('a second rule beside a known one is never dropped', () => {
    const nuts = on(['vegetarian'], "my daughter can't have nuts");
    expect(nuts.match).toBe('ask');
    expect(nuts.why).toBe('OpenStreetMap: diet:vegan=only. Nothing about nut free: ask. Confirm with the kitchen before you order.');
    const shellfish = on(['vegetarian'], 'no shellfish');
    expect(shellfish.match).toBe('ask');
    expect(shellfish.why).toBe('OpenStreetMap: diet:vegan=only. Nothing was checked for "no shellfish". Confirm with the kitchen before you order.');
    const both = on(['gluten-free'], 'coeliac, and allergic to shellfish', { 'diet:gluten_free': 'only' });
    expect(both.match).toBe('ask');
    expect(both.why).toContain('Nothing was checked for "allergic to shellfish".');
    const cashews = on([], 'allergic to eggs and cashews');
    expect(rulesOf({ diet: [], dietNote: 'allergic to eggs and cashews' })).toEqual(['eggless', 'nut-free']);
    expect(cashews.match).toBe('ask');
    expect(cashews.why).toContain('Nothing about nut free: ask.');
  });
  it('words a known rule speaks for, and words that allow something, change nothing', () => {
    expect(on(['vegetarian', 'eggless'], 'Vegetarian, no eggs. Dairy is fine.').match).toBe('all');
    expect(on(['vegetarian'], 'no meat, loves spicy food').match).toBe('all');
    expect(judge({ 'diet:halal': 'only' }, null, ['halal'], { dietNote: 'no pork, no alcohol' })!.match).toBe('all');
  });
  it('no dish is passed on for a rule nothing here can check', () => {
    const { open } = foodRules({ diet: ['vegetarian'], dietNote: 'no sesame' });
    expect(dishFits('garlic prawns', 'Order the garlic prawns.', [], 'ask')).toBe(false);
    expect(dishFits('sesame noodles', 'Try the vegetarian sesame noodles.', ['vegetarian'], 'ask', open)).toBe(false);
  });
  it('the board neither recommends nor praises what they cannot eat', async () => {
    const page = { ...LOCAL, text: '1. Harbour Table\nOrder the garlic prawns. The garlic prawns are heavenly. The terrace is quiet.' };
    const find = (async () => ({ results: [{ url: page.url, title: page.title, snippet: '' }], provider: 'test', status: 'ok' })) as never;
    const say = async () => JSON.stringify({ items: [
      { page: 1, place: 'Harbour Table', kind: 'dish', words: 'the garlic prawns', quote: 'Order the garlic prawns.' },
      { page: 1, place: 'Harbour Table', kind: 'liked', words: 'The garlic prawns are heavenly', quote: 'The garlic prawns are heavenly.' },
      { page: 1, place: 'Harbour Table', kind: 'liked', words: 'The terrace is quiet', quote: 'The terrace is quiet.' }
    ] });
    const env = createTripEnvs({ brief: brief({ diet: [], dietNote: 'no shellfish' }), when, today: '2026-12-30', ask: say, signal: new AbortController().signal, search: find, readPage: (async () => page.text) as never }).envFor('fd', new AbortController().signal);
    const { patch } = await foodJob.run(env);
    const one = patch.food!.find((f) => f.name === 'Harbour Table')!;
    expect(one.match).toBe('ask');
    expect(one.pros.map((p) => p.text)).toEqual(['The terrace is quiet']);
  });
  it('a need for a step-free door asks again', () => {
    expect(foodJob.key(brief({ interests: ['wheelchair access'] }), when)).not.toBe(foodJob.key(brief(), when));
  });
});

describe('a restaurant with more than one branch', () => {
  const two = (a: Record<string, string>, b: Record<string, string>) => {
    mapAnswer = () => json([eat(31, 'Green Point', { 'diet:vegan': 'only', opening_hours: 'Mo-Su 12:00-22:00', ...a }), eat(32, 'Green Point', b, -13.53)]);
  };
  it('takes the least sure branch, shows no door of one, and says so', async () => {
    two({}, {});
    const { patch } = await foodJob.run(envFor(brief({ diet: ['vegan'] })));
    const green = patch.food!.filter((f) => f.name === 'Green Point');
    expect(green).toHaveLength(1);
    // The page says it is vegan; the mark of one branch is not proof for the other.
    expect(green[0]).toMatchObject({ match: 'said', note: 'It has more than one branch in town: check which one this is about.' });
    expect(green[0].lat).toBeUndefined();
    expect(green[0].hours).toBeUndefined();
  });
});

describe('small parts', () => {
  it('an allergy in their own words adds its rule', () => {
    expect(rulesOf({ diet: ['vegetarian'], dietNote: 'allergic to peanuts' })).toEqual(['vegetarian', 'nut-free']);
    expect(rulesOf({ diet: ['vegetarian'], dietNote: 'allergic to nuts and eggs' })).toEqual(['vegetarian', 'nut-free', 'eggless']);
    expect(rulesOf({ diet: ['eggless'], dietNote: 'no eggs, dairy is fine' })).toEqual(['eggless']);
  });
  it('a dish is passed on only when it is safe to say', () => {
    expect(dishFits('mushroom omelette', 'vegetarian mushroom omelette', ['vegetarian', 'eggless'], 'said')).toBe(false);
    expect(dishFits('lentil stew', 'Try the lentil stew', ['vegetarian'], 'said')).toBe(false);
    expect(dishFits('lentil stew', 'Try the vegetarian lentil stew', ['vegetarian'], 'said')).toBe(true);
    expect(dishFits('vegan burger', 'the vegan burger', ['vegan'], 'marked')).toBe(true);
    expect(dishFits('steak', 'the steak', [], 'all')).toBe(true);
  });
  it('an allergy without a rule of its own is said out loud', () => {
    const v = judge({ 'diet:gluten_free': 'only' }, null, ['gluten-free'], { dietNote: 'allergic to shellfish' })!;
    expect(v.why).toBe('OpenStreetMap: diet:gluten_free=only. Nothing was checked for "allergic to shellfish". Confirm with the kitchen before you order.');
  });
  it('a map that says no is final', () => {
    expect(judge({ 'diet:vegan': 'no' }, null, ['vegan'], {})).toBeNull();
  });
  it('knows the time of day a place is good for', () => {
    expect([...mealsOf({ amenity: 'cafe' })]).toEqual(['breakfast', 'lunch']);
    expect([...mealsOf({ opening_hours: 'Mo-Su 18:00-02:00' })]).toEqual(['dinner']);
    expect([...mealsOf({ opening_hours: 'Tu-Su 07:30-22:00' })]).toEqual(['breakfast', 'lunch', 'dinner']);
  });
  it('a short list still covers the day, surest first, and asks fill up only what is left', () => {
    const c = (id: string, match: DietMatch, meals: Meal[], score = 1) => ({ id, verdict: { match, said: [], lead: false, against: [] }, meals: new Set(meals), score });
    const out = pick([c('d1', 'all', ['dinner'], 9), c('d2', 'all', ['dinner'], 8), c('d3', 'marked', ['dinner'], 7), c('b', 'said', ['breakfast']), c('l', 'said', ['lunch']), c('x', 'ask', ['lunch'])], 4);
    expect(out.map((x) => x.id)).toEqual(['d1', 'd2', 'b', 'l']);
    expect(pick([c('a', 'all', ['dinner']), c('x', 'ask', ['lunch'])], 4).map((x) => x.id)).toEqual(['a', 'x']);
  });
});

describe('what a page says is in the food', () => {
  const doc = { url: 'https://eats.example/x', title: 'Restaurants', text: '' };
  const named = (...lines: string[]) => ({ name: 'Pad Sample', docs: [doc], facts: [], lines: lines.map((text) => ({ text, doc })) }) as never;
  it('a kitchen with nuts in every dish is left out for a nut allergy, as if the map said no', () => {
    expect(judge({}, named('Every dish has crushed peanuts.'), ['nut-free'], {})).toBeNull();
    expect(judge({}, named('Every dish has crushed peanuts.'), ['vegetarian'], {})).toMatchObject({ match: 'ask' });
  });
  it('pork in every dish is as much for halal, and meat in every dish for a vegetarian', () => {
    for (const d of ['halal', 'kosher', 'vegetarian', 'vegan'] as const) expect(judge({}, named('Every dish is cooked with pork.'), [d], {}), d).toBeNull();
    // Some of it: told to who keeps halal, and no news to a vegetarian.
    expect(judge({ 'diet:halal': 'yes' }, named('The pork belly is great.'), ['halal'], {})!.against.map((a) => a.text)).toEqual(['The pork belly is great.']);
    expect(judge({ 'diet:vegetarian': 'yes' }, named('The pork belly is great.'), ['vegetarian'], {})).toMatchObject({ match: 'marked', against: [] });
  });
  it('one with nuts in some of it stays, and says so', () => {
    const v = judge({}, named('The nut-free menu is good.', 'The satay with peanuts is great.'), ['nut-free'], {})!;
    expect(v.match).toBe('said');
    expect(v.against.map((a) => a.text)).toEqual(['The satay with peanuts is great.']);
  });
  it('an allergy without a name on the map is read off the page as well', () => {
    const brief = { dietNote: 'one of us is vegetarian and allergic to sesame' };
    expect(judge({ 'diet:vegetarian': 'only' }, named('Every bowl is finished with sesame oil.'), ['vegetarian'], brief)).toBeNull();
    const some = judge({ 'diet:vegetarian': 'only' }, named('The tofu comes with a sesame sauce.'), ['vegetarian'], brief)!;
    expect(some).toMatchObject({ match: 'ask', against: [{ text: 'The tofu comes with a sesame sauce.' }] });
    // Nothing on the page: still one to ask, and the words say that nobody checked.
    expect(judge({ 'diet:vegetarian': 'only' }, null, ['vegetarian'], brief)).toMatchObject({ match: 'ask', why: expect.stringContaining('Nothing was checked for "allergic to sesame"'), against: [] });
    // Without a rule beside it the page counts too, and a wish is no allergy.
    expect(judge({}, named('Every bowl is finished with sesame oil.'), [], { dietNote: 'allergic to sesame' })).toBeNull();
    expect(judge({}, named('Every bowl is finished with sesame oil.'), [], { dietNote: 'no sesame please' })).toMatchObject({ match: 'ask' });
  });
  it('a food they only leave out is told as well when a page names it, and never called unchecked', () => {
    const wish = { dietNote: 'vegetarian, no sesame' };
    const line = 'Every bowl is finished with sesame oil.';
    const all = judge({ 'diet:vegetarian': 'yes' }, named(line), ['vegetarian'], wish)!;
    expect(all).toMatchObject({ match: 'ask', lead: false, against: [{ text: line }] });
    expect(all.why).toContain('A page says it cooks with sesame.');
    expect(all.why).not.toContain('Nothing was checked');
    expect(judge({}, named(line), [], { dietNote: 'no sesame please' })!.why).toBe('A page says it cooks with sesame. Ask first.');
    // Two foods, and the page speaks of one.
    expect(judge({ 'diet:vegetarian': 'yes' }, named('The tofu comes with a sesame sauce.'), ['vegetarian'], { dietNote: 'vegetarian, no sesame, no mustard' })!.why).toMatch(/A page says it cooks with sesame\. Nothing was checked for "no mustard"\./);
  });
  it('a vegan kitchen that uses garlic is one to ask for Jain food, and one the map marks as Jain is not', () => {
    const line = 'The broth uses garlic and onion.';
    expect(judge({ 'diet:vegan': 'only' }, named(line), ['jain'], {})).toMatchObject({ match: 'ask', lead: true, against: [{ text: 'The broth uses garlic and onion.' }] });
    expect(judge({ 'diet:jain': 'yes' }, named(line), ['jain'], {})).toMatchObject({ match: 'marked' });
  });
});
