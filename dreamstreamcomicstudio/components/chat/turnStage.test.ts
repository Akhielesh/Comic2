import { describe, expect, it } from 'vitest';
import type { TurnLive } from '../../services/chatStreams';
import { answeredBy, aboutDuration, answerTime, deriveTurnStage, toolsLine, toolWords } from './turnStage';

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
  it.each([
    ['mcp_shadcn_list_components', 'Shadcn list components'],
    ['mcp_builtin_deepwiki_ask_question_x0a1b2c3d', 'Deepwiki ask question'],
    // As a chat saved before the names were made safe has it.
    ['mcp_builtin:deepwiki_ask_question', 'Deepwiki ask question'],
    ['mcp_0f8fad5b-d9cb-469f-a165-70867728950e_run_task', 'Run task'],
    ['mcp_0f8fad5b-d9cb-469f_get_the_status_of_a_session_x0a1b2c3d', 'The status of a session'],
    ['mcp_mcp_1767139200000_run_task', 'Run task']
  ])('reads the tool of a connected server as words: %s', (tool, name) => {
    expect(toolWords(tool).name).toBe(name);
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
});
