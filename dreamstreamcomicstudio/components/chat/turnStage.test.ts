import { describe, expect, it } from 'vitest';
import type { TurnLive } from '../../services/chatStreams';
import {
  answeredBy, aboutDuration, answerTime, deriveTurnStage, livePatchOf, liveStepsOf, openNotices, openTaskWords, receiptStepsOf, toolsLine, toolWords, writerOf
} from './turnStage';

const T0 = 1_000_000;
const live = (patch: Partial<TurnLive>): TurnLive => ({ phase: 'preparing', startedAt: T0, phaseAt: T0, ...patch });
const at = (patch: Partial<TurnLive>, ms: number, turn = {}) => deriveTurnStage(live(patch), turn, T0 + ms);
const step = (tool: string, status: 'running' | 'done' | 'error' = 'running', round = 1) => ({ tool, status, round });

describe('deriveTurnStage: what the line says', () => {
  it.each<[string, Partial<TurnLive>, number, string]>([
    ['just sent', {}, 200, 'Getting ready'],
    ['our server has not answered for a while', {}, 5_000, 'Starting the server, this can take a few seconds'],
    ['the server says it was asleep', { coldStart: true, accepted: true }, 500, 'The server was asleep. Starting it, this takes a few seconds'],
    ['accepted, still preparing', { accepted: true }, 5_000, 'Getting ready'],
    ['asking', { phase: 'asking', modelName: 'Fixture Mid' }, 500, 'Asking Fixture Mid'],
    ['switched because the first was slow', { phase: 'asking', modelName: 'Fixture Mini', fromName: 'Fixture Large', reason: 'MODEL_TIMEOUT' }, 500, 'Fixture Large did not answer in time. Asking Fixture Mini'],
    ['switched because its service is down', { phase: 'asking', modelName: 'Fixture Mini', fromName: 'Fixture Large', reason: 'MODEL_DOWN' }, 500, 'Fixture Large did not answer. Asking Fixture Mini'],
    ['known to be slow today', { phase: 'asking', modelName: 'Fixture Mid', expectedMs: 9_000 }, 500, 'Asking Fixture Mid, slow right now, usually starts in about 9 s'],
    ['thinking', { phase: 'thinking', modelName: 'Fixture Mid' }, 500, 'Fixture Mid is thinking'],
    ['writing', { phase: 'writing', modelName: 'Fixture Mid' }, 500, 'Fixture Mid is writing'],
    ['the words are all here', { phase: 'writing', answerDone: true }, 500, 'Finishing up']
  ])('%s', (_name, patch, ms, text) => {
    expect(at(patch, ms).text).toBe(text);
  });

  it('shows the clock only once a wait is worth counting', () => {
    expect(at({ phase: 'asking' }, 2_900).seconds).toBeNull();
    expect(at({ phase: 'asking' }, 7_400).seconds).toBe(7);
  });

  it('calls a wait slow against this model’s usual time, and says what usual is', () => {
    const asking = { phase: 'asking' as const, modelName: 'Fixture Mid', expectedMs: 4_000 };
    expect(at(asking, 5_900).slow).toBeNull();
    expect(at(asking, 6_100).slow).toEqual({ usualMs: 4_000 });
    expect(at({ phase: 'asking' }, 7_500).slow).toBeNull();
    expect(at({ phase: 'asking' }, 8_500).slow).toEqual({});
  });

  it('carries the newest thought beside the words', () => {
    expect(at({ phase: 'thinking' }, 500, { reasoning: 'First idea.\n\n**Compare the two**\n' }).thought).toBe('Compare the two');
  });
});

describe('toolsLine', () => {
  it('counts several calls of one kind, and names two different ones', () => {
    expect(toolsLine([step('web_search', 'done'), step('web_search'), step('web_search')])).toBe('Searching the web, 2 of 3');
    expect(toolsLine([step('get_weather'), step('get_news')])).toBe('Checking the weather and gathering news');
    expect(toolsLine([step('get_weather'), step('get_news'), step('find_places')])).toBe('Checking the weather and gathering news, and 1 more');
  });
  it('speaks of the round that is running, not of what is behind it', () => {
    expect(toolsLine([step('web_search', 'done', 1), step('read_url', 'running', 2)])).toBe('Reading a page');
  });
  it('never shows a tool’s id', () => {
    expect(toolWords('get_tide_table').doing).toBe('Using tide table');
  });
  it('says a 3D design is being built, and counts the calls that fix it', () => {
    expect(toolWords('build_3d_design')).toEqual({ doing: 'Building the 3D design', name: '3D design', icon: 'tool' });
    expect(toolsLine([step('build_3d_design', 'done'), step('build_3d_design')])).toBe('Building the 3D design, 2 of 2');
  });
});

describe('durations', () => {
  it('reads like a person would say them', () => {
    expect([400, 1_240, 3_400, 42_000, 130_000].map(aboutDuration)).toEqual(['under 1 s', 'about 1.2 s', 'about 3 s', 'about 42 s', 'about 2 min']);
    expect([800, 3_000, 12_300, 64_000, 120_000].map(answerTime)).toEqual(['0.8 s', '3 s', '12 s', '1 min 4 s', '2 min']);
  });
});

describe('answeredBy', () => {
  it('uses the name the live line used, then the id, then nothing', () => {
    const attempts = [{ model: 'a/one', modelName: 'One', provider: 'p', ok: false, ms: 1 }, { model: 'a/two', modelName: 'Model Two', provider: 'p', ok: true, ms: 1 }];
    expect(answeredBy({ model: 'a/two', attempts })).toBe('Model Two');
    expect(answeredBy({ model: 'a/two' })).toBe('two');
    expect(answeredBy({})).toBe('');
  });

  it('of an answer that ended early it is the last one asked; an unwritten one has nobody', () => {
    const attempts = [{ model: 'a/one', modelName: 'One', provider: 'p', ok: false, code: 'RATE_LIMITED' as const, ms: 1 }, { model: 'a/two', modelName: 'Model Two', provider: 'p', ok: false, code: 'MODEL_TIMEOUT' as const, ms: 1 }];
    expect(answeredBy({ model: 'a/two', attempts, content: 'High tide is' })).toBe('Model Two');
    expect(writerOf({ attempts, content: 'What was found', partial: true })).toBeUndefined();
    expect(writerOf({ attempts, content: '' })).toBeUndefined();
  });
});

describe('the connection, said before anything the answer was doing', () => {
  it.each<[string, Partial<TurnLive>, string]>([
    ['the server is starting', { link: 'starting' }, 'Starting the server. Your message is sent as soon as it is up'],
    ['the connection dropped', { phase: 'writing', link: 'reconnecting' }, 'The connection dropped. Picking up your answer'],
    ['the person is offline', { phase: 'writing', link: 'offline' }, 'You are offline. Your answer is picked up when you are back']
  ])('%s', (_name, patch, text) => {
    expect(at(patch, 500).text).toBe(text);
  });
  it('is over once events arrive again', () => {
    expect(at({ phase: 'writing', modelName: 'Fixture Mid', link: undefined }, 500).text).toBe('Fixture Mid is writing');
  });
});

describe('livePatchOf', () => {
  it('names a model the event leaves unnamed, and forgets the switch once words arrive', () => {
    expect(livePatchOf({ phase: 'asking', model: 'fixture/mid', expectedMs: 900 }, () => 'Fixture Mid')).toMatchObject({
      phase: 'asking', model: 'fixture/mid', modelName: 'Fixture Mid', expectedMs: 900
    });
    expect(livePatchOf({ phase: 'writing' })).toEqual({ phase: 'writing', fromName: undefined, reason: undefined });
  });
});

describe('several tries of one thing', () => {
  const code = (ok: boolean, summary?: string) => ({ tool: 'run_python', ok, ...(summary ? { summary } : {}) });

  it('a script that worked at last is one line', () => {
    const steps = receiptStepsOf([code(false, 'KeyError'), code(false, 'NameError'), code(true, '3 rows')]);
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({ state: 'done', tries: 3, result: '3 rows' });
  });
  it('a script that never worked is one line too, with the last error', () => {
    const steps = receiptStepsOf([code(false, 'KeyError'), code(false, 'NameError')]);
    expect(steps).toEqual([expect.objectContaining({ state: 'failed', tries: 2, result: 'NameError' })]);
  });
  it('two scripts that both worked stay two', () => {
    expect(receiptStepsOf([code(true, 'first'), code(true, 'second')]).map((s) => s.result)).toEqual(['first', 'second']);
  });
  it('a lookup that failed stays on the list when a different one worked', () => {
    const steps = receiptStepsOf([
      { tool: 'get_stock', query: 'AAA', ok: false }, { tool: 'get_stock', query: 'BBB', ok: true }, { tool: 'get_stock', ok: false }, { tool: 'get_stock', ok: true }
    ]);
    expect(steps.map((s) => s.state)).toEqual(['failed', 'done', 'failed', 'done']);
  });
  it('the same lookup made again is folded, also while it runs', () => {
    const steps = liveStepsOf([
      { tool: 'read_url', query: 'example.com/a', status: 'error', round: 1 }, { tool: 'read_url', query: 'example.com/a', status: 'running', round: 2 }
    ]);
    expect(steps).toEqual([expect.objectContaining({ state: 'running', tries: 2 })]);
  });
  it('its error is no gap in the answer once it worked', () => {
    const notices = [{ tool: 'run_python', level: 'error' as const, message: 'Python error' }, { tool: 'get_stock', level: 'error' as const, message: 'No price' }];
    expect(openNotices(notices, [code(false), code(true)]).map((n) => n.tool)).toEqual(['get_stock']);
    expect(openNotices(notices, [code(true), code(false)])).toHaveLength(2);
  });
});

describe('openTaskWords', () => {
  it('names what was still to be looked up', () => {
    expect(openTaskWords([{ tool: 'web_search', query: 'ferry times' }])).toBe('web search (ferry times)');
    expect(openTaskWords([{ tool: 'web_search', query: 'ferry times' }, { tool: 'get_weather' }])).toBe('web search (ferry times) and weather');
    expect(openTaskWords([1, 2, 3, 4, 5].map((n) => ({ tool: 'read_url', query: `example.com/${n}` })))).toBe(
      'page (example.com/1), page (example.com/2), page (example.com/3) and 2 more'
    );
  });
});
