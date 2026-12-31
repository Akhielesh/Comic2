import { describe, expect, it } from 'vitest';
import { outlineOf } from './outline.js';

describe('outlineOf', () => {
  it('finds the answer, the sections and what each one cites, and drops the list of sources', () => {
    const brief = [
      '# Ferries', '', '## Bottom line', 'Take the morning boat [2].', '', '## Key findings', '### Price', 'It costs 14 crowns [1][2]. Children pay half [2].', '',
      '### Weather', '- Storms stop it [3, 9]', '', '**Risks & open questions**', 'Nobody says how often.', '', '## Sources', '1. [1] A page'
    ].join('\n');
    expect(outlineOf(brief, 3)).toEqual({
      answer: 'Take the morning boat [2].',
      sections: [
        { heading: 'Price', text: 'It costs 14 crowns [1][2]. Children pay half [2].', cites: [2, 1] },
        { heading: 'Weather', text: '- Storms stop it [3, 9]', cites: [3] },
        { heading: 'Risks & open questions', text: 'Nobody says how often.', cites: [] }
      ]
    });
  });

  it('reads an answer named on its own line, or the words before the first heading', () => {
    expect(outlineOf('**Bottom line:** It works [1].\n\nMore of it.\n\n## Why\nBecause.', 1).answer).toBe('It works [1].\n\nMore of it.');
    expect(outlineOf('It works.\n\n## Why\nBecause.', 1).answer).toBe('It works.');
  });

  it('leaves the answer out when the brief has none, and headings inside code alone', () => {
    const { answer, sections } = outlineOf('## One\nText\n```\n# not a heading\n```\n## Two\nMore', 0);
    expect(answer).toBeUndefined();
    expect(sections.map((s) => s.heading)).toEqual(['One', 'Two']);
    expect(outlineOf('', 0)).toEqual({ sections: [] });
  });

  it('is bounded', () => {
    const long = Array.from({ length: 60 }, (_, i) => `## Part ${i}\n${'word '.repeat(3000)}`).join('\n');
    const { sections } = outlineOf(long, 0);
    expect(sections).toHaveLength(20);
    expect(Math.max(...sections.map((s) => s.text.length))).toBeLessThan(6010);
  });
});
