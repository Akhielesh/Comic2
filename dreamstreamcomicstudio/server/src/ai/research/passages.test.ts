import { describe, expect, it } from 'vitest';
import { relevantPassage } from './passages.js';

const filler = Array.from({ length: 12 }, (_, i) => `Paragraph ${'abcdefghijkl'[i]} talks about the garden, the weather and the people who came by to say hello that day.`);

describe('relevantPassage', () => {
  it('finds the part that answers, not the first lines', () => {
    const page = [...filler, 'The ferry fare rose to 14 crowns on 1 March, the first rise in six years.', ...filler].join('\n');
    const out = relevantPassage(page, 'How much is the ferry fare?', 300);
    expect(out).toContain('14 crowns');
    expect(out.length).toBeLessThanOrEqual(300);
  });

  it('keeps the page’s order and marks a gap', () => {
    const page = ['The ferry fare was 11 crowns before the change.', ...filler, 'The ferry fare is 14 crowns now, says the operator.'].join('\n');
    const out = relevantPassage(page, 'ferry fare', 300);
    expect(out.indexOf('11 crowns')).toBeLessThan(out.indexOf('14 crowns'));
    expect(out).toContain(' … ');
  });

  it('gives a short page whole, and the start of one that never names the subject', () => {
    expect(relevantPassage('A short page.', 'ferry fare')).toBe('A short page.');
    const page = filler.join('\n');
    expect(relevantPassage(page, 'ferry fare', 200)).toBe(page.slice(0, 200));
  });
});
