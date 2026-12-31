// @vitest-environment node
// Tool arguments as models really write them. Complete but invalid JSON is put right without changing what it says;
// anything that stops part-way is never guessed at, and an inner object is never taken for the arguments.
import { describe, expect, it } from 'vitest';
import { readToolArguments, tidyScript, unreadableArgumentsResult } from './repairToolArgs.js';

const BS = '\\';

describe('complete, but not valid JSON', () => {
  it.each([
    ['a real line break in a script', '{"code": "print(1)\nprint(2)"}', { code: 'print(1)\nprint(2)' }],
    ['a real tab', '{"code": "if x:\n\tprint(x)"}', { code: 'if x:\n\tprint(x)' }],
    ['a regex backslash', `{"code": "re.findall('${BS}d+${BS}s', t)"}`, { code: `re.findall('${BS}d+${BS}s', t)` }],
    ['a Windows path (not a unicode escape)', `{"path": "C:${BS}users${BS}ana"}`, { path: `C:${BS}users${BS}ana` }],
    ['the last brace forgotten', '{"code": "print(1)"', { code: 'print(1)' }],
    ['the last brace forgotten after a list', '{"rows": [{"a": 1}, {"a": 2}]', { rows: [{ a: 1 }, { a: 2 }] }],
    ['a trailing comma and a real line break', '{"code": "print(1)\n",\n}', { code: 'print(1)\n' }],
    ['a trailing comma after a list', '{"title":"T","rows":[{"a":1},{"a":2}],}', { title: 'T', rows: [{ a: 1 }, { a: 2 }] }],
    ['a fence and a word before it', 'Here:\n{"q": "x"}\n```', { q: 'x' }],
    ['the object written as a string', JSON.stringify(JSON.stringify({ code: 'print(1)' })), { code: 'print(1)' }]
  ])('%s', (_name, raw, args) => {
    expect(readToolArguments(raw)).toEqual({ args, recovered: true, malformed: false });
  });

  it('nothing inside a string changes: a comma before a bracket, a fence, a brace', () => {
    const code = 'x = [1, 2, ]\ny = {"a": 1, }\n# ```json\nprint("}")';
    expect(readToolArguments(`{"code": ${JSON.stringify(code)},}`).args).toEqual({ code });
    const page = '# Notes\n```json\n{"a": 1}\n```\nEnd';
    expect(readToolArguments('```json\n' + JSON.stringify({ markdown: page }).replace(/}$/, ',}') + '\n```').args).toEqual({ markdown: page });
  });

  it('valid escapes stay what they are', () => {
    const args = { t: 'quote " slash / back \\ tab \t e\u0301 \u20ac' };
    expect(readToolArguments(JSON.stringify(args).replace(/}$/, ',}')).args).toEqual(args);
    expect(readToolArguments(`{"t": "${BS}u20ac",}`).args).toEqual({ t: '\u20ac' });
  });
});

describe('a call that stops part-way is never run', () => {
  it.each([
    ['inside a chart: not its first point', '{"type":"line","title":"GDP","series":[{"name":"A","points":[{"x":"1","y":2},{"x":"2","y":3}'],
    ['after a comma between points', '{"type":"line","series":[{"points":[{"x":"1","y":2},'],
    ['inside a script that holds an empty dict', `{"code": "x = {}${BS}nprint(x`],
    ['after a number that may go on', '{"amount": 12'],
    ['after a key', '{"code"'],
    ['after a colon', '{"code":'],
    ['a backslash at the very end', `{"code": "a${BS}`]
  ])('%s', (_name, raw) => {
    expect(readToolArguments(raw)).toMatchObject({ args: {}, recovered: false, malformed: true, reason: 'cut', chars: raw.length });
  });

  it('a missing last brace is a missing rest when the reply hit its limit or the connection dropped', () => {
    for (const finishReason of ['length', 'cut'] as const) {
      expect(readToolArguments('{"code": "print(1)"', { finishReason })).toMatchObject({ malformed: true, reason: 'cut' });
    }
    expect(readToolArguments('{"code": "print(1)"', { finishReason: 'stop' }).args).toEqual({ code: 'print(1)' });
  });

  it('a repaired call without a required argument is not run, a clean one is left to the tool', () => {
    expect(readToolArguments('{"title": "T",}', { required: ['series'] })).toMatchObject({ malformed: true, reason: 'unreadable', missing: ['series'] });
    expect(readToolArguments('{"title": "T"}', { required: ['series'] })).toEqual({ args: { title: 'T' }, recovered: false, malformed: false });
  });
});

describe('neither cut nor repairable', () => {
  it('says where reading stopped, in the text as the model wrote it', () => {
    const raw = '{"code": "print(1)\n", "note": "she said "hi" to me"}';
    const read = readToolArguments(raw);
    expect(read).toMatchObject({ malformed: true, reason: 'unreadable' });
    expect(raw.slice(read.at! - 1, read.at! + 1)).toBe('hi');
    expect(read.near).toContain('said "hi"');
  });
  it('two calls that arrived as one are not half run', () => {
    expect(readToolArguments('{"code":"print(1)"}{"code":"print(2)"}')).toMatchObject({ malformed: true, reason: 'joined' });
  });
  it('crossed brackets and plain words', () => {
    expect(readToolArguments('{"a": [1, 2}')).toMatchObject({ malformed: true, reason: 'unreadable' });
    expect(readToolArguments('not json <<<')).toMatchObject({ malformed: true, reason: 'unreadable' });
  });
});

describe('a script', () => {
  it('loses the fence around the whole of it, and keeps the ones inside', () => {
    expect(tidyScript('```python\nprint(1)\n```')).toBe('print(1)');
    const inner = 'print("""\n```\ncode\n```\n""")';
    expect(tidyScript(inner)).toBe(inner);
  });
  it('gets its word boundary back: JSON read it as a backspace', () => {
    const { args } = readToolArguments(`{"code": "re.findall(r'${BS}bcat${BS}b', t)"}`);
    expect(tidyScript(String(args.code))).toBe(`re.findall(r'${BS}bcat${BS}b', t)`);
  });
});

describe('what the model is told', () => {
  it('a cut script: how much arrived, how much fits, and never to send it in parts', () => {
    const text = unreadableArgumentsResult('run_python', readToolArguments('{"code": "print(1'), 4096);
    expect(text).toContain('stop after 17 characters');
    expect(text).toContain('about 12000 characters');
    expect(text).toMatch(/shorter script/);
    expect(text).toMatch(/Do not send it in parts/);
  });
  it('a cut chart asks for less, an unreadable one names the place, a joined one asks for two calls', () => {
    expect(unreadableArgumentsResult('render_chart', readToolArguments('{"a": [1,'))).toMatch(/fewer rows or points/);
    expect(unreadableArgumentsResult('render_chart', readToolArguments('{"t": "a "b" c"}'))).toMatch(/Reading stopped at character 11/);
    expect(unreadableArgumentsResult('x', readToolArguments('{"a":1}{"a":2}'))).toMatch(/call of its own/);
  });
});
