// The one same-hand pass line (style/thresholds.ts), frozen: Handmade Books and Your drawings lead judge by it alike.
import { describe, expect, it } from 'vitest';
import { HANDMADE_PASS, handmadePasses } from '../handmade/draw.js';
import { STYLE_PASS, stylePasses } from './thresholds.js';

describe('the same-hand pass line', () => {
  it('is frozen at fit ≥ 0.7 and sameHand ≥ 0.6', () => {
    expect(STYLE_PASS).toEqual({ fit: 0.7, sameHand: 0.6 });
    // Handmade Books is one caller of the same rule.
    expect(HANDMADE_PASS).toBe(STYLE_PASS);
  });

  it('passes on both, fails on either, and judges on the fit alone when the check gave no answer', () => {
    expect(stylePasses(undefined)).toBeUndefined();
    expect(stylePasses({ fit: { score: 0.7 }, sameHand: 0.6 })).toBe(true);
    expect(stylePasses({ fit: { score: 0.69 }, sameHand: 0.9 })).toBe(false);
    expect(stylePasses({ fit: { score: 0.9 }, sameHand: 0.59 })).toBe(false);
    expect(stylePasses({ fit: { score: 0.7 } })).toBe(true);
    expect(stylePasses({ fit: { score: 0.6 } })).toBe(false);
  });

  it('fitOnly (the fail-open timer won): a late sameHand miss does not count', () => {
    expect(stylePasses({ fit: { score: 0.9 }, sameHand: 0.2 }, { fitOnly: true })).toBe(true);
    expect(stylePasses({ fit: { score: 0.5 }, sameHand: 0.9 }, { fitOnly: true })).toBe(false);
  });

  it('a handmade book reads by it unchanged', () => {
    expect(handmadePasses({ fit: { score: 0.72, flags: [] }, sameHand: 0.61 })).toBe(true);
    expect(handmadePasses({ fit: { score: 0.72, flags: [] }, sameHand: 0.4 })).toBe(false);
    expect(handmadePasses({ fit: { score: 0.65, flags: ['thin_lines'] } })).toBe(false);
    expect(handmadePasses(undefined)).toBeUndefined();
  });
});
