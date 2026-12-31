import { describe, it, expect } from 'vitest';
import {
  createToolCallGate,
  extractToolCalls, buildJsonToolSystemBlock, extractToolCall, stripToolCallJson } from './jsonToolProtocol.js';
import type { ChatTool } from './types.js';

const tool = (name: string): ChatTool => ({
  name,
  description: `desc for ${name}`,
  parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
  execute: async () => ({ content: 'ok' })
});

describe('buildJsonToolSystemBlock', () => {
  it('lists tools with names + schemas and the call format', () => {
    const block = buildJsonToolSystemBlock([tool('web_search'), tool('get_news')]);
    expect(block).toContain('web_search');
    expect(block).toContain('get_news');
    expect(block).toContain('"tool_call"');
    expect(block).toContain('parameters:');
  });

  it('returns empty string when no tools', () => {
    expect(buildJsonToolSystemBlock([])).toBe('');
  });
});

describe('extractToolCall', () => {
  it('parses the strict {"tool_call":{...}} shape', () => {
    const call = extractToolCall('{"tool_call": {"name": "web_search", "arguments": {"query": "ai news"}}}');
    expect(call).toEqual({ name: 'web_search', arguments: { query: 'ai news' } });
  });

  it('parses a bare {name, arguments} object', () => {
    const call = extractToolCall('{"name": "get_stock", "arguments": {"symbol": "AAPL"}}');
    expect(call).toEqual({ name: 'get_stock', arguments: { symbol: 'AAPL' } });
  });

  it('extracts a tool call wrapped in prose or fences', () => {
    const call = extractToolCall('Sure, let me check.\n```json\n{"tool_call":{"name":"get_weather","arguments":{"place":"Tokyo"}}}\n```');
    expect(call?.name).toBe('get_weather');
    expect(call?.arguments).toEqual({ place: 'Tokyo' });
  });

  it('tolerates a missing/!object arguments field', () => {
    expect(extractToolCall('{"name":"get_news"}')).toEqual({ name: 'get_news', arguments: {} });
  });

  it('returns null for a normal prose answer', () => {
    expect(extractToolCall('The capital of France is Paris.')).toBeNull();
    expect(extractToolCall('Here are 3 options: a, b, c.')).toBeNull();
  });

  it('does NOT promote a bare {name} object found mid-prose (false-positive guard)', () => {
    // A normal answer that merely contains JSON with a `name` field must not be mistaken
    // for a tool call — that corrupted real answers on the non-OpenRouter path.
    expect(extractToolCall('Here is an example user record: {"name": "Ada", "role": "admin"}. Hope that helps!')).toBeNull();
    expect(extractToolCall('To define a function: `{"name": "x"}` is just a JSON object.')).toBeNull();
  });

  it('returns null for empty / non-string input', () => {
    expect(extractToolCall('')).toBeNull();
    expect(extractToolCall(undefined as unknown as string)).toBeNull();
  });
});

describe('a reply that is mostly blanks', () => {
  it('is read at once', () => {
    // Models can fall into writing line breaks; nothing else on the server runs while a reply is read.
    const reply = `\`\`\`json${'\n'.repeat(6_000)}{"a": 1}`;
    const start = performance.now();
    expect(extractToolCalls(reply)).toEqual([]);
    expect(stripToolCallJson(reply)).toBe(reply);
    expect(performance.now() - start).toBeLessThan(1_000);
  });
});

describe('stripToolCallJson', () => {
  it('removes a trailing tool_call object', () => {
    const out = stripToolCallJson('Let me look that up. {"tool_call":{"name":"web_search","arguments":{"query":"x"}}}');
    expect(out).not.toContain('tool_call');
    expect(out).toContain('Let me look that up.');
  });

  it('leaves a normal answer untouched', () => {
    expect(stripToolCallJson('Paris is the capital of France.')).toBe('Paris is the capital of France.');
  });

  it('removes a whole list, nested arguments and an emptied fence included, and keeps the words around it', () => {
    const list = '{"tool_calls": [{"name": "get_stock", "arguments": {"symbol": "NVDA"}}, {"name": "get_news", "arguments": {"query": "NVIDIA"}}]}';
    expect(stripToolCallJson('Let me look up both.\n' + list)).toBe('Let me look up both.');
    expect(stripToolCallJson('Let me look up both.\n```json\n' + list + '\n```')).toBe('Let me look up both.');
    expect(stripToolCallJson(list)).toBe('');
    expect(stripToolCallJson('One moment.\n{"name": "get_stock", "arguments": {"symbol": "NVDA"}}')).toBe('One moment.');
  });

  it('cuts a call that was never finished, or that cannot be read', () => {
    expect(stripToolCallJson('Let me look up both. {"tool_calls": [{"name": "get_stock", "argu')).toBe('Let me look up both.');
    expect(stripToolCallJson('Checking. {"tool_call": {"name": "get_stock", "arguments": {"symbol": "NVDA"},}} Done.')).toBe('Checking.  Done.');
  });

  it('keeps JSON the person asked for', () => {
    const record = 'Here it is:\n```json\n{\n  "name": "Ada",\n  "role": {"title": "admin"}\n}\n```';
    expect(stripToolCallJson(record)).toBe(record);
    const schema = '{"name": "get_weather", "description": "The weather.", "parameters": {"type": "object"}}';
    expect(stripToolCallJson(schema)).toBe(schema);
  });
});

describe('JSON the person asked for, when the tools of the turn are known', () => {
  const offered = new Set(['get_weather', 'get_news']);
  const cast = '[\n  {"name": "Ana", "role": "pilot"},\n  {"name": "Bo", "role": "cook"}\n]';
  it.each([cast, '```json\n' + cast + '\n```', '{"name": "Ana", "role": "pilot"}', '[{"name": "get_weather", "description": "The weather."}]'])('stays the answer, whole: %s', (answer) => {
    expect(extractToolCalls(answer, offered)).toEqual([]);
    expect(stripToolCallJson(answer, offered)).toBe(answer);
  });
  it('a list of names is no list of calls even when the tools are not known', () => {
    expect(extractToolCalls(cast)).toEqual([]);
    expect(stripToolCallJson(cast)).toBe(cast);
  });
  it('a bare list of calls to tools of the turn still runs', () => {
    const calls = [{ name: 'get_weather', arguments: { location: 'Lisbon' } }, { name: 'get_news', arguments: {} }];
    expect(extractToolCalls(JSON.stringify(calls), offered)).toEqual(calls);
    expect(extractToolCalls('{"name": "get_news"}', offered)).toEqual([{ name: 'get_news', arguments: {} }]);
  });
  it('a reply that is only calls leaves no words, whatever tool they name', () => {
    expect(stripToolCallJson('[{"name": "get_weather", "arguments": {}}, {"name": "get_news", "arguments": {}}]', offered)).toBe('');
    expect(stripToolCallJson('{"name": "look_up", "arguments": {"q": "x"}}', offered)).toBe('');
  });
  it('a call to a tool that does not exist still reaches the engine, which tells the model so', () => {
    expect(extractToolCalls('{"name": "look_up", "arguments": {"q": "x"}}', offered)).toHaveLength(1);
    expect(extractToolCalls('{"tool_call": {"name": "look_up"}}', offered)).toHaveLength(1);
  });
});

describe('several calls in one reply', () => {
  const two = '{"tool_calls": [{"name": "get_weather", "arguments": {"location": "Lisbon"}}, {"name": "get_news", "arguments": {"query": "reef"}}]}';
  it('reads a list, bare or fenced, and still reads a single call', () => {
    const calls = [
      { name: 'get_weather', arguments: { location: 'Lisbon' } },
      { name: 'get_news', arguments: { query: 'reef' } }
    ];
    expect(extractToolCalls(two)).toEqual(calls);
    expect(extractToolCalls('```json\n' + two + '\n```')).toEqual(calls);
    expect(extractToolCalls('{"tool_call": {"name": "get_weather", "arguments": {}}}')).toEqual([{ name: 'get_weather', arguments: {} }]);
  });
  it('an answer that is a JSON list is not a list of calls', () => {
    expect(extractToolCalls('[{"city": "Lisbon"}, {"city": "Porto"}]')).toEqual([]);
    expect(extractToolCalls('Here you go: [1, 2, 3]')).toEqual([]);
  });
  it('reads the list after a line of prose, bare or fenced, and with words after it', () => {
    const names = ['get_weather', 'get_news'];
    expect(extractToolCalls('Let me look up both.\n' + two).map((c) => c.name)).toEqual(names);
    expect(extractToolCalls('Let me look up both.\n```json\n' + two + '\n```').map((c) => c.name)).toEqual(names);
    expect(extractToolCalls(two + '\n\nI will wait for the results.').map((c) => c.name)).toEqual(names);
  });
  it('an answer that shows another service’s tool_calls message is an answer', () => {
    const lesson = 'The reply carries them like this:\n```json\n{"role": "assistant", "tool_calls": [{"id": "call_1", "type": "function", "function": {"name": "get_weather", "arguments": "{}"}}]}\n```\nThen you run each one.';
    expect(extractToolCalls(lesson)).toEqual([]);
    expect(stripToolCallJson(lesson)).toBe(lesson);
  });
  it('runs at most six calls from one reply', () => {
    const many = JSON.stringify({ tool_calls: Array.from({ length: 20 }, (_, i) => ({ name: `t${i}`, arguments: {} })) });
    expect(extractToolCalls(many)).toHaveLength(6);
  });
});

describe('createToolCallGate: what the person sees while the reply arrives', () => {
  /** Feed the text in small pieces; returns what was shown before and after the end. */
  const run = (text: string, size = 3) => {
    let shown = '';
    const gate = createToolCallGate((t) => (shown += t));
    for (let i = 0; i < text.length; i += size) gate.push(text.slice(i, i + size));
    const live = shown;
    gate.flush();
    return { live, all: shown };
  };
  it('prose goes out as it arrives', () => {
    const text = 'The reef is healthy. Use {braces} freely.';
    expect(run(text)).toEqual({ live: text, all: text });
  });
  it('an answer that opens with a link is not held', () => {
    expect(run('[The survey](https://example.org) says so.').live).toContain('says so');
  });
  it('a tool call is never shown, alone, fenced or after some prose', () => {
    const call = '{"tool_call": {"name": "get_weather", "arguments": {"location": "Lisbon"}}}';
    expect(run(call).live).toBe('');
    expect(run('```json\n' + call + '\n```').live).toBe('');
    expect(run('Checking the forecast. ' + call).live).toBe('Checking the forecast. ');
  });
  it.each([1, 3, 7, 500])('nor is a list of calls after some prose, in pieces of %i', (size) => {
    const list = '{"tool_calls": [{"name": "get_weather", "arguments": {"location": "Lisbon"}}, {"name": "get_news", "arguments": {}}]}';
    expect(run('Looking up both. ' + list, size).live).toBe('Looking up both. ');
  });
  it('a call that was cut off part-way is not shown at the end either', () => {
    expect(run('Looking up both. {"tool_calls": [{"name": "get_wea').all).toBe('Looking up both. ');
  });
  it('an answer that is JSON is shown once it turned out not to be a call', () => {
    const text = '{"city": "Lisbon"}';
    expect(run(text)).toEqual({ live: '', all: text });
  });
});

describe('a call that is not valid JSON', () => {
  const offered = new Set(['run_python', 'get_weather']);
  it('runs when it only needed putting right: real line breaks in a script, a regex, a missing last brace', () => {
    const script = '{"tool_call": {"name": "run_python", "arguments": {"code": "import re\nprint(re.findall(\'\\d+\', \'a1\'))"}}}';
    expect(extractToolCalls(script, offered)).toEqual([{ name: 'run_python', arguments: { code: "import re\nprint(re.findall('\\d+', 'a1'))" } }]);
    expect(extractToolCalls('One moment.\n```json\n' + script + '\n```', offered)).toHaveLength(1);
    expect(extractToolCalls('{"tool_call": {"name": "get_weather", "arguments": {"location": "Lisbon"}}', offered)).toEqual([
      { name: 'get_weather', arguments: { location: 'Lisbon' } }
    ]);
    expect(extractToolCalls('{"name": "run_python", "arguments": {"code": "a = 1\nprint(a)"}}', offered)).toEqual([
      { name: 'run_python', arguments: { code: 'a = 1\nprint(a)' } }
    ]);
  });
  it('arguments written as a string are read, not dropped', () => {
    expect(extractToolCalls('{"tool_call": {"name": "get_weather", "arguments": "{\\"location\\": \\"Lisbon\\"}"}}', offered)).toEqual([
      { name: 'get_weather', arguments: { location: 'Lisbon' } }
    ]);
  });
  it('one that was cut is named and marked, never run half', () => {
    const [cut] = extractToolCalls('{"tool_call": {"name": "run_python", "arguments": {"code": "print(1', offered, 'length');
    expect(cut).toMatchObject({ name: 'run_python', arguments: {}, unreadable: { malformed: true, reason: 'cut' } });
    // One brace short, but the reply hit its limit: that is a missing rest.
    const [short] = extractToolCalls('{"tool_call": {"name": "get_weather", "arguments": {"location": "Lisbon"}}', offered, 'length');
    expect(short.unreadable?.reason).toBe('cut');
    expect(extractToolCalls('{"name": "run_python", "arguments": {"code": "print(1', offered)[0]).toMatchObject({ name: 'run_python', unreadable: { reason: 'cut' } });
  });
  it('an example of the format in an answer, and a name cut in half, start nothing', () => {
    expect(extractToolCalls('Reply like this: {"tool_call": {"name": "<tool_name>", "arguments": { ... }}}', offered)).toEqual([]);
    expect(extractToolCalls('Looking. {"tool_calls": [{"name": "get_wea', offered)).toEqual([]);
    expect(extractToolCalls('{"name": "get_weather", "description": "The weather.", "parameters": {"type": "object"},}', offered)).toEqual([]);
    expect(extractToolCalls('{"tool_call": {"name": "run_python", "arguments": {"code": "print(1')).toEqual([]);
  });
});
