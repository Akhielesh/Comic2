// @vitest-environment node
//
// The looks of a deck: every pair of ink and paper reads at the size it is used at, chart colours can be told from
// their paper and from each other, and a subject gets the look that suits it.
import { describe, expect, it } from 'vitest';
import { LOOKS, LOOK_IDS, lookFor, mixInk, type Paper } from './index.js';

const light = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string): number => {
  const [x, y] = [light(a), light(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

describe.each(LOOK_IDS)('the look %s', (id) => {
  const look = LOOKS[id];
  const papers: [string, Paper][] = [['page', look.page], ['cover', look.cover]];

  it('its words read on its papers', () => {
    for (const [name, p] of papers) {
      expect(contrast(p.ink, p.bg), `${name} ink`).toBeGreaterThanOrEqual(7);
      expect(contrast(p.soft, p.bg), `${name} soft`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.accentInk, p.bg), `${name} accent words`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.onAccent, p.accent), `${name} on accent`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.ink, p.panel), `${name} ink on panel`).toBeGreaterThanOrEqual(7);
      expect(contrast(p.soft, p.panel), `${name} soft on panel`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('its chart colours stand out from the page and from each other', () => {
    look.series.forEach((a, i) => {
      expect(contrast(a, look.page.bg), a).toBeGreaterThanOrEqual(3);
      expect(look.series.indexOf(a)).toBe(i);
    });
  });
});

describe('choosing a look', () => {
  it('follows the subject, and is the plain one when the words say nothing', () => {
    expect(lookFor('A lesson about fractions for the class')).toBe('classroom');
    expect(lookFor('How forests hold the soil')).toBe('field');
    expect(lookFor('Quarterly budget and revenue report')).toBe('ledger');
    expect(lookFor('Moving our servers to the cloud without losing data')).toBe('midnight');
    expect(lookFor('')).toBe('studio');
  });

  it('mixes two inks by a part', () => {
    expect(mixInk('#000000', '#FFFFFF', 0.5)).toBe('#808080');
    expect(mixInk('#102030', '#FFFFFF', 0)).toBe('#102030');
  });
});
