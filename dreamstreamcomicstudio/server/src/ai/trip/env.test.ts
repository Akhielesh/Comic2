import { describe, expect, it, vi } from 'vitest';
import type { TripBrief } from '../../../../shared/trip/types.js';
import { createTripEnvs, createTripMemory, FIRST_SEARCHES, gate, MAX_SEARCHES, type TripEnvOptions } from './env.js';

const brief = { stops: [] as TripBrief['stops'] } as TripBrief;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const result = (n: number) => ({ title: `Page ${n}`, url: `https://site${n}.example.com/a`, snippet: `Snippet ${n}` });
const make = (o: Partial<TripEnvOptions> = {}) => {
  const run = new AbortController();
  const search = vi.fn(async () => ({ results: [1, 2, 3, 4].map(result), provider: 'x', tried: ['x'], status: 'ok' as const }));
  const readPage = vi.fn(async (url: string) => (url.includes('site2') ? null : `Whole text of ${url}`));
  const ask = vi.fn(async () => '{"items":[]}');
  const envs = createTripEnvs({ brief, when: { start: '2027-05-01', nights: 3 }, today: '2026-12-30', ask, signal: run.signal, search, readPage, ...o });
  return { run, search, readPage, ask, envs, env: envs.envFor('a-', run.signal), other: envs.envFor('b-', run.signal) };
};

describe('search', () => {
  it('shares one answer between specialists who ask the same thing', async () => {
    const { env, other, search } = make();
    const [a, b] = await Promise.all([env.search('Fares to  Lima', 2), other.search('fares to lima?')]);
    expect(a.results).toHaveLength(2);
    expect(b.results).toHaveLength(4);
    expect(search).toHaveBeenCalledTimes(1);
  });
  it('stops at the allowance and says it could not check', async () => {
    const { env, other, search, envs } = make();
    const answers = await Promise.all(Array.from({ length: MAX_SEARCHES + 3 }, (_, i) => (i % 2 ? env : other).search(`question ${i}`)));
    expect(search).toHaveBeenCalledTimes(MAX_SEARCHES);
    expect(envs.searches()).toBe(MAX_SEARCHES);
    expect(answers.filter((a) => a.status === 'error')).toHaveLength(3);
    // What was asked before the end of it is still shared.
    expect((await env.search('question 0')).status).toBe('ok');
  });
  it('keeps the first searches of a specialist who comes late, and allows a little more for many stops', async () => {
    const { env, envs, search } = make();
    await Promise.all(Array.from({ length: MAX_SEARCHES }, (_, i) => env.search(`question ${i}`)));
    const late = envs.envFor('late-', new AbortController().signal);
    const answers = await Promise.all([1, 2, 3].map((n) => late.search(`late ${n}`)));
    expect(answers.map((a) => a.status)).toEqual(['ok', 'ok', 'error']);
    expect(search).toHaveBeenCalledTimes(MAX_SEARCHES + FIRST_SEARCHES);
    const long = make({ brief: { stops: Array.from({ length: 8 }) } as unknown as TripBrief });
    await Promise.all(Array.from({ length: 30 }, (_, i) => long.env.search(`question ${i}`)));
    expect(long.envs.searches()).toBe(MAX_SEARCHES + 4);
  });
  it('asks three at a time', async () => {
    let now = 0;
    let most = 0;
    const search = vi.fn(async () => {
      most = Math.max(most, (now += 1));
      await wait(5);
      now -= 1;
      return { results: [], provider: 'none', tried: [], status: 'empty' as const };
    });
    const { env } = make({ search });
    await Promise.all([1, 2, 3, 4, 5, 6, 7].map((n) => env.search(`q ${n}`)));
    expect(most).toBe(3);
  });
  it('keeps "could not ask" apart from "nothing there", and drops addresses that are not public pages', async () => {
    const failing = make({ search: vi.fn(async () => { throw new Error('down'); }) });
    expect(await failing.env.search('x y')).toEqual({ results: [], status: 'error' });
    const plainHttp = make({ search: vi.fn(async () => ({ results: [{ title: 't', url: 'http://a.example', snippet: 's' }], provider: 'x', tried: [], status: 'ok' as const })) });
    expect(await plainHttp.env.search('x y')).toEqual({ results: [], status: 'empty' });
  });
});

describe('reading', () => {
  it('reads a page once a run, however its address is written', async () => {
    const { env, other, readPage } = make();
    expect(await env.read('https://www.example.com/a/?utm_source=z#top', 10)).toBe('Whole text');
    expect(await other.read('https://example.com/a')).toContain('Whole text of');
    expect(readPage).toHaveBeenCalledTimes(1);
    expect(await env.read('http://example.com/a2')).toBeNull();
  });
  it('researches: preferred sites first, refused pages keep their search words', async () => {
    const { env, readPage } = make();
    const { docs, status } = await env.research('trains', { pages: 2, prefer: /site2|site3/, skip: /site4/ });
    expect(status).toBe('ok');
    expect(docs.map((d) => d.text)).toEqual(['Snippet 2', 'Snippet 3\nWhole text of https://site3.example.com/a', 'Snippet 1']);
    expect(readPage).toHaveBeenCalledTimes(2);
  });
  it('credits a guide the way its licence asks', async () => {
    const { env } = make({ search: vi.fn(async () => ({ results: [{ title: 'Cusco', url: 'https://en.wikivoyage.org/wiki/Cusco', snippet: 's' }], provider: 'x', tried: [], status: 'ok' as const })) });
    expect((await env.research('cusco')).docs[0].credit).toBe('Wikivoyage, CC BY-SA 4.0');
  });
});

describe('pulling', () => {
  const doc = { url: 'https://example.com/fares', title: 'Fares', text: 'A round trip costs from US$ 620 in May on most airlines.' };
  const spec = { what: 'Fares', example: { price: 'US$ 1' }, copied: ['price'], keep: (i: Record<string, string>) => ({ price: i.price }) };
  it("writes to the specialist's own book", async () => {
    const { env, other } = make({ ask: vi.fn(async () => JSON.stringify({ items: [{ page: 1, quote: 'A round trip costs from US$ 620', price: 'US$ 620' }] })) });
    const [[a], [b]] = await Promise.all([env.pull(spec, [doc]), other.pull(spec, [doc])]);
    expect([a.src, b.src]).toEqual([['a-1'], ['b-1']]);
    expect(env.book.get('a-1')?.url).toBe(doc.url);
    expect(env.book.get('b-1')).toBeUndefined();
  });
  it('takes a model that failed for a model that found nothing', async () => {
    const { env } = make({ ask: vi.fn(async () => { throw new Error('busy'); }) });
    expect(await env.pull(spec, [doc])).toEqual([]);
  });
});

describe('what did not answer', () => {
  const doc = { url: 'https://example.com/fares', title: 'Fares', text: 'A round trip costs from US$ 620 in May on most airlines.' };
  const spec = { what: 'Fares', example: { price: 'US$ 1' }, copied: ['price'], keep: (i: Record<string, string>) => ({ price: i.price }) };
  it('is known afterwards, each specialist for itself', async () => {
    const { env, other } = make({ ask: vi.fn(async () => null), search: vi.fn(async () => { throw new Error('down'); }) });
    expect(env.unanswered()).toEqual({ search: false, reading: false });
    await env.pull(spec, [doc]);
    expect(env.unanswered()).toEqual({ search: false, reading: true });
    await other.search('fares to lima');
    expect(other.unanswered()).toEqual({ search: true, reading: false });
    const fine = make({ ask: vi.fn(async () => '{"items":[]}') });
    await fine.env.pull(spec, [doc]);
    expect(fine.env.unanswered()).toEqual({ search: false, reading: false });
  });
  it('never hands on the first half of a price where a long page is cut', async () => {
    const { env } = make({ readPage: vi.fn(async () => 'A room costs $1,200 a night.') });
    expect(await env.read('https://example.com/a', 16)).toBe('A room costs $');
  });
});

describe('stopping', () => {
  it('lets go of everything at once', async () => {
    const never = () => new Promise<never>(() => undefined);
    const { env, run } = make({ search: vi.fn(never), readPage: vi.fn(never), ask: vi.fn(never) });
    const waiting = Promise.allSettled([env.search('a b'), env.read('https://example.com/x'), env.pull({ what: '', example: {}, copied: [], keep: () => null }, [{ url: 'https://e.com', title: '', text: 'x' }])]);
    run.abort(new Error('stopped'));
    expect((await waiting).map((w) => w.status)).toEqual(['rejected', 'rejected', 'rejected']);
  });
  it('lets nobody in after the stop', async () => {
    const run = new AbortController();
    const through = gate(1, run.signal);
    const second = vi.fn(async () => 1);
    const first = through(() => wait(5));
    const later = through(second).catch(() => 'refused');
    run.abort();
    await first;
    expect(await later).toBe('refused');
    expect(second).not.toHaveBeenCalled();
  });
});

describe('the small model itself', () => {
  it('is there for the waiter card, and lets go when the run stops', async () => {
    const { env } = make({ ask: async () => 'hola' });
    expect(await env.ask!('system', 'user', 50)).toBe('hola');
    const slow = make({ ask: () => new Promise(() => undefined) });
    const waiting = slow.env.ask!('system', 'user', 50);
    slow.run.abort(new Error('stopped'));
    await expect(waiting).rejects.toThrow('stopped');
  });
});

describe('the next question about the same trip', () => {
  const twice = async (o: Partial<TripEnvOptions>, use: (e: ReturnType<typeof make>) => Promise<unknown>) => {
    const memory = createTripMemory();
    const first = make({ ...o, memory });
    const second = make({ ...o, memory });
    const a = await use(first);
    return { first, second, a, b: await use(second) };
  };
  it('finds its searches, pages and replies again, and pays for none of them twice', async () => {
    const { first, second, a, b } = await twice({}, async ({ env }) => [await env.search('Fares to Lima'), await env.read('https://example.com/a'), await env.ask('Reply in JSON', 'What costs what?', 100)]);
    expect(b).toEqual(a);
    expect([first.search, first.readPage, first.ask].map((f) => f.mock.calls.length)).toEqual([1, 1, 1]);
    expect([second.search, second.readPage, second.ask].map((f) => f.mock.calls.length)).toEqual([0, 0, 0]);
    expect(second.envs.searches()).toBe(0);
  });
  it('asks again for what failed or came back broken', async () => {
    const down = await twice({ search: vi.fn(async () => { throw new Error('down'); }) }, ({ env }) => env.search('x y'));
    expect(down.b).toEqual({ results: [], status: 'error' });
    const page = await twice({ readPage: vi.fn(async () => null) }, ({ env }) => env.read('https://example.com/a'));
    expect(page.b).toBeNull();
    const ask = vi.fn(async () => '{"items":[{"na');
    await twice({ ask }, ({ env }) => env.ask('Reply in JSON', 'q', 10));
    expect(ask).toHaveBeenCalledTimes(2);
  });
  it('does not hand what a free model copied to a paid plan', async () => {
    const memory = createTripMemory();
    const ask = vi.fn(async () => '{"items":[]}');
    for (const tier of ['free', 'paid', 'paid']) await make({ memory, ask, tier }).env.ask('Reply in JSON', 'q', 10);
    expect(ask).toHaveBeenCalledTimes(2);
  });
  it('keeps one question apart from another', async () => {
    const memory = createTripMemory();
    const { env, ask } = make({ memory });
    await env.ask('A', 'b', 10);
    await env.ask('A', 'c', 10);
    expect(ask).toHaveBeenCalledTimes(2);
  });
});
