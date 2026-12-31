import { describe, expect, it } from 'vitest';
import { sampleTripBoard } from '../../../../shared/trip/sample.js';
import { TRIP_LIMITS, type TripBoardData, type TripPrice, type TripSight, type TripStay } from '../../../../shared/trip/types.js';
import { bytesOf, checkBoard, sanePace, sanePrice } from './check.js';

const src = ['s-osm'];
const price = (more: Partial<TripPrice> = {}): TripPrice => ({ low: 100, currency: 'USD', per: 'night', basis: 'published', src, ...more });
const stay = (key: string, more: Partial<TripStay> = {}): TripStay => ({ key, name: `Hotel ${key}`, placeKey: 'lisbon', lat: 38.72, lng: -9.14, pros: [], cons: [], links: [], src, ...more });
const sight = (key: string, more: Partial<TripSight> = {}): TripSight => ({ key, name: `Sight ${key}`, placeKey: 'lisbon', lat: 38.72, lng: -9.14, pros: [], cons: [], links: [], src, ...more });
const withThese = (more: Partial<TripBoardData>): TripBoardData => ({ ...sampleTripBoard(), days: [], ...more });
const why = (b: TripBoardData) => checkBoard(b).dropped.map((d) => `${d.list} ${d.key}: ${d.why}`);

describe('a good board', () => {
  it('passes whole, with only the sources it uses, and the same again', () => {
    const board = sampleTripBoard();
    const { board: out, dropped } = checkBoard(board);
    expect(dropped).toEqual([]);
    for (const list of ['legs', 'stays', 'food', 'sights', 'events', 'moods', 'notes', 'climate', 'monthPrices', 'days', 'gaps', 'news'] as const) expect(out[list]).toHaveLength(board[list].length);
    expect(out.budget?.lines).toHaveLength(board.budget!.lines.length);
    const again = checkBoard(out);
    expect(again.dropped).toEqual([]);
    expect(again.board).toEqual(out);
  });
  it('does not change what it is given', () => {
    const board = sampleTripBoard();
    const before = structuredClone(board);
    checkBoard(board);
    expect(board).toEqual(before);
  });
});

describe('what is missing', () => {
  const names = ['Lima', 'Cusco', 'Puno', 'Arequipa', 'Ica', 'Paracas', 'Nazca', 'Trujillo'];
  const eight = (gaps: TripBoardData['gaps']) => {
    const board = withThese({ gaps, stays: [], food: [], sights: [], legs: [], events: [], notes: [], climate: [], forecast: [], news: [], photos: [], moods: [] });
    return { ...board, brief: { ...board.brief, stops: names.map((name) => ({ ...board.brief.stops[0], key: name.toLowerCase(), name })) } };
  };
  const each = (section: TripBoardData['gaps'][number]['section'], text: (name: string) => string) =>
    names.map((name) => ({ key: `${section}-${name}`, section, placeKey: name.toLowerCase(), text: text(name), links: [{ label: name, provider: 'X', template: `https://example.com/${section}/${name}` }] }));

  it('tells the same gap of eight towns once, so none is cut away', () => {
    const visa = { key: 'visa', section: 'entry' as const, text: 'No official page we read gives the visa rule of Peru.', links: [] };
    const board = checkBoard(eight([...each('stays', (n) => `Places to stay in ${n} could not be checked just now.`), ...each('food', (n) => `No place to eat in ${n} was named clearly enough to show.`), ...each('sights', (n) => `No sights with a source were found for ${n}.`), visa])).board;
    expect(board.gaps.map((g) => g.text)).toEqual([
      'Places to stay in Lima, Cusco, Puno, Arequipa, Ica, Paracas, Nazca and Trujillo could not be checked just now.',
      'No place to eat in Lima, Cusco, Puno, Arequipa, Ica, Paracas, Nazca and Trujillo was named clearly enough to show.',
      'No sights with a source were found for Lima, Cusco, Puno, Arequipa, Ica, Paracas, Nazca and Trujillo.',
      visa.text
    ]);
    expect(board.gaps[0]).not.toHaveProperty('placeKey');
    expect(board.gaps[0].links).toHaveLength(6);
    // Eight times "Hotels on the map" would not say which town each is for.
    expect(board.gaps[0].links[1]).toMatchObject({ label: 'Cusco: cusco', template: 'https://example.com/stays/Cusco' });
  });

  it('keeps some of every section when there are still too many, and says how many more there were', () => {
    const many = (section: TripBoardData['gaps'][number]['section'], n: number) => Array.from({ length: n }, (_, i) => ({ key: `${section}${i}`, section, text: `Hole ${i} of ${section}.`, links: [] }));
    const raw = [...many('ground', 14), ...many('sights', 14), ...many('entry', 5), ...many('food', 2), ...many('news', 1)];
    const { board } = checkBoard(eight(raw));
    const of = (section: string) => board.gaps.filter((g) => g.section === section).map((g) => g.text);
    expect(board.gaps.length).toBeLessThanOrEqual(18);
    expect(of('food')).toEqual(['Hole 0 of food.', 'Hole 1 of food.']);
    expect(of('news')).toEqual(['Hole 0 of news.']);
    expect(of('entry').length).toBeGreaterThanOrEqual(4);
    for (const [section, all] of [['ground', 14], ['sights', 14], ['entry', 5]] as const) {
      const kept = of(section);
      if (kept.length < all) expect(kept.at(-1), section).toMatch(new RegExp(`And ${all - kept.length} more like this (?:is|are) not listed\\.$`));
    }
    // The next check of the same board changes nothing.
    expect(checkBoard(board).board.gaps).toEqual(board.gaps);
  });
});

describe('sources', () => {
  it('drops a fact with no source, or one that is not on the board', () => {
    const { board, dropped } = checkBoard(withThese({ stays: [stay('a', { src: [] }), stay('b', { src: ['made-up'] }), stay('c', { src: ['made-up', 's-osm'] })] }));
    expect(board.stays.map((s) => [s.key, s.src])).toEqual([['c', ['s-osm']]]);
    expect(dropped.map((d) => d.why)).toEqual(['source', 'source']);
  });
  it('drops the unsourced part and keeps the rest', () => {
    const { board } = checkBoard(withThese({
      stays: [stay('a', { price: price({ src: [] }), rating: { value: 9, outOf: 10, platform: 'Booking.com', src: ['nowhere'] }, pros: [{ text: 'Quiet', src }, { text: 'Cheap', src: [] }] })]
    }));
    expect(board.stays[0].price).toBeUndefined();
    expect(board.stays[0].rating).toBeUndefined();
    expect(board.stays[0].pros).toEqual([{ text: 'Quiet', src }]);
  });
  it('keeps no source without https, and none nobody uses', () => {
    const board = withThese({ stays: [stay('a', { src: ['s-bad'] }), stay('b')] });
    board.sources.push({ ...board.sources[0], key: 's-bad', url: 'http://example.com' }, { ...board.sources[0], key: 's-idle' });
    const out = checkBoard(board).board;
    expect(out.stays.map((s) => s.key)).toEqual(['b']);
    expect(out.sources.map((s) => s.key)).not.toContain('s-idle');
    expect(new Set(out.sources.map((s) => s.key)).size).toBe(out.sources.length);
  });
});

describe('prices', () => {
  const rates = [{ from: 'USD', to: 'IDR', rate: 16_000, src }];
  it.each<[string, TripPrice, boolean]>([
    ['a room', price(), true],
    ['a range', price({ high: 180 }), true],
    ['no basis', price({ basis: undefined as unknown as TripPrice['basis'] }), false],
    ['not a number', price({ low: Number.NaN }), false],
    ['endless', price({ high: Infinity }), false],
    ['below nothing', price({ low: -5 }), false],
    ['upside down', price({ low: 100, high: 50 }), false],
    ['a year read as a price per night', price({ low: 20_270 }), false],
    ['a free room', price({ low: 0 }), false],
    ['free entry', price({ low: 0, per: 'ticket' }), true],
    ['no such currency code', price({ currency: 'dollars' }), false],
    ['two unlike things in one range', price({ low: 10, high: 900 }), false],
    ['an estimate that does not say how', price({ basis: 'estimate' }), false],
    ['an estimate that says how', price({ basis: 'estimate', how: '3 nights at 100' }), true],
    ['a million rupiah a night', price({ low: 1_200_000, currency: 'IDR' }), true],
    ['a billion rupiah a night', price({ low: 900_000_000, currency: 'IDR' }), false],
    ['a weak currency without a rate', price({ low: 1_500_000, currency: 'VND' }), true]
  ])('%s', (_, p, ok) => expect(sanePrice(p, rates)).toBe(ok));
  it('takes a two dollar fare for the misread tax it is', () => {
    expect(sanePrice(price({ low: 2, per: 'person' }), [], true)).toBe(false);
    expect(sanePrice(price({ low: 2, per: 'person' }), [])).toBe(true);
  });
  it('drops the price and keeps the hotel', () => {
    const { board, dropped } = checkBoard(withThese({ stays: [stay('a', { price: price({ low: 99_999 }) })] }));
    expect(board.stays).toHaveLength(1);
    expect(board.stays[0].price).toBeUndefined();
    expect(dropped).toEqual([{ list: 'stays', key: 'a', why: 'price value' }]);
  });
});

describe('links', () => {
  it.each(['http://example.com', 'javascript:alert(1)', 'https://example.com/{secret}', 'not a link', 'https://user:pass@example.com/'])('drops %s', (template) => {
    const { board } = checkBoard(withThese({ stays: [stay('a', { links: [{ label: 'Go', provider: 'X', template }, { label: 'Good', provider: 'X', template: 'https://example.com/?in={depart}&day={day3}' }] })] }));
    expect(board.stays[0].links.map((l) => l.label)).toEqual(['Good']);
  });
});

describe('places', () => {
  it('drops what is not where the trip is', () => {
    const out = checkBoard(withThese({ stays: [stay('madrid', { lat: 40.42, lng: -3.7 }), stay('near', { lat: 38.8, lng: -9.38 }), stay('lost', { placeKey: 'nowhere' })] }));
    expect(out.board.stays.map((s) => s.key)).toEqual(['near']);
    expect(out.dropped.map((d) => d.why)).toEqual(['far from its stop', 'unknown stop']);
  });
  it('drops coordinates that cannot be, not the place itself', () => {
    const { board } = checkBoard(withThese({ sights: [sight('zero', { lat: 0, lng: 0 }), sight('off', { lat: 138, lng: 9 }), sight('half', { lng: undefined })] }));
    expect(board.sights.map((s) => [s.key, s.lat, s.lng])).toEqual([['zero', undefined, undefined], ['off', undefined, undefined], ['half', undefined, undefined]]);
  });
  it('keeps one of two with one name on one spot, and both when they are apart', () => {
    const same = [stay('a', { name: 'Hotel Sol' }), stay('b', { name: 'HOTEL SOL', lat: 38.7205 }), stay('c', { name: 'Hotel Sol', lat: 38.75 })];
    expect(checkBoard(withThese({ stays: same })).board.stays.map((s) => s.key)).toEqual(['a', 'c']);
  });
});

describe('the rest of the board', () => {
  it('drops impossible weather, dates, moods and rates', () => {
    const board = withThese({});
    board.climate[0].weeks[3].highC = { low: 70, mid: 75, high: 80 };
    board.forecast = [{ placeKey: 'lisbon', date: '2027-13-01', highC: 20, lowC: 10, src }];
    board.events = [{ key: 'e', name: 'Fair', from: '02-30', to: '03-01', yearly: true, kind: 'festival', src }, { key: 'f', name: 'Fair', from: '2027-05-04', to: '2027-05-01', kind: 'festival', src }];
    board.moods = [{ month: 14, crowds: 'busy', src }];
    board.rates = [{ from: 'USD', to: 'EUR', rate: 0, src }];
    const { board: out } = checkBoard(board);
    expect([out.climate.length, out.forecast.length, out.events.length, out.moods.length, out.rates.length]).toEqual([1, 0, 0, 0, 0]);
  });
  it('never sounds an alarm without an official level', () => {
    const { board } = checkBoard(withThese({ notes: [{ key: 'n', topic: 'safety', text: 'Take care at night.', tone: 'stop', src }, { key: 'm', topic: 'advice', text: 'Go.', level: 'Level 1', tone: 'ok', src }] }));
    expect(board.notes.map((n) => n.tone)).toEqual([undefined, 'ok']);
  });
  it('takes out of the days what is no longer on the board', () => {
    const board = withThese({ sights: [sight('kept'), sight('gone', { src: [] })] });
    board.days = [{ key: 'day-1', n: 1, title: 'One', items: [
      { key: 'i1', part: 'morning', kind: 'sight', ref: 'kept', title: 'Kept' },
      { key: 'i2', part: 'midday', kind: 'sight', ref: 'gone', title: 'Gone' },
      { key: 'i3', part: 'afternoon', kind: 'sight', title: 'A claim without an item' },
      { key: 'i4', part: 'evening', kind: 'free', title: 'Free evening', hop: { mode: 'walk', minutes: -4, km: 1 } }
    ] }];
    const { board: out } = checkBoard(board);
    expect(out.days[0].items).toEqual([{ key: 'i1', part: 'morning', kind: 'sight', ref: 'kept', title: 'Kept' }, { key: 'i4', part: 'evening', kind: 'free', title: 'Free evening' }]);
  });
  it('keeps a road line that joins its two places, and only the way without it when it does not', () => {
    const near = { lat: 38.725, lng: -9.145 };
    const hopWith = (path: unknown) => {
      const board = withThese({ sights: [sight('a'), sight('b', near)] });
      board.days = [{ key: 'day-1', n: 1, title: 'One', items: [{ key: 'i1', part: 'morning', kind: 'sight', ref: 'a', title: 'A' }, { key: 'i2', part: 'midday', kind: 'sight', ref: 'b', title: 'B', hop: { mode: 'walk', minutes: 9, km: 0.7, path: path as [number, number][] } }] }];
      return checkBoard(board).board.days[0].items[1].hop;
    };
    const good: [number, number][] = [[38.72, -9.14], [38.722, -9.144], [38.725, -9.145]];
    expect(hopWith(good)).toEqual({ mode: 'walk', minutes: 9, km: 0.7, path: good });
    for (const bad of [[[38.72, -9.14]], [[38.72, -9.14], [39.5, -9.145]], [[-9.14, 38.72], [-9.145, 38.725]], [[38.72, -9.14], [Number.NaN, 1], [38.725, -9.145]], Array.from({ length: 200 }, () => [38.72, -9.14]), 'x']) {
      expect(hopWith(bad)).toEqual({ mode: 'walk', minutes: 9, km: 0.7 });
    }
  });
  it('keeps the place of a gap, the lead time and the validity only when they can be', () => {
    const board = withThese({
      gaps: [{ key: 'g1', section: 'food', placeKey: 'lisbon', text: 'Nothing here.', links: [] }, { key: 'g2', section: 'food', placeKey: 'nowhere', text: 'Nor here.', links: [] }],
      notes: [
        { key: 'na', topic: 'passport', text: 'Six months.', validity: { months: 6, from: 'arrival' }, src },
        { key: 'nb', topic: 'passport', text: 'Odd one.', validity: { months: 600, from: 'arrival' }, lead: { n: -1, unit: 'week' }, src },
        { key: 'nc', topic: 'health', text: 'Two weeks before.', lead: { n: 2, unit: 'week' }, src }
      ],
      sights: [sight('a', { bookAhead: { text: 'Book a month ahead', src, lead: { n: 1, unit: 'month' } } }), sight('b', { lat: 38.75, bookAhead: { text: 'Book', src, lead: { n: 1, unit: 'year' as never } } })]
    });
    const { board: out } = checkBoard(board);
    expect(out.gaps.map((g) => g.placeKey)).toEqual(['lisbon', undefined]);
    expect(out.notes.map((n) => [n.validity, n.lead])).toEqual([[{ months: 6, from: 'arrival' }, undefined], [undefined, undefined], [undefined, { n: 2, unit: 'week' }]]);
    expect(out.sights.map((s) => s.bookAhead)).toEqual([{ text: 'Book a month ahead', src, lead: { n: 1, unit: 'month' } }, { text: 'Book', src }]);
  });
  it('drops a picture without a credit', () => {
    const photo = { url: 'https://upload.wikimedia.org/a.jpg', alt: 'A', credit: 'Photo: A, CC BY 4.0', pageUrl: 'https://commons.wikimedia.org/wiki/File:A.jpg' };
    expect(checkBoard(withThese({ photos: [photo, { ...photo, credit: '' }, { ...photo, url: 'http://x.y/z.jpg' }, { ...photo, thumb: 'data:x' }] })).board.photos).toEqual([photo, photo]);
  });
});

describe('limits', () => {
  /** A board far past every limit: each fact with its own long source. */
  const huge = (n: number): TripBoardData => {
    const board = withThese({ budget: undefined });
    const add = (key: string): string[] => {
      board.sources.push({ key, url: `https://example.com/${key}`, title: key, site: 'example.com', snippet: `${key} ${'words '.repeat(60)}`, readAt: board.asOf });
      return [key];
    };
    const points = (k: string) => Array.from({ length: 5 }, (_, i) => ({ text: `${k} ${i} ${'point '.repeat(30)}`, src: add(`${k}-p${i}`) }));
    const at = (i: number) => ({ lat: 38.7 + (i % 30) * 0.01, lng: -9.2 + Math.floor(i / 30) * 0.01 });
    board.stays = Array.from({ length: n }, (_, i) => stay(`st${i}`, { ...at(i), src: add(`st${i}`), pros: points(`st${i}`) }));
    board.sights = Array.from({ length: n }, (_, i) => sight(`si${i}`, { ...at(i), src: add(`si${i}`), why: 'x '.repeat(900), pros: points(`si${i}`) }));
    board.food = Array.from({ length: n }, (_, i) => ({ key: `fo${i}`, name: `Food ${i}`, placeKey: 'lisbon', ...at(i), match: 'said' as const, src: add(`fo${i}`), pros: points(`fo${i}`), cons: [], links: [] }));
    board.photos = Array.from({ length: 24 }, (_, i) => ({ url: `https://example.com/${i}.jpg`, alt: 'x '.repeat(200), credit: 'Photo: A', pageUrl: 'https://example.com/p' }));
    board.days = [{ key: 'day-1', n: 1, title: 'One', items: board.sights.map((s, i) => ({ key: `i${i}`, part: 'morning' as const, kind: 'sight' as const, ref: s.key, title: s.name })) }];
    return board;
  };
  it('brings a board that is far too big under every limit, and it still holds together', () => {
    const board = huge(120);
    expect(bytesOf(board)).toBeGreaterThan(TRIP_LIMITS.bytes * 2);
    const { board: out } = checkBoard(board);
    expect(bytesOf(out)).toBeLessThanOrEqual(TRIP_LIMITS.bytes);
    expect(out.sources.length).toBeLessThanOrEqual(TRIP_LIMITS.sources);
    expect(out.sights.length).toBeGreaterThanOrEqual(8);
    const known = new Set(out.sources.map((s) => s.key));
    for (const s of [...out.sights, ...out.stays, ...out.food]) for (const k of [...s.src, ...s.pros.flatMap((p) => p.src)]) expect(known.has(k)).toBe(true);
    const items = new Set(out.sights.map((s) => s.key));
    expect(out.days[0].items.every((i) => items.has(i.ref!))).toBe(true);
    expect(checkBoard(out).dropped).toEqual([]);
  });
  it('gives up photos first, then the longest words', () => {
    const board = withThese({ photos: Array.from({ length: 24 }, (_, i) => ({ url: `https://example.com/${i}.jpg`, alt: 'x '.repeat(4_000), credit: 'Photo: A', pageUrl: 'https://example.com/p' })) });
    board.sights[0].why = 'x '.repeat(70_000);
    const { board: out } = checkBoard(board);
    expect(out.photos).toEqual([]);
    expect(out.sources.some((s) => s.snippet)).toBe(true);
    expect(out.stays).toHaveLength(board.stays.length);
  });
  it('is quick', () => {
    const board = huge(48);
    // Processor time, and the best of a few: other work on this machine is not what is measured.
    const took = Array.from({ length: 6 }, () => {
      const started = process.cpuUsage();
      checkBoard(board);
      return process.cpuUsage(started).user / 1000;
    });
    expect(Math.min(...took)).toBeLessThan(100);
  });
});

describe('what cannot be', () => {
  const src1 = ['s-osm'];
  const flight = (more: Partial<TripBoardData['legs'][number]['options'][number]>) => ({ key: 'o', mode: 'flight' as const, name: 'Example Air', pros: [{ text: 'Nonstop', src: src1 }], cons: [], links: [], src: src1, ...more });
  it('a flight that is faster than an airliner, or takes a day for an hour in the air', () => {
    expect(sanePace(flight({ minutes: 570 }), 12_800)).toBe(false);
    expect(sanePace(flight({ minutes: 960 }), 12_800)).toBe(true);
    expect(sanePace(flight({ minutes: 570 }), 530)).toBe(false);
    // With a stop, or nothing said about stops, a long day of travelling is possible.
    expect(sanePace(flight({ minutes: 570, stops: 1 }), 530)).toBe(true);
    expect(sanePace(flight({ minutes: 570, pros: [] }), 530)).toBe(true);
  });
  it('a train, a bus or a boat faster than any', () => {
    const by = (mode: 'train' | 'bus' | 'ferry', minutes: number, km: number) => sanePace({ mode, minutes, pros: [] }, km);
    expect([by('train', 60, 400), by('train', 90, 400), by('bus', 60, 200), by('bus', 180, 200), by('ferry', 30, 100), by('ferry', 90, 100)]).toEqual([false, true, false, true, false, true]);
    // The two ends are known only roughly: a short way is never judged.
    expect(by('bus', 10, 40)).toBe(true);
  });
  it('a fare across the world for the price of a lunch', () => {
    const fare = (low: number) => price({ low, per: 'person' });
    expect([sanePrice(fare(39), [], true, 12_000), sanePrice(fare(39), [], true, 600), sanePrice(fare(390), [], true, 12_000)]).toEqual([false, true, true]);
  });
  it('takes the wrong minutes away, with the claim that stood on them, and keeps the option', () => {
    const base = sampleTripBoard();
    const leg = base.legs.find((l) => l.kind === 'main')!;
    const { board } = checkBoard({ ...base, legs: [{ ...leg, options: [{ ...flight({ minutes: 5 }), mode: 'train' as const, pros: [{ text: 'Fastest on the ground', src: src1 }, { text: 'Nonstop', src: src1 }] }] }] });
    expect(board.legs[0].options[0].minutes).toBeUndefined();
    expect(board.legs[0].options[0].pros.map((p) => p.text)).toEqual(['Nonstop']);
  });
  it('keeps the clocks, the numbers and the waits of a flight only as they can be', () => {
    const base = sampleTripBoard();
    const leg = base.legs.find((l) => l.kind === 'main')!;
    const [first] = leg.options;
    const kept = (more: Partial<typeof first>) => checkBoard({ ...base, legs: [{ ...leg, options: [{ ...first, ...more }] }] }).board.legs[0].options[0];
    expect(kept({})).toMatchObject({ departs: first.departs, arrives: first.arrives, flights: first.flights, layovers: first.layovers });
    // It lands days before it leaves, or a clock is no clock: both go, and the flight stays.
    for (const arrives of ['2027-06-20T10:00', 'tomorrow morning']) expect(kept({ arrives }), arrives).toMatchObject({ key: first.key, price: { low: 890 } });
    expect(kept({ arrives: '2027-06-20T10:00' }).departs).toBeUndefined();
    expect(kept({ arrives: 'tomorrow morning' }).arrives).toBeUndefined();
    expect(kept({ flights: ['UA64', 'see the page'] }).flights).toEqual(['UA64']);
    expect(kept({ layovers: [{ at: 'Newark', minutes: 135 }, { at: 'EWR', minutes: -5 }] }).layovers).toBeUndefined();
  });
  it('gives every town its share when a long list has to be cut', () => {
    const base = sampleTripBoard();
    const stops = ['one', 'two', 'three', 'four'].map((key, i) => ({ ...base.brief.stops[0], key, name: key, lat: 38 + i, lng: -9 }));
    const sources = Array.from({ length: 400 }, (_, i) => ({ ...base.sources[0], key: `x-${i}`, url: `https://example.com/${i}`, snippet: 'words '.repeat(120) }));
    const sights = Array.from({ length: 48 }, (_, i) => sight(`s${i}`, { name: `Sight ${i}`, placeKey: stops[Math.floor(i / 12)].key, lat: 38 + Math.floor(i / 12) + i * 0.001, lng: -9, src: Array.from({ length: 6 }, (_x, k) => `x-${i * 6 + k}`) }));
    const { board } = checkBoard({ ...base, brief: { ...base.brief, stops }, sources: [...base.sources, ...sources], sights, stays: [], food: [], days: [], legs: [] });
    const each = stops.map((s) => board.sights.filter((x) => x.placeKey === s.key).length);
    expect(board.sights.length).toBeLessThan(48);
    expect(Math.max(...each) - Math.min(...each)).toBeLessThanOrEqual(1);
    expect(Math.min(...each)).toBeGreaterThan(0);
  });
});
