// @vitest-environment node
// plan_trip around a fake engine: what the screen hears, what is billed, and what is said however the run ends.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatArtifact } from '../../../../apiTypes.js';
import type { TripChatContext } from '../../../../shared/trip/context.js';
import { sampleTripBoard } from '../../../../shared/trip/sample.js';
import { stopWhen } from '../../../../shared/trip/when.js';
import type { TripBoardData } from '../../../../shared/trip/types.js';

const chat = vi.hoisted(() => ({ runChat: vi.fn(), pick: vi.fn() }));
vi.mock('../chat.js', () => ({ runChat: chat.runChat }));
vi.mock('../autoRouter.js', async (importOriginal) => ({ ...(await importOriginal<typeof import('../autoRouter.js')>()), pickTextModel: chat.pick }));

import { TEXT_FALLBACK } from '../autoRouter.js';
import { runWithConnectorPrivacy } from '../privacy/scope.js';
import type { ToolLive } from '../tools/types.js';
import { withSpentUsage } from '../usage.js';
import { readBrief } from './brief.js';
import type { TripRun, TripRunDeps } from './contract.js';
import { makePlanTripTool, TRIP_MODEL_CALLS, type PlanTripToolContext } from './planTripTool.js';

const usage = (costUsd = 0.001) => ({ promptTokens: 900, candidatesTokens: 100, totalTokens: 1_000, costUsd });
const answers = (text = '{"items":[]}') => ({ text, model: 'vendor/x', usage: usage() });
type Engine = (args: Record<string, unknown>, deps: TripRunDeps) => Promise<TripRun>;
const tool = (run: Engine, over: Partial<PlanTripToolContext> = {}) => makePlanTripTool({ provider: 'openrouter', apiKey: 'k', model: 'vendor/pinned', fallbackModel: TEXT_FALLBACK, run, ...over });
const listen = () => {
  const cards: { slot: number; artifact: ChatArtifact }[] = [];
  const steps: unknown[] = [];
  const live: ToolLive = { artifact: (slot, artifact) => cards.push({ slot, artifact }), step: (e) => steps.push(e) };
  return { live, cards, steps };
};
/** The board as it is while two parts of it are still being looked up. */
const half = (): TripBoardData => {
  const board = sampleTripBoard();
  board.status[0] = { ...board.status[0], state: 'working' };
  board.status[1] = { ...board.status[1], state: 'waiting' };
  return board;
};
const trip = (when?: TripChatContext['when']): TripChatContext => {
  const { tripId, brief } = sampleTripBoard();
  return { tripId, brief, ...(when ? { when } : {}) };
};

beforeEach(() => {
  chat.runChat.mockReset().mockResolvedValue(answers());
  chat.pick.mockReset().mockResolvedValue('vendor/other:free');
});
afterEach(() => vi.useRealTimers());

describe('a run that finishes', () => {
  it('shows the board as it fills, in the place the finished one takes, and bills what it asked', async () => {
    const { live, cards, steps } = listen();
    const board = sampleTripBoard();
    const out = await tool(async (_args, deps) => {
      deps.onStep?.({ phase: 'start', step: 'trip_flights' });
      deps.onBoard?.(half());
      await deps.ask('Copy facts.', 'Pages…', 900);
      await deps.ask('Copy facts.', 'More pages…', 900);
      deps.onStep?.({ phase: 'end', step: 'trip_flights', ok: true, summary: '6 fares' });
      return { ok: true, board, digest: 'Cheapest: $512 in March [f1].' };
    }).execute({ stops: ['Lisbon, Portugal'] }, undefined, live);

    expect(steps).toEqual([
      { phase: 'start', tool: 'trip_flights', ok: undefined, summary: undefined },
      { phase: 'end', tool: 'trip_flights', ok: true, summary: '6 fares' }
    ]);
    expect(cards.map((c) => [c.slot, c.artifact.type])).toEqual([[0, 'trip_board']]);
    expect(out.artifacts).toEqual([{ type: 'trip_board', data: board }]);
    expect(out.content.split('\n')[0]).toBe(`Trip board ready: ${board.brief.title}, 6 nights, ${board.sources.length} sources.`);
    expect(out.content).toContain('Only the figures below were found');
    expect(out.content).toContain('Cheapest: $512 in March [f1].');
    expect(out.citations).toHaveLength(board.sources.length);
    expect(out.citations![0]).toMatchObject({ url: board.sources[0].url, title: board.sources[0].title });
    expect(out.citations![0]).not.toHaveProperty('key');
    expect(out.usage).toMatchObject({ totalTokens: 2_000 });
    expect(out.notice).toBeUndefined();
  });

  it('hands on what of the plan may be saved with the chat', async () => {
    const board = sampleTripBoard();
    const out = await tool(async () => ({ ok: true, board, digest: 'The line takes 187 minutes.', kept: 'There is a line.' })).execute({ stops: ['Lisbon'] });
    expect(out.kept).toBe(`Trip board ready: ${board.brief.title}, 6 nights, ${board.sources.length} sources.\nThere is a line.`);
    expect(out.content).toContain('187 minutes');
  });

  it('a run that asked no model bills nothing', async () => {
    const out = await tool(async () => ({ ok: true, board: sampleTripBoard(), digest: 'd' })).execute({ stops: ['Lisbon'] });
    expect(out.usage).toBeUndefined();
  });

  it('nothing to plan: the engine’s own words, and no card', async () => {
    const out = await tool(async () => ({ ok: false, say: 'Ask where they want to go.' })).execute({});
    expect(out).toMatchObject({ content: 'Ask where they want to go.', failure: 'input' });
    expect(out.artifacts).toBeUndefined();
    // A map that did not answer is worth asking again; a place nobody knows is not.
    expect(await tool(async () => ({ ok: false, say: 'The map did not answer.', down: true })).execute({})).toMatchObject({ failure: 'provider' });
  });
});

describe('a run that does not finish', () => {
  const states = (board: TripBoardData) => board.status.map((s) => s.state);
  const boardOf = (out: { artifacts?: ChatArtifact[] }) => out.artifacts![0].data as TripBoardData;

  it('stopped: the board so far stays in its place with nothing left turning, and what was spent is billed', async () => {
    const stop = new AbortController();
    const { live, cards } = listen();
    const running = tool(async (_args, deps) => {
      await deps.ask('Copy facts.', 'Pages…', 900);
      deps.onBoard?.(half());
      setTimeout(() => stop.abort(), 5);
      return new Promise<TripRun>(() => undefined);
    }).execute({ stops: ['Lisbon'] }, stop.signal, live);
    const out = await running;
    expect(cards[0].slot).toBe(0);
    expect(states(boardOf(out))).not.toEqual(expect.arrayContaining(['working']));
    expect(states(boardOf(out))).not.toEqual(expect.arrayContaining(['waiting']));
    expect(boardOf(out).status[0]).toMatchObject({ state: 'none', note: 'Stopped before this was looked up' });
    expect(out.usage).toMatchObject({ totalTokens: 1_000 });
  });

  it('a call cut off by the stop still says what it used', async () => {
    const stop = new AbortController();
    chat.runChat.mockImplementation(({ signal }: { signal: AbortSignal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(withSpentUsage(new Error('stopped'), usage(0.002))))));
    const running = tool(async (_args, deps) => {
      await deps.ask('Copy facts.', 'Pages…', 900);
      return new Promise<TripRun>(() => undefined);
    }).execute({ stops: ['Lisbon'] }, stop.signal);
    setTimeout(() => stop.abort(), 5);
    const out = await running;
    expect(out.usage).toMatchObject({ totalTokens: 1_000 });
    expect(out.artifacts).toBeUndefined();
  });

  it('the engine throws: never thrown on, what was found is kept, and the model is told not to fill the rest in', async () => {
    const out = await tool(async (_args, deps) => {
      await deps.ask('Copy facts.', 'Pages…', 900);
      deps.onBoard?.(half());
      throw new Error('boom');
    }).execute({ stops: ['Lisbon'] });
    expect(boardOf(out).status[0].state).toBe('none');
    expect(out.content).toContain('did not finish');
    expect(out.content).toContain('so it is not known');
    expect(out.content).toContain('not found. This did not finish');
    expect(out.content).not.toContain('boom');
    expect(out.notice).toMatchObject({ level: 'warn' });
    expect(out.usage).toMatchObject({ totalTokens: 1_000 });
  });

  it('throws before anything was found: said plainly, with nothing made up', async () => {
    const out = await tool(async () => {
      throw new Error('boom');
    }).execute({ stops: ['Lisbon'] });
    expect(out).toMatchObject({ failure: 'provider', notice: { level: 'error' } });
    expect(out.artifacts).toBeUndefined();
    expect(out.content).toContain('No fare, timetable or itinerary is known');
  });

  it('an engine that never comes back is left behind, and told so', async () => {
    let signal: AbortSignal | undefined;
    const out = await tool(
      async (_args, deps) => {
        signal = deps.signal;
        deps.onBoard?.(half());
        return new Promise<TripRun>(() => undefined);
      },
      { limitMs: 20 }
    ).execute({ stops: ['Lisbon'] });
    expect(boardOf(out).status[1].state).toBe('none');
    expect(signal?.aborted).toBe(true);
  });
});

describe('which models it may use', () => {
  const asking = (n: number): Engine => async (_args, deps) => {
    await Promise.all(Array.from({ length: n }, () => deps.ask('Copy facts.', 'Pages…', 9_999)));
    return { ok: true, board: sampleTripBoard(), digest: 'd' };
  };
  const asked = () => chat.runChat.mock.calls.map(([p]) => p);

  it('a paid turn: the small paid model it reserved for, one plain call each, and nothing about the person', async () => {
    await tool(asking(1)).execute({ stops: ['Lisbon'] });
    expect(asked()[0]).toMatchObject({ model: TEXT_FALLBACK, temperature: 0, maxTokens: 2_400, systemOverride: 'Copy facts.', messages: [{ role: 'user', content: 'Pages…' }] });
    expect(asked()[0]).not.toHaveProperty('noPaidRetry');
    for (const field of ['userId', 'userMemory', 'connectorContext', 'conversationPreferences', 'clientContext', 'tools']) expect(asked()[0]).not.toHaveProperty(field);
    expect(chat.pick).not.toHaveBeenCalled();
  });

  it('a free turn: free models only, and no paid retry anywhere', async () => {
    await tool(asking(2), { model: 'vendor/a:free', fallbackModel: undefined, noPaidRetry: true, fallbackModels: ['vendor/a:free', 'vendor/b:free', TEXT_FALLBACK] }).execute({ stops: ['Lisbon'] });
    expect(chat.pick).toHaveBeenCalledWith({ costPref: 'free-only' });
    for (const p of asked()) {
      expect(p).toMatchObject({ model: 'vendor/other:free', noPaidRetry: true, fallbackModels: ['vendor/other:free', 'vendor/a:free', 'vendor/b:free'] });
      expect(p.fallbackModel).toBeUndefined();
    }
  });

  it('another provider is asked with the model the person picked', async () => {
    await tool(asking(1), { provider: 'nvidia', model: 'vendor/direct', fallbackModel: undefined }).execute({ stops: ['Lisbon'] });
    expect(asked()[0]).toMatchObject({ provider: 'nvidia', model: 'vendor/direct' });
    expect(asked()[0].fallbackModel).toBeUndefined();
    expect(chat.pick).not.toHaveBeenCalled();
  });

  it('inside a connected-account turn no free model takes a call', async () => {
    await runWithConnectorPrivacy(true, () => tool(asking(1), { fallbackModel: undefined, noPaidRetry: true }).execute({ stops: ['Lisbon'] }));
    expect(asked()[0].model).toBe('vendor/pinned');
  });

  it('makes no more calls than the turn holds money for', async () => {
    const out = await tool(asking(TRIP_MODEL_CALLS + 10)).execute({ stops: ['Lisbon'] });
    expect(chat.runChat).toHaveBeenCalledTimes(TRIP_MODEL_CALLS);
    expect(out.usage).toMatchObject({ totalTokens: TRIP_MODEL_CALLS * 1_000 });
  });

  it('a call that fails or says nothing is an empty answer, not an error', async () => {
    chat.runChat.mockRejectedValueOnce(new Error('busy')).mockResolvedValueOnce(answers('  '));
    let got: unknown[] = [];
    await tool(async (_args, deps) => {
      got = [await deps.ask('s', 'u', 10), await deps.ask('s', 'u', 10), await deps.ask('s', 'u', 10)];
      return { ok: true, board: sampleTripBoard(), digest: 'd' };
    }).execute({ stops: ['Lisbon'] });
    expect(got).toEqual([null, null, '{"items":[]}']);
  });
});

describe('one message, one trip', () => {
  it('makes one board, and tells what is on it to a model that asks again', async () => {
    const engine = vi.fn(async () => ({ ok: true as const, board: sampleTripBoard(), digest: 'Cheapest: $512 in March [f1].' }));
    const plan = tool(engine);
    const together = await Promise.all([plan.execute({ stops: ['Lisbon'] }), plan.execute({ stops: ['Oslo'] }), plan.execute({ stops: ['Rome'] })]);
    expect(engine).toHaveBeenCalledTimes(1);
    expect(together[1]).toMatchObject({ failure: 'input', content: expect.stringContaining('offer to plan the other in the next message') });
    const later = await plan.execute({ stops: ['Oslo'] });
    expect(engine).toHaveBeenCalledTimes(1);
    expect(later.content).toContain('Cheapest: $512 in March [f1].');
    expect(later.artifacts).toBeUndefined();
    expect(later.usage).toBeUndefined();
  });

  it('may try again when nothing was planned, three times at most, on one allowance', async () => {
    const engine = vi.fn(async (_args: Record<string, unknown>, deps: TripRunDeps): Promise<TripRun> => {
      await Promise.all(Array.from({ length: 20 }, () => deps.ask('s', 'u', 10)));
      return { ok: false, say: 'Which Springfield?' };
    });
    const plan = tool(engine);
    for (let i = 0; i < 5; i += 1) expect((await plan.execute({ stops: ['Springfield'] })).failure).toBe('input');
    expect(engine).toHaveBeenCalledTimes(3);
    expect(chat.runChat).toHaveBeenCalledTimes(TRIP_MODEL_CALLS);
  });

  it('says which kind of model reads the pages', async () => {
    const tiers: unknown[] = [];
    const engine: Engine = async (_args, deps) => (tiers.push(deps.tier), { ok: false, say: '' });
    await tool(engine).execute({});
    await tool(engine, { model: 'vendor/a:free', fallbackModel: undefined, noPaidRetry: true }).execute({});
    expect(tiers).toEqual(['paid', 'free']);
  });
});

describe('changing the trip on the board', () => {
  const baseFor = async (args: Record<string, unknown>, on = trip()) => {
    let seen: TripRunDeps | undefined;
    let given: Record<string, unknown> | undefined;
    await tool(async (a, deps) => {
      seen = deps;
      given = a;
      return { ok: false, say: '' };
    }, { trip: on }).execute(args);
    return { base: seen!.base, given };
  };

  it('needs nothing but what changed', async () => {
    const changing = tool(async () => ({ ok: false, say: '' }), { trip: trip() });
    expect(changing.parameters).toMatchObject({ required: [], properties: { newTrip: { type: 'boolean' } } });
    expect(tool(async () => ({ ok: false, say: '' })).parameters).toMatchObject({ required: ['stops'] });
    const { base } = await baseFor({ nights: 7 });
    expect(base).toEqual({ tripId: trip().tripId, brief: trip().brief });
  });

  it('starts from the dates and the length they left the slider at, whatever they change', async () => {
    const when = { start: '2027-05-04', nights: 9 };
    const moved = trip(when);
    // The nights of each town as the slider shows them, not worked out anew.
    const shown = moved.brief.stops.map((s) => stopWhen(moved.brief, s.key, when).nights);
    for (const args of [{ diet: ['vegan'] }, { month: '2027-06' }, { pace: 'easy' }]) {
      const { base } = await baseFor(args, moved);
      expect(base!.brief).toMatchObject({ start: '2027-05-04', nights: 9 });
      expect(base!.brief.stops.map((s) => s.nights)).toEqual(shown);
      const next = await readBrief(args, { today: '2026-12-30', base: base!.brief, find: async () => [] });
      expect(next).toMatchObject({ ok: true, brief: { nights: 9 }, when: { nights: 9 } });
      if (next.ok) {
        expect(next.brief.stops.map((s) => s.nights)).toEqual(shown);
        // A month they name now moves the dates, and nothing else.
        expect(next.when.start.slice(0, 7)).toBe(args.month ?? '2027-05');
      }
    }
  });

  it('is told that a list only adds, and how something is taken off', () => {
    const changing = tool(async () => ({ ok: false, say: '' }), { trip: trip() }).parameters as { properties: Record<string, { description: string }> };
    expect(changing.properties.drop.description).toContain('no longer holds');
    expect(changing.properties.stops.description).toContain('whole route');
    expect(tool(async () => ({ ok: false, say: '' })).parameters).not.toHaveProperty('properties.drop');
  });

  it('another trip starts clean', async () => {
    const { base, given } = await baseFor({ newTrip: true, stops: ['Oslo, Norway'] });
    expect(base).toBeUndefined();
    expect(given).toEqual({ stops: ['Oslo, Norway'] });
  });
});
