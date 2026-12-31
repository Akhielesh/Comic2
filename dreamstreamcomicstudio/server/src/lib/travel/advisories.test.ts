import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetProviderUsage } from '../providerUsage.js';
import { __resetAdvisories, isCountryName, readUkPage, readUsList, readUsRss, runningText, sentencesOf, ukAdvice, ukPassage, ukWarnings, usAdvisory } from './advisories.js';

// GOV.UK: the shape of the travel advice examples in alphagov/publishing-api (content_schemas/examples/travel_advice and
// travel_advice_index), with the part names the live pages use now. US: rows as cadataapi.state.gov/api/TravelAdvisories
// and the travel.state.gov RSS feed give them. The words are written for the test.

const part = (slug: string, title: string, body: string) => ({ slug, title, body });
const page = (over: Record<string, unknown> = {}, parts = [
  part('warnings-and-insurance', 'Warnings and insurance', '<p>This travel advice covers Peru. It is updated often.</p><h2 id="insurance">Before you travel</h2><p>Your travel insurance could be invalidated if you travel against advice from the Foreign, Commonwealth &amp; Development Office (FCDO).</p>'),
  part('entry-requirements', 'Entry requirements', '<p>This information is for people travelling on a full ‘British citizen’ passport from the UK.</p><h3 id="passport">Passport validity requirements</h3><p>To enter Peru, your passport must:</p><ul><li>have an expiry date at least 6 months after the date you arrive</li><li>have at least 2 blank pages</li></ul><p>Check with your travel provider.</p><h3 id="visa">Visa requirements</h3><p>You can visit Peru without a visa. The border officer decides how long you can stay.</p>'),
  part('health', 'Health', '<h3>Altitude sickness</h3><p>Altitude sickness is a risk in parts of Peru, including Cusco, Puno and the Colca Canyon.</p><h3>Emergency medical number</h3><p>Dial 106 and ask for an ambulance.</p>')
]) => ({
  base_path: '/foreign-travel-advice/peru', title: 'Peru travel advice', public_updated_at: '2026-11-03T10:00:00.000+00:00', withdrawn_notice: {}, schema_name: 'travel_advice',
  details: { country: { slug: 'peru', name: 'Peru' }, updated_at: '2026-11-04T09:00:00Z', reviewed_at: '2026-11-03T10:00:00Z', alert_status: [], parts },
  ...over
});
const warned = (body: string, name = 'Peru') => {
  const p = page({}, [part('warnings-and-insurance', 'Warnings and insurance', body)]);
  return ukWarnings(readUkPage({ ...p, details: { ...p.details, country: { slug: 'x', name } } })!);
};

const child = (slug: string, name: string, synonyms: string[] = []) => ({ base_path: `/foreign-travel-advice/${slug}`, title: `${name} travel advice`, details: { country: { slug, name, synonyms } } });
const index = { links: { children: [child('peru', 'Peru'), child('niger', 'Niger'), child('nigeria', 'Nigeria'), child('usa', 'USA', ['United States', 'America']), ...Array.from({ length: 220 }, (_, i) => child(`land-${i}`, `Land ${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}`))] } };

const usRow = (Title: string, code: string, Summary = '<p>Exercise increased caution due to <b>crime</b>. Some areas have increased risk.</p>') => ({
  Title, Link: 'https://travel.state.gov/content/travel/en/traveladvisories/traveladvisories/x-travel-advisory.html', Category: [code], Summary, id: 'x', Published: '2026-05-16T00:00:00-04:00', Updated: '2026-06-02T00:00:00-04:00'
});
const usRows = () => [
  usRow('Peru - Level 2: Exercise Increased Caution', 'PE'),
  // The codes are not ISO: CH is China here, NG is Niger.
  usRow('Mainland China, Hong Kong & Macau - See Summaries', 'CH'),
  usRow('Niger - Level 4: Do Not Travel', 'NG', '<p>Do not travel to Niger.</p>'),
  usRow('Nigeria - Level 3: Reconsider Travel', 'NI'),
  ...Array.from({ length: 200 }, (_, i) => usRow(`Somewhere ${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))} - Level 1: Exercise Normal Precautions`, 'XX'))
];

let json: (url: string) => unknown;
const calls: string[] = [];
beforeEach(() => {
  __resetAdvisories();
  __resetProviderUsage();
  calls.length = 0;
  json = () => null;
  vi.stubGlobal('fetch', async (input: string | URL) => {
    const url = String(input);
    calls.push(url);
    const body = json(url);
    if (body === null) return new Response('down', { status: 503 });
    return typeof body === 'string' ? new Response(body, { headers: { 'content-type': 'application/rss+xml' } }) : Response.json(body);
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('isCountryName', () => {
  it('wants the whole name', () => {
    expect(isCountryName('Niger', { code: 'NG' })).toBe(false);
    expect(isCountryName('Guinea', { code: 'GW' })).toBe(false);
    expect(isCountryName('Republic of the Congo', { code: 'CD' })).toBe(false);
    expect(isCountryName('Dominica', { code: 'DO' })).toBe(false);
  });
  it('knows other spellings', () => {
    for (const [name, code] of [['Türkiye', 'TR'], ['Turkey', 'TR'], ['Burma (Myanmar)', 'MM'], ['The Bahamas', 'BS'], ["Cote d'Ivoire", 'CI'], ['Côte d’Ivoire', 'CI'], ['USA', 'US'], ['St. Lucia', 'LC'], ['Czechia', 'CZ'], ['South Korea', 'KR'], ['Democratic Republic of the Congo', 'CD']]) {
      expect(isCountryName(name, { code }), name).toBe(true);
    }
  });
});

describe('GOV.UK', () => {
  it('finds the country in the list and reads its page once', async () => {
    json = (url) => (url.endsWith('/foreign-travel-advice') ? index : url.endsWith('/peru') ? page() : null);
    const a = await ukAdvice({ code: 'PE' });
    expect(a).toMatchObject({ country: 'Peru', url: 'https://www.gov.uk/foreign-travel-advice/peru', updatedAt: '2026-11-04T09:00:00Z' });
    expect(a!.parts.map((p) => p.url)).toEqual(['https://www.gov.uk/foreign-travel-advice/peru', 'https://www.gov.uk/foreign-travel-advice/peru/entry-requirements', 'https://www.gov.uk/foreign-travel-advice/peru/health']);
    await ukAdvice({ code: 'PE' });
    expect(calls).toHaveLength(2);
  });

  it('gives nothing for an unknown country, a short list or a page that was withdrawn', async () => {
    json = (url) => (url.endsWith('/foreign-travel-advice') ? index : page({ withdrawn_notice: { explanation: 'Old', withdrawn_at: '2020-01-01' } }));
    expect(await ukAdvice({ code: 'GB' })).toBeNull();
    expect(await ukAdvice({ code: 'PE' })).toBeNull();
    __resetAdvisories();
    json = () => ({ links: { children: index.links.children.slice(0, 4) } });
    expect(await ukAdvice({ code: 'PE' })).toBeNull();
  });

  it('takes the words under a heading, a list after its opening', () => {
    const a = readUkPage(page())!;
    expect(ukPassage(a, /entry/i, /passport validity/i)).toEqual({
      text: 'To enter Peru, your passport must: have an expiry date at least 6 months after the date you arrive; have at least 2 blank pages. Check with your travel provider.',
      url: 'https://www.gov.uk/foreign-travel-advice/peru/entry-requirements', title: 'Peru travel advice: Entry requirements'
    });
    expect(ukPassage(a, /entry/i, /visa/i)!.text).toBe('You can visit Peru without a visa. The border officer decides how long you can stay.');
    expect(ukPassage(a, /entry/i, /vaccin/i)).toBeNull();
  });

  it('knows a page without a warning from a page it cannot read', () => {
    expect(ukWarnings(readUkPage(page())!)).toEqual([]);
    expect(ukWarnings(readUkPage(page({}, [part('health', 'Health', '<p>Drink water.</p>')]))!)).toBeNull();
    expect(warned('<p>The government advises against going there.</p>')).toBeNull();
  });

  it('tells a warning for the whole country from one for a part of it', () => {
    expect(warned('<p>FCDO advises against all travel to Mali based on the current security situation.</p>', 'Mali')).toEqual([
      { level: 'FCDO advises against all travel to Mali', whole: true, words: ['FCDO advises against all travel to Mali based on the current security situation.'] }
    ]);
    const some = warned('<h2>Areas</h2><p>FCDO advises against all but essential travel to:</p><ul><li>areas within 20km of the border with Colombia</li><li>the VRAEM region</li></ul><p>FCDO advises against all travel to the area within 5km of the river.</p>')!;
    expect(some.map((w) => [w.level, w.whole])).toEqual([['FCDO advises against all travel to parts of Peru', false], ['FCDO advises against all but essential travel to parts of Peru', false]]);
    expect(some[1].words[0]).toBe('FCDO advises against all but essential travel to: areas within 20km of the border with Colombia; the VRAEM region');
  });
});

it('GOV.UK: a warning that was lifted is not a warning, and one that still stands is not lost with it', () => {
  const said = (html: string) => {
    const p = page({}, [part('warnings-and-insurance', 'Warnings and insurance', html)]);
    return ukWarnings(readUkPage({ ...p, details: { ...p.details, country: { slug: 'x', name: 'Sri Lanka' } } })!);
  };
  expect(said('<p>FCDO no longer advises against all but essential travel to Sri Lanka.</p>')).toEqual([]);
  expect(said('<p>FCDO does not currently advise against all travel to Sri Lanka.</p>')).toEqual([]);
  expect(said('<p>FCDO no longer advises against all travel to Sri Lanka but advises against all but essential travel to the north of the island.</p>')).toEqual([
    expect.objectContaining({ level: 'FCDO advises against all but essential travel to parts of Sri Lanka', whole: false })
  ]);
  expect(said('<p>If you do not need to go, FCDO advises against all travel to Sri Lanka.</p>')).toEqual([expect.objectContaining({ whole: true })]);
  // A form we do not know is still "nothing can be said".
  expect(said('<p>FCDO is advising against travel to Sri Lanka.</p>')).toBeNull();
});

describe('US advisories', () => {
  it('matches the name, never the code of the list', async () => {
    json = (url) => (url.includes('cadataapi') ? usRows() : null);
    expect(await usAdvisory({ code: 'PE' })).toEqual({
      level: 'Level 2: Exercise Increased Caution', number: 2, title: 'Peru - Level 2: Exercise Increased Caution',
      url: 'https://travel.state.gov/content/travel/en/traveladvisories/traveladvisories/x-travel-advisory.html',
      summary: 'Exercise increased caution due to crime. Some areas have increased risk.', publishedAt: '2026-06-02T04:00:00.000Z'
    });
    expect((await usAdvisory({ code: 'NE' }))?.number).toBe(4);
    expect((await usAdvisory({ code: 'NG' }))?.number).toBe(3);
    // Switzerland is not in this list; CH stands for another country there.
    expect(await usAdvisory({ code: 'CH' })).toBeNull();
    expect(calls).toHaveLength(1);
  });

  it('treats an empty list as an outage and reads the feed instead', async () => {
    const item = (title: string) => `<item><title>${title}</title><link>https://travel.state.gov/x.html</link><pubDate>Tue, 02 Jun 2026</pubDate><description><![CDATA[<p>Exercise increased caution in Peru due to crime &amp; civil unrest.</p>]]></description></item>`;
    json = (url) =>
      url.includes('cadataapi') ? [] : `<?xml version="1.0"?><rss version="2.0"><channel><title>Travel Advisories</title>${[item('Peru Travel Advisory - Level 2: Exercise Increased Caution'), ...Array.from({ length: 180 }, (_, i) => item(`Land ${i} - Level 1: Exercise Normal Precautions`))].join('')}</channel></rss>`;
    expect(await usAdvisory({ code: 'PE' })).toMatchObject({ level: 'Level 2: Exercise Increased Caution', url: 'https://travel.state.gov/x.html', summary: 'Exercise increased caution in Peru due to crime & civil unrest.' });
  });

  it('keeps the last full list through an outage, and says nothing without one', async () => {
    expect(await usAdvisory({ code: 'PE' })).toBeNull();
    vi.useFakeTimers({ now: Date.parse('2026-12-30T10:00:00Z'), toFake: ['Date'] });
    json = (url) => (url.includes('cadataapi') ? usRows() : null);
    expect((await usAdvisory({ code: 'PE' }))?.number).toBe(2);
    json = () => null;
    vi.setSystemTime(Date.parse('2026-12-31T10:00:00Z'));
    expect((await usAdvisory({ code: 'PE' }))?.number).toBe(2);
    vi.setSystemTime(Date.parse('2027-02-01T10:00:00Z'));
    expect(await usAdvisory({ code: 'PE' })).toBeNull();
  });

  it('refuses a list that is too short', () => {
    expect(() => readUsList(usRows().slice(0, 20))).toThrow();
    expect(() => readUsList({ message: 'error' })).toThrow();
    expect(() => readUsRss('<rss></rss>')).toThrow();
  });
});

describe('words', () => {
  it('splits sentences without stopping at short forms', () => {
    expect(sentencesOf('Mt. Everest is high. Take St. John road. Go at 5 p.m. Bring water!')).toEqual(['Mt. Everest is high.', 'Take St. John road.', 'Go at 5 p.m. Bring water!']);
  });
  it('stops running text at a whole line', () => {
    expect(runningText(['One.', 'Two is long.'], 8)).toBe('One.');
    expect(runningText(['Rules apply.', 'You must:', '• carry a very long list of papers'], 30)).toBe('Rules apply.');
  });
});
