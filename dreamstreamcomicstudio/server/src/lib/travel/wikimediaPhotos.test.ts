import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetProviderUsage } from '../providerUsage.js';
import { __resetWikimedia } from './wikimedia.js';
import { __resetPictures, articleFor, authorOf, heroesFor, isFreeLicence, pictureFor, picturesFor, showsPlace, wikidataLinks } from './wikimediaPhotos.js';

// Replies in the shape of the MediaWiki Action API, formatversion=2: API:Imageinfo with extmetadata (Commons), PageImages
// and GeoData (Wikipedia), wbgetentities (Wikidata). Written from the documentation; the values are made up.
const info = (file: string, more: Record<string, unknown> = {}, meta: Record<string, string> = {}, width = 960) => ({
  pageid: 1, ns: 6, title: `File:${file}`,
  imageinfo: [{
    user: 'Someone', width: 4000, height: 3000, size: 1, mime: 'image/jpeg',
    thumburl: `https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/${file.replace(/ /g, '_')}/${width}px-x.jpg`, thumbwidth: width, thumbheight: 720,
    url: `https://upload.wikimedia.org/wikipedia/commons/a/ab/${file.replace(/ /g, '_')}`,
    descriptionurl: `https://commons.wikimedia.org/wiki/File:${file.replace(/ /g, '_')}`,
    extmetadata: Object.fromEntries(Object.entries({ LicenseShortName: 'CC BY-SA 4.0', Artist: '<a href="//commons.wikimedia.org/wiki/User:Ana" title="User:Ana">Ana Pérez &amp; co</a>', Categories: 'Quality images|Coricancha', ...meta }).map(([k, value]) => [k, { value, source: 'commons-desc-page' }])),
    ...more
  }]
});
const calls: { host: string; q: URLSearchParams }[] = [];
type Route = (host: string, q: URLSearchParams) => unknown;
const answerWith = (route: Route) =>
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const u = new URL(input);
    calls.push({ host: u.hostname, q: u.searchParams });
    const body = route(u.hostname, u.searchParams) ?? { batchcomplete: true };
    return body instanceof Response ? body : new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' } });
  }));
const commons = (files: ReturnType<typeof info>[]): Route => (host, q) => {
  if (host !== 'commons.wikimedia.org') return undefined;
  const width = Number(q.get('iiurlwidth'));
  const wanted = q.get('titles')?.split('|');
  return { query: { pages: files.filter((f) => !wanted || wanted.includes(f.title)).map((f) => (width === 330 ? { ...f, imageinfo: [{ thumburl: f.imageinfo[0].thumburl.replace('960px', '330px') }] } : f)) } };
};
const CUSCO = { name: 'Cusco', country: 'Peru', lat: -13.52, lng: -71.97 };

beforeEach(() => {
  calls.length = 0;
  __resetPictures();
  __resetWikimedia();
  __resetProviderUsage();
});
afterEach(() => vi.unstubAllGlobals());

describe('what may be shown', () => {
  it.each([['CC BY-SA 4.0', true], ['CC BY 2.0', true], ['CC0', true], ['Public domain', true], ['CC BY-NC 2.0', false], ['CC BY-ND 4.0', false], ['Fair use', false], ['GFDL', false], ['', false]])('%s: %s', (licence, free) => {
    expect(isFreeLicence(licence)).toBe(free);
  });
  it('names an author, or refuses', () => {
    expect(authorOf('<a href="x">Diego Delso</a>', 'CC BY-SA 4.0')).toBe('Diego Delso');
    expect(authorOf('User:Ana (talk)', 'CC BY 4.0')).toBe('Ana');
    expect(authorOf('<span>Unknown author</span><span style="display:none">Unknown author</span>', 'CC BY 4.0')).toBeNull();
    expect(authorOf('', 'Public domain')).toBe('unknown author');
    expect(authorOf('<img src=x onerror=alert(1)>Eve', 'CC0')).toBe('Eve');
  });
  it('believes the title or one category, never a mix of them', () => {
    expect(showsPlace({ file: 'IMG 1234.jpg', categories: ['Plaza de Armas (Cusco)'] }, ['Plaza de Armas'])).toBe(true);
    expect(showsPlace({ file: 'Armas.jpg', categories: ['Plaza San Martin'] }, ['Plaza de Armas'])).toBe(false);
  });
});

describe('picturesFor', () => {
  it('takes the file the guide names, with author, licence, page and two sizes', async () => {
    answerWith(commons([info('Coricancha.jpg')]));
    const [p] = await picturesFor([{ name: 'Qorikancha', alt: 'Coricancha', near: CUSCO, file: 'coricancha.jpg' }]);
    expect(p).toEqual({
      url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Coricancha.jpg/960px-x.jpg',
      thumb: 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Coricancha.jpg/330px-x.jpg',
      alt: 'Qorikancha', credit: 'Photo: Ana Pérez & co, CC BY-SA 4.0', pageUrl: 'https://commons.wikimedia.org/wiki/File:Coricancha.jpg'
    });
  });
  it.each([
    ['a picture of something else', info('Coricancha.jpg', {}, { Categories: 'Llamas' }), 'Sacsayhuaman'],
    ['a licence that is not free', info('Coricancha.jpg', {}, { LicenseShortName: 'CC BY-NC 4.0' }), 'Coricancha'],
    ['no author', info('Coricancha.jpg', {}, { Artist: '' }), 'Coricancha'],
    ['a map', info('Coricancha map.jpg'), 'Coricancha'],
    ['a drawing file', info('Coricancha.jpg', { mime: 'image/svg+xml' }), 'Coricancha'],
    ['a tiny one', info('Coricancha.jpg', { width: 300, height: 200 }), 'Coricancha'],
    ['an address that is not Wikimedia', info('Coricancha.jpg', { thumburl: 'https://evil.example.com/x.jpg' }), 'Coricancha']
  ])('refuses %s', async (_, file, name) => {
    answerWith(commons([file]));
    expect(await picturesFor([{ name, near: CUSCO, file: file.title.slice(5) }])).toEqual([null]);
  });
  it('goes from the Wikidata item to its article to its picture, in one call each, and remembers', async () => {
    const files = commons([info('Sacsayhuaman walls.jpg', {}, { Categories: 'Sacsayhuamán' }), info('Pisac.jpg', {}, { Categories: 'Pisac' })]);
    answerWith((host, q) => {
      if (host === 'www.wikidata.org') return { entities: { Q1: { type: 'item', id: 'Q1', sitelinks: { enwiki: { site: 'enwiki', title: 'Sacsayhuamán', badges: [] }, eswiki: { site: 'eswiki', title: 'Sacsayhuamán', badges: [] } } }, Q2: { id: 'Q2', sitelinks: { enwiki: { site: 'enwiki', title: 'Písac', badges: [] } } } }, success: 1 };
      if (host === 'en.wikipedia.org') return { query: { pages: [{ title: 'Sacsayhuamán', pageimage: 'Sacsayhuaman_walls.jpg' }, { title: 'Písac', pageimage: 'Pisac.jpg' }] } };
      return files(host, q);
    });
    const wishes = [{ name: 'Sacsayhuamán', near: CUSCO, wikidata: 'Q1' }, { name: 'Pisac', near: CUSCO, wikidata: 'Q2' }];
    expect((await picturesFor(wishes)).map((p) => p?.pageUrl)).toEqual(['https://commons.wikimedia.org/wiki/File:Sacsayhuaman_walls.jpg', 'https://commons.wikimedia.org/wiki/File:Pisac.jpg']);
    expect(calls.map((c) => c.host)).toEqual(['www.wikidata.org', 'en.wikipedia.org', 'commons.wikimedia.org', 'commons.wikimedia.org']);
    expect(calls[2].q.get('titles')).toBe('File:Sacsayhuaman walls.jpg|File:Pisac.jpg');
    expect((await wikidataLinks(['Q1'])).get('Q1')).toEqual({ count: 2, article: 'Sacsayhuamán' });
    await picturesFor(wishes);
    expect(calls).toHaveLength(4);
  });
  it('has none, and no error, when Wikimedia is down', async () => {
    answerWith(() => new Response('', { status: 500 }));
    expect(await picturesFor([{ name: 'Coricancha', near: CUSCO, file: 'Coricancha.jpg' }])).toEqual([null]);
    expect(await heroesFor([CUSCO])).toEqual([null]);
    expect(await pictureFor('Coricancha', CUSCO)).toBeNull();
  });
});

describe('articleFor', () => {
  const at = (title: string, lat: number, lon: number, more = {}) => ({ title, coordinates: [{ lat, lon, primary: true, globe: 'earth' }], ...more });
  it('takes the one that is here, not its namesake', async () => {
    answerWith((_, q) => (q.get('generator') ? undefined : { query: { redirects: [{ from: 'Plaza de Armas (Cusco)', to: 'Plaza de Armas, Cusco' }], pages: [at('Plaza de Armas', -33.44, -70.65), at('Plaza de Armas, Cusco', -13.5167, -71.9786)] } }));
    expect((await articleFor('Plaza de Armas', CUSCO))?.title).toBe('Plaza de Armas, Cusco');
  });
  it('searches when the title leads nowhere, and still wants the name and the spot to agree', async () => {
    answerWith((_, q) => (q.get('generator') ? { query: { pages: [at('Cusco School', -13.52, -71.97, { index: 1 }), at('Moray (Inca ruin)', -13.33, -72.2, { index: 2 })] } } : { query: { pages: [{ title: 'Moray', pageprops: { disambiguation: '' } }] } }));
    expect((await articleFor('Rainbow Mountain', CUSCO))).toBeNull();
    expect((await articleFor('Moray', CUSCO))?.title).toBe('Moray (Inca ruin)');
  });
  it('does not take a place far away', async () => {
    answerWith((_, q) => (q.get('generator') ? undefined : { query: { pages: [at('Sintra', 38.79, -9.39)] } }));
    expect(await articleFor('Sintra', CUSCO)).toBeNull();
    expect((await articleFor('Sintra', [CUSCO, { name: 'Lisbon', country: 'Portugal', lat: 38.72, lng: -9.14 }]))?.title).toBe('Sintra');
  });
});

describe('heroesFor', () => {
  it('uses the lead picture when it is a view, and searches Commons when it is a montage', async () => {
    const wide = { width: 4000, height: 2500 };
    const search = [
      { ...info('Cusco street dog.jpg', wide, { Categories: 'Dogs of Peru|Cusco' }), index: 1 },
      { ...info('View over Cusco.jpg', wide, { Categories: 'Views of Cusco|Peru', Assessments: 'quality' }), index: 2 },
      { ...info('Cusco Restaurant.jpg', wide, { Categories: 'Restaurants in Chicago|Cusco', Assessments: 'featured' }), index: 3 },
      { ...info('Cusco tall.jpg', { width: 2000, height: 4000 }, { Categories: 'Cusco|Peru', Assessments: 'featured' }), index: 4 }
    ];
    const files = commons([info('Cusco montage.jpg', wide, { Categories: 'Cusco' }), info('Lima skyline.jpg', wide, { Categories: 'Skylines of Lima' }), ...search]);
    answerWith((host, q) => {
      if (host === 'en.wikipedia.org') return { query: { pages: [{ title: 'Cusco', pageimage: 'Cusco_montage.jpg', coordinates: [{ lat: -13.52, lon: -71.97 }] }, { title: 'Lima', pageimage: 'Lima_skyline.jpg', coordinates: [{ lat: -12.05, lon: -77.04 }] }] } };
      return q.get('generator') === 'search' ? { query: { pages: search } } : files(host, q);
    });
    const got = await heroesFor([CUSCO, { name: 'Lima', country: 'Peru', lat: -12.05, lng: -77.04 }]);
    expect(got.map((p) => [p?.alt, p?.pageUrl])).toEqual([
      ['Cusco, Peru', 'https://commons.wikimedia.org/wiki/File:View_over_Cusco.jpg'],
      ['Lima, Peru', 'https://commons.wikimedia.org/wiki/File:Lima_skyline.jpg']
    ]);
    expect(got[0]?.thumb).toContain('330px');
  });
});
