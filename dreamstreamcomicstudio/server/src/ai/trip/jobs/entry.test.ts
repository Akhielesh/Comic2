import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TripBrief, TripPlace } from '../../../../../shared/trip/types.js';
import { readUkPage, type UsAdvisory } from '../../../lib/travel/advisories.js';
import { SourceBook } from '../book.js';
import type { TripEnv, TripJobResult } from '../contract.js';
import { createPull, type PullDoc } from '../pull.js';

const svc = vi.hoisted(() => ({ fetchGuide: vi.fn(), ukAdvice: vi.fn(), usAdvisory: vi.fn(), countryPractical: vi.fn() }));
vi.mock('../../../lib/travel/wikivoyage.js', async (real) => ({ ...(await real<object>()), fetchGuide: svc.fetchGuide }));
vi.mock('../../../lib/travel/advisories.js', async (real) => ({ ...(await real<object>()), ukAdvice: svc.ukAdvice, usAdvisory: svc.usAdvisory }));
vi.mock('../../../lib/travel/practical.js', async (real) => ({ ...(await real<object>()), countryPractical: svc.countryPractical }));
const { entryJob, namesPassport } = await import('./entry.js');

const place = (key: string, name: string, country: string, countryCode: string, over: Partial<TripPlace> = {}): TripPlace => ({ key, name, country, countryCode, lat: 0, lng: 0, ...over });
const cusco = place('cusco', 'Cusco', 'Peru', 'PE', { elevationM: 3_399 });
const home = (country: string, code: string) => place('home', 'Home', country, code);
const brief = (over: Partial<TripBrief> = {}): TripBrief => ({
  title: 'T', origin: home('India', 'IN'), stops: [cusco], windowFrom: '2027-06-01', windowTo: '2027-08-31', nights: 5, adults: 2, diet: [], pace: 'steady', interests: [], mustDo: [], avoid: [], assumed: [], ...over
});

// The shape of alphagov/publishing-api's travel advice examples; the words are written for the test.
const part = (slug: string, title: string, body: string) => ({ slug, title, body });
const ukPage = (warning = '<p>This travel advice covers Peru.</p>', health = '<h3>Altitude sickness</h3><p>Altitude sickness is a risk in parts of Peru, including Cusco and Puno.</p>') =>
  readUkPage({
    base_path: '/foreign-travel-advice/peru', title: 'Peru travel advice', withdrawn_notice: {},
    details: {
      country: { slug: 'peru', name: 'Peru' }, updated_at: '2026-11-04T09:00:00Z',
      parts: [
        part('warnings-and-insurance', 'Warnings and insurance', warning),
        part('entry-requirements', 'Entry requirements', '<h3>Passport validity requirements</h3><p>Your passport must have an expiry date at least 6 months after the date you arrive.</p><h3>Visa requirements</h3><p>You can visit Peru without a visa.</p>'),
        part('safety-and-security', 'Safety and security', '<h3>Street crime</h3><p>Pickpockets work in crowded markets.</p>'),
        part('health', 'Health', health),
        part('getting-help', 'Getting help', '<h3>Emergency services in Peru</h3><p>Ambulance: 106</p><p>Fire: 116</p><p>Police: 105</p>')
      ]
    }
  });
const us = (n: 1 | 2 | 3 | 4, label: string): UsAdvisory => ({
  level: `Level ${n}: ${label}`, number: n, title: `Peru - Level ${n}: ${label}`, url: 'https://travel.state.gov/peru.html', summary: 'Exercise increased caution in Peru due to crime. Some areas have more risk. Read the entire advisory.', publishedAt: '2026-05-16T04:00:00.000Z'
});
const GUIDE = {
  url: 'https://en.wikivoyage.org/wiki/Peru', title: 'Peru', listings: [], revisedAt: '2026-10-01T00:00:00Z',
  sections: {
    'Get in': 'Tourists from most of the Americas and Western Europe need no visa.\nBuses cross from Bolivia.',
    'Stay healthy': 'Tap water is not safe to drink in Peru, so buy bottled water.',
    Buy: 'Tipping is not common in small places, but ten percent is polite in better restaurants.',
    Connect: 'You can buy a SIM card at the airport with your passport.'
  }
};
const EMBASSY: PullDoc = {
  url: 'https://www.gob.pe/visas', title: 'Visas for Peru',
  text: 'Citizens of India need a visa unless they hold a valid visa for the United States or a Schengen country.\nCitizens of Brazil do not need a visa.'
};
const AGENCY: PullDoc = { url: 'https://www.evisa-peru.example.com/india', title: 'Peru visa for Indians', text: 'Indian nationals can get a Peru visa online in three days.\nYour passport must be valid for six months when you arrive in Peru.' };

type Item = Record<string, string>;
const say = (topic: string, text: string): Item => ({ topic, text, quote: text });
const RULES: Item[] = [
  say('visa', 'Citizens of India need a visa unless they hold a valid visa for the United States or a Schengen country.'),
  // True, on the page, and about another passport.
  say('visa', 'Citizens of Brazil do not need a visa.'),
  say('visa', 'Indian nationals can get a Peru visa online in three days.'),
  say('visa', 'Tourists from most of the Americas and Western Europe need no visa.'),
  say('passport', 'Your passport must be valid for six months when you arrive in Peru.'),
  // Not on any page.
  say('visa', 'Indian citizens can stay for 180 days without a visa.')
];
const PRACTICAL: Item[] = [
  say('health', 'Tap water is not safe to drink in Peru, so buy bottled water.'),
  say('custom', 'Tipping is not common in small places, but ten percent is polite in better restaurants.'),
  say('phone', 'You can buy a SIM card at the airport with your passport.'),
  say('safety', 'Pickpockets work in crowded markets.'),
  // The words are there, but they are not about the law.
  say('law', 'Pickpockets work in crowded markets.')
];

const makeEnv = (b: TripBrief, o: { web?: PullDoc[]; status?: 'ok' | 'empty' | 'error'; read?: (url: string) => string | null } = {}) => {
  const book = new SourceBook('e');
  const ask = vi.fn(async (_system: string, user: string): Promise<string> => {
    const pages = [...user.matchAll(/<page number="(\d+)"[^>]*>\n([\s\S]*?)\n<\/page>/g)];
    return JSON.stringify({ items: (user.includes('How a visitor') || user.includes('should know') ? PRACTICAL : RULES).map((i) => ({ page: Number(pages.find(([, , t]) => t.includes(i.quote))?.[1] ?? 1), ...i })) });
  });
  const research = vi.fn(async () => ({ docs: o.web ?? [EMBASSY, AGENCY], status: o.status ?? ('ok' as const) }));
  const env: TripEnv = {
    brief: b, when: { start: b.windowFrom, nights: b.nights }, today: '2026-12-30', book, signal: new AbortController().signal,
    search: async () => ({ results: [], status: 'empty' }), read: async (url) => o.read?.(url) ?? null, research, pull: createPull(ask, book)
  };
  return { env, book, research, ask };
};
const topic = (r: TripJobResult, t: string) => (r.patch.notes ?? []).filter((n) => n.topic === t);
const gap = (r: TripJobResult, key: string) => r.patch.gaps!.find((g) => g.key === key);

beforeEach(() => {
  svc.fetchGuide.mockReset().mockImplementation(async (p: { name: string }) => (p.name === 'Peru' ? GUIDE : null));
  svc.ukAdvice.mockReset().mockResolvedValue(ukPage());
  svc.usAdvisory.mockReset().mockResolvedValue(us(2, 'Exercise Increased Caution'));
  svc.countryPractical.mockReset().mockResolvedValue({ url: 'https://www.wikidata.org/wiki/Q419', country: 'Peru', plugs: ['Europlug', 'NEMA 1-15'], volts: ['220 V'], emergency: [{ number: '105', for: 'police' }] });
});

describe('namesPassport', () => {
  it('knows a country by its name and its people', () => {
    expect(namesPassport('Indian nationals need a visa', 'IN')).toBe(true);
    expect(namesPassport('Citizens of Germany', 'DE')).toBe(true);
    expect(namesPassport('Germans may stay', 'DE')).toBe(true);
    expect(namesPassport('Dutch citizens', 'NL')).toBe(true);
    for (const [words, code] of [['Brazilians', 'BR'], ['Canadian passport', 'CA'], ['Chinese nationals', 'CN'], ['Italian', 'IT'], ['Mexico', 'MX'], ['Argentine citizens', 'AR'], ['Chilean', 'CL'], ['Israeli', 'IL'], ['Vietnamese', 'VN'], ['South African', 'ZA'], ['Costa Ricans', 'CR'], ['Switzerland', 'CH'], ['Philippines', 'PH'], ['Nigerians', 'NG'], ['Niger', 'NE'], ['Ukrainian', 'UA']]) {
      expect(namesPassport(words, code), words).toBe(true);
    }
    expect(namesPassport('US citizens', 'US')).toBe(true);
    expect(namesPassport('U.S. passport holders', 'US')).toBe(true);
  });
  it('is not fooled by money, other words or neighbours', () => {
    expect(namesPassport('The fee is US$50', 'US')).toBe(false);
    expect(namesPassport('The fee is 50 US dollars', 'US')).toBe(false);
    expect(namesPassport('Tell us when you arrive', 'US')).toBe(false);
    expect(namesPassport('Most South American nationals', 'US')).toBe(false);
    expect(namesPassport('Nigerian citizens', 'NE')).toBe(false);
    expect(namesPassport('Every person needs one', 'PE')).toBe(false);
    expect(namesPassport('Cost of a visa', 'CR')).toBe(false);
    expect(namesPassport('Indigenous people of Indiana', 'IN')).toBe(false);
    expect(namesPassport('Dominican Republic', 'DM')).toBe(false);
    expect(namesPassport('Indonesians', 'IN')).toBe(false);
    expect(namesPassport('EU citizens', 'DE', 'FR')).toBe(true);
    expect(namesPassport('EU citizens', 'DE', 'PE')).toBe(false);
    // Said of everybody else.
    expect(namesPassport('Non-EU citizens need a visa', 'DE', 'FR')).toBe(false);
    expect(namesPassport('Travellers from outside the EU need a visa', 'DE', 'FR')).toBe(false);
    expect(namesPassport('Non-US citizens need a visa', 'US')).toBe(false);
    // The country is in it, and it is not about the people who hold its passport.
    expect(namesPassport('Citizens of India need a visa unless they hold a valid visa for the United States', 'US')).toBe(false);
    expect(namesPassport('Citizens of India with a valid US visa may enter', 'US')).toBe(false);
    expect(namesPassport('Everybody except US citizens needs a visa', 'US')).toBe(true);
  });
});

describe('entryJob', () => {
  it('gives entry rules for the passport of the country they start from, official words first, and asks', async () => {
    const { env, book, research } = makeEnv(brief());
    const r = await entryJob.run(env);
    expect(research).toHaveBeenCalledTimes(1);
    const visa = topic(r, 'visa');
    expect(visa.map((n) => n.text)).toEqual([
      'If your passport is from India: Citizens of India need a visa unless they hold a valid visa for the United States or a Schengen country. Confirm with the embassy of Peru before you book.',
      'If your passport is from India: Indian nationals can get a Peru visa online in three days. This is not an official page. Confirm with the embassy of Peru before you book.'
    ]);
    expect(book.get(visa[0].src[0])).toMatchObject({ url: 'https://www.gob.pe/visas', snippet: expect.stringContaining('Citizens of India need a visa') });
    expect(topic(r, 'passport')[0].text).toContain('valid for six months');
    expect(gap(r, 'passport')!.text).toBe('Entry rules depend on your passport. These are for one from India, where the trip starts: say so if yours is another.');
    expect(gap(r, 'visa-peru')).toBeUndefined();
    expect(r.state).toBe('ready');
  });

  it('shows no rule that speaks of another nationality, whatever stands around it', async () => {
    const lines = ['Citizens of Brazil do not need a visa for a stay of up to 90 days.', 'All visitors with a passport from Chile can stay up to 90 days without a visa.', 'Brazilian visitors may enter with an identity card and need no passport.'];
    const web = [{ url: 'https://www.gob.pe/visas', title: 'Visas for Peru', text: ['Citizens of India need a visa to visit Peru.', ...lines].join('\n') }];
    const { env, ask } = makeEnv(brief(), { web });
    ask.mockImplementation(async (_s: string, user: string) => JSON.stringify({ items: user.includes('should know') ? [] : [
      // The quote names their passport, the sentence that would be shown does not.
      { page: 1, topic: 'visa', text: lines[0], quote: 'Citizens of India need a visa to visit Peru.' }, { page: 1, ...say('visa', lines[1]) }, { page: 1, ...say('passport', lines[2]) }
    ] }));
    const r = await entryJob.run(env);
    expect([...topic(r, 'visa'), ...topic(r, 'passport')]).toEqual([]);
    expect(gap(r, 'visa-peru')).toBeDefined();
  });

  it('a rule for everybody may name the country they go to', async () => {
    const text = 'All visitors to the United Kingdom need an electronic travel authorisation before they set off.';
    const { env, ask } = makeEnv(brief({ stops: [place('york', 'York', 'United Kingdom', 'GB')] }), { web: [{ url: 'https://visas.example.gov/uk', title: 'UK', text }] });
    ask.mockImplementation(async (_s: string, user: string) => JSON.stringify({ items: user.includes('should know') ? [] : [{ page: 1, ...say('visa', text) }] }));
    expect(topic(await entryJob.run(env), 'visa')[0].text).toContain(text);
  });

  it('goes by the passport they named, not by the country they leave from', async () => {
    const b = brief({ origin: home('United States', 'US'), passports: ['IN'] });
    const { env, research } = makeEnv(b);
    const r = await entryJob.run(env);
    expect(research).toHaveBeenCalledWith(expect.stringContaining('for India passport holders'), expect.anything());
    expect(topic(r, 'visa')[0].text).toBe('For a passport from India: Citizens of India need a visa unless they hold a valid visa for the United States or a Schengen country. Confirm with the embassy of Peru before you book.');
    // They said it, so nobody asks again.
    expect(gap(r, 'passport')).toBeUndefined();
    const when = { start: b.windowFrom, nights: b.nights };
    expect(entryJob.key(b, when)).not.toBe(entryJob.key({ ...b, passports: undefined }, when));
    // Without it the country they leave from is a guess, and reads as one.
    const guess = await entryJob.run(makeEnv(brief()).env);
    expect(topic(guess, 'visa')[0].text).toMatch(/^If your passport is from India: /);
  });

  it('two passports in one party: the rules of each, and none for the country that gave it', async () => {
    const { env, research } = makeEnv(brief({ origin: home('United States', 'US'), passports: ['IN', 'PE'] }));
    const r = await entryJob.run(env);
    expect(research).toHaveBeenCalledTimes(1);
    expect(topic(r, 'visa').every((n) => n.text.startsWith('For a passport from India: '))).toBe(true);
    // It is not their home: the advice and the plugs still matter.
    expect(topic(r, 'power')).toHaveLength(1);
    const both = makeEnv(brief({ passports: ['IN', 'GB'] }));
    const two = await entryJob.run(both.env);
    expect(topic(two, 'visa').map((n) => n.text.split(':')[0])).toEqual(['For a passport from India', 'For a passport from India', 'For a passport from the United Kingdom']);
    expect(new Set(two.patch.notes!.map((n) => n.key)).size).toBe(two.patch.notes!.length);
  });

  it('shows what each government says, in its own level', async () => {
    svc.ukAdvice.mockResolvedValue(ukPage('<p>FCDO advises against all but essential travel to areas within 20km of the border with Colombia.</p>'));
    const { env, book } = makeEnv(brief());
    const advice = topic(await entryJob.run(env), 'advice');
    expect(advice).toMatchObject([
      { level: 'US State Department, Level 2: Exercise Increased Caution', tone: 'care', text: 'Exercise increased caution in Peru due to crime. Some areas have more risk. Read the entire advisory.' },
      { level: 'FCDO advises against all but essential travel to parts of Peru', tone: 'care', text: 'FCDO advises against all but essential travel to areas within 20km of the border with Colombia.' }
    ]);
    expect(book.get(advice[0].src[0])).toMatchObject({ publishedAt: '2026-05-16T04:00:00.000Z', url: 'https://travel.state.gov/peru.html' });
  });

  it('gives no tone where there is no level, and stops only at the highest', async () => {
    const quiet = topic(await entryJob.run(makeEnv(brief()).env), 'advice').find((n) => n.key.startsWith('advice-uk'))!;
    expect(quiet).not.toHaveProperty('tone');
    expect(quiet).not.toHaveProperty('level');
    svc.usAdvisory.mockResolvedValue(us(4, 'Do Not Travel'));
    svc.ukAdvice.mockResolvedValue(ukPage('<p>FCDO advises against all travel to Peru.</p>'));
    expect(topic(await entryJob.run(makeEnv(brief()).env), 'advice').map((n) => n.tone)).toEqual(['stop', 'stop']);
  });

  it('never says a country is free of warnings because nobody answered', async () => {
    svc.usAdvisory.mockResolvedValue(null);
    svc.ukAdvice.mockResolvedValue(null);
    const r = await entryJob.run(makeEnv(brief()).env);
    expect(topic(r, 'advice')).toEqual([]);
    expect(gap(r, 'advice-peru')!.text).toBe('Government travel advice for Peru could not be read just now.');
    expect(gap(r, 'advice-peru')!.links.map((l) => l.provider)).toEqual(['US State Department', 'GOV.UK']);
    expect(r.state).toBe('partial');
  });

  it('takes the rules for a British passport from GOV.UK without a search', async () => {
    const { env, book, research } = makeEnv(brief({ origin: home('United Kingdom', 'GB') }));
    const r = await entryJob.run(env);
    expect(research).not.toHaveBeenCalled();
    expect(topic(r, 'visa')[0].text).toBe('If your passport is from the United Kingdom: You can visit Peru without a visa. Confirm with the embassy of Peru before you book.');
    expect(book.get(topic(r, 'passport')[0].src[0])).toMatchObject({ url: 'https://www.gov.uk/foreign-travel-advice/peru/entry-requirements', publishedAt: '2026-11-04T09:00:00Z', credit: 'Contains public sector information licensed under the Open Government Licence v3.0' });
    // Their own government comes first.
    expect(topic(r, 'advice')[0].key).toBe('advice-uk-peru');
  });

  it('does not use a page for British passports for somebody else', async () => {
    const text = 'You need a visa to visit Peru, and your passport must be valid for six months when you arrive in Peru.';
    const { env } = makeEnv(brief(), { web: [{ url: 'https://www.gov.uk/foreign-travel-advice/peru/entry-requirements', title: 'Peru', text: `${text}\nYour passport must be valid for six months when you arrive in Peru.` }] });
    const r = await entryJob.run(env);
    expect(topic(r, 'visa')).toEqual([]);
    expect(topic(r, 'passport')).toEqual([]);
    expect(gap(r, 'visa-peru')!.text).toBe('No official page we read gives the visa rule of Peru for a passport from India.');
  });

  it('asks for the passport and looks up no rules when it does not know where they start', async () => {
    const { env, research } = makeEnv(brief({ origin: undefined }));
    const r = await entryJob.run(env);
    expect(research).not.toHaveBeenCalled();
    expect(topic(r, 'visa')).toEqual([]);
    expect(gap(r, 'passport')!.text).toBe('Entry rules for Peru depend on your passport. Say which one you travel with and they can be looked up.');
    expect(r.state).toBe('partial');
  });

  it('leaves out borders, plugs and advice for a trip at home, and keeps health', async () => {
    const { env, research } = makeEnv(brief({ origin: home('Peru', 'PE') }));
    const r = await entryJob.run(env);
    expect(research).not.toHaveBeenCalled();
    expect(svc.usAdvisory).not.toHaveBeenCalled();
    expect(new Set(r.patch.notes!.map((n) => n.topic))).toEqual(new Set(['altitude', 'health', 'safety']));
    expect(gap(r, 'passport')).toBeUndefined();
  });

  it('warns of the height in the words of a health page', async () => {
    const { env, book } = makeEnv(brief());
    const [note] = topic(await entryJob.run(env), 'altitude');
    expect(note.text).toBe('Cusco is about 3,399 m above the sea. Altitude sickness is a risk in parts of Peru, including Cusco and Puno.');
    expect(book.get(note.src[0])!.url).toBe('https://www.gov.uk/foreign-travel-advice/peru/health');
    // Without GOV.UK, the health service's own page; without both, the link.
    svc.ukAdvice.mockResolvedValue(ukPage(undefined, '<p>Drink bottled water.</p>'));
    const nhs = makeEnv(brief(), { read: (url) => (url.includes('nhs.uk') ? 'Altitude sickness can happen when you travel to a place more than 2,500m above sea level.\nTreatment follows.' : null) });
    expect(topic(await entryJob.run(nhs.env), 'altitude')[0].text).toBe('Cusco is about 3,399 m above the sea. Altitude sickness can happen when you travel to a place more than 2,500m above sea level.');
    const none = await entryJob.run(makeEnv(brief()).env);
    expect(topic(none, 'altitude')).toEqual([]);
    expect(gap(none, 'altitude')!.links[0].template).toBe('https://www.nhs.uk/conditions/altitude-sickness/');
    const low = await entryJob.run(makeEnv(brief({ stops: [{ ...cusco, elevationM: 2_040 }] })).env);
    expect(topic(low, 'altitude')).toEqual([]);
  });

  it('has plugs, emergency numbers, water, tips and phones, each from its page', async () => {
    const { env, book } = makeEnv(brief());
    const r = await entryJob.run(env);
    expect(topic(r, 'power').map((n) => n.text)).toEqual(['Plugs: Europlug, NEMA 1-15. 220 V mains. Compare with your chargers.']);
    expect(topic(r, 'phone').map((n) => n.text)).toEqual(['Emergency numbers: 106 (ambulance), 105 (police).', 'You can buy a SIM card at the airport with your passport.']);
    expect(topic(r, 'health')[0].text).toContain('Tap water is not safe');
    expect(topic(r, 'custom')).toHaveLength(1);
    expect(topic(r, 'law')).toEqual([]);
    for (const n of r.patch.notes!) for (const k of n.src) expect(book.get(k)!.snippet ?? book.get(k)!.title).toBeTruthy();
    expect(new Set(r.patch.notes!.map((n) => n.key)).size).toBe(r.patch.notes!.length);
  });

  describe('whom to call', () => {
    const practical = (emergency: { number: string; for?: string }[]) => ({ url: 'https://www.wikidata.org/wiki/Q1', country: 'Peru', plugs: [], volts: [], emergency });
    const first = async (b = brief()) => {
      const { env, book } = makeEnv(b);
      const r = await entryJob.run(env);
      const n = topic(r, 'phone').find((x) => x.key.endsWith('-emergency'));
      return { r, text: n?.text, sites: (n?.src ?? []).map((k) => book.get(k)!.site) };
    };
    it('takes the checked list, with every page read that says the same beside it', async () => {
      svc.countryPractical.mockResolvedValue(practical([{ number: '106', for: 'ambulance' }]));
      expect(await first()).toMatchObject({ text: 'Emergency numbers: 106 (ambulance), 105 (police).', sites: ['gov.uk', 'wikidata.org'] });
      svc.ukAdvice.mockResolvedValue(null);
      expect(await first()).toMatchObject({ text: 'Emergency numbers: 106 (ambulance), 105 (police).', sites: ['wikidata.org'] });
    });
    it('without a page that says the same, gives the checked number under what is to be looked up', async () => {
      svc.ukAdvice.mockResolvedValue(null);
      const { r, text } = await first();
      expect(text).toBeUndefined();
      expect(gap(r, 'emergency-peru')!.text).toMatch(/^Emergency numbers in Peru: 106 \(ambulance\), 105 \(police\), checked against official pages on \d+ \w{3} \d{4}\. /);
      expect(gap(r, 'emergency-peru')!.links[0].template).toBe('https://www.gov.uk/foreign-travel-advice');
    });
    it('for a country that is not on the list, takes the government page, then the public source', async () => {
      const bolivia = brief({ stops: [place('b', 'La Paz', 'Bolivia', 'BO')] });
      svc.countryPractical.mockResolvedValue(practical([{ number: '110', for: 'police' }, { number: '118', for: 'ambulance' }]));
      expect(await first(bolivia)).toMatchObject({ text: 'In an emergency: Ambulance: 106. Fire: 116. Police: 105.', sites: ['gov.uk'] });
      svc.ukAdvice.mockResolvedValue(null);
      expect(await first(bolivia)).toMatchObject({ text: 'Emergency numbers: 110 (police), 118 (ambulance).', sites: ['wikidata.org'] });
    });
    it('with none anywhere, says "your local emergency number" and links the official page', async () => {
      svc.ukAdvice.mockResolvedValue(null);
      svc.countryPractical.mockResolvedValue(null);
      const { r, text } = await first(brief({ stops: [place('b', 'La Paz', 'Bolivia', 'BO')] }));
      expect(text).toBeUndefined();
      expect(gap(r, 'emergency-bolivia')).toMatchObject({ text: 'No checked emergency number was found for Bolivia. Call your local emergency number there, and look it up before you go.', links: [{ provider: 'GOV.UK' }] });
    });
    it('leaves out a line of a guide that tells another number', async () => {
      const line = 'In an emergency, call 911 from any phone.';
      const kept = PRACTICAL.length;
      PRACTICAL.push(say('phone', line));
      svc.fetchGuide.mockImplementation(async () => ({ ...GUIDE, sections: { ...GUIDE.sections, Connect: `${line}\n${GUIDE.sections.Connect}` } }));
      const { r } = await first();
      PRACTICAL.length = kept;
      expect(JSON.stringify(r.patch.notes)).not.toContain('911');
      expect(topic(r, 'phone').map((n) => n.text)).toContain('You can buy a SIM card at the airport with your passport.');
    });
  });

  it('says which countries of a long trip it did not look at', async () => {
    const stops = [cusco, place('b', 'La Paz', 'Bolivia', 'BO'), place('c', 'Santiago', 'Chile', 'CL'), place('d', 'Quito', 'Ecuador', 'EC')];
    const r = await entryJob.run(makeEnv(brief({ stops })).env);
    expect(gap(r, 'more-countries')!.text).toContain('Entry rules and advice for Ecuador were not looked up');
    // With several countries, every note names its own.
    expect(topic(r, 'power').map((n) => n.text.split(':')[0])).toEqual(['Peru', 'Bolivia', 'Chile']);
  });
});
