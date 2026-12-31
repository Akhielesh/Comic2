// @vitest-environment node
// Colours are numbers beside the file's own letters: nothing of the file becomes markup, and no colour stands beside its word.
import { describe, expect, it } from 'vitest';
import { colourCode, MOST_COLOURED } from './codeColours';
import { CODE_PARTS } from './codeParts';

const parts = async (text: string, language: string): Promise<[string, string][]> => {
  const { stretches } = await colourCode(text, language);
  const out: [string, string][] = [];
  for (let i = 0; i < stretches.length; i += 3) out.push([text.slice(stretches[i], stretches[i + 1]), CODE_PARTS[stretches[i + 2]]]);
  return out;
};

describe('the colours of code', () => {
  it('names keywords, words in quotes, numbers and comments where they stand', async () => {
    const found = await parts('// Low water\nconst quay = "north"; // yes\nlet n = 12;\n', 'typescript');
    expect(found).toEqual(expect.arrayContaining([['// Low water', 'comment'], ['const', 'word'], ['"north"', 'text'], ['12', 'number']]));
  });

  it('keeps the letters of a file full of markup as letters', async () => {
    const text = '<script>alert("x")</script>\n<b onclick="go()">&amp;</b>\n';
    const { stretches } = await colourCode(text, 'xml');
    expect(stretches.length).toBeGreaterThan(0);
    for (let i = 3; i < stretches.length; i += 3) expect(stretches[i]).toBeGreaterThanOrEqual(stretches[i - 2]);
    expect(stretches[stretches.length - 2]).toBeLessThanOrEqual(text.length);
  });

  it('leaves alone what it does not know and what is too long', async () => {
    expect((await colourCode('words', 'no-such-language')).stretches).toHaveLength(0);
    expect((await colourCode('constructor', 'constructor')).stretches).toHaveLength(0);
    expect((await colourCode('a'.repeat(MOST_COLOURED + 1), 'typescript')).stretches).toHaveLength(0);
  });
});
