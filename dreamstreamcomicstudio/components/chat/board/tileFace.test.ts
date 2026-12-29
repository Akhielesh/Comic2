import { describe, expect, it } from 'vitest';
import type { ChatArtifact } from '../../../apiTypes';
import { changeBetween, faceOf, sinceWords } from './tileFace';

const quote = (price: number) => ({ type: 'stock_quote', data: { symbol: 'AAA', price, currency: 'USD', previousClose: 100 } }) as unknown as ChatArtifact;
const at = '2026-11-26T09:12:00.000Z';
const now = new Date('2026-11-26T10:00:00.000Z');

describe('what moved since the last look', () => {
  it('names the change of a price', () => {
    const change = changeBetween({ artifact: quote(100), asOf: at }, quote(101.2), now);
    expect(change?.text).toMatch(/^Up 1\.2% since /);
  });
  it('says nothing when the price stayed', () => {
    expect(changeBetween({ artifact: quote(100), asOf: at }, quote(100), now)).toBeNull();
  });
  it('has no face for a card it does not know', () => {
    expect(faceOf({ type: 'quiz', data: {} } as unknown as ChatArtifact)).toBeNull();
  });
  it('gives the day for a reading that is not from today', () => {
    expect(sinceWords('2026-11-20T09:12:00.000Z', now)).not.toBe(sinceWords(at, now));
  });
});
