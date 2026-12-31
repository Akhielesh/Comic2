import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sampleTripBoard } from '../../../../shared/trip/sample.js';
import { TRIP_LIMITS, TRIP_SECTIONS, type TripBoardData, type TripBrief, type TripSectionKey } from '../../../../shared/trip/types.js';
import { nothing, type TripEnv, type TripJob, type TripJobResult, type TripRunDeps } from './contract.js';
import { __resetTrips, runTripWith, type EngineTools } from './engine.js';
import { TRIP_JOBS } from './jobs/index.js';

const NOW = new Date('2026-12-30T15:00:00Z');
const PLACES: Record<string, { name: string; lat: number; lng: number; elevationM: number; tz: string; country: string; countryCode: string }> = {
  lisbon: { name: 'Lisbon', lat: 38.72, lng: -9.14, elevationM: 20, tz: 'Europe/Lisbon', country: 'Portugal', countryCode: 'PT' },
  porto: { name: 'Porto', lat: 41.15, lng: -8.61, elevationM: 90, tz: 'Europe/Lisbon', country: 'Portugal', countryCode: 'PT' }
};
const find: EngineTools['find'] = async (texts) => texts.map((text) => {
  const hit = PLACES[text.toLowerCase()];
  return [hit ? { text, place: { key: text.toLowerCase(), currency: 'EUR', ...hit } } : { text, why: 'unknown' as const }];
});
const noRoads: EngineTools['roads'] = async (_mode, pairs) => pairs.map(() => null);
const tools = (more: EngineTools = {}): EngineTools => ({ find, roads: noRoads, search: async () => ({ results: [], status: 'empty' }) as never, readPage: async () => null as never, ...more });

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const job = (section: TripSectionKey, run: TripJob['run'], more: Partial<TripJob> = {}): TripJob => ({ section, step: `trip_${section}`, key: (b: TripBrief) => b.stops.map((s) => s.name).join(), ms: 5_000, run, ...more });
const page = (env: TripEnv, n = 1) => env.book.src({ url: `https://example.com/${n}`, title: `Page ${n}`, snippet: `Words ${n}` });
const sights = (n = 3) => async (env: TripEnv): Promise<TripJobResult> => ({
  patch: { sights: Array.from({ length: n }, (_, i) => ({ key: `sight-${i}`, name: `Sight ${i}`, placeKey: env.brief.stops[0].key, lat: 38.72 + (i % 40) * 0.003, lng: -9.14, pros: [], cons: [], links: [], src: page(env, i) })) },
  state: 'ready', note: `Found ${n} sights`
});
const deps = (jobs: TripJob[], more: Partial<TripRunDeps> = {}): TripRunDeps => ({ ask: async () => null, now: () => NOW, jobs, ...more });
const args = { stops: ['Lisbon'], nights: 4 };
const done = async (given: Record<string, unknown>, d: TripRunDeps, t: EngineTools = tools()): Promise<{ board: TripBoardData; digest: string }> => {
  const run = await runTripWith(given, d, t);
  if (run.ok === false) throw new Error(run.say);
  return run;
};
const status = (b: TripBoardData, key: TripSectionKey) => b.status.find((s) => s.key === key)!;

beforeEach(() => __resetTrips());
afterEach(() => vi.useRealTimers());

describe('runTrip', () => {
  it('shows the empty board at once, then what lands, and ends with days, a digest and a finished board', async () => {
    const boards: TripBoardData[] = [];
    const steps: string[] = [];
    const run = await done(args, deps([job('sights', async (env) => (await wait(30), sights()(env))), job('news', async () => nothing('Nothing new'))], { onBoard: (b) => boards.push(b), onStep: (e) => steps.push(`${e.phase} ${e.step}${e.ok === undefined ? '' : ` ${e.ok}`}`) }));
    expect(['sights', 'news', 'days'].map((k) => status(boards[0], k as TripSectionKey).state)).toEqual(['waiting', 'waiting', 'waiting']);
    expect(boards[0].brief.stops[0].name).toBe('Lisbon');
    expect(boards[boards.length - 1]).toEqual(run.board);
    expect(steps).toEqual(['start trip_sights', 'start trip_news', 'end trip_news false', 'end trip_sights true']);
    expect(run.board.status.map((s) => s.key)).toEqual(TRIP_SECTIONS);
    expect(status(run.board, 'sights')).toMatchObject({ state: 'ready', note: 'Found 3 sights', asOf: NOW.toISOString() });
    expect(status(run.board, 'news')).toMatchObject({ state: 'none', note: 'Nothing new' });
    expect(status(run.board, 'food')).toMatchObject({ state: 'none', note: 'Not looked up for this trip.' });
    expect(run.board.status.some((s) => s.state === 'waiting' || s.state === 'working')).toBe(false);
    expect(run.board.days).toHaveLength(5);
    expect(status(run.board, 'days').state).toBe('ready');
    expect(run.board.sources).toHaveLength(3);
    expect(run.digest).toContain('Sight 0');
  });

  it('runs every specialist at the same time', async () => {
    const names: TripSectionKey[] = ['climate', 'flights', 'ground', 'stays', 'food', 'sights', 'calendar', 'entry'];
    let now = 0;
    let most = 0;
    const jobs = names.map((n) => job(n, async () => {
      most = Math.max(most, (now += 1));
      await wait(60);
      now -= 1;
      return nothing('x');
    }));
    await done(args, deps(jobs));
    expect(most).toBe(names.length);
  });

  it('says why when there is nothing to plan', async () => {
    expect(await runTripWith({ stops: ['Atlantis'] }, deps([]), tools())).toMatchObject({ ok: false, say: expect.stringContaining('Atlantis') });
    expect(await runTripWith({}, deps([]), tools())).toMatchObject({ ok: false });
  });
  it('tells a map that did not answer from a place nobody knows', async () => {
    const find = async (texts: string[]) => texts.map((text) => [{ text, why: 'offline' as const }]);
    expect(await runTripWith({ stops: ['Lisbon'] }, deps([]), { ...tools(), find })).toMatchObject({ ok: false, down: true });
    expect(await runTripWith({ stops: ['Atlantis'] }, deps([]), tools())).not.toHaveProperty('down');
  });

  it('keeps the id of the trip that is being changed', async () => {
    const first = await done(args, deps([]));
    const next = await done({ nights: 6 }, deps([], { base: { tripId: first.board.tripId, brief: first.board.brief } }));
    expect(next.board.tripId).toBe(first.board.tripId);
    expect(next.board.runId).not.toBe(first.board.runId);
    expect(next.board.brief).toMatchObject({ nights: 6, stops: [{ name: 'Lisbon' }] });
  });
});

describe('a specialist that fails', () => {
  it('never sinks the others, whether it throws, throws at once, or hands in rubbish', async () => {
    const jobs = [
      job('stays', async () => { throw new Error('secret host 10.0.0.1 said no'); }),
      job('food', () => { throw new Error('at once'); }),
      job('entry', async () => ({ patch: { notes: [null] }, state: 'ready', note: 'x' }) as unknown as TripJobResult),
      job('sights', sights())
    ];
    const { board, digest } = await done(args, deps(jobs));
    for (const key of ['stays', 'food'] as const) expect(status(board, key)).toMatchObject({ state: 'none', note: 'This part could not be looked up just now.' });
    expect(status(board, 'entry').state).toBe('none');
    expect(board.sights).toHaveLength(3);
    const gap = board.gaps.find((g) => g.section === 'stays')!;
    expect(gap.text).toBe('Places to stay could not be looked up just now.');
    expect(gap.links[0].template).toContain('booking.com');
    expect(JSON.stringify(board) + digest).not.toContain('10.0.0.1');
  });

  it('is cut at its own time, and what it brings later is ignored', async () => {
    let signal: AbortSignal | undefined;
    const slow = job('stays', async (env) => {
      signal = env.signal;
      await wait(400);
      return { patch: { stays: [] }, state: 'ready', note: 'late' };
    }, { ms: 40 });
    const started = Date.now();
    const { board } = await done(args, deps([slow, job('sights', sights())]));
    expect(Date.now() - started).toBeLessThan(390);
    expect(status(board, 'stays')).toMatchObject({ state: 'none', note: 'Took too long, so this part is missing.' });
    expect(signal?.aborted).toBe(true);
  });

  it('is cut with everyone else when the whole time is up, and the board is still made', async () => {
    const never = job('flights', () => new Promise(() => undefined), { ms: 60_000 });
    const started = Date.now();
    const { board } = await done(args, deps([never, job('sights', sights())]), tools({ totalMs: 800 }));
    expect(Date.now() - started).toBeLessThan(1_600);
    expect(status(board, 'flights').state).toBe('none');
    expect(board.gaps.map((g) => g.section)).toContain('flights');
    expect(board.days).toHaveLength(5);
  });

  it('keeps its own word when it found part, and its links when it found nothing', async () => {
    const gap = { key: 'g', section: 'stays' as const, text: 'No rates.', links: [{ label: 'Look', provider: 'X', template: 'https://example.com/{depart}' }] };
    const { board } = await done(args, deps([job('stays', async () => nothing('No rates', [gap])), job('sights', async (env) => ({ ...(await sights(1)(env)), state: 'partial', note: 'One only' }))]));
    expect(status(board, 'sights')).toMatchObject({ state: 'partial', note: 'One only' });
    expect(board.gaps.filter((g) => g.section === 'stays')).toEqual([gap]);
  });

  it('does not say "found" when nothing it brought could be trusted', async () => {
    const bad = job('sights', async () => ({ patch: { sights: [{ key: 'x', name: 'X', placeKey: 'lisbon', pros: [], cons: [], links: [], src: ['none'] }] }, state: 'ready', note: 'Found 1' }));
    const { board } = await done(args, deps([bad]));
    expect(board.sights).toEqual([]);
    expect(status(board, 'sights')).toMatchObject({ state: 'none', note: 'What was found had no source that could be checked, so it is left out.' });
  });
});

describe('stopping', () => {
  it('ends at once, sends nothing more, and tells every specialist', async () => {
    const stop = new AbortController();
    const boards: TripBoardData[] = [];
    const steps: string[] = [];
    let theirs: AbortSignal | undefined;
    const slow = job('sights', (env) => {
      theirs = env.signal;
      return new Promise(() => undefined);
    });
    const running = runTripWith(args, deps([slow], { signal: stop.signal, onBoard: (b) => boards.push(b), onStep: (e) => steps.push(e.phase) }), tools());
    await wait(60);
    const at = Date.now();
    stop.abort();
    expect(await running).toMatchObject({ ok: false, say: expect.stringContaining('stopped') });
    expect(Date.now() - at).toBeLessThan(150);
    expect(theirs?.aborted).toBe(true);
    const [sent, said] = [boards.length, steps.length];
    await wait(600);
    expect([boards.length, steps.length]).toEqual([sent, said]);
  });
  it('does not start when it was stopped before', async () => {
    const run = vi.fn();
    expect(await runTripWith(args, deps([job('sights', run)], { signal: AbortSignal.abort() }), tools())).toMatchObject({ ok: false });
    expect(run).not.toHaveBeenCalled();
  });
});

describe('using an answer again', () => {
  it('asks once for the same thing, and brings the sources along', async () => {
    const run = vi.fn(sights());
    const food = vi.fn(async (env: TripEnv): Promise<TripJobResult> => nothing(`Nothing ${env.brief.diet.join()}`));
    const jobs = [job('sights', run), job('food', food, { key: (b) => b.diet.join() })];
    const first = await done(args, deps(jobs));
    first.board.sights[0].name = 'Changed by a caller';
    const second = await done({ ...args, diet: ['vegan'] }, deps(jobs));
    expect(run).toHaveBeenCalledTimes(1);
    expect(food).toHaveBeenCalledTimes(2);
    expect(second.board.sights[0].name).toBe('Sight 0');
    expect(second.board.sources.map((s) => s.url)).toEqual(['https://example.com/0', 'https://example.com/1', 'https://example.com/2']);
    expect(status(second.board, 'sights').state).toBe('ready');
  });
  it('asks again after a failure, for another trip, and after half an hour', async () => {
    const run = vi.fn(async (env: TripEnv) => (run.mock.calls.length === 1 ? Promise.reject(new Error('down')) : sights()(env)));
    const jobs = [job('sights', run)];
    await done(args, deps(jobs));
    await done(args, deps(jobs));
    expect(run).toHaveBeenCalledTimes(2);
    await done({ stops: ['Porto'], nights: 4 }, deps(jobs));
    expect(run).toHaveBeenCalledTimes(3);
    const later = Date.now() + 31 * 60_000;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => later);
    await done(args, deps(jobs));
    clock.mockRestore();
    expect(run).toHaveBeenCalledTimes(4);
  });
});

describe('an answer that is not whole', () => {
  const again = async (run: TripJob['run'], section: TripSectionKey = 'sights') => {
    const seen = vi.fn(run);
    const jobs = [job(section, seen)];
    const first = await done(args, deps(jobs));
    await done(args, deps(jobs));
    return { times: seen.mock.calls.length, board: first.board };
  };
  const pages = { what: 'x', example: {}, copied: [], keep: () => null };
  const text = [{ url: 'https://example.com/x', title: 'x', text: 'Some words of a page.' }];

  it('is asked for again: a source that did not answer, or nothing but links', async () => {
    const missed = { key: 'g', section: 'flights' as const, text: 'Fares by month could not be checked just now.', links: [] };
    expect((await again(async (env) => ({ ...(await sights()(env)), state: 'partial', patch: { ...(await sights()(env)).patch, gaps: [missed] } }))).times).toBe(2);
    expect((await again(async () => ({ patch: { gaps: [{ ...missed, text: 'No fare was found for May.' }] }, state: 'partial', note: 'Links only' }))).times).toBe(2);
    // The model that reads the pages did not answer.
    expect((await again(async (env) => (await env.pull(pages, text), sights()(env)))).times).toBe(2);
    // A part that is missing in the world, not in the asking, is fine to use again.
    expect((await again(async (env) => ({ ...(await sights()(env)), state: 'partial', patch: { ...(await sights()(env)).patch, gaps: [{ ...missed, text: 'No page that was read gives a ticket price.' }] } }))).times).toBe(1);
  });

  it('never tells pages nobody read as pages with nothing in them', async () => {
    const gaps = [
      { key: 'visa', section: 'entry' as const, text: 'No official page we read gives the visa rule of Peru for a passport from India.', links: [] },
      { key: 'far', section: 'entry' as const, text: 'You said no flights, so plan that part first.', links: [] }
    ];
    const run = async (env: TripEnv): Promise<TripJobResult> => (await env.pull(pages, text), nothing('No official page answered', gaps));
    const { board, digest } = await done(args, deps([job('entry', run)]));
    expect(board.gaps.map((g) => g.text)).toEqual([
      'Some pages could not be read just now, so ask again in a few minutes. So far, no official page we read gives the visa rule of Peru for a passport from India.',
      gaps[1].text
    ]);
    expect(status(board, 'entry').note).toBe('The pages could not be read just now. Ask again in a few minutes.');
    expect(digest).toContain('Some pages could not be read just now');
    __resetTrips();
    const read = await done(args, deps([job('entry', run)], { ask: async () => '{"items":[]}' }));
    expect(read.board.gaps.map((g) => g.text)).toEqual(gaps.map((g) => g.text));
    expect(status(read.board, 'entry').note).toBe('No official page answered');
  });

  it('is kept apart by town and by the kind of model that read it', async () => {
    const run = vi.fn(sights());
    // A key that forgets which Portland it was.
    const jobs = [job('sights', run, { key: () => 'portland' })];
    const at = (lat: number, lng: number): EngineTools['find'] => async (texts) => texts.map((text) => [{ text, place: { key: 'portland', name: 'Portland', countryCode: 'US', country: 'United States', lat, lng } }]);
    await done({ stops: ['Portland'], nights: 3 }, deps(jobs), tools({ find: at(43.66, -70.26) }));
    await done({ stops: ['Portland'], nights: 3 }, deps(jobs), tools({ find: at(45.52, -122.68) }));
    expect(run).toHaveBeenCalledTimes(2);
    await done({ stops: ['Portland'], nights: 3 }, deps(jobs, { tier: 'paid' }), tools({ find: at(45.52, -122.68) }));
    expect(run).toHaveBeenCalledTimes(3);
  });
});

describe('the first seconds, and the second question', () => {
  const climate = job('climate', async (env) => {
    await wait(20);
    return { patch: { climate: [{ ...sampleTripBoard().climate[0], placeKey: env.brief.stops[0].key, src: page(env) }] }, state: 'ready', note: 'Ten years' };
  });
  const measured: EngineTools['roads'] = async (_m, pairs) => pairs.map(() => ({ minutes: 9, km: 0.7, offKm: 0 }));

  it('shows places, weather and a first order of the days while a slow source still works', async () => {
    const boards: { at: number; b: TripBoardData }[] = [];
    const began = Date.now();
    const slow = job('flights', async () => (await wait(1_500), nothing('No fares')));
    const { board } = await done(args, deps([climate, job('sights', sights()), slow], { onBoard: (b) => boards.push({ at: Date.now() - began, b }) }));
    const early = boards.find((x) => x.b.climate.length && x.b.days.length)!;
    expect(early.at).toBeLessThan(1_200);
    expect(status(early.b, 'days')).toMatchObject({ state: 'working', note: 'A first order from what is in. It settles when the journeys are known.' });
    expect(status(early.b, 'flights').state).toBe('working');
    expect(early.b.days).toHaveLength(5);
    expect(status(board, 'days').state).toBe('ready');
  });
  it('waits for the health advice before the plan only when a stop is high up', async () => {
    const order: string[] = [];
    const entry = job('entry', async () => (await wait(400), order.push('entry'), nothing('No rules')));
    const jobs = [job('sights', sights()), entry];
    const seen = (b: TripBoardData) => status(b, 'days').state === 'ready' && order.push('days');
    await done(args, deps(jobs, { onBoard: seen }));
    expect(order[0]).toBe('entry');
    __resetTrips();
    order.length = 0;
    // The plan of a low place is made before: it is on the next board that is sent, whatever the entry rules do.
    const late = job('entry', async () => (await wait(1_300), order.push('entry'), nothing('No rules')));
    await done(args, deps([job('sights', sights()), late, job('news', async () => (await wait(700), nothing('Nothing')))], { onBoard: seen }));
    expect(order[0]).toBe('days');
    __resetTrips();
    order.length = 0;
    const high: EngineTools['find'] = async (texts) => (await find!(texts)).map((o) => o.map((x) => (x.place ? { ...x, place: { ...x.place, elevationM: 3_400 } } : x)));
    await done(args, deps([job('sights', sights()), late, job('news', async () => (await wait(700), nothing('Nothing')))], { onBoard: seen }), tools({ find: high }));
    expect(order[0]).toBe('entry');
  });
  it('draws the roads last, and does without them when they are slow', async () => {
    const path: [number, number][] = [[38.72, -9.14], [38.723, -9.14]];
    const lines = vi.fn(async (_m: string, points: unknown[]) => points.slice(1).map((_, i) => (i ? null : path)));
    const run = await done(args, deps([job('sights', sights(12))]), tools({ roads: measured, lines: lines as never }));
    expect(lines).toHaveBeenCalled();
    expect(run.board.days.flatMap((d) => d.items).some((i) => i.hop?.path?.length === 2)).toBe(true);
    __resetTrips();
    const began = Date.now();
    const never = await done(args, deps([job('sights', sights(12))]), tools({ roads: measured, lines: () => new Promise(() => undefined), totalMs: 2_400 }));
    expect(Date.now() - began).toBeLessThan(2_400);
    expect(never.board.days.flatMap((d) => d.items).some((i) => i.hop && !i.hop.path)).toBe(true);
  });
  it('changes a trip without doing it all again', async () => {
    const runs: string[] = [];
    const counted = (section: TripSectionKey, key: TripJob['key']) => job(section, async (env) => {
      runs.push(section);
      const found = await env.search(`${section} in ${env.brief.stops.map((s) => s.name).join(' and ')}`);
      return { patch: { news: [{ key: section, title: section, url: 'https://example.com/n', src: [env.book.src({ url: 'https://example.com/n', title: section })] }] }, state: 'ready', note: found.status } as unknown as TripJobResult;
    }, { key });
    const jobs = [counted('sights', (b) => b.stops.map((s) => s.name).join()), counted('stays', (b) => JSON.stringify([b.stops.map((s) => s.name), b.budget])), counted('flights', (b, w) => JSON.stringify([w]))];
    const search = vi.fn(async () => ({ results: [{ title: 't', url: 'https://example.com/n', snippet: 'words' }], status: 'ok' }) as never);
    const first = await done({ stops: ['Lisbon', 'Porto'], nightsPerStop: [4, 2] }, deps(jobs), tools({ search }));
    expect([...runs].sort()).toEqual(['flights', 'sights', 'stays']);
    expect(search).toHaveBeenCalledTimes(3);
    const base = { tripId: first.board.tripId, brief: first.board.brief };
    runs.length = 0;
    // "Make it cheaper": the sights and the flights stand as they are.
    await done({ budget: { amount: 900, currency: 'EUR', per: 'group' } }, deps(jobs, { base }), tools({ search }));
    expect(runs).toEqual(['stays']);
    expect(search).toHaveBeenCalledTimes(3);
    runs.length = 0;
    // "Add two days in Porto": only what depends on the dates runs, and it finds its searches from before.
    const longer = await done({ nightsPerStop: [4, 4] }, deps(jobs, { base }), tools({ search }));
    expect(runs).toEqual(['flights']);
    expect(search).toHaveBeenCalledTimes(3);
    expect(longer.board.brief.nights).toBe(8);
    expect(longer.board.days).toHaveLength(9);
  });
});

describe('putting it together', () => {
  it('makes one journey of flights and trains between the same places, and keeps keys apart', async () => {
    const option = (env: TripEnv, mode: 'flight' | 'train') => ({ key: 'o1', mode, name: mode, minutes: 60, pros: [], cons: [], links: [], src: page(env) });
    const leg = (env: TripEnv, mode: 'flight' | 'train', kind: 'main' | 'between') => ({ key: 'leg', from: 'lisbon', to: 'porto', fromName: 'Lisbon', toName: 'Porto', kind, options: [option(env, mode)] });
    const jobs = [
      job('flights', async (env) => ({ patch: { legs: [leg(env, 'flight', 'main')] }, state: 'ready', note: 'f' })),
      job('ground', async (env) => ({ patch: { legs: [leg(env, 'train', 'between')], stays: [] }, state: 'ready', note: 'g' })),
      job('sights', async (env) => ({ patch: { sights: [{ key: 'leg', name: 'A', placeKey: 'lisbon', pros: [], cons: [], links: [], src: page(env) }] }, state: 'ready', note: 's' }))
    ];
    const { board } = await done({ stops: ['Lisbon', 'Porto'], nights: 4 }, deps(jobs));
    expect(board.legs).toHaveLength(1);
    expect(board.legs[0]).toMatchObject({ key: 'leg', kind: 'main' });
    expect(board.legs[0].options.map((o) => [o.key, o.mode])).toEqual([['o1', 'flight'], ['o1-2', 'train']]);
    expect(board.legs[0].options.map((o) => o.src)).toEqual([['flights-1'], ['ground-1']]);
    expect(board.sights[0].key).toBe('leg-2');
  });

  it('lets a helper of a section speak only when the section itself found nothing', async () => {
    const phrase = job('food', async () => ({ patch: { phrase: { language: 'Portuguese', lang: 'pt', text: 'Sem ovos.', means: 'No eggs.', machine: true } }, state: 'ready', note: 'Card made' }), { step: 'trip_phrase' });
    // The card alone never finishes the section: the kitchens are still being looked for.
    const seen: string[] = [];
    await done(args, deps([phrase, job('food', async () => (await wait(700), nothing('Slow')), { key: () => 'slow' })], { onBoard: (b) => b.phrase && seen.push(status(b, 'food').state) }));
    expect(seen[0]).toBe('working');
    const { board } = await done(args, deps([phrase, job('food', async () => nothing('No kitchens found'))]));
    expect(status(board, 'food')).toMatchObject({ state: 'partial', note: 'No kitchens found' });
    expect(board.phrase?.text).toBe('Sem ovos.');
    // A helper that brought nothing either leaves the section as it was.
    const idle = job('food', async () => ({ patch: { gaps: [] }, state: 'ready', note: 'No card' }), { step: 'trip_phrase', key: () => 'idle' });
    const plainOne = await done(args, deps([idle, job('food', async () => nothing('No kitchens found'))]));
    expect(status(plainOne.board, 'food')).toMatchObject({ state: 'none', note: 'No kitchens found' });
  });

  it('adds the budget in the money of their budget', async () => {
    const jobs = [
      job('flights', async (env) => ({ patch: { monthPrices: [{ what: 'flight', month: '05', low: 500, currency: 'USD', per: 'person', basis: 'reported', src: page(env) }] }, state: 'ready', note: 'f' })),
      job('money', async (env) => ({ patch: { rates: [{ from: 'USD', to: 'EUR', rate: 0.9, src: page(env, 2) }] }, state: 'ready', note: 'm' }))
    ];
    const { board, digest } = await done({ ...args, month: '2027-05', adults: 2, budget: { amount: 2000, currency: 'EUR', per: 'group' } }, deps(jobs, { home: { city: 'Chicago', country: 'US', lat: 41.88, lng: -87.63, timezone: 'America/Chicago' } }));
    expect(board.budget).toMatchObject({ currency: 'EUR', lines: [{ key: 'flights', low: 900 }] });
    expect(digest).toMatch(/What was priced adds up to EUR 900 for everyone/);
    // The rooms, the food and the way home are not in it.
    expect(digest).not.toContain('inside their budget');
  });

  it('sends at most two boards a second, and always the last', async () => {
    const times: number[] = [];
    let last: TripBoardData | undefined;
    const names: TripSectionKey[] = ['climate', 'flights', 'ground', 'stays', 'food', 'calendar', 'entry', 'money', 'news', 'photos'];
    const jobs = names.map((n, i) => job(n, async () => (await wait(i * 90), nothing(n))));
    const { board } = await done(args, deps(jobs, { onBoard: (b) => { times.push(performance.now()); last = b; } }));
    // Over the whole run: a busy machine can hold up one of these readings, and never the pace itself.
    expect(times.length).toBeGreaterThan(2);
    expect(times[times.length - 1] - times[0]).toBeGreaterThan((times.length - 1) * 500 - 250);
    expect(last).toEqual(board);
  });

  it('has something open on every board but the last, so a page never keeps one without the cost', async () => {
    const boards: TripBoardData[] = [];
    const fares = job('flights', async (env) => ({ patch: { monthPrices: [{ what: 'flight', month: '05', low: 500, currency: 'CHF', per: 'person', basis: 'reported', src: page(env) }] }, state: 'ready', note: 'f' }));
    // The rate of a money nobody expected is asked for when every helper is back: the cost waits for it.
    const slowRates: EngineTools['rates'] = async () => (await wait(1_400), null) as never;
    const { board } = await done({ ...args, month: '2027-05', adults: 2 }, deps([job('sights', sights()), fares], { onBoard: (b) => boards.push(b), home: { city: 'Chicago', country: 'US', lat: 41.88, lng: -87.63, timezone: 'America/Chicago' } }), tools({ rates: slowRates }));
    const open = (b: TripBoardData) => b.status.some((s) => s.state === 'waiting' || s.state === 'working');
    expect(boards.length).toBeGreaterThan(2);
    expect(boards.slice(0, -1).filter((b) => !open(b))).toEqual([]);
    expect(open(board)).toBe(false);
    expect(board.budget).toBeDefined();
    expect(boards[boards.length - 2].budget).toBeUndefined();
    expect(status(boards[boards.length - 2], 'money')).toMatchObject({ state: 'working', note: 'Adding up what was priced.' });
  });

  it('survives a screen that has gone away', async () => {
    const gone = () => { throw new Error('closed'); };
    expect((await done(args, deps([job('sights', sights())], { onBoard: gone, onStep: gone }))).board.sights).toHaveLength(3);
  });

  it('keeps a crowded trip inside every limit', async () => {
    const many = job('sights', sights(400));
    const { board, digest } = await done({ stops: ['Lisbon'], nights: 60 }, deps([many]));
    expect(board.sources.length).toBeLessThanOrEqual(TRIP_LIMITS.sources);
    expect(Buffer.byteLength(JSON.stringify(board))).toBeLessThanOrEqual(TRIP_LIMITS.bytes);
    expect(digest.length).toBeLessThanOrEqual(9_000);
    expect(board.days).toHaveLength(61);
  });

  it('puts a full board together quickly', async () => {
    const sample = sampleTripBoard();
    const jobs = [
      job('sights', sights(60)),
      ...(['stays', 'food'] as const).map((k) => job(k, async (env) => ({ patch: { [k]: Array.from({ length: 40 }, (_, i) => ({ ...sample[k][0], key: `${k}-${i}`, name: `${k} ${i}`, placeKey: 'lisbon', price: undefined, rating: undefined, src: page(env, i) })) }, state: 'ready' as const, note: k })))
    ];
    await done({ stops: ['Lisbon'], nights: 21 }, deps(jobs));
    // Everything is known now: what is left is putting it together. Processor time and the best of a few, as the
    // machine is shared.
    const took: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      const started = process.cpuUsage();
      const { board } = await done({ stops: ['Lisbon'], nights: 21 }, deps(jobs));
      took.push(process.cpuUsage(started).user / 1000);
      expect(board.days).toHaveLength(22);
    }
    expect(Math.min(...took)).toBeLessThan(200);
  });
});

describe('two specialists about one journey, and a price nobody expected', () => {
  const sample = sampleTripBoard();
  const option = (env: TripEnv, key: string, mode: 'flight' | 'train' | 'car', minutes: number, more: object = {}) => ({ key, mode, name: `${mode} ${key}`, minutes, minutesBasis: 'published' as const, pros: [], cons: [], links: [], src: page(env), ...more });
  const trip = { stops: ['Lisbon', 'Porto'], nightsPerStop: [3, 2] };
  const between = (env: TripEnv, fromName: string, toName: string, options: object[]) => ({ key: `${fromName}-${toName}`, kind: 'between' as const, from: 'lisbon', to: 'porto', fromName, toName, options });
  const flights = job('flights', async (env) => ({ patch: { legs: [between(env, 'Lisbon (LIS)', 'Porto (OPO)', [option(env, 'f1', 'flight', 55)])] as never }, state: 'ready', note: 'x' }));
  const ground = job('ground', async (env) => ({
    patch: { legs: [between(env, 'Lisbon', 'Porto', [option(env, 't1', 'train', 175, { pros: [{ text: 'Fastest of these', src: page(env) }], price: { low: 900, currency: 'THB', per: 'person', basis: 'published', src: page(env) } }), option(env, 'c1', 'car', 200)])] as never },
    state: 'ready', note: 'x'
  }));
  it('names the towns, not the airports, and does not call a train faster than the plane beside it', async () => {
    const { board } = await done(trip, deps([flights, ground]));
    const leg = board.legs.find((l) => l.from === 'lisbon' && l.to === 'porto')!;
    expect([leg.fromName, leg.toName]).toEqual(['Lisbon', 'Porto']);
    expect(leg.options.map((o) => o.mode).sort()).toEqual(['car', 'flight', 'train']);
    expect(leg.options.find((o) => o.mode === 'train')!.pros[0].text).toBe('Fastest on the ground');
    __resetTrips();
    const alone = (await done(trip, deps([ground]))).board.legs[0];
    expect(alone.options.find((o) => o.mode === 'train')!.pros[0].text).toBe('Fastest of these');
  });
  it('asks for the rate of that money before it adds things up, and goes on without it', async () => {
    const rates = vi.fn(async (base: string, to: string[]) => ({ base, rates: { THB: 40, EUR: 0.9 }, dates: { THB: '2026-12-29', EUR: '2026-12-29' }, sources: { THB: { title: 'Bank', url: 'https://example.com/fx' }, EUR: { title: 'Bank', url: 'https://example.com/fx' } }, missing: [], asked: to }));
    const money = { homeCurrency: 'EUR' };
    const { board } = await done({ ...trip, ...money }, deps([ground]), tools({ rates: rates as never }));
    expect(rates.mock.calls[0][1]).toEqual(['EUR', 'THB']);
    expect(board.rates.map((r) => r.to)).toEqual(['EUR', 'THB'].reverse());
    expect(board.budget?.currency).toBe('EUR');
    __resetTrips();
    const down = await done({ ...trip, ...money }, deps([ground]), tools({ rates: (async () => { throw new Error('down'); }) as never }));
    expect(down.board.legs).toHaveLength(1);
    expect(down.board.rates).toEqual([]);
    __resetTrips();
    rates.mockClear();
    await done(args, deps([job('sights', sights())]), tools({ rates: rates as never }));
    expect(rates).not.toHaveBeenCalled();
  });
  it('answers a wheelchair in one line for the whole board', async () => {
    const stays = job('stays', async (env) => ({ patch: { stays: [{ ...sample.stays[0], key: 's1', placeKey: 'lisbon', price: undefined, rating: undefined, pros: [], cons: [], fits: [], src: page(env) }] }, state: 'ready', note: 'x' }));
    const { board } = await done({ ...args, interests: ['wheelchair access'] }, deps([stays]));
    expect(board.gaps[0].text).toMatch(/^You asked for wheelchair or step-free access/);
    __resetTrips();
    expect((await done(args, deps([stays]))).board.gaps.some((g) => g.key === 'gap-access')).toBe(false);
  });
});

describe('the specialists', () => {
  it('each have a step of their own, a known section and a time inside the run', () => {
    expect(new Set(TRIP_JOBS.map((j) => j.step)).size).toBe(TRIP_JOBS.length);
    for (const j of TRIP_JOBS) {
      expect(TRIP_SECTIONS).toContain(j.section);
      expect(j.step).toMatch(/^trip_[a-z]+$/);
      expect(j.ms).toBeLessThanOrEqual(28_500);
    }
    // Every section but the days, which the engine makes, has one that is named after it.
    for (const s of TRIP_SECTIONS.filter((x) => x !== 'days')) expect(TRIP_JOBS.some((j) => j.section === s && j.step === `trip_${s}`)).toBe(true);
  });
});
