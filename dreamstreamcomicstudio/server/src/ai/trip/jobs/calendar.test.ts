import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TripBrief, TripPlace } from '../../../../../shared/trip/types.js';
import { eventsFor } from '../../../../../shared/trip/when.js';
import { SourceBook } from '../book.js';
import type { TripEnv, TripJobResult } from '../contract.js';
import { createPull, type PullDoc } from '../pull.js';

const svc = vi.hoisted(() => ({ fetchGuide: vi.fn() }));
vi.mock('../../../lib/travel/wikivoyage.js', async (real) => ({ ...(await real<object>()), fetchGuide: svc.fetchGuide }));
const { calendarJob, crowdsFrom, datedLines, datesFrom, moodsByMonth } = await import('./calendar.js');

const cusco: TripPlace = { key: 'cusco', name: 'Cusco', country: 'Peru', countryCode: 'PE', lat: -13.517, lng: -71.978, nights: 4 };
const aguas: TripPlace = { key: 'aguas', name: 'Aguas Calientes', country: 'Peru', countryCode: 'PE', lat: -13.155, lng: -72.525, nights: 1 };
const kathmandu: TripPlace = { key: 'ktm', name: 'Kathmandu', country: 'Nepal', countryCode: 'NP', lat: 27.717, lng: 85.324, nights: 6 };
const brief = (over: Partial<TripBrief> = {}): TripBrief => ({
  title: 'T', stops: [cusco, aguas], windowFrom: '2027-01-15', windowTo: '2027-09-30', nights: 5, adults: 2, diet: [], pace: 'steady', interests: [], mustDo: [], avoid: [], assumed: [], ...over
});

// Written for the test in the way travel guides put it.
const GUIDE = [
  'Inti Raymi, the festival of the sun, is held on 24 June and hotels fill up weeks ahead.',
  'Corpus Christi is celebrated on 4 June with a procession of saints.',
  'The Inca Trail is closed every February for repairs.',
  'The rainy season runs from November to March.',
  'The market is close to the station.'
].join('\n');
const WEB: PullDoc = {
  url: 'https://www.example.org/cusco-when-to-go', title: 'When to visit Cusco',
  text: 'June to August are the busiest months, with long lines.\nJanuary and February are the quietest months of the year.\nIn July you will find fewer crowds than you fear.\nA beer festival took place on Saturday, 14 June.\nThe street fair of Santurantikuy fills the square on December 24.\nCusco Beer Days run 12-15 March in the old town.'
};

type Item = Record<string, string>;
const EVENTS: Item[] = [
  { quote: 'Inti Raymi, the festival of the sun, is held on 24 June and hotels fill up weeks ahead', name: 'Inti Raymi', kind: 'festival', dates: '24 June', effect: 'hotels fill up weeks ahead' },
  { quote: 'Corpus Christi is celebrated on 4 June with a procession of saints', name: 'Corpus Christi', kind: 'festival', dates: '4 June', effect: '' },
  { quote: 'The Inca Trail is closed every February for repairs', name: 'Inca Trail', kind: 'closure', dates: 'every February', effect: 'closed every February for repairs' },
  { quote: 'The rainy season runs from November to March', name: 'rainy season', kind: 'season', dates: 'November to March', effect: '' },
  { quote: 'A beer festival took place on Saturday, 14 June', name: 'beer festival', kind: 'festival', dates: 'Saturday, 14 June', effect: '' },
  { quote: 'The street fair of Santurantikuy fills the square on December 24', name: 'Santurantikuy', kind: 'festival', dates: 'December 24', effect: '' },
  { quote: 'Cusco Beer Days run 12-15 March in the old town', name: 'Cusco Beer Days', kind: 'event', dates: '12-15 March', effect: '' },
  // Made up: the words are not on any page.
  { quote: 'The Festival of Lights is held on 1 May every year', name: 'Festival of Lights', kind: 'festival', dates: '1 May', effect: '' },
  // Real words, but the date is not among them.
  { quote: 'The market is close to the station', name: 'market', kind: 'closure', dates: 'July', effect: '' }
];
const MOODS: Item[] = [
  { quote: 'June to August are the busiest months, with long lines', months: 'June to August', words: 'the busiest months' },
  { quote: 'January and February are the quietest months of the year', months: 'January and February', words: 'the quietest months of the year' },
  { quote: 'In July you will find fewer crowds than you fear', months: 'July', words: 'fewer crowds' }
];

const makeEnv = (b: TripBrief, o: { web?: PullDoc[]; status?: 'ok' | 'empty' | 'error'; silent?: boolean } = {}) => {
  const book = new SourceBook('k');
  // Copies well: offers each item on every page that holds its words, and the made-up ones on page 1.
  const ask = async (_system: string, user: string): Promise<string | null> => {
    if (o.silent) return null;
    const pages = [...user.matchAll(/<page number="(\d+)"[^>]*>\n([\s\S]*?)\n<\/page>/g)];
    return JSON.stringify({
      items: (user.includes('How busy') ? MOODS : EVENTS).map((i) => ({ page: Number(pages.find(([, , text]) => text.includes(i.quote))?.[1] ?? 1), ...i }))
    });
  };
  const research = vi.fn(async () => ({ docs: o.web ?? [WEB], status: o.status ?? ('ok' as const) }));
  const env: TripEnv = {
    brief: b, when: { start: '2027-06-20', nights: b.nights }, today: '2026-12-30', book, signal: new AbortController().signal,
    search: async () => ({ results: [], status: 'empty' }), read: async () => null, research, pull: createPull(ask, book)
  };
  return { env, book, research };
};
const named = (r: TripJobResult, name: RegExp) => r.patch.events!.filter((e) => name.test(e.name));

beforeEach(() => {
  svc.fetchGuide.mockReset().mockImplementation(async (p: { name: string }) =>
    p.name === 'Cusco' ? { url: 'https://en.wikivoyage.org/wiki/Cusco', title: 'Cusco', listings: [], revisedAt: '2026-09-01T00:00:00Z', sections: { Do: GUIDE, 'Do/Festivals': GUIDE } } : null
  );
});

describe('datesFrom', () => {
  it('reads days, ranges and months the way people write them', () => {
    const yearly = (from: string, to = from) => [{ from, to, yearly: true }];
    expect(datesFrom('24 June')).toEqual(yearly('06-24'));
    expect(datesFrom('on the 24th of June')).toEqual(yearly('06-24'));
    expect(datesFrom('June 24')).toEqual(yearly('06-24'));
    expect(datesFrom('June 24-30')).toEqual(yearly('06-24', '06-30'));
    expect(datesFrom('24–30 June')).toEqual(yearly('06-24', '06-30'));
    expect(datesFrom('24 and 25 June')).toEqual(yearly('06-24', '06-25'));
    expect(datesFrom('1 May and 24 June')).toEqual(yearly('05-01'));
    expect(datesFrom('from 28 December to 3 January')).toEqual(yearly('12-28', '01-03'));
    expect(datesFrom('Dec. 28 to Jan. 3')).toEqual(yearly('12-28', '01-03'));
    expect(datesFrom('February')).toEqual([{ from: '02-01', to: '02-28', yearly: true, loose: true }]);
    expect(datesFrom('from November through March')).toEqual([{ from: '11-01', to: '03-31', yearly: true, loose: true }]);
    expect(datesFrom('between June and August')).toEqual([{ from: '06-01', to: '08-31', yearly: true, loose: true }]);
    expect(datesFrom('April and October').map((s) => s.from)).toEqual(['04-01', '10-01']);
  });
  it('keeps the year when there is one', () => {
    expect(datesFrom('June 24, 2027')).toEqual([{ from: '2027-06-24', to: '2027-06-24' }]);
    expect(datesFrom('12 to 14 May 2027')).toEqual([{ from: '2027-05-12', to: '2027-05-14' }]);
    expect(datesFrom('28 December to 3 January 2028')).toEqual([{ from: '2027-12-28', to: '2028-01-03' }]);
    expect(datesFrom('February 2027')).toEqual([{ from: '2027-02-01', to: '2027-02-28', loose: true }]);
    expect(datesFrom('February 2028')[0].to).toBe('2028-02-29');
  });
  it('does not turn a part of a month into a day', () => {
    expect(datesFrom('first Sunday in June')).toEqual([{ from: '06-01', to: '06-30', yearly: true, loose: true }]);
    expect(datesFrom('around 24 June')).toEqual([{ from: '06-01', to: '06-30', yearly: true, loose: true }]);
    expect(datesFrom('late September')).toEqual([{ from: '09-01', to: '09-30', yearly: true, loose: true }]);
  });
  it('gives nothing it cannot place', () => {
    for (const w of ['before June', 'after 3 May', 'Saturday, 14 June', 'in summer', '31 June', 'every two years', '']) expect(datesFrom(w), w).toEqual([]);
  });
});

describe('crowdsFrom', () => {
  it('reads only plain statements', () => {
    expect(crowdsFrom('the busiest months')).toBe('busy');
    expect(crowdsFrom('high season')).toBe('busy');
    expect(crowdsFrom('fewer crowds')).toBe('quiet');
    expect(crowdsFrom('less crowded')).toBe('quiet');
    expect(crowdsFrom('low season')).toBe('quiet');
    expect(crowdsFrom('shoulder season')).toBe('normal');
    expect(crowdsFrom('less crowded than the peak months')).toBeNull();
    expect(crowdsFrom('avoid the crowds')).toBeNull();
    expect(crowdsFrom('warm and dry')).toBeNull();
  });
});

describe('datedLines', () => {
  it('knows the weeks of a blossom or of autumn leaves as a season', () => {
    expect(datedLines('Hello there.\nThe cherry trees bloom early here.\nThe foliage is best then.\nBuses are blue.', 200)).toBe('The cherry trees bloom early here.\nThe foliage is best then.');
  });
  it('keeps the lines with months first, in the order of the page', () => {
    expect(datedLines('Hello there.\nThe high season is loud.\nCome in June.\nBuses are blue.', 200)).toBe('The high season is loud.\nCome in June.');
    expect(datedLines('The high season is loud.\nCome in June.', 20)).toBe('Come in June.');
    expect(datedLines(`${'Nothing here. '.repeat(60)}The pass is closed in January. ${'Nothing here. '.repeat(60)}`, 200)).toBe('The pass is closed in January.');
  });
});

describe('calendarJob', () => {
  it('has holidays, festivals, closures and seasons with their sources', async () => {
    const { env, book, research } = makeEnv(brief());
    const r = await calendarJob.run(env);
    expect(r.state).toBe('ready');
    expect(research).toHaveBeenCalledTimes(1);
    expect(named(r, /^Independence/)[0]).toMatchObject({ kind: 'holiday', from: '2027-07-28' });
    expect(named(r, /Inti Raymi/)).toEqual([{ key: 'festival-inti-raymi-06-24', name: 'Inti Raymi', from: '06-24', to: '06-24', yearly: true, placeKey: 'cusco', kind: 'festival', effect: 'Hotels fill up weeks ahead.', src: expect.any(Array) }]);
    expect(named(r, /Inca Trail/)[0]).toMatchObject({ kind: 'closure', from: '02-01', to: '02-28', effect: 'Closed every February for repairs.' });
    expect(named(r, /Rainy season/)[0]).toMatchObject({ kind: 'season', from: '11-01', to: '03-31' });
    for (const e of r.patch.events!) {
      expect(e.src.length).toBeGreaterThan(0);
      expect(book.get(e.src[0])!.snippet, e.name).toBeTruthy();
      if (e.kind === 'holiday') expect(book.get(e.src[0])!.snippet).toContain(e.name.slice(0, 20));
    }
    expect(book.get(named(r, /Inti Raymi/)[0].src[0])).toMatchObject({ credit: 'Wikivoyage, CC BY-SA 4.0', site: 'en.wikivoyage.org' });
    // The slider in June shows the festival, and not the closed trail.
    const june = eventsFor(r.patch.events!, { start: '2027-06-20', nights: 5 }).map((e) => e.name);
    expect(june).toContain('Inti Raymi');
    expect(june).not.toContain('Inca Trail');
  });

  it('never gives a moving feast the day of another year', async () => {
    const r = await calendarJob.run(makeEnv(brief()).env);
    expect(named(r, /Beer Days/)[0]).toMatchObject({ from: '03-12', to: '03-15', effect: 'The page gives no year: check the dates.' });
    expect(named(r, /Corpus Christi/)[0]).toMatchObject({ from: '06-01', to: '06-30', effect: 'The day changes every year: check it.' });
  });

  it('drops what is not on a page, what is over, and what falls outside the window', async () => {
    const r = await calendarJob.run(makeEnv(brief()).env);
    expect(named(r, /Festival of Lights|market|beer festival|Santurantikuy/i)).toEqual([]);
  });

  it('says how busy each month is, and where pages differ', async () => {
    const { moods } = (await calendarJob.run(makeEnv(brief()).env)).patch;
    expect(moods!.map((m) => [m.month, m.crowds])).toEqual([[1, 'quiet'], [2, 'quiet'], [6, 'busy'], [7, undefined], [8, 'busy']]);
    expect(moods![2]).toMatchObject({ text: 'The busiest months', src: expect.any(Array) });
    expect(moods![3].text).toBe('Pages differ: one calls it busy, another quiet.');
  });

  it('keeps the holidays when nothing else can be read, and says it could not check', async () => {
    svc.fetchGuide.mockResolvedValue(null);
    const r = await calendarJob.run(makeEnv(brief(), { web: [], status: 'error' }).env);
    expect(r.state).toBe('partial');
    expect(r.patch.events!.every((e) => e.kind === 'holiday')).toBe(true);
    expect(r.patch.gaps!.map((g) => g.text)).toEqual(['Festivals and closures in Cusco could not be checked just now.', 'How busy each month is in Cusco could not be checked just now.']);
    for (const g of r.patch.gaps!) expect(g.links[0].template).toMatch(/^https:\/\//);
  });

  it('says so when it has no list for a country, or not for the year', async () => {
    const nepal = await calendarJob.run(makeEnv(brief({ stops: [kathmandu] }), { silent: true }).env);
    expect(nepal.patch.gaps![0]).toMatchObject({ key: 'holidays-nepal', text: 'We have no list of public holidays for Nepal.' });
    expect(nepal.state).toBe('none');
    const later = await calendarJob.run(makeEnv(brief({ windowFrom: '2029-11-01', windowTo: '2030-02-01' }), { silent: true }).env);
    expect(later.patch.gaps![0].text).toBe('The public holidays of Peru for 2030 are not in our list yet.');
    expect(later.patch.events!.length).toBeGreaterThan(0);
  });

  it('names the country of a holiday when there are several', async () => {
    const lapaz: TripPlace = { key: 'lapaz', name: 'La Paz', country: 'Bolivia', countryCode: 'BO', lat: -16.5, lng: -68.15 };
    const r = await calendarJob.run(makeEnv(brief({ stops: [cusco, lapaz] }), { silent: true }).env);
    expect(named(r, /\(Peru\)$/).length).toBeGreaterThan(3);
    expect(named(r, /\(Bolivia\)$/)[0].placeKey).toBe('lapaz');
    expect(new Set(r.patch.events!.map((e) => e.key)).size).toBe(r.patch.events!.length);
  });
});

describe('moodsByMonth', () => {
  it('takes the words that speak of the fewest months', () => {
    const [m] = moodsByMonth([
      { months: [6, 7, 8], crowds: 'busy', words: 'High season', src: ['a'] },
      { months: [6], crowds: 'busy', words: 'June is packed', src: ['b'] }
    ]);
    expect(m).toEqual({ month: 6, crowds: 'busy', text: 'June is packed', src: ['a', 'b'] });
  });
});
