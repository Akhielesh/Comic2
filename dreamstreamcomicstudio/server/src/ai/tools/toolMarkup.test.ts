import { describe, expect, it } from 'vitest';
import { stripSandboxLinks, stripToolMarkup } from './toolMarkup.js';

describe('stripToolMarkup', () => {
  it.each([
    ['<tool_call>\n<function=get_news>\n<parameter=query>\nNVDA\n</parameter>\n</function>\n</tool_call>', ''],
    ['Looking it up.\n<function=web_search>{"q":"x"}</function>\nDone.', 'Looking it up.\n\nDone.'],
    ['<tool_call>{"a":1}</tool_call>\n<tool_call>{"b":2}</tool_call>', ''],
    ['Before <function_calls><invoke name="x"><parameter name="q">y</parameter></invoke></function_calls> after', 'Before\n\nafter'],
    ['One line.\n<tool_call>{"name":"cut off', 'One line.'],
    ['Words.<|tool_calls_section_begin|>functions.get:0', 'Words.'],
    ['Words.<｜tool▁calls▁begin｜>function', 'Words.'],
    ['[TOOL_CALLS] [{"name":"x"}]', ''],
    ['[TOOL_CALLS]get_news{"q":"x"}', ''],
    ['<tool_calls:opensource><tool_call:opensource>run_python<arg_key:opensource>code</arg_key:opensource></tool_call:opensource></tool_calls:opensource>', ''],
    ['<tool_code>\nprint(default_api.search(query="x"))\n</tool_code>\nOne.', 'One.'],
    ['<function=get_time></function>\nIt is noon.', 'It is noon.'],
    ['Let me look.\n<tool_call>{"a":1}</tool_call>\nThe answer is 4.\n<tool_call>{"b":2}</tool_call>\nDone.', 'Let me look.\n\nThe answer is 4.\n\nDone.'],
    ['It is <tool_call><tool_call>{"a":1}</tool_call></tool_call> four', 'It is\n\nfour'],
    ['One ` here <tool_call>{"a":1}</tool_call>', 'One ` here']
  ])('%j', (text, clean) => expect(stripToolMarkup(text)).toBe(clean));

  it.each([
    'Compare <b>two</b> things: 1 < 2 and 3 > 2.',
    'Use the `<tool_call>` tag to start a call.',
    'When a model wants a tool, the reply holds a <tool_use> block with a name.\n\nThen you send a result back.',
    'Some models put [TOOL_CALLS] in front of the JSON.\n\n## What to do\n\nRead on.',
    '| Tag | Model |\n| --- | --- |\n| <tool_call> | one |\n| <function=name> form | another |',
    'It goes within <tool_call></tool_call> tags.',
    'Two ticks: ``<tool_call>{"a":1}`` stay.',
    'An example:\n\n```xml\n<tool_call>{"name":"x"}</tool_call>\n```\n\nThat is all.',
    ''
  ])('leaves %j', (text) => expect(stripToolMarkup(text)).toBe(text));
});

describe('stripSandboxLinks', () => {
  it('keeps real links and code as they are', () => {
    const text = 'Open [the guide](https://example.com/output/x) or [a page](/settings).\n\n```md\n[x](/output/x.png)\n```';
    expect(stripSandboxLinks(text)).toBe(text);
  });
  it('knows the other names of the sandbox', () =>
    expect(stripSandboxLinks('[a](sandbox:/mnt/data/a.csv) [b](/tmp/b.txt) [c](file:///output/c.pdf)')).toBe('a b c'));
  it('takes a name with brackets whole, and a picture away', () =>
    expect(stripSandboxLinks('See [the chart](/output/chart(1).png)![p](/output/p.png).')).toBe('See the chart.'));
});

describe('text made to be slow', () => {
  const fill = (piece: string) => piece.repeat(Math.ceil(200_000 / piece.length)).slice(0, 200_000);
  /** The best of three: another program on the machine is not what is measured. */
  const took = (run: () => unknown): number =>
    Math.min(...[1, 2, 3].map(() => {
      const from = performance.now();
      run();
      return performance.now() - from;
    }));

  it.each(['<tool_call>', '<tool_call>{', '<tool_call>{</tool_call>', '<tool_call ', '<a:', '<function=x>', '[TOOL_CALLS]', '<|tool_calls', '`', '`<tool_call>{', '```\n', '<', '\n', 'a'])(
    '200 KB of %j is read in under 200 ms',
    (piece) => {
      expect(took(() => stripToolMarkup(fill(piece)))).toBeLessThan(200);
      expect(took(() => stripToolMarkup(`\`\`\`\n${fill(piece)}`))).toBeLessThan(200);
    }
  );
  it.each(['[', '[a](', '[a](/output/', '[a](/output/x)', '](/output/', '(', '```\n', 'a'])('200 KB of links like %j too', (piece) =>
    expect(took(() => stripSandboxLinks(`[a](/output/b) ${fill(piece)}`))).toBeLessThan(200));
});
