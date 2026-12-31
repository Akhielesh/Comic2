import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import {
  flagEmoji,
  countryToMetrics,
  countryInfoTool,
  ipLookupTool,
  weekdayUtc,
  holidaysToTable,
  sunTimesToMetrics,
  zipPlacesToTable,
  countryClocks,
  countryFrom,
  countryOfPostcode,
  publicHolidaysTool,
  sunTimesTool,
  worldTimeTool,
  zipLookupTool
} from './geo.js';
import { __resetGeocode } from './geocode.js';
import { sunDay } from '../../lib/geo/sun.js';
import { __resetProviderUsage } from '../../lib/providerUsage.js';
import { __resetCountryCache } from './wikipedia.js';
import { entitiesReply, FRANCE, FRANCE_LABELS, MISSING_REPLY, RETIRED_API_REPLY, searchReply } from './__fixtures__/wikidata.js';

/** Stub fetch with a router over the parsed URL; returns the list of requested URLs. */
const stubFetch = (route: (url: URL) => unknown): string[] => {
  const urls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: unknown) => {
      const raw = String(input);
      urls.push(raw);
      const body = route(new URL(raw));
      if (body instanceof Response) return body;
      if (body instanceof Error) throw body;
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    })
  );
  return urls;
};

/** No key, token or address may ever travel over plain HTTP. */
const expectNoSecretOverHttp = (urls: string[]): void => {
  for (const url of urls.filter((u) => u.startsWith('http://'))) {
    expect(url, url).not.toMatch(/access_key=|token=|key=/i);
    expect(url, url).not.toMatch(/\b\d{1,3}(?:\.\d{1,3}){3}\b|[0-9a-f]*::[0-9a-f]*/i);
  }
};

beforeEach(() => {
  __resetProviderUsage();
  __resetCountryCache();
  __resetGeocode();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('flagEmoji', () => {
  it('converts ISO alpha-2 codes to regional-indicator flags', () => {
    expect(flagEmoji('JP')).toBe('🇯🇵');
    expect(flagEmoji('us')).toBe('🇺🇸');
  });
  it('returns an empty string for invalid input', () => {
    expect(flagEmoji('')).toBe('');
    expect(flagEmoji('USA')).toBe('');
    expect(flagEmoji(undefined)).toBe('');
  });
});

describe('countryToMetrics', () => {
  const japan = {
    id: 'Q17',
    name: 'Japan',
    alpha2: 'JP',
    capitals: ['Tokyo'],
    population: 124_000_000,
    populationYear: 2024,
    areaKm2: 377_975,
    currencies: ['Japanese yen'],
    languages: ['Japanese'],
    continents: ['Asia'],
    url: 'https://www.wikidata.org/wiki/Q17'
  };

  it('puts the flag emoji in the title and core facts in tiles', () => {
    const board = countryToMetrics(japan);
    expect(board.title).toBe('🇯🇵 Japan');
    const byLabel = Object.fromEntries(board.tiles.map((t) => [t.label, t]));
    expect(byLabel['Population'].value).toBe(124_000_000);
    expect(byLabel['Area']).toMatchObject({ value: 377_975, unit: 'km²' });
    expect(byLabel['Capital'].value).toBe('Tokyo');
    expect(byLabel['Continent'].value).toBe('Asia');
    expect(byLabel['Currency'].value).toBe('Japanese yen');
    expect(byLabel['Languages'].value).toBe('Japanese');
  });

  it('summarizes many languages and currencies as glanceable values', () => {
    const board = countryToMetrics({
      ...japan,
      name: 'South Africa',
      alpha2: 'ZA',
      languages: ['Afrikaans', 'English', 'Zulu', 'Xhosa'],
      currencies: ['South African rand', 'euro']
    });
    const byLabel = Object.fromEntries(board.tiles.map((t) => [t.label, t]));
    expect(byLabel['Languages']).toMatchObject({ value: 4, unit: 'incl. Afrikaans' });
    expect(byLabel['Currencies'].value).toBe('South African rand, euro');
  });

  it('survives a sparse record without throwing', () => {
    const board = countryToMetrics({ id: 'Q1', name: 'Atlantis', capitals: [], currencies: [], languages: [], continents: [], url: 'https://www.wikidata.org/wiki/Q1' });
    expect(board.title).toBe('Atlantis');
    expect(board.tiles.length).toBeGreaterThan(0);
  });
});

describe('country_info', () => {
  it('answers from Wikidata with the fact board, the flag and a source link', async () => {
    const urls = stubFetch((u) => (u.searchParams.get('ids') ? FRANCE_LABELS : entitiesReply(FRANCE)));
    const out = await countryInfoTool.execute({ country: 'France' });
    expect(urls.every((u) => u.startsWith('https://www.wikidata.org/w/api.php?'))).toBe(true);
    expect(urls.some((u) => u.includes('restcountries'))).toBe(false);
    expect(out.content).toContain('France');
    expect(out.content).toContain('Capital: Paris');
    expect(out.content).toContain('Population: 68,000,000 (2024)');
    expect(out.content).toContain('Currency: euro');
    expect(out.images).toEqual([{ url: 'https://flagcdn.com/w320/fr.png', title: 'Flag of France', source: 'flagcdn.com' }]);
    expect(out.citations).toEqual([{ url: 'https://www.wikidata.org/wiki/Q142', title: 'France — Wikidata' }]);
    expect(out.artifacts?.[0]).toMatchObject({ type: 'metric_board', data: { title: '🇫🇷 France' } });
  });

  it('says the source is offline, never "not found", when the reply is not a country answer', async () => {
    stubFetch(() => RETIRED_API_REPLY);
    const out = await countryInfoTool.execute({ country: 'France' });
    expect(out.content).toContain('The country facts source is offline right now');
    expect(out.content).not.toMatch(/not found|no country found/i);
    expect(out.artifacts).toBeUndefined();
  });

  it('says the source is offline on a network failure too', async () => {
    stubFetch(() => new Error('getaddrinfo ENOTFOUND'));
    const out = await countryInfoTool.execute({ country: 'France' });
    expect(out.content).toContain('The country facts source is offline right now');
    expect(out.content).not.toMatch(/not found/i);
  });

  it('says the source is busy, sending nothing, when the Wikidata budget is spent', async () => {
    vi.stubEnv('PROVIDER_BUDGETS', JSON.stringify({ wikidata: { perMin: 0, perDay: 0 } }));
    __resetProviderUsage();
    const urls = stubFetch(() => entitiesReply(FRANCE));
    const out = await countryInfoTool.execute({ country: 'France' });
    expect(urls).toEqual([]);
    expect(out.content).toContain('The country facts source is busy right now');
    expect(out.content).not.toMatch(/not found/i);
  });

  it('says "not found" only when the source answered and nothing matched', async () => {
    stubFetch((u) => (u.searchParams.get('list') === 'search' ? searchReply() : MISSING_REPLY));
    const out = await countryInfoTool.execute({ country: 'Atlantis' });
    expect(out.content).toBe('No country found matching "Atlantis".');
  });
});

describe('ip_lookup', () => {
  it('without IPINFO_TOKEN says it needs a data source and sends nothing', async () => {
    vi.stubEnv('IPINFO_TOKEN', '');
    const urls = stubFetch(() => ({ status: 'success', city: 'Somewhere' }));
    const out = await ipLookupTool.execute({ ip: '203.0.113.7' });
    expect(out.content).toContain('IP lookup needs a configured data source');
    expect(urls).toEqual([]);
  });

  it('with a token asks IPinfo over HTTPS only, and a failure falls back to nothing', async () => {
    vi.stubEnv('IPINFO_TOKEN', 'test-token');
    const urls = stubFetch(() => new Response('nope', { status: 503 }));
    const out = await ipLookupTool.execute({ ip: '203.0.113.7' });
    expect(out.content).toMatch(/^IP lookup failed/);
    expect(urls).toHaveLength(2); // a 503 is asked once more, at the same place
    expect(urls.every((u) => u.startsWith('https://api.ipinfo.io/lite/203.0.113.7?token='))).toBe(true);
    expect(urls.some((u) => u.includes('ip-api'))).toBe(false);
    expectNoSecretOverHttp(urls);
  });

  it('with a token answers country and network from IPinfo', async () => {
    vi.stubEnv('IPINFO_TOKEN', 'test-token');
    stubFetch(() => ({ ip: '203.0.113.7', country: 'Exampleland', country_code: 'EX', continent: 'Nowhere', asn: 'AS64500', as_name: 'Example Net' }));
    const out = await ipLookupTool.execute({ ip: '203.0.113.7' });
    expect(out.content).toContain('Country: Exampleland (EX)');
    expect(out.content).toContain('Network: AS64500 — Example Net');
    expect(out.notice).toBeUndefined();
  });
});

describe('weekdayUtc / holidaysToTable', () => {
  it('computes the UTC weekday for an ISO date', () => {
    expect(weekdayUtc('2026-07-04')).toBe('Saturday');
    expect(weekdayUtc('2026-12-25')).toBe('Friday');
    expect(weekdayUtc('garbage')).toBe('—');
  });

  it('builds a date/holiday/weekday table that says when a feast runs for days or can still move', () => {
    const table = holidaysToTable('Turkey', 2027, [
      { name: "New Year's Day", from: '2027-01-01', to: '2027-01-01' },
      { name: 'Feast of Breaking the Fast', from: '2027-03-09', to: '2027-03-11', moon: true }
    ], 'A list, CC BY-SA 4.0');
    expect(table.title).toBe('Public holidays in Turkey, 2027');
    expect(table.columns.map((c) => c.label)).toEqual(['Date', 'Holiday', 'Weekday']);
    expect(table.rows[0]).toEqual(['2027-01-01', { value: "New Year's Day", sub: undefined }, 'Friday']);
    expect(table.rows[1]).toEqual(['2027-03-09', { value: 'Feast of Breaking the Fast', sub: '3 days, to 2027-03-11. Set by the moon: can move a day or two' }, 'Tuesday to Thursday']);
    expect(table.caption).toContain('A list, CC BY-SA 4.0');
  });
});

describe('public_holidays', () => {
  it('answers without asking anyone, for a name as for a code, with the credit', async () => {
    const urls = stubFetch(() => new Error('no network in this test'));
    const byName = await publicHolidaysTool.execute({ country: 'Austria', year: 2027 });
    expect(byName.content).toContain('Public holidays in Austria for 2027');
    expect(byName.artifacts?.[0].type).toBe('data_table');
    expect(byName.citations?.[0].url).toMatch(/^https:/);
    expect((await publicHolidaysTool.execute({ country: 'AT', year: 2027 })).content).toBe(byName.content);
    expect(urls).toEqual([]);
  });

  it('sends the question on when the list does not reach the year, and never invents a list', async () => {
    const out = await publicHolidaysTool.execute({ country: 'France', year: 2055 });
    expect(out).toMatchObject({ failure: 'empty', nextStep: { routes: [{ kind: 'send', text: expect.stringContaining('official public holidays in France 2055') }] } });
    expect(await publicHolidaysTool.execute({ country: 'Atlantis' })).toMatchObject({ failure: 'input' });
  });
});

describe('countryFrom', () => {
  it('reads a name whole instead of cutting it to two letters', () => {
    expect(['Austria', 'China', 'Sweden', 'the Netherlands', 'gb', 'Turkey'].map(countryFrom)).toEqual(['AT', 'CN', 'SE', 'NL', 'GB', 'TR']);
    expect(countryFrom('Atlantis')).toBeNull();
    expect(countryFrom('XX')).toBeNull();
  });
});

describe('sun_times', () => {
  it('gives the times by the clock of the place, for a listed city without a request', async () => {
    const urls = stubFetch(() => new Error('no network in this test'));
    const out = await sunTimesTool.execute({ location: 'Sydney, Australia', date: '2026-12-21' });
    expect(out.content).toContain('local time (Australia/Sydney)');
    const tiles = (out.artifacts![0].data as { tiles: { label: string; value: string }[] }).tiles;
    expect(tiles.find((t) => t.label === 'Sunrise')?.value).toMatch(/^05:4\d$/);
    expect(tiles.find((t) => t.label === 'Sunset')?.value).toMatch(/^20:0\d$/);
    expect(urls).toEqual([]);
  });

  it('says "up all day" in the far north and names the day of a sunset after midnight', () => {
    const board = sunTimesToMetrics('Reykjavik, Iceland', '2026-06-21', sunDay(64.15, -21.94, '2026-06-21'), 'Atlantic/Reykjavik');
    expect(board.tiles.find((t) => t.label === 'Sunset')?.value).toMatch(/^00:\d\d \(Mon\)$/);
    expect(sunTimesToMetrics('Tromso', '2026-06-21', sunDay(69.65, 18.96, '2026-06-21'), 'Europe/Oslo').tiles[0]).toEqual({ label: 'Sun', value: 'Up all day' });
  });

  it('a place look-up that does not answer is not "no such place"', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    stubFetch(() => new Response('busy', { status: 500 }));
    expect(await sunTimesTool.execute({ location: 'Little Harbour' })).toMatchObject({ failure: 'provider', notice: { message: expect.stringContaining('did not answer') } });
    __resetGeocode();
    stubFetch(() => []);
    expect(await sunTimesTool.execute({ location: 'Little Harbour' })).toMatchObject({ failure: 'empty' });
  });
});

describe('world_time', () => {
  it('shows every clock of a country that has several, and one for a country that has one', async () => {
    const urls = stubFetch(() => new Error('no network in this test'));
    const winter = new Date('2026-01-15T12:00:00Z');
    expect(countryClocks('US', winter).map((z) => z.label)).toEqual(expect.arrayContaining(['Honolulu', 'Los Angeles', 'Chicago', 'New York City']));
    const japan = await worldTimeTool.execute({ location: 'Japan' });
    expect((japan.artifacts![0].data as { zones: object[] }).zones).toEqual([{ label: 'Tokyo, Japan', tz: 'Asia/Tokyo' }]);
    const many = await worldTimeTool.execute({ location: 'United States' });
    expect(many.content).toMatch(/different times now/);
    expect((await worldTimeTool.execute({ location: 'Europe/Paris' })).content).toContain('Paris (Europe/Paris)');
    expect((await worldTimeTool.execute({ location: 'PST' })).content).toContain('America/Los_Angeles');
    expect(urls).toEqual([]);
  });
});

describe('zip_lookup', () => {
  it('reads the country from its name, or from the shape of the code, and asks when neither says', async () => {
    const urls = stubFetch(() => ({ places: [{ 'place name': 'Sampletown', state: 'Vienna', latitude: '48.2', longitude: '16.37' }] }));
    expect((await zipLookupTool.execute({ zip: '1010', country: 'Austria' })).content).toContain('1010, Austria');
    expect(urls[0]).toBe('https://api.zippopotam.us/at/1010');
    await zipLookupTool.execute({ zip: 'SW1A 1AA' });
    expect(urls[1]).toBe('https://api.zippopotam.us/gb/SW1A');
    expect(await zipLookupTool.execute({ zip: '1010' })).toMatchObject({ failure: 'input' });
    expect(countryOfPostcode('K1A 0B1')).toBe('CA');
  });

  it('asks the map when the code list does not answer', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    stubFetch((u) => (u.hostname === 'api.zippopotam.us' ? new Response('', { status: 500 }) : [{ lat: '52.5', lon: '13.4', display_name: '10115, Sample Quarter, Berlin, Germany', address: { country_code: 'de' } }]));
    const out = await zipLookupTool.execute({ zip: '10115', country: 'Germany' });
    expect(out.failure).toBeUndefined();
    expect((out.artifacts![0].data as { rows: unknown[][] }).rows[0].slice(0, 1)).toEqual(['Sample Quarter, Berlin']);
  });
});

describe('zipPlacesToTable', () => {
  it('maps Zippopotam places to rows with numeric coordinates', () => {
    const table = zipPlacesToTable('90210', 'United States', [
      { 'place name': 'Beverly Hills', state: 'California', latitude: '34.0901', longitude: '-118.4065' }
    ]);
    expect(table.title).toBe('90210, United States');
    expect(table.rows[0]).toEqual(['Beverly Hills', 'California', 34.0901, -118.4065]);
  });

  it('nulls out unparseable coordinates', () => {
    const table = zipPlacesToTable('XX', 'Nowhere', [{ 'place name': 'X', state: '', latitude: 'n/a', longitude: '' }]);
    expect(table.rows[0]).toEqual(['X', '—', null, null]);
  });
});
