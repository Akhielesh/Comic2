import { describe, expect, it } from 'vitest';
import { splitSettledMarkdown } from './settledMarkdown';

describe('splitSettledMarkdown', () => {
  it('settles every block but the one still being written', () => {
    expect(splitSettledMarkdown('# Title\n\nFirst.\n\nSecond is com')).toEqual({ settled: ['# Title', 'First.'], tail: 'Second is com' });
  });
  it('never splits inside a code fence, however many blank lines it holds', () => {
    const open = 'Here:\n\n```js\nconst a = 1;\n\nconst b = 2;';
    expect(splitSettledMarkdown(open)).toEqual({ settled: ['Here:'], tail: '```js\nconst a = 1;\n\nconst b = 2;' });
    expect(splitSettledMarkdown(`${open}\n\`\`\`\n\nDone`).settled).toHaveLength(2);
  });
  it('keeps a list whole, with its numbering and the paragraphs under its items', () => {
    const list = '1. One\n\n   More on one.\n\n2. Two';
    expect(splitSettledMarkdown(list)).toEqual({ settled: [], tail: list });
    expect(splitSettledMarkdown(`${list}\n\nAfter.`)).toEqual({ settled: [list], tail: 'After.' });
  });
  it('leaves the text whole when a link or footnote is defined elsewhere in it', () => {
    const ref = 'See [this][1].\n\nMore.\n\n[1]: https://example.test';
    expect(splitSettledMarkdown(ref)).toEqual({ settled: [], tail: ref });
  });
  it('loses no words: the blocks in order are the text', () => {
    const text = 'A\n\n- x\n- y\n\n> quote\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n~~~\ncode\n~~~\n\nZ';
    const { settled, tail } = splitSettledMarkdown(text);
    expect([...settled, tail].join('\n\n')).toBe(text);
  });
});
