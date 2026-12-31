// @vitest-environment node
// Shapes: TVmaze /singlesearch/shows with embeds (tvmaze.com/api); Wikipedia REST search/page and page/summary; Wikidata
// wbgetentities.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScreenTitleArtifact } from '../../../../apiTypes.js';

const web = vi.hoisted(() => ({ readOfficial: vi.fn() }));
vi.mock('./officialAnswer.js', () => web);
import { __resetProviderUsage } from '../../lib/providerUsage.js';
import { __resetScreen, filmLookupTool, readScore, reviewScores, seriesCard, titleFit, tvShowTool, type MazeShow } from './screen.js';

const SHOW: MazeShow = {
  name: 'Sample Harbour', type: 'Scripted', language: 'English', genres: ['Drama'], status: 'Running', averageRuntime: 48, premiered: '2024-02-18', ended: null,
  officialSite: 'https://tv.example/harbour', url: 'https://www.tvmaze.com/shows/1/sample-harbour', rating: { average: 8.1 }, network: null, webChannel: { name: 'Example Stream', country: null },
  image: { original: 'https://static.tvmaze.com/a.jpg' }, summary: '<p>A <b>harbour</b> town &amp; its keepers.</p>',
  _embedded: {
    nextepisode: { season: 3, number: 2, name: 'Low tide', airdate: '2027-01-08', airtime: '', airstamp: '2027-01-08T12:00:00+00:00' },
    previousepisode: { season: 3, number: 1, name: 'Fog', airdate: '2027-01-01', airtime: '21:00', airstamp: '2027-01-02T02:00:00+00:00' },
    cast: [{ person: { name: 'A. Player' }, character: { name: 'The keeper' } }],
    seasons: [{ number: 1, episodeOrder: 8, premiereDate: '2024-02-18' }, { number: 2, episodeOrder: null }]
  }
};
const item = (id: string) => ({ mainsnak: { snaktype: 'value', datavalue: { value: { id } } }, rank: 'normal' });
const FILM = {
  id: 'Q900', labels: { en: { value: 'Paper Moons' } },
  claims: {
    P577: [{ mainsnak: { snaktype: 'value', datavalue: { value: { time: '+2020-03-01T00:00:00Z' } } } }, { mainsnak: { snaktype: 'value', datavalue: { value: { time: '+2019-09-01T00:00:00Z' } } } }],
    P2047: [{ mainsnak: { snaktype: 'value', datavalue: { value: { amount: '+112', unit: 'http://www.wikidata.org/entity/Q7727' } } } }],
    P57: [item('Q1')], P136: [item('Q2')], P495: [item('Q3')],
    P161: [{ ...item('Q4'), qualifiers: { P453: [{ snaktype: 'value', datavalue: { value: { id: 'Q5' } } }] } }, item('Q6')],
    P345: [{ mainsnak: { snaktype: 'value', datavalue: { value: 'tt1234567' } } }]
  }
};
const LABELS: Record<string, string> = { Q1: 'D. Rector', Q2: 'drama film', Q3: 'Portugal', Q4: 'A. Lead', Q5: 'The baker' };

let answer: (url: URL) => unknown;
let urls: URL[];
beforeEach(() => {
  __resetScreen();
  __resetProviderUsage();
  urls = [];
  web.readOfficial.mockReset().mockResolvedValue({ content: 'read' });
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const url = new URL(input);
    urls.push(url);
    const body = answer(url);
    return body instanceof Response ? body : new Response(JSON.stringify(body), { status: 200 });
  }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const cardOf = (out: { artifacts?: { type: string; data: unknown }[] }) => out.artifacts![0].data as ScreenTitleArtifact;

describe('tv_show', () => {
  it('shows the next and the last episode, the cast and the seasons', async () => {
    answer = () => SHOW;
    const out = await tvShowTool.execute({ query: 'sample harbour' });
    expect(out.artifacts![0].type).toBe('screen_title');
    expect(cardOf(out)).toMatchObject({
      kind: 'series', title: 'Sample Harbour', years: '2024', status: 'Still running', on: 'Example Stream', minutes: 48, about: 'A harbour town & its keepers.',
      cast: [{ name: 'A. Player', as: 'The keeper' }], seasons: [{ number: 1, episodes: 8 }, { number: 2 }], source: { name: 'TVmaze', note: 'CC BY-SA 4.0' }
    });
    // Only a day is known of the next one: a made-up hour is not shown.
    expect(cardOf(out).next).toEqual({ season: 3, number: 2, name: 'Low tide', at: '2027-01-08' });
    expect(cardOf(out).last?.at).toBe('2027-01-02T02:00:00+00:00');
    expect(out.citations![0]).toMatchObject({ url: SHOW.url, credit: 'TVmaze, CC BY-SA 4.0' });
  });

  it('leaves out what the source does not say', () => {
    const bare = seriesCard({ name: 'Bare' }, 0);
    expect(bare).toEqual({ kind: 'series', title: 'Bare', genres: [], links: [], source: { name: 'TVmaze', url: 'https://www.tvmaze.com/', at: '1970-01-01T00:00:00.000Z', note: 'CC BY-SA 4.0' } });
  });

  it('keeps the last reading for when the source is away', async () => {
    vi.useFakeTimers({ now: Date.parse('2027-01-01T10:00:00Z'), toFake: ['Date'] });
    answer = () => SHOW;
    await tvShowTool.execute({ query: 'sample harbour' });
    vi.setSystemTime(Date.parse('2027-01-02T10:00:00Z'));
    answer = () => new Response('', { status: 500 });
    expect((await tvShowTool.execute({ query: 'sample harbour' })).content).toContain('This was read on 2027-01-01');
    expect(await tvShowTool.execute({ query: 'another' })).toMatchObject({ failure: 'provider' });
    answer = () => new Response('', { status: 404 });
    expect(await tvShowTool.execute({ query: 'no such show' })).toMatchObject({ failure: 'empty' });
  });

  it('never shows another series in place of the one that was asked for', async () => {
    answer = () => ({ ...SHOW, name: 'The Office' });
    const out = await tvShowTool.execute({ query: 'The Offer' });
    expect(out.artifacts).toBeUndefined();
    expect(out).toMatchObject({ failure: 'empty', nextStep: { routes: [{ kind: 'send', text: 'Look up the series The Office (2024)' }, { kind: 'send' }] } });
    expect(out.content).toContain('closest match is The Office');
    // Its name in another country is its name.
    answer = () => ({ ...SHOW, name: 'Money Heist', _embedded: { ...SHOW._embedded, akas: [{ name: 'La casa de papel' }] } });
    expect(cardOf(await tvShowTool.execute({ query: 'La Casa de Papel' })).title).toBe('Money Heist');
    __resetScreen();
    expect(cardOf(await tvShowTool.execute({ query: 'money heist 2024' })).title).toBe('Money Heist');
    expect((await tvShowTool.execute({ query: 'mony heist' })).content).toContain('Say its full name');
  });
});

describe('titleFit', () => {
  it.each([
    ['The Office', 'Office', 'same'], ['dune part 3', 'Dune: Part Three', 'same'], ['Amelie', 'Amélie (film)', 'same'], ['Fast & Furious', 'Fast and Furious', 'same'],
    ['fellowship of the ring', 'The Lord of the Rings: The Fellowship of the Ring', 'near'], ['breking bad', 'Breaking Bad', 'near'],
    ['The Offer', 'The Office', 'other'], ['The Crow', 'The Crown', 'other'], ['Dune Part Three', 'Dune', 'other'], ['Dune Part Three', 'Dune: Part Two', 'other'], ['Paddington 2', 'Paddington 3', 'other'], ['It', 'It Follows', 'other']
  ])('%s / %s: %s', (asked, name, fit) => expect(titleFit(asked, [name])).toBe(fit));
});

describe('the episodes of a series', () => {
  const ep = (season: number, number: number, average?: number | null) => ({ season, number, name: `S${season}E${number}`, airdate: `20${10 + season}-01-0${(number % 9) + 1}`, airtime: '21:00', airstamp: `20${10 + season}-01-01T21:00:00+00:00`, rating: { average } });

  it('keeps each one with its day and what its viewers gave it, and leaves out what nobody rated', () => {
    const card = seriesCard({ name: 'Rated', _embedded: { episodes: [ep(2, 1, null), ep(1, 2, 8.4), ep(1, 1, 7.1), { season: 1, name: 'A special' }] } }, 0);
    expect(card.episodes).toEqual([
      { season: 1, number: 1, name: 'S1E1', at: '2011-01-02', rating: 7.1 },
      { season: 1, number: 2, name: 'S1E2', at: '2011-01-03', rating: 8.4 },
      { season: 2, number: 1, name: 'S2E1', at: '2012-01-02' }
    ]);
    expect(card).not.toHaveProperty('episodesTotal');
  });

  it('cuts a very long run at a season, and says how many there are', () => {
    const list = Array.from({ length: 20 }, (_, s) => Array.from({ length: 24 }, (_, i) => ep(s + 1, i + 1, 7))).flat();
    const card = seriesCard({ name: 'Long', _embedded: { episodes: list } }, 0);
    expect(card.episodesTotal).toBe(480);
    expect(card.episodes!.length).toBeLessThanOrEqual(300);
    expect(card.episodes![0]).toMatchObject({ number: 1 });
    expect(card.episodes!.at(-1)).toMatchObject({ season: 20, number: 24 });
  });

  it('keeps the faces, the channel with its page, and what the next episode is about', () => {
    const card = seriesCard({
      name: 'Faces', network: { name: 'Sample One', country: { name: 'Ireland' }, officialSite: 'https://one.example/' },
      _embedded: { nextepisode: { season: 1, number: 2, airdate: '2027-01-08', summary: '<p>The tide turns.</p>' }, cast: [{ person: { name: 'A. Player', image: { medium: 'https://static.tvmaze.com/p.jpg' } } }, { person: { name: 'B. Player', image: { medium: 'javascript:1' } } }] }
    }, 0);
    expect(card.cast).toEqual([{ name: 'A. Player', face: 'https://static.tvmaze.com/p.jpg' }, { name: 'B. Player' }]);
    expect(card.channel).toEqual({ name: 'Sample One', url: 'https://one.example/', country: 'Ireland' });
    expect(card.next).toEqual({ season: 1, number: 2, at: '2027-01-08', about: 'The tide turns.' });
  });
});

const scoreOf = (value: string, by: string, more: Record<string, unknown> = {}) => ({ mainsnak: { snaktype: 'value', datavalue: { value } }, rank: 'normal', qualifiers: { P447: [{ snaktype: 'value', datavalue: { value: { id: by } } }], ...more } });
const amount = (n: number) => [{ snaktype: 'value', datavalue: { value: { amount: `+${n}`, unit: '1' } } }];
const day = (time: string) => [{ snaktype: 'value', datavalue: { value: { time } } }];

describe('review scores', () => {
  it('reads a score only when it names its own scale', () => {
    expect(readScore('94%')).toEqual({ value: 94, outOf: 100 });
    expect(readScore('8.4/10')).toEqual({ value: 8.4, outOf: 10 });
    expect(readScore('4 out of 5')).toEqual({ value: 4, outOf: 5 });
    for (const odd of ['94', 'A+', '12/10', '1/1', '', undefined]) expect(readScore(odd)).toBeUndefined();
  });

  it('keeps the latest reading of each reviewer and scale, with its count and its day', () => {
    const entity = { id: 'Q900', claims: { P444: [
      scoreOf('90%', 'Q10', { P7887: amount(120), P585: day('+2020-03-01T00:00:00Z') }),
      scoreOf('94%', 'Q10', { P7887: amount(251), P585: day('+2024-06-00T00:00:00Z') }),
      scoreOf('8.1/10', 'Q10', { P7887: amount(251) }),
      scoreOf('88/100', 'Q11', { P7887: amount(40) }),
      scoreOf('77/100', 'Q12'),
      { ...scoreOf('10%', 'Q11'), rank: 'deprecated' }
    ] } };
    expect(reviewScores(entity, { Q10: 'Sample Critics', Q11: 'Another Page' })).toEqual({
      ratings: [
        { by: 'Sample Critics', value: 94, outOf: 100, reviews: 251, at: '2024-06' },
        { by: 'Sample Critics', value: 8.1, outOf: 10, reviews: 251 },
        { by: 'Another Page', value: 88, outOf: 100, reviews: 40 }
      ],
      ratingsFrom: { name: 'Wikidata', url: 'https://www.wikidata.org/wiki/Q900' }
    });
    expect(reviewScores({ id: 'Q1' }, {})).toEqual({});
  });

  it('adds who made a series and its critics only from the item with the same IMDb number', async () => {
    const withImdb = { ...SHOW, externals: { imdb: 'tt7654321' } };
    const entity = (id: string, imdb: string) => ({ id, claims: { P345: [{ mainsnak: { snaktype: 'value', datavalue: { value: imdb } } }], P170: [item('Q1')], P444: [scoreOf('91%', 'Q10', { P7887: amount(33) })], P1874: [{ mainsnak: { snaktype: 'value', datavalue: { value: '80000001' } } }] } });
    const wiki = (imdb: string) => (u: URL) => {
      if (u.hostname === 'api.tvmaze.com') return withImdb;
      if (u.pathname.includes('/search/page')) return { pages: [{ key: 'Sample_Harbour', title: 'Sample Harbour', description: 'TV series' }] };
      return u.searchParams.has('ids') ? { entities: { Q1: { id: 'Q1', labels: { en: { value: 'D. Rector' } } }, Q10: { id: 'Q10', labels: { en: { value: 'Sample Critics' } } } } } : { entities: { Q77: entity('Q77', imdb) } };
    };
    answer = wiki('tt7654321');
    const out = await tvShowTool.execute({ query: 'sample harbour' });
    expect(cardOf(out)).toMatchObject({ by: ['D. Rector'], ratings: [{ by: 'Sample Critics', value: 91, outOf: 100, reviews: 33 }], pages: [{ name: 'Netflix', url: 'https://www.netflix.com/title/80000001' }] });
    expect(out.content).toContain('Critics: Sample Critics 91% from 33 reviews (from Wikidata)');
    __resetScreen();
    answer = wiki('tt0000001');
    expect(cardOf(await tvShowTool.execute({ query: 'sample harbour' }))).not.toHaveProperty('ratings');
    __resetScreen();
    answer = (u) => (u.hostname === 'api.tvmaze.com' ? withImdb : new Response('', { status: 500 }));
    expect(cardOf(await tvShowTool.execute({ query: 'sample harbour' })).title).toBe('Sample Harbour');
  });
});

describe('film_lookup', () => {
  const wiki = (thumb: string) => (u: URL) => {
    if (u.pathname.includes('/search/page')) {
      return { pages: [{ key: 'Paper_moon', title: 'Paper moon', description: 'Decoration' }, { key: 'Paper_Moons_(film)', title: 'Paper Moons (film)', description: '2019 Portuguese drama film' }] };
    }
    if (u.pathname.includes('/page/summary/')) return { title: 'Paper Moons (film)', extract: 'Paper Moons is a 2019 film about a baker.', content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/Paper_Moons_(film)' } }, thumbnail: { source: thumb } };
    return u.searchParams.has('ids') ? { entities: Object.fromEntries(Object.entries(LABELS).map(([id, value]) => [id, { labels: { en: { value } } }])) } : { entities: { Q900: FILM } };
  };

  it('puts the facts of Wikidata beside the words of Wikipedia', async () => {
    answer = wiki('https://upload.wikimedia.org/wikipedia/en/a/a1/Poster.jpg');
    const out = await filmLookupTool.execute({ title: 'Paper Moons' });
    expect(cardOf(out)).toMatchObject({
      kind: 'film', title: 'Paper Moons', years: '2019', minutes: 112, by: ['D. Rector'], genres: ['Drama'], countries: ['Portugal'], cast: [{ name: 'A. Lead', as: 'The baker' }],
      links: [{ label: 'On IMDb', url: 'https://www.imdb.com/title/tt1234567/' }, { label: 'On Wikipedia' }]
    });
    // Posters on Wikipedia are not free to use here.
    expect(cardOf(out)).not.toHaveProperty('poster');
  });

  it('shows a picture from Wikimedia Commons, and still answers when Wikidata is away', async () => {
    const free = 'https://upload.wikimedia.org/wikipedia/commons/a/a1/Still.jpg';
    const all = wiki(free);
    answer = (u) => (u.hostname === 'www.wikidata.org' ? new Response('', { status: 500 }) : all(u));
    expect(cardOf(await filmLookupTool.execute({ title: 'Paper Moons' }))).toMatchObject({ poster: free, years: '2019', about: expect.stringContaining('baker') });
  });

  it('says that there is no such film, and does not show a page that is not one', async () => {
    answer = () => ({ pages: [{ key: 'X', title: 'X', description: 'Village in Norway' }] });
    expect(await filmLookupTool.execute({ title: 'X' })).toMatchObject({ failure: 'empty' });
  });

  it('never shows another film, or the same name from another year', async () => {
    const pages = (list: [string, string, string?][]) => (answer = (u) =>
      u.pathname.includes('/search/page')
        ? { pages: list.map(([title, description, matched_title]) => ({ key: title.replace(/ /g, '_'), title, description, matched_title })) }
        : u.pathname.includes('/page/summary/')
          ? { title: 'x', extract: 'A film.', content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/x' } } }
          : { entities: {} });
    pages([['Dune (1984 film)', '1984 film by David Lynch'], ['Dune: Part Two', '2024 film']]);
    const out = await filmLookupTool.execute({ title: 'Dune Part Three', year: 2026 });
    expect(out.artifacts).toBeUndefined();
    expect(out).toMatchObject({ failure: 'empty' });
    expect(out.content).toMatch(/no film called "Dune Part Three \(2026\)"/);
    // The right one of two with one name, a festival a year before the cinemas, and a name the page also goes by.
    pages([['Dune (1984 film)', '1984 film by David Lynch'], ['Dune (2021 film)', '2021 film by Denis Villeneuve']]);
    expect(cardOf(await filmLookupTool.execute({ title: 'Dune', year: 2021 })).years).toBe('2021');
    expect(cardOf(await filmLookupTool.execute({ title: 'Dune', year: 1985 })).years).toBe('1984');
    expect((await filmLookupTool.execute({ title: 'Dune', year: 2000 })).artifacts).toBeUndefined();
    pages([['Star Wars (film)', '1977 film', 'Star Wars Episode IV: A New Hope']]);
    expect(cardOf(await filmLookupTool.execute({ title: 'Star Wars Episode 4 A New Hope' })).years).toBe('1977');
  });

  it('reads a page for cinema times instead of guessing', async () => {
    answer = () => ({});
    await filmLookupTool.execute({ title: 'Paper Moons', showtimes_near: 'Sampletown' });
    expect(web.readOfficial.mock.calls[0][0]).toMatchObject({ query: 'Paper Moons showtimes Sampletown' });
    expect(urls).toEqual([]);
  });
});
