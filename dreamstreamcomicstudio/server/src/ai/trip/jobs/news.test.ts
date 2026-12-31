import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NewsItem } from '../../../../../apiTypes.js';
import { sampleTripBoard } from '../../../../../shared/trip/sample.js';
import { __resetProviderUsage } from '../../../lib/providerUsage.js';
import { __resetNews } from '../../tools/news.js';
import { createTripEnvs } from '../env.js';
import { isAbout, NO_NEWS, newsForTrip, newsJob, newsQueries, topicsOf } from './news.js';

// The backup index asks for five seconds between questions, so a test never asks it.
const backup = vi.hoisted(() => ({ items: null as { title: string; url: string; publishedAt: string }[] | null }));
vi.mock('../../tools/gdelt.js', async (original) => ({
  ...(await original<typeof import('../../tools/gdelt.js')>()),
  searchGdelt: async () => {
    if (!backup.items) throw new Error('down');
    return backup.items;
  }
}));

const TODAY = '2026-12-30';
const PERU = ['Cusco', 'Peru', 'Machu Picchu'];
const item = (title: string, publishedAt = '2026-12-29T10:00:00.000Z', more: Partial<NewsItem> = {}): NewsItem => ({ title, url: `https://news.example.com/${encodeURIComponent(title)}`, publishedAt, ...more });

describe('topicsOf', () => {
  it.each([
    ['Rail strike suspends trains to Machu Picchu', 'strike'],
    ['Airport workers to walk out over Christmas as pilots strike', 'strike'],
    ['Landslide closes road to Aguas Calientes', 'nature'],
    ['Flights cancelled at Cusco airport after heavy rain', 'transport'],
    ['Louvre museum to close two wings for renovation', 'closure'],
    ['Peru scraps visa for Indian travellers', 'entry'],
    ['Venice raises tourist tax for day visitors', 'entry'],
    ['Machu Picchu cuts number of daily visitors', 'tickets'],
    ['Inti Raymi festival returns to Cusco in June', 'event']
  ])('%s', (title, topic) => {
    expect(topicsOf({ title })).toContain(topic);
  });
  it.each([
    'Air strike hits city near the border',
    'Striker scores twice as Peru win in Lima',
    'Two arrested after murder near Cusco airport',
    'Peru central bank closes the year with lower rates',
    'Best hotels in Cusco for a festival weekend',
    'Horror as bus falls off mountain road',
    'Mining firm strikes gold in Peru',
    'Bakery closed after 40 years',
    'How to get a Peru visa: a guide',
    'Peru elects new congress'
  ])('leaves out: %s', (title) => {
    expect(topicsOf({ title })).toEqual([]);
  });
  it('lets the snippet say what a loose word is about', () => {
    expect(topicsOf({ title: 'Protest enters a third day in Cusco' })).toEqual([]);
    expect(topicsOf({ title: 'Protest enters a third day in Cusco', snippet: 'Trains to the ruins are not running.' })).toEqual(['strike']);
  });
});

describe('isAbout', () => {
  it.each([
    ['Peruvian rail workers strike', ['Peru'], true],
    ['Italian museums to close', ['Italy'], true],
    ['Dutch airport strike', ['Netherlands'], true],
    ['Vietnamese visa rules change', ['Vietnam'], true],
    ['CUSCO airport closed', ['Cusco'], true],
    ['Flights cancelled in São Paulo', ['Sao Paulo'], true],
    ['Ecuador closes its border', PERU, false],
    ['Perugia festival opens', ['Peru'], false]
  ])('%s', (text, names, yes) => {
    expect(isAbout(text, names)).toBe(yes);
  });
});

describe('newsForTrip', () => {
  it('keeps recent stories about the trip, newest first, each once, at most six', () => {
    const got = newsForTrip(
      [
        item('Rail strike suspends trains to Machu Picchu', '2026-12-20T10:00:00.000Z'),
        item('Trains to Machu Picchu suspended by rail strike', '2026-12-21T10:00:00.000Z'),
        item('Floods close roads near Cusco', '2026-12-29T10:00:00.000Z'),
        item('Peru visa rules change in 2027', '2026-10-01T10:00:00.000Z'),
        item('Chile closes its border for a day', '2026-12-29T10:00:00.000Z'),
        { title: 'Peru entry rules change', url: 'https://a.example.com' }
      ],
      PERU, TODAY, '2027-01-10');
    expect(got.map((i) => i.title)).toEqual(['Floods close roads near Cusco', 'Trains to Machu Picchu suspended by rail strike']);
    const cities = ['Lima', 'Puno', 'Arequipa', 'Trujillo', 'Piura', 'Ica', 'Tacna', 'Nazca'];
    expect(newsForTrip(cities.map((c) => item(`Airport in ${c} closed`, undefined, { snippet: 'Peru' })), PERU, TODAY, '2027-01-10')).toHaveLength(6);
  });
  it('leaves this week\'s strike out of a trip that is months away, and keeps what lasts', () => {
    const list = [item('Peru rail strike enters second day'), item('Peru airport strike: museums closed'), item('Peru to raise entry fee for foreign visitors')];
    expect(newsForTrip(list, PERU, TODAY, '2027-06-01').map((i) => i.title)).toEqual(['Peru airport strike: museums closed', 'Peru to raise entry fee for foreign visitors']);
  });
});

// RSS 2.0 as Google News sends it: "Headline - Outlet" with a <source url> (the shape news.test.ts uses too).
const rss = (items: [title: string, date: string][]) =>
  `<?xml version="1.0"?><rss><channel>${items.map(([t, d], i) => `<item><title>${t} - Andes Daily</title><link>https://www.andesdaily.example.com/${i}</link><pubDate>${d}</pubDate><description>&lt;a href="x"&gt;${t}&lt;/a&gt;</description><source url="https://www.andesdaily.example.com">Andes Daily</source></item>`).join('')}</channel></rss>`;

describe('newsJob', () => {
  const brief = { ...sampleTripBoard().brief, windowFrom: '2027-01-05' };
  const env = () => {
    const signal = new AbortController().signal;
    return createTripEnvs({ brief, when: { start: '2027-01-05', nights: 6 }, today: TODAY, signal, ask: async () => null }).envFor('n', signal);
  };
  const asked: string[] = [];
  const reply = (route: (query: string) => Response) =>
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const q = new URL(url).searchParams.get('q') ?? '';
      asked.push(q);
      return route(q);
    }));
  beforeEach(() => {
    asked.length = 0;
    backup.items = null;
    __resetNews();
    __resetProviderUsage();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('asks once for the country and once for each stop', () => {
    const queries = newsQueries(brief.stops);
    expect(queries).toHaveLength(3);
    expect(queries[0]).toMatch(/^"Portugal" travel \(strike OR/);
    expect(queries[1]).toMatch(/^"Lisbon" Portugal .*when:30d$/);
  });
  it('puts the stories on the board with their outlet', async () => {
    reply(() => new Response(rss([['Lisbon metro strike set for January', 'Mon, 28 Dec 2026 09:00:00 GMT'], ['Benfica beat Porto in the league', 'Tue, 29 Dec 2026 09:00:00 GMT']])));
    const got = await newsJob.run(env());
    expect(got).toMatchObject({ state: 'ready', note: '1 story from the last 30 days' });
    expect(got.patch.news).toEqual([{ key: 'news-1', title: 'Lisbon metro strike set for January', url: 'https://www.andesdaily.example.com/0', site: 'Andes Daily', publishedAt: '2026-12-28T09:00:00.000Z' }]);
    expect(asked).toHaveLength(3);
  });
  it('says plainly that nothing changes the trip', async () => {
    reply(() => new Response(rss([])));
    expect(await newsJob.run(env())).toEqual({ patch: {}, state: 'none', note: NO_NEWS });
  });
  it('never says "nothing" when it could not look', async () => {
    reply(() => new Response('', { status: 503 }));
    const got = await newsJob.run(env());
    expect(got.note).toBe('The news could not be checked');
    expect(got.patch.gaps?.[0].links[0].template).toMatch(/^https:\/\/news\.google\.com\/search\?q=Portugal/);
    __resetNews();
    reply((q) => (q.startsWith('"Porto"') ? new Response('', { status: 503 }) : new Response(rss([]))));
    expect((await newsJob.run(env())).note).toBe(`${NO_NEWS}, 1 of 3 searches did not answer just now`);
  });
  it('leaves out stories whose source could not be named with a link', async () => {
    reply(() => new Response('', { status: 503 }));
    backup.items = [{ title: 'Lisbon metro strike set for January', url: 'https://news.example.com/1', publishedAt: '2026-12-28T09:00:00.000Z' }];
    expect(await newsJob.run(env())).toMatchObject({ state: 'none', note: 'The news could not be checked' });
  });
});
