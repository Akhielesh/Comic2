import { describe, expect, it } from 'vitest';
import { pickWebsiteStyle, styleAskedFor, styleSheetOf, WEBSITE_STYLES } from './websiteStyles.js';

const lum = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string): number => {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};
const varsOf = (sheet: string) => Object.fromEntries([...sheet.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));

describe.each(WEBSITE_STYLES.map((s) => [s.name, s] as const))('%s', (_name, style) => {
  const v = varsOf(styleSheetOf(style));
  it('is readable', () => {
    const pairs = [['fg', 'bg'], ['muted', 'bg'], ['accent-on', 'accent']] as const;
    for (const [ink, ground] of pairs) {
      expect(v[ink], ink).toMatch(/^#[0-9a-f]{6}$/i);
      expect(contrast(v[ink], v[ground]), `${ink} on ${ground}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

it('a named look is used, and the same request always gets the same look', () => {
  expect(styleAskedFor(`a site in the ${WEBSITE_STYLES[2].name} look`)?.name).toBe(WEBSITE_STYLES[2].name);
  expect(pickWebsiteStyle('a site for a bakery').name).toBe(pickWebsiteStyle('a site for a bakery').name);
});
