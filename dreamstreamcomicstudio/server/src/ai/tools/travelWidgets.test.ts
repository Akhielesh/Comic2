// @vitest-environment node
// get_flight_status: an API key never crosses the network over plain HTTP (a key that only works
// over HTTP counts as no key), and without live data the card carries the flight number only —
// never times, gates, terminals or delays the model remembers.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetProviderUsage } from '../../lib/providerUsage.js';
import { __resetAdvisories } from '../../lib/travel/advisories.js';
import { __resetPractical } from '../../lib/travel/practical.js';
import type { WorldClocksArtifact } from '../../../../apiTypes.js';
import { boardingPassTool, cheatsheetTool, clocksAreLocal, flightStatusTool, loyaltyWalletTool, tripBudgetTool, tripCountdownTool, worldClocksTool } from './travelWidgets.js';
import { __resetWeather } from './weather.js';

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

/** What the model might pass from memory: none of it may reach the card when there is no live data. */
const REMEMBERED = {
  flightNumber: 'ua 2402',
  airline: 'United',
  status: 'active',
  departure: { code: 'SFO', city: 'San Francisco', scheduled: '2026-11-19T09:15:00', terminal: 'I', gate: 'G92' },
  arrival: { code: 'HND', city: 'Tokyo', scheduled: '2026-11-20T13:05:00', terminal: '3' }
};

/** The card without live data: the flight number and airline only. */
const CARD = { flightNumber: 'UA2402', airline: 'United', live: false, unavailable: true };

const TIME_FIELDS = /scheduled|estimated|actual|gate|terminal|delay|progress|departure|arrival|altitude|speed|asOf/i;

const LIVE_RECORD = {
  data: [
    {
      flight_status: 'active',
      airline: { name: 'United Airlines' },
      flight: { iata: 'UA2402' },
      departure: { iata: 'SFO', airport: 'San Francisco International', scheduled: '2026-11-19T09:15:00+00:00', actual: '2026-11-19T09:32:00+00:00', delay: 17, gate: 'G92' },
      arrival: { iata: 'HND', airport: 'Haneda', scheduled: '2026-11-20T13:05:00+00:00', estimated: '2026-11-20T13:18:00+00:00' },
      live: { altitude: 10600, speed_horizontal: 905 }
    }
  ]
};

beforeEach(() => __resetProviderUsage());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('get_flight_status without a live data source', () => {
  it('shows the flight number only: no times, gates, terminals or delays, and sends nothing', async () => {
    vi.stubEnv('AVIATIONSTACK_API_KEY', '');
    const urls = stubFetch(() => LIVE_RECORD);
    const out = await flightStatusTool.execute(REMEMBERED);
    expect(urls).toEqual([]);
    expect(out.artifacts).toEqual([
      { type: 'flight_status', data: { flightNumber: 'UA2402', airline: 'United', live: false, unavailable: true } }
    ]);
    expect(JSON.stringify(out.artifacts)).not.toMatch(TIME_FIELDS);
    expect(out.content).toContain('Live status needs a data source. Do not state times, gates or delays.');
    expect(out.content).not.toMatch(/SFO|HND|09:15|schedule/i);
  });

  it('tells the model so in its description, and no longer asks it for a remembered schedule', () => {
    expect(flightStatusTool.description).toMatch(/do not state times, gates or delays/i);
    expect(flightStatusTool.description).not.toMatch(/pass whatever schedule|schedule-only/i);
    const props = (flightStatusTool.parameters as { properties: Record<string, unknown> }).properties;
    expect(Object.keys(props).sort()).toEqual(['airline', 'flightNumber']);
  });
});

describe('get_flight_status with a key', () => {
  it('asks aviationstack over HTTPS and renders the live record', async () => {
    vi.stubEnv('AVIATIONSTACK_API_KEY', 'test-key');
    const urls = stubFetch(() => LIVE_RECORD);
    const out = await flightStatusTool.execute({ flightNumber: 'UA2402' });
    expect(urls).toHaveLength(1);
    expect(urls[0].startsWith('https://api.aviationstack.com/v1/flights?')).toBe(true);
    const data = out.artifacts?.[0]?.data as Record<string, unknown>;
    expect(data).toMatchObject({ flightNumber: 'UA2402', status: 'active', live: true, delayMin: 17 });
    expect(data.unavailable).toBeUndefined();
  });

  it('reads the clocks as the airports show them, and works out the way from the reported position', async () => {
    vi.stubEnv('AVIATIONSTACK_API_KEY', 'test-key');
    const [f] = LIVE_RECORD.data;
    stubFetch(() => ({
      data: [{
        ...f,
        departure: { ...f.departure, timezone: 'America/Los_Angeles', terminal: 'I' },
        arrival: { ...f.arrival, timezone: 'Asia/Tokyo', terminal: '3', baggage: '5', delay: 13 },
        aircraft: { iata: 'B77W', registration: 'N2352U' },
        live: { ...f.live, latitude: 47.5, longitude: -165.2, updated: '2026-11-20T00:10:00+00:00', is_ground: false }
      }]
    }));
    const out = await flightStatusTool.execute({ flightNumber: 'UA2402' });
    expect(out.artifacts?.[0]?.data).toMatchObject({
      // 09:15 in San Francisco is 17:15 UTC; 13:05 in Tokyo is 04:05 UTC.
      departure: { city: 'San Francisco', airport: 'San Francisco International', scheduled: '2026-11-19T17:15:00.000Z', actual: '2026-11-19T17:32:00.000Z', tz: 'America/Los_Angeles', lat: 37.62 },
      arrival: { city: 'Tokyo', scheduled: '2026-11-20T04:05:00.000Z', estimated: '2026-11-20T04:18:00.000Z', belt: '5', delayMin: 13 },
      position: { lat: 47.5, lng: -165.2, at: '2026-11-20T00:10:00.000Z' }, progressFrom: 'position', aircraft: 'B77W, N2352U', source: { name: 'aviationstack' }
    });
    const data = out.artifacts?.[0]?.data as { distanceKm: number; leftKm: number; progressPct: number };
    expect(data.distanceKm).toBeGreaterThan(8200);
    expect(data.distanceKm).toBeLessThan(8400);
    expect(data.progressPct).toBeGreaterThan(35);
    expect(data.progressPct).toBeLessThan(55);
    expect(out.content).toContain('Left San Francisco (SFO) 2026-11-19 09:32 local time, planned 2026-11-19 09:15, terminal I, gate G92.');
    expect(out.content).toContain('baggage belt 5');
  });

  it('takes the reading of the clocks that gives the flight a possible length', () => {
    const at = (scheduled: string, timezone: string) => ({ scheduled: `${scheduled}+00:00`, timezone });
    const day = '2026-06-10T';
    expect(clocksAreLocal(at(`${day}09:15:00`, 'America/New_York'), at(`${day}12:20:00`, 'America/Los_Angeles'), 3983)).toBe(true);
    // The same flight written in UTC.
    expect(clocksAreLocal(at(`${day}13:15:00`, 'America/New_York'), at(`${day}19:20:00`, 'America/Los_Angeles'), 3983)).toBe(false);
    // One zone and no other evidence: the airport's clock. A departure that has happened cannot be later than now.
    expect(clocksAreLocal(at(`${day}13:15:00`, 'Europe/Paris'), at(`${day}14:20:00`, 'Europe/Paris'), undefined)).toBe(true);
    const left = { ...at(`${day}13:15:00`, 'America/New_York'), actual: `${day}13:20:00+00:00` };
    expect(clocksAreLocal(left, at(`${day}14:20:00`, 'America/New_York'), undefined, Date.parse(`${day}13:40:00Z`))).toBe(false);
  });

  it('never retries over plain HTTP when HTTPS is refused: a key that works only over HTTP counts as no key', async () => {
    vi.stubEnv('AVIATIONSTACK_API_KEY', 'test-key');
    const urls = stubFetch((u) =>
      u.protocol === 'https:'
        ? new Response(JSON.stringify({ error: { code: 'https_access_restricted' } }), { status: 403 })
        : LIVE_RECORD
    );
    const out = await flightStatusTool.execute(REMEMBERED);
    expect(urls).toHaveLength(1);
    expect(urls.every((u) => u.startsWith('https://'))).toBe(true);
    for (const url of urls.filter((u) => u.startsWith('http://'))) expect(url).not.toMatch(/access_key=|token=/);
    expect(out.artifacts).toEqual([
      { type: 'flight_status', data: { flightNumber: 'UA2402', airline: 'United', live: false, unavailable: true } }
    ]);
    expect(out.content).toContain('Do not state times, gates or delays.');
    expect(out.notice?.level).toBe('warn');
    expect(out.notice?.message).toMatch(/HTTPS/);
  });

  it('a live source with no record shows the flight number only, and says the source has no record', async () => {
    vi.stubEnv('AVIATIONSTACK_API_KEY', 'test-key');
    stubFetch(() => ({ data: [] }));
    const out = await flightStatusTool.execute(REMEMBERED);
    expect(JSON.stringify(out.artifacts)).not.toMatch(TIME_FIELDS);
    expect(out.artifacts?.[0]?.data).toEqual({ ...CARD, unavailableReason: 'no_record' });
    expect(out.content).toContain('has no record for UA2402 right now');
    expect(out.content).toContain('Do not state times, gates or delays.');
    expect(out.content).not.toMatch(/needs a data source/);
    expect(out.notice).toMatchObject({ level: 'info' });
    expect(out.notice?.message).toMatch(/no live record for UA2402/);
  });
});

/** A 200 reply carrying an aviationstack error body instead of a `data` list. */
const errorBody = (code: string) => () => ({ error: { code, message: 'x' } });

describe('get_flight_status names the real reason when there is no live record', () => {
  beforeEach(() => vi.stubEnv('AVIATIONSTACK_API_KEY', 'test-key'));

  it('a 200 reply that refuses HTTPS is not "no record": the key counts as no key', async () => {
    stubFetch(errorBody('https_access_restricted'));
    const out = await flightStatusTool.execute(REMEMBERED);
    expect(out.artifacts?.[0]?.data).toEqual(CARD);
    expect(out.content).not.toMatch(/no record|No live record/i);
    expect(out.content).toContain('Live status needs a data source. Do not state times, gates or delays.');
    expect(out.notice).toMatchObject({ level: 'warn' });
    expect(out.notice?.message).toMatch(/HTTPS/);
  });

  it('a spent call budget sends nothing and says busy, not HTTPS', async () => {
    vi.stubEnv('PROVIDER_BUDGETS', JSON.stringify({ aviationstack: { perMin: 0, perDay: 0 } }));
    __resetProviderUsage();
    const urls = stubFetch(() => LIVE_RECORD);
    const out = await flightStatusTool.execute(REMEMBERED);
    expect(urls).toEqual([]);
    expect(out.artifacts?.[0]?.data).toEqual({ ...CARD, unavailableReason: 'busy' });
    expect(out.content).toMatch(/busy right now/);
    expect(out.content).toContain('Do not state times, gates or delays.');
    expect(out.notice?.message).not.toMatch(/HTTPS|free key/);
    expect(out.notice?.message).toMatch(/busy/);
  });

  it("the plan's usage or rate limit (a 200 error body or a 429) is busy too", async () => {
    for (const route of [errorBody('usage_limit_reached'), errorBody('rate_limit_reached'), () => new Response('{}', { status: 429 })]) {
      __resetProviderUsage();
      stubFetch(route);
      const out = await flightStatusTool.execute(REMEMBERED);
      expect(out.artifacts?.[0]?.data).toEqual({ ...CARD, unavailableReason: 'busy' });
      expect(out.notice?.message).not.toMatch(/HTTPS|free key/);
    }
  });

  it('a network error, a deadline or a reply without a data list is "did not answer", never "no record" or HTTPS', async () => {
    for (const route of [() => new Error('getaddrinfo ENOTFOUND'), errorBody('internal_error'), () => ({ pagination: {} }), () => new Response('{}', { status: 500 })]) {
      __resetProviderUsage();
      stubFetch(route);
      const out = await flightStatusTool.execute(REMEMBERED);
      expect(out.artifacts?.[0]?.data).toEqual({ ...CARD, unavailableReason: 'no_answer' });
      expect(out.content).toMatch(/did not answer/);
      expect(out.content).not.toMatch(/no record/i);
      expect(out.notice?.level).toBe('warn');
      expect(out.notice?.message).not.toMatch(/HTTPS|free key|no live record/);
    }
  });
});

describe('render_world_clocks', () => {
  const zones = [{ label: 'London', tz: 'Europe/London' }, { label: 'New York', tz: 'America/New_York' }];
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-15T12:20:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('works out the shared hours and the best starts, so nobody adds hours in their head', async () => {
    const out = await worldClocksTool.execute({ zones, meetingAt: '2026-10-16T15:00:00+01:00', meetingMinutes: 30 });
    expect(out.content).toContain('Now: 2026-10-15 13:20 in London, 2026-10-15 08:20 in New York.');
    expect(out.content).toContain('Both are awake now, until 22:00 in London.');
    expect(out.content).toContain('Best starts for 30 minutes: 2026-10-15 14:00 in London, 2026-10-15 09:00 in New York');
    expect(out.content).toContain('The time asked about: 2026-10-16 15:00 in London, 2026-10-16 10:00 in New York.');
    expect(out.content).toContain('Clocks go back an hour in London on 2026-10-25.');
    expect(out.artifacts?.[0]).toMatchObject({ type: 'world_clocks', data: { zones, meet: { at: '2026-10-16T14:00:00.000Z', minutes: 30 } } });
  });
  it('leaves out what it cannot use: an unknown zone, a meeting that is over, half a working day', async () => {
    const out = await worldClocksTool.execute({ zones: [...zones, { label: 'Atlantis', tz: 'Sea/Atlantis' }, { label: 'Paris', tz: 'Europe/Paris', workStart: 10 }], meetingAt: '2026-10-01T15:00:00Z', meetingMinutes: 5 });
    const data = out.artifacts?.[0].data as WorldClocksArtifact;
    expect(data.zones.map((z) => z.label)).toEqual(['London', 'New York', 'Paris']);
    expect(data.zones[2].workStart).toBeUndefined();
    expect(data.meet).toBeUndefined();
    expect((await worldClocksTool.execute({ zones: [] })).artifacts).toBeUndefined();
  });
});

describe('render_trip_countdown', () => {
  beforeEach(() => {
    __resetWeather();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-15T12:20:00Z'));
    // Nobody answers: the card must do without the weather and say so.
    stubFetch(() => new Error('offline'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('counts calendar days, keeps the due days and real links, and does not make up weather', async () => {
    const out = await tripCountdownTool.execute({
      destination: 'Kyoto',
      startDate: '2026-10-27',
      endDate: '2026-11-03',
      checklist: [{ text: 'Book the train', by: '2026-10-20', url: 'https://example.com/train' }, { text: 'Pack', done: true, by: 'soon', url: 'javascript:alert(1)' }, { text: '  ' }]
    });
    expect(out.content).toContain('Kyoto: 12 days to go. 1 of 2 things left to do.');
    expect(out.content).toMatch(/could not be read|do not describe the weather/);
    expect(out.artifacts?.[0].data).toMatchObject({
      startDate: '2026-10-27',
      checklist: [{ text: 'Book the train', done: false, by: '2026-10-20', link: { url: 'https://example.com/train' } }, { text: 'Pack', done: true }]
    });
    expect(JSON.stringify(out.artifacts)).not.toContain('javascript:');
  });
  it('says no to a date it cannot read', async () => {
    expect((await tripCountdownTool.execute({ destination: 'Kyoto', startDate: 'next summer' })).artifacts).toBeUndefined();
  });
});

describe('render_boarding_pass', () => {
  it('adds the city and the zone of an airport it knows, keeps what was given, and leaves the rest out', async () => {
    const out = await boardingPassTool.execute({ airline: 'United', flightNumber: 'UA 2402', from: { code: 'sfo', time: '09:15', date: '2026-10-15' }, to: { code: 'QQQ', city: 'Nowhere' }, seat: '21A' });
    const data = out.artifacts?.[0]?.data as Record<string, unknown>;
    expect(data).toMatchObject({ from: { code: 'SFO', city: 'San Francisco', tz: 'America/Los_Angeles', date: '2026-10-15' }, to: { code: 'QQQ', city: 'Nowhere' }, seat: '21A' });
    expect(data.to).not.toHaveProperty('tz');
    expect(data.gate).toBeUndefined();
    expect(boardingPassTool.description).toMatch(/never invent a gate, seat, time or status/i);
  });
});

describe('render_trip_budget', () => {
  it('adds up the expenses when no total was given, and drops what is no expense', async () => {
    const out = await tripBudgetTool.execute({ total: 500, currency: 'EUR', expenses: [{ label: 'Lunch', amount: 12.5, date: '2026-10-15T12:00:00Z', kind: 'Food' }, { label: 'Tram', amount: 3, date: 'monday' }, { label: 'Nothing' }], notCounted: ['flights'] });
    expect(out.artifacts?.[0]?.data).toMatchObject({ spent: 15.5, expenses: [{ label: 'Lunch', amount: 12.5, date: '2026-10-15', kind: 'Food' }, { label: 'Tram', amount: 3 }], notCounted: ['flights'] });
    expect(out.artifacts?.[0]?.data).not.toHaveProperty('other');
    expect((await tripBudgetTool.execute({ total: 500 })).artifacts).toBeUndefined();
  });
  it('says when a second currency has no published rate, and shows none', async () => {
    const out = await tripBudgetTool.execute({ total: 500, spent: 10, currency: 'EUR', otherCurrency: 'QQQ' });
    expect(out.artifacts?.[0]?.data).not.toHaveProperty('other');
    expect(out.content).toContain('No published rate for EUR to QQQ');
  });
});

describe('render_cheatsheet', () => {
  beforeEach(() => {
    __resetPractical();
    __resetAdvisories();
  });
  const PHRASE = { local: 'Obrigado', meaning: 'Thank you', topic: 'Every day' };
  it('shows the numbers and plugs of the source, never the ones from memory beside them', async () => {
    const item = (id: string) => ({ mainsnak: { datavalue: { value: { id } } } });
    stubFetch((url) => {
      if (url.searchParams.get('list') === 'search') return { query: { search: [{ title: 'Q45' }] } };
      if (url.searchParams.get('ids') === 'Q45') return { entities: { Q45: { id: 'Q45', labels: { en: { value: 'Portugal' } }, claims: { P2853: [item('Q1')], P2852: [item('Q2')], P2884: [{ mainsnak: { datavalue: { value: { amount: '+230', unit: 'http://www.wikidata.org/entity/Q25250' } } } }] } } } };
      return { entities: { Q1: { labels: { en: { value: 'Schuko' } } }, Q2: { labels: { en: { value: '112' } } } } };
    });
    const out = await cheatsheetTool.execute({ destination: 'Porto, Portugal', emergency: '911', plug: 'Type A', tipping: 'Round up', languageCode: 'pt-PT', phrases: [PHRASE] });
    const data = out.artifacts?.[0]?.data as Record<string, unknown>;
    expect(data).toMatchObject({ countryCode: 'PT', languageCode: 'pt-PT', tipping: 'Round up', phrases: [PHRASE], sourced: { country: 'Portugal', plugs: ['Schuko'], volts: ['230 V'], emergency: [{ number: '112' }], source: { name: 'Wikidata' } } });
    expect(data.emergency).toBeUndefined();
    expect(data.plug).toBeUndefined();
    expect(out.content).toContain('Say these numbers and no others');
    expect(out.citations?.[0]?.url).toContain('wikidata.org');
  });
  it('has the checked number also when no source answers, and marks the plug as told', async () => {
    stubFetch(() => new Error('offline'));
    const out = await cheatsheetTool.execute({ destination: 'Porto, Portugal', emergency: '911', plug: 'Type F', phrases: [PHRASE], languageCode: 'not a code' });
    const data = out.artifacts?.[0]?.data as Record<string, unknown>;
    expect(data).toMatchObject({ countryCode: 'PT', plug: 'Type F' });
    for (const key of ['emergency', 'sourced', 'languageCode', 'official']) expect(data).not.toHaveProperty(key);
    expect(out.content).toMatch(/checked against official pages on \d{4}-\d\d-\d\d: 112\./);
    expect(out.content).toContain('not checked');
    expect(out.content).not.toContain('911');
  });
  it('takes a country that is not on the checked list from the source', async () => {
    const said = (id: string, use: string) => ({ mainsnak: { datavalue: { value: { id } } }, qualifiers: { P366: [{ datavalue: { value: { id: use } } }] } });
    stubFetch((url) => {
      if (url.searchParams.get('list') === 'search') return { query: { search: [{ title: 'Q1028' }] } };
      if (url.searchParams.get('ids') === 'Q1028') return { entities: { Q1028: { id: 'Q1028', labels: { en: { value: 'Morocco' } }, claims: { P2852: [said('Q2', 'Q3'), said('Q4', 'Q5')] } } } };
      return { entities: { Q2: { labels: { en: { value: '19' } } }, Q3: { labels: { en: { value: 'police' } } }, Q4: { labels: { en: { value: '15' } } }, Q5: { labels: { en: { value: 'ambulance' } } } } };
    });
    const out = await cheatsheetTool.execute({ destination: 'Marrakesh, Morocco', phrases: [PHRASE] });
    expect(out.content).toContain('from Wikidata for Morocco: 19 (police), 15 (ambulance). Say these numbers and no others.');
    expect(out.artifacts?.[0]?.data).not.toHaveProperty('official');
  });
  it('without a number from either says so, names none, and links the official page', async () => {
    const children = Array.from({ length: 120 }, (_, i) => ({ base_path: `/foreign-travel-advice/c${i}`, details: { country: { slug: `c${i}`, name: `Country ${i}` } } }));
    stubFetch((url) => {
      if (url.pathname.endsWith('/foreign-travel-advice')) return { links: { children: [...children, { base_path: '/foreign-travel-advice/morocco', details: { country: { slug: 'morocco', name: 'Morocco' } } }] } };
      if (url.pathname.endsWith('/morocco')) return { base_path: '/foreign-travel-advice/morocco', title: 'Morocco travel advice', details: { country: { name: 'Morocco' }, parts: [{ slug: 'warnings-and-insurance', title: 'Warnings', body: '<p>Read this.</p>' }, { slug: 'getting-help', title: 'Getting help', body: '<p>Call someone.</p>' }] } };
      return new Error('offline');
    });
    const out = await cheatsheetTool.execute({ destination: 'Marrakesh, Morocco', emergency: '112', police: '19', phrases: [PHRASE] });
    const data = out.artifacts?.[0]?.data as Record<string, unknown>;
    expect(data.official).toEqual({ title: 'Morocco travel advice on GOV.UK', url: 'https://www.gov.uk/foreign-travel-advice/morocco/getting-help' });
    expect(data).not.toHaveProperty('emergency');
    expect(data).not.toHaveProperty('police');
    expect(out.content).toContain('the card says "your local emergency number" and links Morocco travel advice on GOV.UK. Name no number yourself.');
    expect(out.content).not.toMatch(/\b(?:112|19)\b/);
  });
  it('knows a territory from the country it is filed under', async () => {
    stubFetch(() => new Error('offline'));
    const out = await cheatsheetTool.execute({ destination: 'Hong Kong, China', countryCode: 'CN', phrases: [PHRASE] });
    expect(out.artifacts?.[0]?.data).toMatchObject({ countryCode: 'HK' });
    expect(out.content).toContain(': 999.');
  });
  it('is not asked for a number', () => {
    expect(Object.keys((cheatsheetTool.parameters as { properties: object }).properties)).not.toEqual(expect.arrayContaining(['emergency']));
  });
});

describe('render_loyalty_wallet', () => {
  it('keeps the last four digits, the unit of a tier, and only bookings with both prices', async () => {
    const out = await loyaltyWalletTool.execute({
      cards: [{ program: 'Hotel', number: '3081417892', points: 100, accent: '#123456', tierProgress: { value: 38, max: 75, unit: 'nights', by: '2026-12-31' } }],
      offers: [{ label: 'Oslo', program: 'Hotel', points: 20000, cash: 300, fees: 20, currency: 'eur' }, { label: 'No price', program: 'Hotel', points: 20000, currency: 'EUR' }]
    });
    expect(out.artifacts?.[0]?.data).toMatchObject({ cards: [{ number: '••••••7892', tierProgress: { unit: 'nights', by: '2026-12-31' } }], offers: [{ label: 'Oslo', currency: 'EUR', fees: 20 }] });
    expect((out.artifacts?.[0]?.data as { offers: unknown[] }).offers).toHaveLength(1);
    expect(out.content).toContain('Oslo: 1.40 EUR cents a point');
  });
});
