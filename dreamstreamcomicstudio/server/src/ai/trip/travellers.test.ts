// @vitest-environment node
// Five invented travellers, from their message to the board a month later. The specialists, the connectors, the last
// check, the day plan and the slider are the real ones; the world they ask is made up (travellers.worlds.ts) and answers
// in this process. Each test reads the finished board the way that person would.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TripBoardData } from '../../../../shared/trip/types.js';
import { keptTrip, lentLegs } from '../../../../shared/trip/lent.js';
import { addDays, fillLink, firstWhen, tripView } from '../../../../shared/trip/when.js';
import { wholeTrip } from '../../../../shared/trip/whole.js';
import { runTripWith } from './engine.js';
import { sanitizeTripContext } from './tripContext.js';
import { runPlanTrip } from './tripTool.js';
import { isTripTurn } from './tripTurn.js';
import { copyist, enter, hurry, sent, type World } from './travellers.testkit.js';
import { ALPS, KYOTO, OAHU, PORTO, SAMUI } from './travellers.worlds.js';

const NOW = new Date('2026-12-30T15:00:00Z');
beforeEach(() => {
  // Half a minute of slow sources passes in a moment, in the order it would.
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'], now: NOW });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const goes = async (world: World, args: Record<string, unknown>, now = NOW): Promise<{ board: TripBoardData; digest: string }> => {
  vi.setSystemTime(now);
  const run = await hurry(runTripWith(args, { ask: copyist(world), now: () => now }, enter(world)));
  if (run.ok === false) throw new Error(run.say);
  return run;
};
const named = <T extends { name: string }>(list: T[], name: string): T => {
  const one = list.find((x) => x.name === name);
  if (!one) throw new Error(`${name} is not on the board: ${list.map((x) => x.name).join(', ')}`);
  return one;
};
const day = (b: TripBoardData, n: number) => b.days.find((d) => d.n === n)!;
const gapsOf = (b: TripBoardData): string => b.gaps.map((g) => g.text).join('\n');
const planned = (b: TripBoardData): string => b.days.flatMap((d) => d.items.map((i) => i.title)).join('\n');

/** What is true of every finished board, whoever reads it. */
const readsWell = ({ board: b, digest }: { board: TripBoardData; digest: string }): void => {
  const when = firstWhen(b.brief);
  const pages = new Set(b.sources.map((s) => s.key));
  const walk = (v: unknown, at: string): void => {
    if (Array.isArray(v)) return v.forEach((x, i) => walk(x, `${at}[${i}]`));
    if (typeof v === 'number') return expect(Number.isFinite(v), at).toBe(true);
    if (typeof v === 'string') return expect(v, at).not.toMatch(/\bundefined\b|\bNaN\b|\[object|\bnull\b/);
    if (!v || typeof v !== 'object') return undefined;
    for (const [k, x] of Object.entries(v)) {
      if (k === 'src') expect((x as string[]).every((s) => pages.has(s)), `${at}.src ${String(x)}`).toBe(true);
      else if (k === 'links') for (const l of x as { template: string }[]) expect(fillLink(l, when, b.brief), `${at} ${l.template}`).toMatch(/^https:\/\/[^{}\s]+$/);
      else walk(x, `${at}.${k}`);
    }
  };
  walk(b, 'board');
  expect(b.status.every((s) => s.state !== 'waiting' && s.state !== 'working')).toBe(true);
  expect(b.days.map((d) => d.n)).toEqual(Array.from({ length: when.nights + 1 }, (_, i) => i + 1));
  // Every address in the answer's facts is a page of this board, or a way to look for what is missing.
  const known = new Set([...b.sources.map((s) => s.url), ...b.gaps.flatMap((g) => g.links.map((l) => fillLink(l, when, b.brief)))]);
  for (const [, url] of digest.matchAll(/<(https:[^>]+)>/g)) expect(known.has(url), url).toBe(true);
  // Every line of the money is one more part of the total, and the slider tells the same as the board.
  const { budget } = tripView(b, when);
  if (budget) expect(budget.low).toBeCloseTo(budget.lines.reduce((n, l) => n + l.low, 0), 2);
};

/** The board as it lies in the account: what was only lent is gone, and a month later it still opens whole. */
const aMonthLater = (b: TripBoardData): TripBoardData => {
  const kept = JSON.parse(JSON.stringify(keptTrip(b))) as TripBoardData;
  vi.setSystemTime(new Date(Date.now() + 31 * 86_400_000));
  const back = wholeTrip(kept)!;
  expect(back).toEqual(kept);
  expect(tripView(back, firstWhen(back.brief)).when.nights).toBe(b.brief.nights);
  return back;
};

describe('a Jain couple, Mumbai to Kyoto for the cherry blossom, dates open', () => {
  const SAID = 'हम दोनों मुंबई से क्योटो जाना चाहते हैं, चेरी ब्लॉसम के मौसम में, छह रातें। हम जैन हैं, प्याज लहसुन नहीं खाते।';
  const ARGS = { stops: ['Kyoto, Japan'], from: 'Mumbai, India', windowFrom: '2027-03-15', windowTo: '2027-04-20', nights: 6, adults: 2, diet: ['jain'], dietNote: 'जैन खाना, प्याज लहसुन नहीं', mustDo: ['cherry blossom'], homeCurrency: 'INR' };

  it('feeds them, tells the season and says what day they land', async () => {
    expect(isTripTurn([SAID])).toBe(true);
    const run = await goes(KYOTO, ARGS);
    readsWell(run);
    const { board: b, digest } = run;

    // The one kitchen the map marks as Jain is a kitchen for them: their own words ask for nothing that Jain food does not keep.
    const jain = named(b.food, 'Shanti Sample');
    expect(jain.match).toBe('marked');
    expect(jain.matchWhy).not.toMatch(/Nothing was checked/);
    // A vegan kitchen that says it cooks with garlic is not one, however its map entry reads.
    const vegan = named(b.food, 'Green Leaf Sample');
    expect(vegan.match).toBe('ask');
    expect(vegan.cons.map((c) => c.text).join(' ')).toContain('garlic and onion');
    expect(b.food[0].name).toBe('Shanti Sample');
    expect(gapsOf(b)).not.toMatch(/Nothing found says that a kitchen in Kyoto/);
    // A ramen shop nobody asked is on the list to ask, and is no lunch in the plan of people with a rule of faith.
    expect(named(b.food, 'Ramen Sample').match).toBe('ask');
    expect(planned(b)).toContain('Shanti Sample');
    expect(planned(b)).not.toContain('Ramen Sample');

    // What they go for has its dates, and nothing on the board says that nobody knows them.
    expect(b.events.find((e) => /blossom/i.test(e.name))).toMatchObject({ from: '03-26', to: '04-10', effect: 'These are the usual dates, as the page gives them, and not those of one year.' });
    expect(gapsOf(b)).not.toMatch(/cherry blossom/);
    expect(digest).toContain('26 March 2027 to 10 April 2027');

    // The flights wait in a third country, whose border nobody has looked at.
    expect(b.gaps.find((g) => g.key === 'gap-transit')).toMatchObject({ section: 'entry', text: expect.stringMatching(/change planes in Hong Kong\. /) });

    // They leave at night and land the next afternoon: that is an arrival, and no last morning.
    expect(day(b, 2).title).toBe('Arrive in Kyoto');
    expect(tripView(b, firstWhen(b.brief)).budget!.lines.find((l) => l.key === 'stays')!.how).toMatch(/^5 nights, one room/);
    aMonthLater(b);
  });
});

describe('somebody in a wheelchair, alone, one night in Porto next week', () => {
  const ARGS = { stops: ['Porto, Portugal'], from: 'London, UK', start: '2027-01-07', nights: 1, adults: 1, interests: ['wheelchair access'], homeCurrency: 'GBP' };

  it('says of every door what is known, and leads nobody up 225 steps', async () => {
    expect(isTripTurn(['I use a wheelchair and want to go to Porto from London next Thursday, just one night, on my own'])).toBe(true);
    const run = await goes(PORTO, ARGS);
    readsWell(run);
    const { board: b } = run;
    const says = (x: { pros: { text: string }[]; cons: { text: string }[]; fits?: { text: string }[] }) => ({ yes: [...(x.fits ?? []), ...x.pros].map((p) => p.text).join(' '), no: x.cons.map((p) => p.text).join(' ') });

    // The hotel service knows a lift; the map knows the door.
    expect(says(named(b.stays, 'Ribeira Sample Hotel')).yes).toMatch(/open to wheelchairs/);
    expect(says(named(b.stays, 'Ribeira Sample Hotel')).yes).toMatch(/Wheelchair accessible/);
    expect(says(named(b.stays, 'Alta Sample House')).no).toMatch(/not open to wheelchairs/);
    expect(b.stays[b.stays.length - 1].name).toBe('Alta Sample House');

    expect(says(named(b.sights, 'Torre Exemplo')).no).toMatch(/not open to wheelchairs/);
    expect(says(named(b.sights, 'Museu Exemplo')).no).toMatch(/only partly open/);
    expect(b.days.flatMap((d) => d.items).find((i) => i.title === 'Museu Exemplo')!.note).toBe('The map marks it as only partly open to wheelchairs: ask before you go.');
    // The words for the chat say it as well: a tower they cannot get into is no tip.
    expect(run.digest).toMatch(/Torre Exemplo, Porto, [^\n]*not open to wheelchairs/);
    expect(planned(b)).not.toContain('Torre Exemplo');
    expect(planned(b)).not.toContain('Alta Sample House');

    // The way there is part of the trip as well.
    const doors = b.gaps.find((g) => g.key === 'gap-access')!;
    expect(doors.text).toMatch(/2 of the 7 places/);
    expect(gapsOf(b)).toMatch(/airline/);
    aMonthLater(b);
  });
});

describe('two parents, a baby, a child who must not eat nuts, two weeks over New Year', () => {
  const ARGS = {
    stops: ['Bangkok, Thailand', 'Koh Samui, Thailand'], from: 'London, UK', start: '2026-12-26', nights: 14, nightsPerStop: [4, 10], adults: 2, children: 3, diet: ['nut-free'], dietNote: 'our son has a severe nut allergy',
    budget: { amount: 9000, currency: 'GBP', per: 'group' }, pace: 'easy', interests: ['baby', 'beach'], homeCurrency: 'GBP'
  };

  it('keeps the child away from peanuts and the family inside what is really counted', async () => {
    expect(isTripTurn(['Family of five (baby, and our son has a severe nut allergy), two weeks over New Year, Bangkok and an island. £9,000 is the limit.'])).toBe(true);
    const run = await goes(SAMUI, ARGS, new Date('2026-10-05T10:00:00Z'));
    readsWell(run);
    const { board: b, digest } = run;

    // A page says there are peanuts in every dish: that is no table for this child, and the page is quoted.
    expect(b.food.some((f) => f.name === 'Pad Sample')).toBe(false);
    expect(planned(b)).not.toContain('Pad Sample');
    expect(named(b.food, 'Family Sample Kitchen')).toMatchObject({ match: 'said' });

    // Four days in one town and ten in the other are not fifteen in both.
    expect(digest).toMatch(/Bangkok: highs [^\n]* of 4 days,/);
    expect(digest).toMatch(/Koh Samui: highs [^\n]* of 11 days,/);
    // Nobody asked how old the children are, and one of them is a baby: what was counted is said.
    expect(b.gaps.find((g) => g.key === 'gap-fly-ages')!.text).toMatch(/count every child with a seat of their own/);
    // Only what was asked for can be called "not found".
    expect(gapsOf(b)).toMatch(/fares of November 2026 and January, March and April 2027 were not looked up/i);
    expect(gapsOf(b)).not.toMatch(/No fare was found for/);
    expect(named(b.food, 'Family Sample Kitchen').matchWhy).toBe('eats.example: "They run a nut-free kitchen". Confirm with the kitchen before you order.');
    expect(b.status.find((s) => s.key === 'flights')!.note).toContain('flying home from Koh Samui');

    // The flight home leaves a quarter past midnight: the evening before is when they have to be there.
    expect(day(b, 15).items.find((i) => i.kind === 'travel')!.note).toMatch(/It leaves before the morning of this day: be at the airport the evening before\./);
    // Five people do not fit one room, and the link asks for as many rooms as the money counts.
    const link = named(b.stays, 'Bophut Sample Resort').links.find((l) => l.provider === 'Booking.com')!;
    expect(link.template).toMatch(/no_rooms=2&group_children=3/);
    const view = tripView(b, firstWhen(b.brief));
    expect(view.budget!.lines.find((l) => l.key === 'stays')!.how).toMatch(/^13 nights, 2 rooms/);
    expect(view.budget!.limit).toMatchObject({ amount: 9000, verdict: 'close' });
    aMonthLater(b);
  });
});

describe('twelve friends, three towns by train, the map down and the travel guide asleep', () => {
  const ARGS = { stops: ['Munich, Germany', 'Salzburg, Austria', 'Vienna, Austria'], from: 'Berlin, Germany', start: '2027-05-14', nights: 6, nightsPerStop: [2, 2, 2], adults: 12, prefer: ['train'], refuse: ['flight'], budget: { amount: 400, currency: 'EUR', per: 'person' } };

  it('has the trains and the rooms in time, and says which sources did not answer', async () => {
    expect(isTripTurn(['We are 12 friends from Berlin: Munich, Salzburg and Vienna by train in May, 400 euros each'])).toBe(true);
    const from = Date.now();
    const run = await goes(ALPS, ARGS);
    expect(Date.now() - from).toBeLessThan(33_000);
    readsWell(run);
    const { board: b } = run;
    const view = tripView(b, firstWhen(b.brief));
    const line = (key: string) => view.budget!.lines.find((l) => l.key === key)!;
    expect(line('way-2')).toMatchObject({ low: 12 * 34, label: 'Munich to Salzburg' });
    // The cheapest and the dearest of each town, four rooms for two nights each.
    expect(line('stays')).toMatchObject({ low: 4 * 2 * (74 + 99 + 69), high: 4 * 2 * (131 + 152 + 127) });
    expect(b.stays[0].links.find((l) => l.provider === 'Booking.com')!.template).toContain('no_rooms=4');

    // Nobody looked, which is not the same as "there is nothing".
    expect(b.gaps.find((g) => g.key === 'gap-food-munich')!.text).toMatch(/map did not answer/);
    expect(b.gaps.find((g) => g.key === 'gap-sights-munich')!.text).toMatch(/travel guide could not be read/);
    expect(b.status.find((s) => s.key === 'stays')!.note).not.toMatch(/found on the map/);
    expect(b.status.find((s) => s.key === 'food')!.note).toMatch(/map did not answer/);

    // Saved, the timetable's figures are gone, so the total is no longer the whole trip and does not say it fits.
    const later = aMonthLater(b);
    expect(lentLegs(later).length).toBeGreaterThan(0);
    const saved = tripView(later, firstWhen(later.brief)).budget!;
    expect(saved.limit!.without?.join(' ')).toMatch(/Berlin to Munich/i);
  });
});

describe('a business trip from Tokyo to Honolulu, across the date line', () => {
  const ARGS = { stops: ['Honolulu, Hawaii'], from: 'Tokyo, Japan', start: '2027-02-10', nights: 3, adults: 1, interests: ['business'], homeCurrency: 'JPY' };

  it('needs a bed for the day before, and "two days later and cheaper" changes the board', async () => {
    const first = await goes(OAHU, ARGS);
    readsWell(first);
    const { board: b, digest } = first;
    const out = day(b, 1).items.find((i) => i.kind === 'travel')!;
    expect(out.note).toMatch(/you land the day before you left/);
    expect(out.note).toMatch(/It leaves before the morning of this day.*the evening before/);
    // Three nights are priced and four are slept: that is said where the money is, and in the answer.
    expect(b.budget!.missing.join(' ')).toMatch(/Rooms in Honolulu for the night before/);
    expect(digest).toMatch(/land in Honolulu the day before you leave, on 9 February 2027/);

    // The next message changes the trip on the board.
    const NEXT = 'two days later and cheaper';
    expect(isTripTurn(['Tokyo to Honolulu on 10 February for work, three nights', NEXT], { tripId: b.tripId })).toBe(true);
    const world = OAHU;
    const tools = enter(world);
    const said = await hurry(runPlanTrip({ start: '2027-02-12', interests: ['cheaper'] }, {
      ask: copyist(world), trip: sanitizeTripContext(JSON.parse(JSON.stringify({ tripId: b.tripId, brief: b.brief }))), run: (args, deps) => runTripWith(args, { ...deps, now: () => NOW }, tools), limitMs: 60_000
    }));
    const next = said.artifacts![0].data as TripBoardData;
    expect(next.tripId).toBe(b.tripId);
    expect(next.brief).toMatchObject({ start: '2027-02-12', nights: 3, adults: 1 });
    expect(next.legs[0].options[0].departs).toBe('2027-02-12T00:05');
    // Cheaper means cheaper: the dearest room no longer leads the list and the plan.
    expect(b.stays[0].name).toBe('Harbour Sample Tower');
    expect(next.stays[0].name).toBe('Downtown Sample Suites');
    expect(planned(next)).toContain('Downtown Sample Suites');
    const asked = sent.filter((s) => s.url.pathname.endsWith('/hotels/rates')).map((s) => JSON.parse(s.body) as { checkin: string; checkout: string });
    expect(asked.every((a) => a.checkin === '2027-02-12' && a.checkout === addDays('2027-02-12', 3))).toBe(true);
    aMonthLater(next);
  });
});
