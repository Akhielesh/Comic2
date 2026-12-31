import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetProviderUsage } from '../providerUsage.js';
import { __resetWikimedia, kmBetween, wikiPageUrl } from './wikimedia.js';
import { __resetGuides, fetchGuide, guideSource, listingWords, parseGuidePage, WIKIVOYAGE_CREDIT } from './wikivoyage.js';

// Wikitext in the shape Wikivoyage documents (Template:Listing, Template:Marker, Wikivoyage:Listings) and the reply of
// the MediaWiki Action API with formatversion=2 (API:Revisions, Extension:GeoData). Written for the test, not copied
// from a live page: this machine cannot reach the site.
const CUSCO = `{{pagebanner|Cusco banner.jpg}}
<!-- a note to editors {{see|name=Hidden}} -->
'''Cusco''' (also spelt ''Cuzco'') is a city in the [[Peru|Peruvian]] Andes.<ref>{{cite|x}}</ref>

==Understand==
Cusco lies at {{m|3400}} above the sea.
{{cautionbox|The thin air tires most visitors on the first day. '''Rest''' on arrival.}}
===Climate===
{{climate| units = Metric | janhigh = 19 }}
Dry from May to September&nbsp;&ndash; and cold at night.

==Get in==
===By plane===
* {{listing | type=go
| name=Alejandro Velasco Astete International Airport | alt={{IATA|CUZ}} | url= | lat=-13.5357 | long=-71.9388
| content=Taxis to the centre cost {{PEN|15}}, or [https://example.org/taxi S/10] from the road outside.
}}
===By bus===
Buses from [[Lima]] take 22 hours.
{| class="wikitable"
! Company !! Fare
|-
| style="text-align:left" | Cruz del Sur || S/ 120
|}

==Get around==
===By bus===
City buses cost S/1.

==See==
[[File:Cusco plaza.jpg|thumb|The square at [[night]]]]
* {{see
| name=Qorikancha | alt=Temple of the Sun | url=http://qorikancha.example.org/ | email=
| address=Av El Sol | lat=-13.5201 | long=-71.9753 | directions=two blocks from the square
| hours=M-Sa 08:30-17:30, Su 14:00-17:00 | price=Adults S/15, students S/8
| wikidata=Q1165394 | image=Coricancha.jpg | lastedit=2025-11-02
| content=The main temple of the Inca, with a [[Santo Domingo|Dominican]] convent built on its walls. Allow an hour.
}}
* {{marker|type=see|name=Plaza de Armas|lat=-13.5167|long=-71.9786}} is the old main square, with arcades on three sides.
===Museums===
* {{see|name=Museo Inka|price=S/10|lat=NA|long=NA|url=javascript:alert(1)|content=Pottery and mummies.}}

==Do==
* {{do|name=Cooking class|price=US$25|content=Shop at the market, then cook.}}
* {{listing|name=Unsorted thing|content=No type.}}

==Stay safe==
Watch your bag at the market.
`;

describe('parseGuidePage', () => {
  const { sections, listings } = parseGuidePage('Cusco', CUSCO);
  it('gives plain text by heading, with parts under their own path', () => {
    expect(sections.Intro).toBe('Cusco (also spelt Cuzco) is a city in the Peruvian Andes.');
    expect(sections['Understand']).toContain('Cusco lies at 3400 m above the sea.\nThe thin air tires most visitors on the first day. Rest on arrival.');
    expect(sections.Climate).toBe('Dry from May to September – and cold at night.');
    expect(sections['Get in']).toContain('By plane\nAlejandro Velasco Astete International Airport (CUZ). Taxis to the centre cost PEN 15, or S/10 from the road outside.');
    expect(sections['Get in/By bus']).toBe('Buses from Lima take 22 hours.\nCompany, Fare\nCruz del Sur, S/ 120');
    expect(sections['Get around/By bus']).toBe('City buses cost S/1.');
    // Two parts share the name, so neither owns it.
    expect(sections['By bus']).toBeUndefined();
    expect(sections['Stay safe']).toBe('Watch your bag at the market.');
    expect(JSON.stringify(sections)).not.toMatch(/\{\{|\]\]|'''|Hidden|thumb|cite/);
  });
  it('reads listings and markers with their figures as written', () => {
    expect(listings.map((l) => [l.kind, l.name, l.section])).toEqual([
      ['go', 'Alejandro Velasco Astete International Airport', 'Get in/By plane'],
      ['see', 'Qorikancha', 'See'],
      ['see', 'Plaza de Armas', 'See'],
      ['see', 'Museo Inka', 'See/Museums'],
      ['do', 'Cooking class', 'Do'],
      ['other', 'Unsorted thing', 'Do']
    ]);
    expect(listings[1]).toMatchObject({
      alt: 'Temple of the Sun', url: 'http://qorikancha.example.org/', address: 'Av El Sol', lat: -13.5201, lng: -71.9753,
      hours: 'M-Sa 08:30-17:30, Su 14:00-17:00', price: 'Adults S/15, students S/8', wikidata: 'Q1165394', image: 'Coricancha.jpg', edited: '2025-11-02',
      content: 'The main temple of the Inca, with a Dominican convent built on its walls. Allow an hour.',
      pageTitle: 'Cusco', pageUrl: 'https://en.wikivoyage.org/wiki/Cusco'
    });
    expect(listings[2]).toMatchObject({ lat: -13.5167, content: 'Plaza de Armas is the old main square, with arcades on three sides.' });
    // "NA" means: do not put it on a map. An address that is not a web page is no address.
    expect(listings[3]).not.toHaveProperty('lat');
    expect(listings[3]).not.toHaveProperty('url');
  });
  it('gives a source its own words, its credit and the day it was checked', () => {
    const guide = { url: 'https://en.wikivoyage.org/wiki/Cusco', title: 'Cusco', sections, listings, revisedAt: '2026-12-01T10:00:00Z' };
    expect(guideSource(guide, listingWords(listings[1], ['price']), listings[1])).toEqual({
      url: 'https://en.wikivoyage.org/wiki/Cusco', title: 'Cusco travel guide', credit: WIKIVOYAGE_CREDIT, publishedAt: '2025-11-02',
      snippet: 'Qorikancha (Temple of the Sun). Adults S/15, students S/8.'
    });
    expect(guideSource(guide, sections['Stay safe'])).toMatchObject({ publishedAt: '2026-12-01T10:00:00Z' });
  });
  it.each([
    ['open templates', '{{see|name=x|'.repeat(60_000)],
    ['open links', '[['.repeat(200_000)],
    ['deep nesting', '{{a|'.repeat(50_000) + '}}'.repeat(50_000)],
    ['crossed brackets', '{{[['.repeat(80_000) + '}}]]'.repeat(80_000)],
    ['footnotes never closed', '<ref>a'.repeat(80_000)],
    ['comments', '<!--'.repeat(80_000)],
    ['web links never closed', '[http://a.b/ '.repeat(60_000)],
    ['heading marks', '='.repeat(400_000)],
    ['blank lines of spaces', `==${' '.repeat(300_000)}x\n`.repeat(2)]
  ])('stays quick on %s', (_, hostile) => {
    const start = performance.now();
    parseGuidePage('X', hostile);
    expect(performance.now() - start).toBeLessThan(2_500);
  });
});

// ---------------------------------------------------------- the network ------

const page = (title: string, content: string, at?: [number, number], more: Record<string, unknown> = {}) => ({
  pageid: 1, ns: 0, title,
  revisions: [{ timestamp: '2026-12-01T10:00:00Z', slots: { main: { contentmodel: 'wikitext', contentformat: 'text/x-wiki', content } } }],
  ...(at ? { coordinates: [{ lat: at[0], lon: at[1], primary: true, globe: 'earth' }] } : {}),
  ...more
});
const calls: URLSearchParams[] = [];
const answerWith = (route: (q: URLSearchParams) => unknown) => {
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const q = new URL(input).searchParams;
    calls.push(q);
    const body = route(q);
    if (body instanceof Response) return body;
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' } });
  }));
};
const PLACE = { name: 'Cusco', country: 'Peru', lat: -13.5168, lng: -71.9788 };

beforeEach(() => {
  calls.length = 0;
  __resetGuides();
  __resetWikimedia();
  __resetProviderUsage();
});
afterEach(() => vi.unstubAllGlobals());

describe('fetchGuide', () => {
  it('finds the page by name, follows a redirect, asks once and keeps the answer', async () => {
    answerWith(() => ({ batchcomplete: true, query: { redirects: [{ from: 'Cuzco', to: 'Cusco' }], pages: [page('Cusco', CUSCO, [-13.52, -71.97]), { ns: 0, title: 'Cuzco (Peru)', missing: true }] } }));
    const [a, b] = await Promise.all([fetchGuide({ ...PLACE, name: 'Cuzco' }), fetchGuide({ ...PLACE, name: 'Cuzco' })]);
    expect(a).toMatchObject({ title: 'Cusco', url: 'https://en.wikivoyage.org/wiki/Cusco', revisedAt: '2026-12-01T10:00:00Z' });
    expect(b).toBe(a);
    expect(calls).toHaveLength(1);
    expect(calls[0].get('titles')).toBe('Cuzco|Cuzco (Peru)|Cuzco (city)');
  });
  it('does not take a namesake in another country', async () => {
    answerWith((q) =>
      q.get('generator')
        ? { query: { pages: [] } }
        : { query: { pages: [page('Santiago', 'A town in the Philippines.', [16.69, 121.55]), page('Santiago (Chile)', 'The capital of Chile.', [-33.45, -70.66])] } });
    expect((await fetchGuide({ name: 'Santiago', country: 'Chile', lat: -33.44, lng: -70.65 }))?.title).toBe('Santiago (Chile)');
    // Without a point on the map, the country has to be named on the page.
    expect(await fetchGuide({ name: 'Santiago', country: 'Cuba' })).toBeNull();
  });
  it('passes over a page of namesakes and looks at the spot itself', async () => {
    answerWith((q) => {
      if (q.get('generator') === 'search') return { query: { pages: [page('Peru', 'Machu Picchu Pueblo is in Peru.', [-10, -76], { index: 1 })] } };
      if (q.get('generator') === 'geosearch') return { query: { pages: [page('Machu Picchu', 'The ruins.', [-13.163, -72.545]), page('Aguas Calientes (Peru)', 'The town below the ruins.', [-13.155, -72.525])] } };
      return { query: { pages: [page('Machu Picchu Pueblo', '{{disamb}}', undefined, { pageprops: { disambiguation: '' } })] } };
    });
    expect((await fetchGuide({ name: 'Machu Picchu Pueblo', country: 'Peru', lat: -13.1547, lng: -72.5254 }))?.title).toBe('Aguas Calientes (Peru)');
  });
  it('takes a country by its own name', async () => {
    answerWith(() => ({ query: { pages: [page('Georgia', '{{disamb}}'), page('Georgia (country)', '==Stay safe==\nIt is safe.', [42, 43.5])] } }));
    expect((await fetchGuide({ name: 'Georgia', country: 'Georgia' }))?.sections['Stay safe']).toBe('It is safe.');
  });
  it('reads the nearest districts of a city that is split', async () => {
    const names = ['Far', 'Shibuya', 'Ueno', 'Asakusa', 'Ginza', 'Shinjuku', 'Chiyoda'];
    answerWith((q) => {
      if (q.get('prop') === 'coordinates') return { query: { pages: names.map((n, i) => ({ title: `Tokyo/${n}`, coordinates: [{ lat: n === 'Far' ? 33 : 35.6 + i / 100, lon: 139.7 }] })) } };
      const titles = q.get('titles')!.split('|');
      if (titles[0] === 'Tokyo') return { query: { pages: [page('Tokyo', `Capital of Japan. ${names.map((n) => `[[Tokyo/${n}|${n}]]`).join(', ')}`, [35.68, 139.7])] } };
      return { query: { pages: titles.map((t) => page(t, `==See==\n* {{see|name=Sight of ${t}|price=¥500}}`, [35.6, 139.7])) } };
    });
    const guide = await fetchGuide({ name: 'Tokyo', country: 'Japan', lat: 35.68, lng: 139.69 });
    expect(guide?.listings).toHaveLength(6);
    expect(guide?.listings.some((l) => l.name.includes('Far'))).toBe(false);
    expect(guide?.listings.find((l) => l.name === 'Sight of Tokyo/Shibuya')).toMatchObject({ pageUrl: 'https://en.wikivoyage.org/wiki/Tokyo/Shibuya', price: '¥500' });
    expect(calls).toHaveLength(3);
  });
  it.each([
    ['an error page', () => new Response('<html>', { status: 503 })],
    ['a page that is not data', () => new Response('<html>', { status: 200, headers: { 'content-type': 'text/html' } })],
    ['an API error', () => ({ error: { code: 'internal_api_error', info: 'x' } })],
    ['nothing', () => ({ batchcomplete: true })]
  ])('gives null, never an error, for %s', async (_, reply) => {
    answerWith(reply);
    await expect(fetchGuide(PLACE)).resolves.toBeNull();
  });
  it('asks nobody for a while after "too many requests"', async () => {
    answerWith(() => new Response('', { status: 429 }));
    expect(await fetchGuide(PLACE)).toBeNull();
    expect(await fetchGuide(PLACE)).toBeNull();
    expect(calls).toHaveLength(1);
  });
  it('lets one caller leave without stopping the others', async () => {
    let send!: () => void;
    const held = new Promise<void>((r) => (send = r));
    vi.stubGlobal('fetch', vi.fn(async () => {
      await held;
      return new Response(JSON.stringify({ query: { pages: [page('Cusco', CUSCO, [-13.52, -71.97])] } }), { headers: { 'content-type': 'application/json' } });
    }));
    const leaving = new AbortController();
    const [first, second] = [fetchGuide(PLACE, leaving.signal), fetchGuide(PLACE)];
    leaving.abort();
    expect(await first).toBeNull();
    send();
    expect((await second)?.title).toBe('Cusco');
  });
});

describe('small helpers', () => {
  it('writes page addresses and measures distance', () => {
    expect(wikiPageUrl('en.wikivoyage.org', 'Aguas Calientes (Peru)')).toBe('https://en.wikivoyage.org/wiki/Aguas_Calientes_(Peru)');
    expect(wikiPageUrl('en.wikivoyage.org', 'What? #1')).toBe('https://en.wikivoyage.org/wiki/What%3F_%231');
    expect(kmBetween({ lat: 51.5, lng: -0.12 }, { lat: 48.86, lng: 2.35 })).toBeCloseTo(341, -1);
  });
});
