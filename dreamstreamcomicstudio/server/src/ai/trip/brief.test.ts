import { describe, expect, it, vi } from 'vitest';
import { addDays, daysBetween, endOf, monthOf, stopWhen } from '../../../../shared/trip/when.js';
import type { TripBrief } from '../../../../shared/trip/types.js';
import { plainDates, planDates, planNights, readBrief, shareNights, type BriefContext } from './brief.js';
import { placeAt, type FoundPlace } from './place.js';

const today = '2026-12-30';
const PLACES: Record<string, FoundPlace['place']> = {
  cusco: placeAt({ name: 'Cusco', lat: -13.517, lng: -71.978, countryCode: 'PE', elevationM: 3399 }),
  'aguas calientes': placeAt({ name: 'Aguas Calientes', lat: -13.155, lng: -72.525, countryCode: 'PE', elevationM: 2040 }),
  lima: placeAt({ name: 'Lima', lat: -12.05, lng: -77.04, countryCode: 'PE', elevationM: 161 }),
  lisbon: placeAt({ name: 'Lisbon', lat: 38.72, lng: -9.14, countryCode: 'PT', elevationM: 2 }),
  fairfax: placeAt({ name: 'Fairfax', lat: 38.846, lng: -77.306, countryCode: 'US' }),
  portland: placeAt({ name: 'Portland', region: 'Maine', lat: 43.66, lng: -70.26, countryCode: 'US' })
};
const find = vi.fn(async (texts: string[]): Promise<FoundPlace[][]> =>
  texts.map((text) => {
    const name = text.split(',')[0].trim().toLowerCase();
    if (name === 'cusco & machu') return [{ text: 'Cusco', place: PLACES.cusco }, { text: 'Machu', place: PLACES['aguas calientes'] }];
    if (name === 'japan') return [{ text, why: 'wide' }];
    if (name === 'offline') return [{ text, why: 'offline' }];
    return [PLACES[name] ? { text, place: PLACES[name] } : { text, why: 'unknown' }];
  })
);
const home = { city: 'Fairfax', region: 'Virginia', country: 'US', lat: 38.85, lng: -77.31, timezone: 'America/New_York' };
const read = async (args: Record<string, unknown>, ctx: Partial<BriefContext> = {}) => {
  const answer = await readBrief(args, { today, find, ...ctx });
  if (answer.ok === false) throw new Error(answer.say);
  return answer;
};
const nightsOf = (b: TripBrief) => b.stops.map((s) => s.nights);

describe('shareNights', () => {
  it('always adds up, and gives every stop one night first', () => {
    expect(shareNights(7, [1, 1, 1])).toEqual([3, 2, 2]);
    expect(shareNights(5, [4, 1])).toEqual([3, 2]);
    expect(shareNights(1, [1, 1])).toEqual([1, 0]);
    for (let total = 1; total <= 60; total += 1) for (const w of [[1], [3, 1], [1, 5, 2], [0, 0, 1, 9], [0, 0]]) expect(shareNights(total, w).reduce((a, b) => a + b, 0)).toBe(total);
  });
});

describe('planNights', () => {
  it('keeps what they said and fills the rest', () => {
    expect(planNights([4, undefined], 6, 'steady').nights).toEqual([4, 2]);
    expect(planNights([undefined, undefined], undefined, 'easy')).toEqual({ nights: [4, 4], said: ['4 nights in each place'] });
    expect(planNights([undefined], undefined, 'steady')).toEqual({ nights: [5], said: ['5 nights'] });
    expect(planNights([4, 0], undefined, 'steady')).toEqual({ nights: [4, 0], said: [] });
  });
  it('says so when the nights had to change', () => {
    const clash = planNights([4, 4], 6, 'steady');
    expect(clash.nights).toEqual([3, 3]);
    expect(clash.said[0]).toContain('add up to 6');
    expect(planNights([0, 0], 6, 'steady').nights).toEqual([3, 3]);
    expect(planNights([undefined], 90, 'steady').nights).toEqual([60]);
    expect(planNights([undefined, undefined, undefined], 2, 'steady').nights).toEqual([1, 1, 0]);
  });
});

describe('dates in the words people use', () => {
  it.each([
    [{ start: '3 de mayo' }, { start: '2027-05-03' }],
    [{ start: 'del 3 al 10 de mayo' }, { start: '2027-05-03', windowTo: '2027-05-10' }],
    [{ start: '3. bis 10. Mai 2027' }, { start: '2027-05-03', windowTo: '2027-05-10' }],
    [{ start: '5月3日' }, { start: '2027-05-03' }],
    [{ start: '3-10 мая' }, { start: '2027-05-03', windowTo: '2027-05-10' }],
    [{ start: '٣ مايو' }, { start: '2027-05-03' }],
    [{ start: 'December 28 to January 4' }, { start: '2027-12-28', windowTo: '2028-01-04' }],
    [{ start: '2027-5-3' }, { start: '2027-05-03' }],
    [{ start: '03.05.2027' }, { start: '2027-05-03' }],
    [{ month: 'mayo' }, { month: '2027-05' }],
    [{ month: '5月' }, { month: '2027-05' }],
    [{ month: '5월' }, { month: '2027-05' }],
    [{ month: 'Mayısta' }, { month: '2027-05' }],
    [{ month: 'अगले महीने' }, { month: '2027-01' }],
    [{ month: 'el mes que viene' }, { month: '2027-01' }],
    [{ month: 'May or June' }, { month: '2027-05' }],
    [{ windowFrom: 'maggio', windowTo: 'giugno' }, { windowFrom: '2027-05-01', windowTo: '2027-06-30' }],
    [{ start: 'whenever suits' }, {}]
  ])('%j', (args, plain) => {
    expect(plainDates(args, today)).toEqual(plain);
  });
  it('3/5 is a day only when we know who writes it', () => {
    expect(plainDates({ start: '3/5/2027' }, today)).toEqual({});
    expect(plainDates({ start: '3/5/2027' }, today, 'ES')).toEqual({ start: '2027-05-03' });
    expect(plainDates({ start: '3/5/2027' }, today, 'US')).toEqual({ start: '2027-03-05' });
    expect(plainDates({ start: '25/5/2027' }, today, 'US')).toEqual({ start: '2027-05-25' });
  });
  it('a year they did not write is the next one to come, and is not remarked on; one they wrote is', async () => {
    const quiet = await read({ stops: ['Lisbon, Portugal'], start: '3 de mayo', nights: 4 });
    expect(quiet.brief.start).toBe('2027-05-03');
    expect(quiet.brief.assumed.join(' ')).not.toContain('passed');
    const gone = await read({ stops: ['Lisbon, Portugal'], month: 'mayo de 2026', nights: 4 });
    expect(gone.brief.opens).toMatch(/^2027-05-/);
    expect(gone.brief.assumed.join(' ')).toContain('May 2026 has passed');
  });
});

describe('planDates', () => {
  it('gives a flexible trip about ten months to slide over', () => {
    expect(planDates({}, today, 5, false)).toEqual({ windowFrom: '2027-01-20', windowTo: '2027-11-30', said: ['No dates given, so this covers 20 January 2027 to 30 November 2027'] });
  });
  it('opens in the middle of the month they named and still reaches both ways', () => {
    const d = planDates({ month: '2027-06' }, today, 4, true);
    expect(d.start).toBeUndefined();
    expect(d.opens).toBe('2027-06-14');
    expect(daysBetween(d.windowFrom, d.opens!)).toBeGreaterThan(140);
    expect(daysBetween(d.opens!, d.windowTo)).toBeGreaterThan(140);
    expect(d.windowTo <= '2027-11-30').toBe(true);
    expect(d.said).toEqual([]);
  });
  it('keeps exact dates, with room to look around them', () => {
    const d = planDates({ start: '2027-04-10' }, today, 4, true);
    expect(d).toMatchObject({ start: '2027-04-10', windowFrom: '2027-01-20', windowTo: '2027-09-11' });
    // Next week: the window begins with the trip.
    expect(planDates({ start: '2027-01-04' }, today, 4, true).windowFrom).toBe('2027-01-04');
    // Beyond the usual eleven months: the window still holds the trip.
    expect(planDates({ start: '2028-06-01' }, today, 4, true)).toMatchObject({ windowTo: '2028-06-05', windowFrom: addDays('2028-06-01', -150) });
  });
  it('moves a date that has passed to the next time round, and says so', () => {
    expect(planDates({ start: '2025-04-10' }, today, 4, true)).toMatchObject({ start: '2027-04-10', said: ['10 April 2025 has passed, so this plans 10 April 2027'] });
    expect(planDates({ start: '2024-02-29' }, today, 4, true).start).toBe('2027-02-28');
    expect(planDates({ month: '2026-04' }, today, 4, true)).toMatchObject({ opens: '2027-04-14', said: ['April 2026 has passed, so this plans April 2027'] });
    expect(planDates({ month: 'april' }, today, 4, true)).toMatchObject({ opens: '2027-04-14', said: [] });
    expect(planDates({ windowFrom: '2026-06-01', windowTo: '2026-06-20' }, today, 4, true)).toMatchObject({ windowFrom: '2027-06-01', windowTo: '2027-06-20' });
  });
  it('mends a window that cannot be', () => {
    const swapped = planDates({ windowFrom: '2027-06-20', windowTo: '2027-06-01' }, today, 4, true);
    expect(swapped).toMatchObject({ windowFrom: '2027-06-01', windowTo: '2027-06-20' });
    expect(swapped.said[0]).toContain('swapped');
    const short = planDates({ windowFrom: '2027-06-01', windowTo: '2027-06-03' }, today, 7, true);
    expect(short).toMatchObject({ windowFrom: '2027-06-01', windowTo: '2027-06-08' });
    expect(short.said[0]).toContain('did not fit');
    expect(planDates({ start: 'soon', month: '2027-13', windowFrom: '2027-02-30' }, today, 3, false).windowFrom).toBe('2027-01-20');
  });
  it('never opens in a day gone by', () => {
    expect(planDates({ month: '2026-12' }, today, 4, true).opens).toBe('2026-12-31');
  });
});

describe('readBrief', () => {
  it('says every choice made for them, and opens on their month', async () => {
    const { brief, when } = await read({ stops: ['Cusco, Peru', 'Aguas Calientes, Peru'], nights: 5, month: '2027-05', diet: ['eggless', 'vegetarian', 'fruit'], mustDo: ['Machu Picchu'] }, { home });
    expect(brief).toMatchObject({ title: 'Cusco and Aguas Calientes', nights: 5, adults: 1, diet: ['eggless', 'vegetarian'], pace: 'steady', mustDo: ['Machu Picchu'] });
    expect(nightsOf(brief)).toEqual([3, 2]);
    expect(brief.stops.map((s) => s.key)).toEqual(['cusco', 'aguas-calientes']);
    expect(brief.origin).toMatchObject({ key: 'home', name: 'Fairfax', countryCode: 'US', currency: 'USD', tz: 'America/New_York' });
    expect(brief.start).toBeUndefined();
    expect(monthOf(when.start)).toBe('2027-05');
    expect(brief.assumed).toEqual(['Leaving from Fairfax, where you are now', 'One adult', 'A steady pace']);
  });
  it('takes a joined name as two stops and shares its nights', async () => {
    const { brief } = await read({ stops: ['Cusco & Machu, Peru'], nightsPerStop: [5] });
    expect(nightsOf(brief)).toEqual([3, 2]);
    expect(brief.nights).toBe(5);
    expect(brief.assumed).toContain('No starting place known, so the journey there is left out');
  });
  it('keeps a round trip through the same town apart', async () => {
    const { brief } = await read({ stops: ['Lima, Peru', 'Cusco, Peru', 'Lima, Peru'], nightsPerStop: [1, 4, 1], start: '2027-05-04' });
    expect(brief.stops.map((s) => s.key)).toEqual(['lima', 'cusco', 'lima-2']);
    expect(nightsOf(brief)).toEqual([1, 4, 1]);
  });
  it('leaves out what the map does not know, with a way to look', async () => {
    const { brief, gaps } = await read({ stops: ['Cusco, Peru', 'Xyzzy, Peru'], nightsPerStop: [3, 2], from: 'Nowhere Town' });
    expect(brief.stops).toHaveLength(1);
    expect(brief.nights).toBe(3);
    expect(gaps[0]).toMatchObject({ section: 'days', text: 'Xyzzy, Peru was not found on the map, so it is left out.' });
    expect(gaps[0].links[0].template).toMatch(/^https:\/\//);
    expect(brief.origin).toBeUndefined();
    expect(brief.assumed.join(' ')).toContain('Nowhere Town was not found');
  });
  it('tells the model what to do when nothing can be planned', async () => {
    const say = async (stops: string[]) => {
      const a = await readBrief({ stops }, { today, find });
      return a.ok === false ? a.say : 'planned';
    };
    expect(await say([])).toContain('Ask where');
    expect(await say(['Japan'])).toContain('Choose two to four towns');
    expect(await say(['Xyzzy'])).toContain('does not know "Xyzzy"');
    expect(await say(['Offline'])).toContain('Do not plan from memory');
  });
  it('changes a trip without asking the map again or losing what they said', async () => {
    const { brief: base } = await read({ stops: ['Cusco, Peru', 'Aguas Calientes, Peru'], nights: 5, month: '2027-05', diet: ['eggless'], dietNote: 'no eggs', adults: 2, refuse: ['bus'], homeCurrency: 'eur' }, { home });
    expect(base.origin?.currency).toBe('EUR');
    find.mockClear();
    const lighter = await read({ pace: 'easy' }, { base });
    expect(lighter.brief).toMatchObject({ pace: 'easy', nights: 5, adults: 2, diet: ['eggless'], dietNote: 'no eggs', refuse: ['bus'], opens: base.opens, windowFrom: base.windowFrom, windowTo: base.windowTo });
    expect(lighter.brief.stops).toEqual(base.stops);
    expect(lighter.brief.origin).toEqual(base.origin);
    expect(find.mock.calls.flatMap(([t]) => t)).toEqual([]);
    const longer = await read({ nights: 8, diet: [] }, { base });
    // The same split the slider shows for eight nights on this board (shared/trip/when.ts).
    expect(nightsOf(longer.brief)).toEqual([5, 3]);
    expect(longer.brief.stops.map((stop) => stopWhen(base, stop.key, { start: longer.when.start, nights: 8 }).nights)).toEqual([5, 3]);
    expect(longer.brief.assumed).toContain('5 nights in Cusco and 3 nights in Aguas Calientes, shared out as before');
    expect(longer.brief.diet).toEqual(['eggless']);
    const withLima = await read({ stops: ['Cusco, Peru', 'Aguas Calientes, Peru', 'Lima, Peru'] }, { base });
    expect(nightsOf(withLima.brief)).toEqual([3, 2, 3]);
    expect(find.mock.calls.flatMap(([t]) => t)).toEqual(['Lima, Peru']);
    const dated = await read({ start: '2027-07-01' }, { base });
    expect(dated.when).toEqual({ start: '2027-07-01', nights: 5 });
  });
  it('says which town of a common name was taken, and which places did not fit', async () => {
    const twin = async (texts: string[]) => (await find(texts)).map((o) => o.map((f) => (f.text === 'Lima' ? { ...f, namesakes: { here: 'Peru', others: ['Ohio, United States'] } } : f)));
    expect((await read({ stops: ['Lima'] }, { find: twin })).brief.assumed).toContain('Lima is taken as the one in Peru. There is also one in Ohio, United States');
    const names = Array.from({ length: 10 }, (_, i) => `Town ${String.fromCharCode(65 + i)}`);
    const many = async (texts: string[]): Promise<FoundPlace[][]> => texts.map((text) => [{ text, place: placeAt({ name: text, lat: names.indexOf(text) * 2, lng: 10 }) }]);
    const { brief } = await read({ stops: names }, { find: many });
    expect(brief.stops).toHaveLength(8);
    expect(brief.assumed).toContain('One board holds 8 places, so Town I and Town J are not on it. Ask for them as a second trip');
  });
  it('reads a budget only as far as they said it', async () => {
    const { brief } = await read({ stops: ['Lisbon, Portugal'], budget: { amount: '3,600' }, adults: 2 }, { home });
    expect(brief.budget).toEqual({ amount: 3600, currency: 'USD', per: 'group' });
    expect(brief.assumed).toEqual(expect.arrayContaining(['The budget is in USD', 'The budget is for everyone together']));
    expect((await read({ stops: ['Lisbon, Portugal'], budget: { amount: -5 } })).brief.budget).toBeUndefined();
  });
  it('survives a model that fills in nonsense', async () => {
    const { brief } = await read({ stops: 'Lisbon, Portugal', nights: 'many', nightsPerStop: ['x'], adults: -2, pace: 'wild', diet: 'vegan', prefer: ['train', 'rocket'], refuse: ['train'], interests: [1, null, ' food '] });
    expect(brief).toMatchObject({ nights: 5, adults: 1, pace: 'steady', diet: ['vegan'], refuse: ['train'], interests: ['food'] });
    expect(brief.prefer).toBeUndefined();
  });
});

describe('a change keeps what it does not name', () => {
  const trip = async (args: Record<string, unknown> = {}) => (await read({ stops: ['Cusco, Peru', 'Aguas Calientes, Peru'], nightsPerStop: [4, 1], start: '2027-05-03', adults: 2, ...args }, { home })).brief;
  const change = async (args: Record<string, unknown>, base: TripBrief) => read(args, { base, home });
  const said = (b: TripBrief) => b.assumed.join('. ');

  it('a new food rule is added to the old ones, and an allergy is never dropped in silence', async () => {
    const base = await trip({ diet: ['nut-free'], dietNote: 'severe peanut allergy, carries an EpiPen' });
    const { brief } = await change({ diet: ['vegetarian'], dietNote: 'no meat' }, base);
    expect(brief.diet).toEqual(['nut-free', 'vegetarian']);
    expect(brief.dietNote).toBe('severe peanut allergy, carries an EpiPen; no meat');
    expect(said(brief)).toContain('Still keeping to nut-free and "severe peanut allergy, carries an EpiPen" from before');
    // The same words again are not written twice.
    expect((await change({ dietNote: 'No meat' }, brief)).brief.dietNote).toBe('severe peanut allergy, carries an EpiPen; no meat');
    // A long letter about food keeps the allergy.
    const long = await change({ dietNote: `${'we love trying new things and small places. '.repeat(12)}; also allergic to sesame` }, base);
    expect(long.brief.dietNote).toContain('peanut allergy');
    expect(long.brief.dietNote).toContain('allergic to sesame');
    expect(long.brief.dietNote!.length).toBeLessThanOrEqual(400);
    expect(said(long.brief)).toContain('no room for all their words about food');
  });

  it('a food rule goes only when they say so, and that is told', async () => {
    const base = await trip({ diet: ['vegetarian', 'eggless'], dietNote: 'no eggs; allergic to shellfish' });
    const { brief } = await change({ drop: ['eggless'] }, base);
    expect(brief.diet).toEqual(['vegetarian']);
    expect(brief.dietNote).toBe('allergic to shellfish');
    expect(said(brief)).toContain('No longer keeping to eggless and "no eggs", as you said');
    // One remark with two rules is kept whole rather than losing the other one.
    const both = await trip({ diet: ['nut-free', 'eggless'], dietNote: 'peanut allergy, no eggs' });
    const kept = await change({ drop: ['eggless'] }, both);
    expect(kept.brief.diet).toEqual(['nut-free', 'eggless']);
    expect(kept.brief.dietNote).toBe('peanut allergy, no eggs');
    expect(said(kept.brief)).toContain('holds another food rule too');
  });

  it('keeps the passports they named, and says which it cannot look up', async () => {
    const base = await trip({ passports: ['India', 'uk'] });
    expect(base.passports).toEqual(['IN', 'GB']);
    expect((await change({ nights: 6 }, base)).brief.passports).toEqual(['IN', 'GB']);
    expect((await change({ passports: ['United States'] }, base)).brief.passports).toEqual(['US']);
    const { brief } = await change({ passports: ['Atlantis'] }, base);
    expect(brief.passports).toEqual(['IN', 'GB']);
    expect(said(brief)).toContain('No entry rules were looked up for "Atlantis": name the country that gave the passport');
    const many = await trip({ passports: ['IN', 'US', 'Brazil'] });
    expect(many.passports).toEqual(['IN', 'US']);
    expect(said(many)).toContain('Entry rules are looked up for 2 passports: India and United States. Ask for the others next');
    expect((await trip()).passports).toBeUndefined();
  });

  it('wishes add up, the newest word wins, and what is dropped by name goes', async () => {
    const base = await trip({ mustDo: ['Machu Picchu', 'Inca museum'], avoid: ['crowds'], interests: ['wheelchair access'], refuse: ['bus'], prefer: ['train'] });
    const { brief } = await change({ mustDo: ['Sacred Valley'], interests: ['food'], avoid: ['stairs'], refuse: ['taxi'] }, base);
    expect(brief).toMatchObject({ mustDo: ['Sacred Valley', 'Machu Picchu', 'Inca museum'], interests: ['food', 'wheelchair access'], avoid: ['stairs', 'crowds'], refuse: ['taxi', 'bus'], prefer: ['train'] });
    expect((await change({ avoid: ['Inca Museum'] }, base)).brief).toMatchObject({ mustDo: ['Machu Picchu'], avoid: ['Inca Museum', 'crowds'] });
    expect((await change({ drop: ['museum', 'bus', 'golf'] }, base)).brief).toMatchObject({ mustDo: ['Machu Picchu'], assumed: expect.arrayContaining(['"golf" was not part of the trip, so nothing was taken off for it']) });
    expect((await change({ prefer: ['bus'] }, base)).brief).toMatchObject({ prefer: ['bus'] });
    expect((await change({ prefer: ['bus'] }, base)).brief.refuse).toBeUndefined();
    expect((await change({ mustDo: [], interests: [], avoid: [] }, base)).brief).toMatchObject({ mustDo: base.mustDo, interests: base.interests, avoid: base.avoid });
  });

  it('a last day that moves does not move the first one', async () => {
    const base = await trip();
    const back = await change({ windowTo: '2027-05-09' }, base);
    expect(back.when).toEqual({ start: '2027-05-03', nights: 5 });
    // It does not fit any more: fewer nights when the length was not asked for now, and that is said.
    const sooner = await change({ windowTo: '2027-05-07' }, base);
    expect(sooner.when).toEqual({ start: '2027-05-03', nights: 4 });
    expect(said(sooner.brief)).toContain('4 nights, so that you are back by 7 May 2027');
    // Another length and another last day: the first day moves, and that is said.
    const both = await change({ nights: 7, windowTo: '2027-05-09' }, base);
    expect(both.when).toEqual({ start: '2027-05-02', nights: 7 });
    expect(said(both.brief)).toContain('The trip starts on 2 May 2027 and no longer on 3 May 2027');
    const later = await change({ windowFrom: '2027-05-06' }, base);
    expect(later.when).toEqual({ start: '2027-05-06', nights: 5 });
    expect(said(later.brief)).toContain('no longer on 3 May 2027');
    expect((await change({ windowFrom: '2027-05-01' }, base)).when).toEqual({ start: '2027-05-03', nights: 5 });
  });

  it('dates with a first and a last day set the length; a day alone keeps it', async () => {
    const base = await trip();
    expect((await change({ start: '2027-06-10', windowTo: '2027-06-17' }, base)).when).toEqual({ start: '2027-06-10', nights: 7 });
    expect((await change({ start: '2027-06-10' }, base)).when).toEqual({ start: '2027-06-10', nights: 5 });
    expect((await change({ month: '2027-09' }, base)).when.nights).toBe(5);
  });

  it('seven nights on four and one are the six and one the slider shows', async () => {
    const { brief } = await change({ nights: 7 }, await trip());
    expect(nightsOf(brief)).toEqual([6, 1]);
    expect(said(brief)).toContain('6 nights in Cusco and 1 night in Aguas Calientes, shared out as before');
    expect(said(brief)).toContain('7 nights now, so the trip ends on 10 May 2027');
  });

  it('a town that is no longer on the route is named, and one that is added leaves the others their nights', async () => {
    const base = await trip();
    expect(said((await change({ stops: ['Cusco, Peru'] }, base)).brief)).toContain('Aguas Calientes is no longer on this trip');
    const more = await change({ stops: ['Cusco, Peru', 'Aguas Calientes, Peru', 'Lima, Peru'], nights: 8 }, base);
    expect(nightsOf(more.brief)).toEqual([4, 1, 3]);
    const twice = await trip({ stops: ['Lima, Peru', 'Cusco, Peru', 'Lima, Peru'], nightsPerStop: [1, 4, 2] });
    expect(nightsOf((await change({ stops: ['Lima, Peru', 'Cusco, Peru', 'Lima, Peru'], pace: 'easy' }, twice)).brief)).toEqual([1, 4, 2]);
  });

  it('a trip that has begun stays where it is; one that is over is planned a year on, and says so', async () => {
    const base = await trip({ start: '2027-01-05' });
    const during = await readBrief({ pace: 'easy' }, { today: '2027-01-07', find, base });
    expect(during).toMatchObject({ ok: true, when: { start: '2027-01-05', nights: 5 } });
    const after = await readBrief({ pace: 'easy' }, { today: '2027-02-01', find, base });
    expect(after).toMatchObject({ ok: true, when: { start: '2028-01-05', nights: 5 } });
    if (after.ok) expect(said(after.brief)).toContain('5 January 2027 has passed');
  });

  it('Portland in Oregon is not the Portland in Maine that is on the trip', async () => {
    const base = await trip({ stops: ['Portland, Maine'], nightsPerStop: [3] });
    expect(base.stops[0]).toMatchObject({ name: 'Portland', region: 'Maine' });
    find.mockClear();
    await change({ stops: ['Portland, Maine, United States'] }, base);
    await change({ stops: ['Portland, ME'] }, base);
    await change({ stops: ['Portland'] }, base);
    expect(find.mock.calls.flatMap(([t]) => t)).toEqual([]);
    await change({ stops: ['Portland, Oregon'] }, base);
    expect(find.mock.calls.flatMap(([t]) => t)).toEqual(['Portland, Oregon']);
  });
});

describe('the last day they gave', () => {
  const four = ['Lima, Peru', 'Cusco, Peru', 'Aguas Calientes, Peru', 'Lisbon, Portugal'];
  it('is kept when the nights were our guess', async () => {
    const { brief, when } = await read({ stops: four, windowFrom: '2027-05-01', windowTo: '2027-05-10' });
    expect(brief.nights).toBe(9);
    expect(endOf(when) <= '2027-05-10').toBe(true);
    expect(brief.assumed.join('. ')).toContain('9 nights, so that you are back by 10 May 2027');
    // Only a last day, and it is near.
    const soon = await read({ stops: four, windowTo: '2027-01-08' });
    expect(endOf(soon.when) <= '2027-01-08').toBe(true);
    // Some nights are theirs, the rest is ours to shorten.
    const some = await read({ stops: ['Lima, Peru', 'Cusco, Peru'], nightsPerStop: [4, null], start: '2027-05-03', windowTo: '2027-05-09' });
    expect(nightsOf(some.brief)).toEqual([4, 2]);
  });
  it('is said out loud when the nights they asked for run past it', async () => {
    const { brief, when } = await read({ stops: four.slice(0, 3), nightsPerStop: [3, 3, 3], start: '2027-05-03', windowTo: '2027-05-10' });
    expect(when).toEqual({ start: '2027-05-03', nights: 9 });
    expect(brief.assumed).toContain('9 nights from 3 May 2027 end on 12 May 2027, after 10 May 2027, the last day you gave');
  });
});

describe('dates and people that cannot be', () => {
  const say = async (args: Record<string, unknown>) => {
    const a = await readBrief({ stops: ['Lisbon, Portugal'], ...args }, { today, find });
    return a.ok === false ? a.say : `planned: ${a.brief.assumed.join('. ')}`;
  };
  it('a date nobody can read is asked for again, never planned as "no dates given"', async () => {
    for (const start of ['next Friday', 'Christmas', 'Songkran', '2027-13-01', '3/5/2027']) {
      const text = await say({ start });
      expect(text, start).toContain(`"${start}" is not a date that can be looked up. Today is ${today}`);
      expect(text).toContain('YYYY-MM-DD');
    }
    expect(await say({ month: 'when the cherries bloom' })).toContain('is not a date');
    for (const start of ['flexible', 'any time', 'whenever suits', 'not sure yet', '']) expect(await say({ start }), start).toContain('No dates given');
  });
  it('29 February in a year without one is the 28th, and says so', async () => {
    for (const start of ['2027-02-29', '29 February 2027', '29 de febrero de 2027']) expect(await say({ start }), start).toContain('There is no 29 February 2027, so this takes 28 February 2027');
    expect((await read({ stops: ['Lisbon, Portugal'], start: '2028-02-29' })).brief.start).toBe('2028-02-29');
    expect((await read({ stops: ['Lisbon, Portugal'], start: '2027-04-31' })).brief.start).toBe('2027-04-30');
  });
  it('a group larger than one board plans for is not cut in silence', async () => {
    expect(await say({ adults: 30 })).toContain('up to 20 adults, so the prices are for 20 and not for 30 adults');
    expect(await say({ adults: 12 })).not.toContain('One board plans');
  });
  it('takes the ages of the children when they say them, and plans without them when they do not', async () => {
    const people = async (args: Record<string, unknown>, base?: TripBrief) => {
      const { brief } = await read({ stops: ['Lisbon, Portugal'], ...args }, { ...(base ? { base } : {}) });
      return { children: brief.children, childAges: brief.childAges, said: brief.assumed.filter((t) => /\bages?\b/.test(t)), brief };
    };
    const family = await people({ adults: 2, children: 2, childAges: [9, 4] });
    expect(family).toMatchObject({ children: 2, childAges: [4, 9], said: [] });
    // The ages say how many there are, in whatever form they come.
    expect(await people({ childAges: ['18 months', '4 years'] })).toMatchObject({ children: 2, childAges: [1, 4] });
    expect(await people({ childAges: '4 and 9' })).toMatchObject({ children: 2, childAges: [4, 9] });
    // Nobody is asked for them, and a plan is made all the same.
    expect(await people({ children: 2 })).toMatchObject({ children: 2, childAges: undefined, said: [] });
    // One age for two children is no price by age, and that is said. Who is 18 is no child.
    expect(await people({ children: 2, childAges: [4] })).toMatchObject({ children: 2, childAges: undefined, said: ['You gave one age (4) for 2 children, so the prices are asked without ages'] });
    expect(await people({ children: 1, childAges: [18] })).toMatchObject({ children: 1, childAges: undefined });
    // A change keeps them while the children are the same ones.
    expect(await people({ pace: 'easy' }, family.brief)).toMatchObject({ children: 2, childAges: [4, 9] });
    expect(await people({ children: 3 }, family.brief)).toMatchObject({ children: 3, childAges: undefined });
    expect(await people({ childAges: [5, 10] }, family.brief)).toMatchObject({ children: 2, childAges: [5, 10] });
    expect(await people({ children: 0 }, family.brief)).toMatchObject({ children: undefined, childAges: undefined });
  });
  it('a home is a part of town, never a door', async () => {
    const { brief } = await read({ stops: ['Lisbon, Portugal'] }, { home: { city: 'Fairfax', country: 'US', lat: 38.846224, lng: -77.306373 } });
    expect([brief.origin!.lat, brief.origin!.lng]).toEqual([38.85, -77.31]);
  });
});
