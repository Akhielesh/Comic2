// @vitest-environment node
// Whose words are they? A list of hotels is one page, so every check here is about a true sentence that belongs to
// somebody else. The pages are written the way hotel lists are; no real place is described.
import { describe, expect, it } from 'vitest';
import type { TripPlace } from '../../../../shared/trip/types.js';
import type { OsmPlace } from '../../lib/travel/overpass.js';
import { SourceBook } from './book.js';
import { createPull, type PullDoc } from './pull.js';
import { bestRating, branchesOf, branchIn, factOf, joinNamed, NO_REVIEWS, onMap, ownSite, inTurns, packSources, pageMoney, PageLines, pointsOf, readPlaces, readSaid, sameName, tellingWords, townsOf, whoseInQuote } from './reviews.js';

const cusco: TripPlace = { key: 'cusco', name: 'Cusco', country: 'Peru', countryCode: 'PE', lat: -13.517, lng: -71.979, currency: 'PEN' };
const list: PullDoc = {
  url: 'https://guide.example/cusco-hotels',
  title: 'The 12 best hotels in Cusco',
  text: `1. Casa Andina Premium
Rooms from US$180 a night. Guests rate it 8.9/10 (1,204 reviews). The courtyard is calm, but breakfast gets crowded after eight.
2. La Posada
Rooms from US$40 a night. The walls are thin.
3. Tierra Viva Plaza
A friendly team and good beds. Some rooms face a loud street.`
};
const place = (id: number, name: string, lat: number, lng: number, tags = {}): OsmPlace => ({ type: 'node', id, name, names: [name], lat, lng, tags });

describe('names', () => {
  it('leaves out the kind of place and the town', () => {
    expect(tellingWords('Hotel Casa Andina Premium Cusco', 'Cusco')).toEqual(['casa', 'andina', 'premium']);
    expect(tellingWords('Hotel Cusco', 'Cusco')).toEqual(['hotel', 'cusco']);
  });
  it('knows one place by two names, and two places by nearly the same name', () => {
    expect(sameName('Casa Andina Premium Cusco', 'Hotel Casa Andina Premium', 'Cusco')).toBe(3);
    expect(sameName('Tierra Viva Plaza', 'Tierra Viva Cusco Plaza Hotel', 'Cusco')).toBe(3);
    expect(sameName('Casa Andina Premium', 'Casa Andina Standard', 'Cusco')).toBe(0);
    expect(sameName('Central Hostel', 'Hotel Central', 'Cusco')).toBe(0);
    expect(sameName('Sol', 'Sol de Oro', 'Lima')).toBe(0);
  });
  it('on the map: one is it, two apart are nobody, and the branches of a restaurant are told apart by the area a page names', () => {
    const places = [place(1, 'Casa Andina Premium', -13.516, -71.977), place(2, 'Casa Andina Standard', -13.52, -71.97), place(3, 'Green Point', -13.6, -71.9), place(4, 'Green Point', -13.515, -71.976)];
    expect(onMap('Casa Andina Premium Cusco', places, cusco)).toMatchObject({ id: 1 });
    expect(onMap('Casa Andina', places, cusco)).toBe('several');
    expect(onMap('Green Point', places, cusco)).toBe('several');
    expect(branchesOf('Green Point', places, cusco).map((p) => p.id)).toEqual([4, 3]);
    expect(branchesOf('Casa Andina', places, cusco)).toEqual([]);
    const [near, far] = [place(4, 'Green Point', -13.515, -71.976, { 'addr:suburb': 'San Blas' }), place(3, 'Green Point', -13.6, -71.9, { 'addr:street': 'Avenida El Sol' })];
    expect(branchIn([near, far], 'the San Blas quarter')).toBe(near);
    expect(branchIn([near, far], 'Avenida El Sol')).toBe(far);
    expect(branchIn([near, far], 'Cusco')).toBeNull();
    expect(branchIn([near, far], undefined)).toBeNull();
    expect(onMap('Somewhere Else', places, cusco)).toBeNull();
  });
});

describe('whose words', () => {
  it('a sentence belongs to the last place named before it, and to nobody after an entry nobody copied', () => {
    const lines = new PageLines(list, ['Casa Andina Premium', 'Tierra Viva Plaza']);
    expect(lines.ownerOf('breakfast gets crowded after eight')).toBe('Casa Andina Premium');
    expect(lines.ownerOf('The walls are thin.')).toBeNull();
    expect(lines.ownerOf('Some rooms face a loud street.')).toBe('Tierra Viva Plaza');
    expect(lines.ownerOf('not on the page at all')).toBeNull();
  });
  it('a heading without a number ends the entry too; a street under the name and "Why We Love It" do not', () => {
    const text = 'Tierra Viva Plaza\nSan Blas\nThe beds are good.\nWhy We Love It\nTea is free.\nCasa de la Abuela\nThe roof leaks.';
    const lines = new PageLines({ title: 'Where to sleep', text }, ['Tierra Viva Plaza']);
    expect(lines.ownerOf('The beds are good.')).toBe('Tierra Viva Plaza');
    expect(lines.ownerOf('Tea is free.')).toBe('Tierra Viva Plaza');
    expect(lines.ownerOf('The roof leaks.')).toBeNull();
  });
  it('a page about one hotel is about it from the first word', () => {
    const lines = new PageLines({ title: 'Tierra Viva Plaza review', text: 'The beds are good.\nNearby hotels: Other Inn Cusco\nIt has a pool.' }, ['Tierra Viva Plaza']);
    expect(lines.ownerOf('The beds are good.')).toBe('Tierra Viva Plaza');
    expect(lines.ownerOf('It has a pool.')).toBeNull();
  });
  it('a sentence with two names is settled by their order or not at all', () => {
    const same = (n: string) => n;
    expect(whoseInQuote('Alpha House costs US$90 and Beta House US$60', 'US$60', ['Alpha House', 'Beta House'], same)).toBe('Beta House');
    expect(whoseInQuote('For US$60 pick Alpha House or Beta House', 'US$60', ['Alpha House', 'Beta House'], same)).toBeNull();
    expect(whoseInQuote('It costs US$60', 'US$60', ['Alpha House'], same)).toBeUndefined();
  });
});

describe('figures', () => {
  const read = (kind: string, words: string, quote: string, thing: 'hotel' | 'restaurant' = 'hotel') => readSaid(kind, words, quote, list, thing, cusco);
  it('a price must be for a night, and not a saving or a deposit', () => {
    expect(read('price', 'US$180', 'Double rooms from US$180 a night')).toMatchObject({ money: { low: 180, currency: 'USD' }, covers: 'a double room, taxes not stated' });
    expect(read('price', 'US$180', 'The hotel was renovated for US$180 million')).toBeNull();
    expect(read('price', 'save US$20', 'You save US$20 a night')).toBeNull();
    expect(read('price', 'S/ 45', 'Mains cost S/ 45', 'restaurant')).toMatchObject({ per: 'meal', covers: 'a main course', money: { low: 45, currency: 'PEN' } });
  });
  it('stars on the door are not a guest score', () => {
    expect(read('rating', '4-star hotel', 'A 4-star hotel near the square')).toBeNull();
    expect(read('rating', '8.9/10', 'Guests rate it 8.9/10 (1,204 reviews) on Booking.com')).toMatchObject({ value: 8.9, outOf: 10, count: 1204, platform: 'Booking.com' });
    expect(read('rating', '8.9', 'Scored 8.9')).toBeNull();
  });
  it('words that are turned round in the sentence are dropped', () => {
    expect(read('liked', 'friendly staff', 'We did not find friendly staff here')).toBeNull();
    expect(read('liked', 'friendly staff', 'We found friendly staff here')).toMatchObject({ text: 'Friendly staff' });
  });
  it('a bare dollar sign is a price only when it is clear whose dollar', () => {
    const sydney = { currency: 'AUD', countryCode: 'AU' };
    expect(pageMoney('$250', 'from $250 a night', 'https://guide.example/x', sydney)).toBeNull();
    expect(pageMoney('$250', 'from $250 a night', 'https://stay.example.au/x', sydney)).toEqual({ low: 250, currency: 'AUD' });
    expect(pageMoney('$250', 'from $250 a night', 'https://guide.example/x', { currency: 'BBD', countryCode: 'BB' })).toBeNull();
    expect(pageMoney('US$250', 'from US$250 a night', 'https://guide.example/x', sydney)).toEqual({ low: 250, currency: 'USD' });
    expect(pageMoney('$90', 'from $90 a night', 'https://guide.example/x', { currency: 'COP', countryCode: 'CO' })).toEqual({ low: 90, currency: 'USD' });
  });
});

describe('reading a list', () => {
  const answer = (items: object[]) => createPull(async () => JSON.stringify({ items }), new SourceBook('t'));
  it('keeps what belongs to a place and drops what a neighbour says', async () => {
    const pull = answer([
      { page: 1, place: 'Casa Andina Premium', kind: 'price', words: 'US$180 a night', quote: 'Rooms from US$180 a night.' },
      { page: 1, place: 'Casa Andina Premium', kind: 'rating', words: '8.9/10', quote: 'Guests rate it 8.9/10 (1,204 reviews).' },
      { page: 1, place: 'Casa Andina Premium', kind: 'complaint', words: 'breakfast gets crowded after eight', quote: 'The courtyard is calm, but breakfast gets crowded after eight.' },
      // A true price, on the page, of the hotel below it.
      { page: 1, place: 'Casa Andina Premium', kind: 'price', words: 'US$40 a night', quote: 'Rooms from US$40 a night.' },
      { page: 1, place: 'Tierra Viva Plaza', kind: 'complaint', words: 'The walls are thin', quote: 'The walls are thin.' },
      { page: 1, place: 'Tierra Viva Plaza', kind: 'liked', words: 'A friendly team and good beds', quote: 'A friendly team and good beds.' },
      { page: 1, place: 'Made Up Palace', kind: 'liked', words: 'good beds', quote: 'A friendly team and good beds.' }
    ]);
    const named = await readPlaces({ pull }, [list], cusco, 'hotel');
    expect(named.map((n) => n.name)).toEqual(['Casa Andina Premium', 'Tierra Viva Plaza']);
    expect(factOf(named[0], 'price')).toMatchObject({ money: { low: 180, currency: 'USD' } });
    expect(named[0].facts.filter((f) => f.kind === 'price')).toHaveLength(1);
    expect(bestRating(named[0])).toMatchObject({ value: 8.9, count: 1204, platform: 'guide.example' });
    expect(pointsOf(named[1], 'complaint', 3)).toEqual([]);
    expect(pointsOf(named[1], 'liked', 3)[0]).toMatchObject({ text: 'A friendly team and good beds' });
    expect(named[1].lines.map((l) => l.text)).toContain('Some rooms face a loud street.');
  });
  it('joins two readings of one place', () => {
    const one = (name: string) => ({ name, facts: [], lines: [], docs: [list] });
    const out = joinNamed([one('Casa Andina Premium')], [one('Casa Andina Premium Cusco'), one('Other House')], 'Cusco');
    expect(out.map((n) => n.name)).toEqual(['Casa Andina Premium', 'Other House']);
    expect(out[0].docs).toHaveLength(1);
  });
});

describe('sources', () => {
  it('sentences of one page become one source, in its own words; other pages stay apart', () => {
    const book = new SourceBook('t');
    const at = (url: string, snippet: string) => ({ src: book.src({ url, title: 'Guide', snippet }) });
    const [price, score, other, alone] = [at('https://a.example/x', 'Rooms from US$95 a night.'), at('https://a.example/x', 'Guests rate it 8.7/10.'), at('https://b.example/y', 'Thin walls.'), { src: [] }];
    const before = [...other.src];
    packSources(book, [price, score, other, alone, undefined]);
    expect(price.src).toEqual(score.src);
    expect(book.get(price.src[0])).toMatchObject({ url: 'https://a.example/x', snippet: 'Rooms from US$95 a night. … Guests rate it 8.7/10.' });
    expect(other.src).toEqual(before);
    expect(alone.src).toEqual([]);
  });
  it('starts a new source before the words are cut off', () => {
    const book = new SourceBook('t');
    const uses = Array.from({ length: 6 }, (_, i) => ({ src: book.src({ url: 'https://a.example/x', snippet: `${'word '.repeat(25)}${i}` }) }));
    packSources(book, uses);
    for (const u of uses) expect(book.get(u.src[0])!.snippet!.endsWith('…')).toBe(false);
    expect(new Set(uses.map((u) => u.src[0])).size).toBe(3);
  });
  it('takes one from every town in turn', () => {
    expect(inTurns([['a1', 'a2', 'a3'], ['b1'], ['c1', 'c2']])).toEqual(['a1', 'b1', 'c1', 'a2', 'c2', 'a3']);
    expect(inTurns([])).toEqual([]);
  });
  it('a town visited twice is one town', () => {
    expect(townsOf([cusco, { ...cusco, key: 'lima', name: 'Lima', lat: -12, lng: -77 }, { ...cusco, key: 'cusco-2' }]).map((s) => s.key)).toEqual(['cusco', 'lima']);
  });
});

describe('links and pages', () => {
  it('only a safe address is offered as their website', () => {
    expect(ownSite({ website: 'https://patio.example/en' })).toMatchObject({ provider: 'patio.example', template: 'https://patio.example/en' });
    expect(ownSite({ website: 'http://patio.example' })).toBeNull();
    expect(ownSite({ website: 'https://patio.example/{depart}' })).toBeNull();
    expect(ownSite({})).toBeNull();
  });
  it('skips feeds by their host, not by a letter in the address', () => {
    expect(NO_REVIEWS.test('https://www.x.com/a')).toBe(true);
    expect(NO_REVIEWS.test('https://www.netflix.com/a')).toBe(false);
    expect(NO_REVIEWS.test('https://guide.example/x.com/')).toBe(false);
  });
});
