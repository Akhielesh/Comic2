import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sampleTripBoard } from '../../../../../shared/trip/sample.js';
import type { TripBrief } from '../../../../../shared/trip/types.js';
import { fillLink } from '../../../../../shared/trip/when.js';
import { __resetProviderUsage } from '../../../lib/providerUsage.js';
import { __resetWikimedia } from '../../../lib/travel/wikimedia.js';
import { __resetPictures } from '../../../lib/travel/wikimediaPhotos.js';
import { __resetGuides } from '../../../lib/travel/wikivoyage.js';
import { createTripEnvs } from '../env.js';
import { photosJob } from './photos.js';
import { isPublisher, readFact, sightsJob, withFacts } from './sights.js';

// Wikivoyage, Wikipedia, Wikidata and Commons answer in their documented shapes (see the tests in lib/travel); the search,
// the pages and the small model are the test's own.
const GUIDE = `'''Cusco''' is a city in [[Peru]].
==See==
* {{see|name=Qorikancha|alt=Coricancha|url=http://qorikancha.example.org/|lat=-13.52|long=-71.975|hours=M-Sa 08:30-17:30|price=Adults S/10, students S/5|wikidata=Q1|image=Coricancha.jpg|lastedit=2019-03-01|content=The main temple of the Inca. Allow an hour.}}
* {{see|name=Museo Inka|price=S/10|content=Pottery and mummies.}}
* {{see|name=Plaza de Armas|lat=-13.5167|long=-71.9786|price=Free|content=The old main square.}}
* {{see|name=San Blas|lat=-13.515|long=-71.975|content=A hillside quarter of workshops.}}
==Do==
* {{do|name=Cooking class|price=US$25|content=Shop at the market, then cook.}}
`;
const stop = { key: 'cusco', name: 'Cusco', country: 'Peru', countryCode: 'PE', lat: -13.52, lng: -71.97, currency: 'PEN', nights: 3 };
const briefWith = (more: Partial<TripBrief>): TripBrief => ({ ...sampleTripBoard().brief, stops: [stop], nights: 3, interests: ['history'], mustDo: [], avoid: [], ...more });

let guide = GUIDE;
let down = false;
const picture = (title: string, categories: string, width: string | null) => ({
  title, imageinfo: [{
    width: 4000, height: 2600, mime: 'image/jpeg', thumburl: `https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/x/${width}px-${encodeURIComponent(title.slice(5))}`,
    descriptionurl: `https://commons.wikimedia.org/wiki/${title.replace(/ /g, '_')}`,
    extmetadata: { LicenseShortName: { value: 'CC BY-SA 4.0' }, Artist: { value: 'Ana' }, Categories: { value: categories } }
  }]
});
const wikimedia = async (input: string): Promise<Response> => {
  const u = new URL(input);
  const q = u.searchParams;
  const send = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
  if (down) return new Response('', { status: 503 });
  if (u.hostname === 'en.wikivoyage.org') return send({ query: { pages: q.get('titles')?.startsWith('Cusco') && guide ? [{ title: 'Cusco', revisions: [{ timestamp: '2026-11-01T00:00:00Z', slots: { main: { content: guide } } }], coordinates: [{ lat: -13.52, lon: -71.97 }] }] : [] } });
  if (u.hostname === 'www.wikidata.org') return send({ entities: { Q1: { id: 'Q1', sitelinks: { enwiki: { title: 'Coricancha' }, eswiki: { title: 'Coricancha' }, frwiki: { title: 'Coricancha' } } } } });
  if (u.hostname === 'en.wikipedia.org') {
    if (q.get('generator')) return send({ batchcomplete: true });
    return send({ query: { pages: [
      { title: 'Coricancha', pageimage: 'Coricancha.jpg', coordinates: [{ lat: -13.52, lon: -71.975 }] },
      { title: 'Machu Picchu', description: '15th-century Inca citadel in Peru', pageimage: 'Machu_Picchu.jpg', coordinates: [{ lat: -13.163, lon: -72.545 }] },
      { title: 'Cusco', pageimage: 'Cusco_view.jpg', coordinates: [{ lat: -13.525, lon: -71.972 }] }
    ].filter((p) => q.get('titles')!.split('|').includes(p.title)) } });
  }
  if (u.hostname === 'commons.wikimedia.org' && q.get('titles')) {
    const known: Record<string, string> = { 'File:Coricancha.jpg': 'Coricancha', 'File:Machu Picchu.jpg': 'Machu Picchu', 'File:Cusco view.jpg': 'Views of Cusco|Peru' };
    return send({ query: { pages: q.get('titles')!.split('|').filter((t) => known[t]).map((t) => picture(t, known[t], q.get('iiurlwidth'))) } });
  }
  return send({ batchcomplete: true });
};

const TICKETS = 'https://tickets.example.gob.pe/machu-picchu';
const BLOG = 'https://blog.example.com/machu-picchu';
const PAGES: Record<string, string> = {
  [TICKETS]: 'Machu Picchu official tickets. Foreign adults pay S/ 152 for the Machu Picchu citadel. Machu Picchu is open from 06:00 to 17:30 every day.',
  [BLOG]: 'We went to Machu Picchu in June. Book Machu Picchu tickets at least two months ahead. Visitors love the first light over the terraces of Machu Picchu. The guided tour of Machu Picchu costs US$ 60.',
  'https://qorikancha.example.org/': 'Qorikancha visitor page. The Qorikancha entrance fee is S/ 20 for adults.'
};
/** Stands in for the small model: copies what the page in front of it says, and once makes something up. */
const copyist = async (_: string, user: string) => {
  const pages = [...user.matchAll(/<page number="(\d+)"[^>]*>\n([\s\S]*?)\n<\/page>/g)];
  const items = pages.flatMap(([, page, text]) => {
    const say = (about: string, fact: string, quote: string, words: string) => (text.includes(quote) ? [{ page: Number(page), about, fact, quote, words }] : []);
    return [
      ...say('Machu Picchu', 'price', 'The guided tour of Machu Picchu costs US$ 60', 'US$ 60'),
      ...say('Machu Picchu', 'price', 'Foreign adults pay S/ 152 for the Machu Picchu citadel', 'S/ 152'),
      ...say('Machu Picchu', 'hours', 'Machu Picchu is open from 06:00 to 17:30 every day', 'from 06:00 to 17:30 every day'),
      ...say('Machu Picchu', 'book', 'Book Machu Picchu tickets at least two months ahead', 'Book Machu Picchu tickets at least two months ahead'),
      ...say('Machu Picchu', 'like', 'Visitors love the first light over the terraces of Machu Picchu', 'the first light over the terraces'),
      ...say('Qorikancha', 'price', 'The Qorikancha entrance fee is S/ 20 for adults', 'S/ 20 for adults'),
      { page: Number(page), about: 'Machu Picchu', fact: 'dislike', quote: 'It was closed when we came', words: 'closed when we came' }
    ];
  });
  return JSON.stringify({ items });
};

const asked: string[] = [];
const envWith = (brief: TripBrief, search: { status: 'ok' | 'empty' | 'error'; urls: string[] } = { status: 'ok', urls: [BLOG, TICKETS] }) => {
  const signal = new AbortController().signal;
  return createTripEnvs({
    brief, when: { start: '2027-05-01', nights: 3 }, today: '2026-12-30', signal, ask: copyist, now: () => new Date('2026-12-30T12:00:00Z'),
    search: async (query: string) => {
      asked.push(query);
      return { results: search.urls.map((url) => ({ title: 'A page', url, snippet: '' })), provider: 'test', tried: [], status: search.status };
    },
    readPage: async (url: string) => PAGES[url] ?? null
  }).envFor('g', signal);
};

beforeEach(() => {
  guide = GUIDE;
  down = false;
  asked.length = 0;
  __resetGuides();
  __resetPictures();
  __resetWikimedia();
  __resetProviderUsage();
  vi.stubGlobal('fetch', vi.fn(wikimedia));
});
afterEach(() => vi.unstubAllGlobals());

describe('sightsJob', () => {
  it('puts the guide\'s sights on the board, each with its source, and the official price over an old one', async () => {
    const env = envWith(briefWith({}));
    const { patch, state, note } = await sightsJob.run(env);
    const sights = patch.sights!;
    expect(sights.map((s) => s.name).sort()).toEqual(['Cooking class', 'Museo Inka', 'Plaza de Armas', 'Qorikancha', 'San Blas']);
    expect(sights.every((s) => s.src.length && s.src.every((k) => env.book.get(k)))).toBe(true);
    const temple = sights.find((s) => s.name === 'Qorikancha')!;
    expect(temple).toMatchObject({ placeKey: 'cusco', minutes: 60, hours: 'M-Sa 08:30-17:30', why: 'The main temple of the Inca.', price: { low: 20, currency: 'PEN', per: 'ticket', basis: 'published' } });
    expect(env.book.get(temple.price!.src[0])).toMatchObject({ url: 'https://qorikancha.example.org/', snippet: 'The Qorikancha entrance fee is S/ 20 for adults.' });
    expect(env.book.get(temple.src[0])).toMatchObject({ credit: 'Wikivoyage, CC BY-SA 4.0', publishedAt: '2019-03-01' });
    expect(temple.image).toMatchObject({ alt: 'Qorikancha', credit: 'Photo: Ana, CC BY-SA 4.0' });
    for (const link of sights.flatMap((s) => s.links)) expect(fillLink(link, env.when, env.brief)).toMatch(/^https:/);
    expect(sights.find((s) => s.name === 'Plaza de Armas')!.pros[0].text).toBe('Free to enter');
    expect(sights.find((s) => s.name === 'Museo Inka')!.price).toMatchObject({ low: 10, basis: 'reported' });
    expect(state).toBe('ready');
    expect(note).toMatch(/^Read 1 travel guide and \d+ pages?, kept 5 sights$/);
  });

  it('finds what they asked for beyond the guide, with facts from the pages only', async () => {
    const env = envWith(briefWith({ mustDo: ['Machu Picchu at sunrise'] }));
    const { patch } = await sightsJob.run(env);
    const mp = patch.sights![0];
    expect(mp).toMatchObject({
      name: 'Machu Picchu', lat: -13.163, lng: -72.545, hours: 'From 06:00 to 17:30 every day',
      price: { low: 152, currency: 'PEN', basis: 'published' }, bookAhead: { text: 'Book Machu Picchu tickets at least two months ahead' },
      pros: [{ text: 'The first light over the terraces' }], cons: []
    });
    // The tour's price was on the page too, and is not the ticket's.
    expect(JSON.stringify(patch)).not.toContain('"low":60');
    expect(env.book.get(mp.price!.src[0])!.url).toBe(TICKETS);
    expect(mp.image?.pageUrl).toBe('https://commons.wikimedia.org/wiki/File:Machu_Picchu.jpg');
    expect(asked[0]).toBe('Machu Picchu Cusco official tickets price opening hours book in advance');
    expect(patch.gaps).toEqual([]);
  });

  it('never drops a wish quietly: a gap says what happened and where to look', async () => {
    const { patch, state } = await sightsJob.run(envWith(briefWith({ mustDo: ['Unknown Waterfall'] }), { status: 'empty', urls: [] }));
    expect(patch.gaps).toEqual([expect.objectContaining({ section: 'sights', text: 'No page that was read says enough about "Unknown Waterfall".' })]);
    expect(patch.gaps![0].links[0].template).toBe('https://www.google.com/search?q=Unknown%20Waterfall%20Cusco');
    expect(state).toBe('partial');
    const failed = await sightsJob.run(envWith(briefWith({ mustDo: ['Unknown Waterfall'] }), { status: 'error', urls: [] }));
    expect(failed.patch.gaps![0].text).toBe('"Unknown Waterfall" could not be looked up just now.');
  });

  it('respects what they avoid, and says when a wish has no ticket price', async () => {
    const { patch } = await sightsJob.run(envWith(briefWith({ avoid: ['museums'], mustDo: ['San Blas'] }), { status: 'empty', urls: [] }));
    expect(patch.sights!.some((s) => s.name === 'Museo Inka')).toBe(false);
    expect(patch.sights![0].name).toBe('San Blas');
    expect(patch.gaps!.map((g) => g.text)).toEqual(['No page that was read gives a ticket price for San Blas.']);
  });

  it('asks at most three searches, whatever they want', async () => {
    await sightsJob.run(envWith(briefWith({ mustDo: ['Alpha Rock', 'Beta Falls', 'Gamma Caves', 'Delta Dunes', 'Epsilon Arch'] }), { status: 'empty', urls: [] }));
    expect(asked.length).toBeLessThanOrEqual(3);
  });

  it('has nothing and says so when nobody answers', async () => {
    down = true;
    const got = await sightsJob.run(envWith(briefWith({}), { status: 'error', urls: [] }));
    // Nobody answered, which is not the same as "there is nothing to see".
    expect(got).toMatchObject({ state: 'none', note: 'The travel guide could not be read just now' });
    expect(got.patch.gaps![0].text).toMatch(/^The travel guide could not be read just now, so no sights are shown for /);
    expect(got.patch.gaps![0].links.length).toBe(2);
  });

  it('keeps an answer apart by what it depends on, and never by who asks', () => {
    const key = (b: Partial<TripBrief>) => sightsJob.key(briefWith(b), { start: '2027-05-01', nights: 3 });
    expect(key({})).toBe(key({ diet: ['vegan'], windowFrom: '2027-01-01', dietNote: 'no eggs' }));
    expect(key({})).not.toBe(key({ mustDo: ['Sintra'] }));
    expect(key({})).not.toBe(key({ avoid: ['museums'] }));
  });
});

describe('readFact and withFacts', () => {
  const item = (fact: string, words: string, quote = words) => ({ fact, words, quote });
  it('knows who publishes a figure', () => {
    expect(isPublisher('https://tickets.louvre.fr/x', 'louvre.fr')).toBe(true);
    expect(isPublisher('https://machupicchu.gob.pe/', '')).toBe(true);
    expect(isPublisher('https://machupicchu-gob-pe.example.com/', 'louvre.fr')).toBe(false);
    expect(isPublisher('https://notlouvre.fr/', 'louvre.fr')).toBe(false);
  });
  it('refuses words that do not hold the fact', () => {
    expect(readFact(item('price', 'US$ 60', 'The guided tour costs US$ 60'), '', BLOG, 'PEN')).toBeNull();
    expect(readFact(item('hours', 'every day'), '', BLOG)).toBeNull();
    expect(readFact(item('visit', '20 minutes', 'It is 20 minutes on foot'), '', BLOG)).toBeNull();
    expect(readFact(item('book', 'a lovely old booklet'), '', BLOG)).toBeNull();
    expect(readFact(item('like', 'An unforgettable experience'), 'blog.example.com', BLOG)).toBeNull();
    expect(readFact(item('opinion', 'I think it is great'), '', BLOG)).toBeNull();
  });
  it('never calls a sight free that is free for some, at times, or no longer', () => {
    const base = { key: 'k', name: 'X', placeKey: 'p', pros: [], cons: [], links: [], src: ['a'] };
    const sunday = readFact(item('price', 'free on the first Sunday of the month'), '', BLOG)!;
    expect(sunday).toEqual({ kind: 'free', text: 'Free on the first Sunday of the month' });
    expect(readFact(item('price', 'Free guided tour at noon'), '', BLOG)).toBeNull();
    const free = { ...readFact(item('price', 'Free'), '', BLOG)!, src: ['b'] };
    expect(withFacts(base, [free], true).pros).toEqual([{ text: 'Free to enter', src: ['b'] }]);
    // Two pages, one more careful than the other.
    expect(withFacts(base, [free, { ...sunday, src: ['c'] }], true).pros).toEqual([{ text: 'Free on the first Sunday of the month', src: ['c'] }]);
    // The guide says free, the venue asks for money now.
    const old = { ...base, pros: [{ text: 'Free to enter', src: ['a'] }] };
    expect(withFacts(old, [{ kind: 'price', price: { low: 9, currency: 'EUR' }, published: true, src: ['b'] }], true)).toMatchObject({ price: { low: 9 }, pros: [] });
    expect(withFacts(old, [], true).pros).toHaveLength(1);
  });
  it('lets a fresh guide stand against a page that only reports', () => {
    const base = { key: 'k', name: 'X', placeKey: 'p', price: { low: 10, currency: 'PEN', per: 'ticket' as const, basis: 'reported' as const, src: ['a'] }, pros: [], cons: [], links: [], src: ['a'] };
    const seen = { kind: 'price' as const, price: { low: 30, currency: 'PEN' }, published: false, src: ['b'] };
    expect(withFacts(base, [seen], true)).toMatchObject({ price: { low: 10 }, src: ['a'] });
    expect(withFacts(base, [seen], false)).toMatchObject({ price: { low: 30, basis: 'reported', src: ['b'] }, src: ['a', 'b'] });
    expect(withFacts(base, [{ ...seen, published: true }], true)).toMatchObject({ price: { low: 30, basis: 'published' } });
  });
});

describe('photosJob', () => {
  it('leads with the stop, then shows its sights, each once and credited', async () => {
    const got = await photosJob.run(envWith(briefWith({})));
    expect(got).toMatchObject({ state: 'ready', note: 'Pictures of 1 of 1 stop and 1 sight' });
    expect(got.patch.photos!.map((p) => p.alt)).toEqual(['Cusco, Peru', 'Qorikancha']);
    expect(got.patch.photos!.every((p) => p.credit.startsWith('Photo: ') && p.pageUrl.startsWith('https://commons.wikimedia.org/wiki/File:'))).toBe(true);
  });
  it('shows none rather than a wrong one', async () => {
    down = true;
    expect(await photosJob.run(envWith(briefWith({})))).toMatchObject({ state: 'none', note: 'No free picture that surely shows these places was found' });
  });
});
