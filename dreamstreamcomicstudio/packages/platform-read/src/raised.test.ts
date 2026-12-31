import { describe, expect, it } from 'vitest';
import { shiftedText } from './raised.js';

describe('raised and lowered figures', () => {
  it('have signs of their own', () => {
    expect(['23', '-19', '3', '1,2', 'n+1', 'T', 'a', '\u22122'].map((t) => shiftedText(t, 'up'))).toEqual(['²³', '⁻¹⁹', '³', '¹,²', 'ⁿ⁺¹', 'ᵀ', 'ᵃ', '⁻²']);
    expect(['2', '10', 'i', 'i+1'].map((t) => shiftedText(t, 'down'))).toEqual(['₂', '₁₀', 'ᵢ', 'ᵢ₊₁']);
  });
  it('stay as they are when they are words, long, or have no sign', () => {
    for (const t of ['th', 'st', 'TM', 'er', 'q', '\u03c0', '[3]', '*', ' ', '1234567890 1234567890']) expect(shiftedText(t, 'up')).toBe(t);
    expect(shiftedText('max', 'down')).toBe('max');
  });
  it('are as long as before, and plain again once folded', () => {
    const all = '0123456789+-=()abcdefghijklmnoprstuvwxyzABDEGHIJKLMNOPRTUVW';
    for (const c of all) {
      for (const shift of ['up', 'down'] as const) {
        const said = shiftedText(`${c}1`, shift);
        expect(said).toHaveLength(2);
        expect(said.normalize('NFKD').replace(/\u2212/g, '-')).toBe(`${c}1`);
      }
    }
  });
});
