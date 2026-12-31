import { describe, expect, it } from 'vitest';
import { START_FEELS, START_KINDS, START_LENGTHS, formatOfLine } from '../../../../shared/comic/startLines';
import { FEELS, KINDS, LENGTHS, feelIn, framesFor, kindIn, widthsFor } from './kinds';

describe('the ways to tell a comic', () => {
  it('are the ones New comic offers, in its words', () => {
    expect(KINDS.map(({ kind, label, line, rtl }) => ({ kind, label, line, rtl }))).toEqual(START_KINDS.map(({ kind, label, line, rtl }) => ({ kind, label, line, rtl })));
    expect(KINDS.map((k) => k.page.join(':'))).toEqual(START_KINDS.map((k) => k.aspect));
    expect(LENGTHS).toEqual(START_LENGTHS);
    expect(FEELS).toEqual(START_FEELS.map((f) => f.label));
  });

  it('reads the idea’s own words as New comic will', () => {
    for (const words of ['Storybook', 'picture book', 'Webtoon', 'a short Manga', 'Comic strip', 'Comic book', 'Graphic novel', 'Poster', '']) expect(kindIn(words) ?? undefined, words).toBe(formatOfLine(`Format: ${words}`).kind);
    for (const k of KINDS) expect(kindIn(k.label)).toBe(k.kind);
    expect(feelIn(' cozy ')).toBe('Cozy');
    expect(feelIn('bittersweet')).toBeNull();
  });

  it('lays the parts on one page without a gap, and manga from the right', () => {
    for (const { kind } of KINDS) for (let n = 1; n <= 6; n++) {
      const frames = framesFor(kind, n);
      expect(frames).toHaveLength(kind === 'strip' ? Math.min(4, n) : n);
      expect(frames.reduce((s, [, , w, h]) => s + w * h, 0)).toBeCloseTo(1);
      expect(frames.every(([x, y, w, h]) => x > -0.001 && y > -0.001 && x + w < 1.001 && y + h < 1.001)).toBe(true);
    }
    expect(framesFor('comic', 4)[0][0]).toBe(0);
    expect(framesFor('manga', 4)[0][0]).toBeCloseTo(0.4);
  });

  it('fills every row of the card, whatever the number of parts', () => {
    for (const { kind } of KINDS) for (let n = 1; n <= 6; n++) {
      const widths = widthsFor(kind, n);
      expect(widths).toHaveLength(n);
      let row = 0;
      for (const w of widths) {
        row += w;
        expect(row, `${kind} ${n}`).toBeLessThanOrEqual(60);
        if (row === 60) row = 0;
      }
      expect(row, `${kind} ${n}`).toBe(0);
    }
  });
});
