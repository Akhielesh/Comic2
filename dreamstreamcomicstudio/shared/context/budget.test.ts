import { describe, expect, it } from 'vitest';
import { answerReserve, contextBudget, correctionOf, messageTokens, pagesOf, percentFull, PICTURE_TOKENS, sumParts, textTokens, type ContextParts } from './budget';

const parts = (over: Partial<ContextParts> = {}): ContextParts => ({ instructions: 4_000, tools: 3_000, memory: 500, summary: 0, messages: 20_000, files: 0, ...over });

describe('estimates', () => {
  it('counts scripts for what they cost', () => {
    expect(textTokens('')).toBe(0);
    expect(textTokens('a'.repeat(400))).toBe(100);
    expect(textTokens('漢'.repeat(100))).toBe(100);
    expect(textTokens('한'.repeat(100))).toBe(100);
    expect(textTokens('ж'.repeat(100))).toBe(50);
  });

  it('a picture is a file of a fixed size, never the length of its data', () => {
    const size = messageTokens({ content: [{ type: 'text', text: 'Look' }, { type: 'image_url', image_url: { url: `data:image/png;base64,${'A'.repeat(900_000)}` } }] });
    expect(size).toEqual({ words: 5, files: PICTURE_TOKENS });
  });
});

describe('correctionOf', () => {
  it('learns from the provider’s own count, pictures left out of it', () => {
    const estimated = parts({ files: 2_000 });
    expect(correctionOf(estimated, sumParts(estimated))).toBeCloseTo(1);
    expect(correctionOf(estimated, 2_000 + (sumParts(estimated) - 2_000) * 1.3)).toBeCloseTo(1.3);
  });

  it('stays within bounds and ignores what says nothing', () => {
    expect(correctionOf(parts(), 10_000_000)).toBe(2);
    expect(correctionOf(parts(), 5)).toBe(0.6);
    expect(correctionOf(parts(), undefined)).toBe(1);
    expect(correctionOf(parts({ instructions: 10, tools: 0, memory: 0, messages: 20 }), 90)).toBe(1);
  });
});

describe('contextBudget', () => {
  it('keeps room for the answer and says how full the rest is', () => {
    const budget = contextBudget({ size: 128_000, parts: parts(), answerTokens: 8_000 });
    expect(budget).toMatchObject({ size: 128_000, answer: 8_000, room: 120_000, used: 27_500, left: 92_500, state: 'ok' });
    expect(budget.fraction).toBeCloseTo(0.229, 2);
  });

  it('a small model keeps a quarter for its answer', () => {
    expect(answerReserve(8_000)).toBe(2_000);
    expect(contextBudget({ size: 8_000, parts: parts() }).state).toBe('over');
  });

  it('corrects the words and not the pictures', () => {
    const budget = contextBudget({ size: 200_000, parts: parts({ files: 3_000 }), correction: 1.5 });
    expect(budget.parts.messages).toBe(30_000);
    expect(budget.parts.files).toBe(3_000);
  });

  it('is near from 80 percent and over above the room', () => {
    const at = (messages: number) => contextBudget({ size: 100_000, answerTokens: 0, parts: { instructions: 0, tools: 0, memory: 0, summary: 0, files: 0, messages } }).state;
    expect(at(79_000)).toBe('ok');
    expect(at(79_900)).toBe('near');
    expect(at(99_800)).toBe('over');
  });
});

describe('everyday words', () => {
  it('says pages', () => {
    expect(pagesOf(100)).toBe('less than a page of text');
    expect(pagesOf(650)).toBe('about a page of text');
    expect(pagesOf(4_000)).toBe('about 6 pages of text');
    expect(pagesOf(100_000)).toBe('about 150 pages of text');
    expect(pagesOf(900_000)).toBe('about 1,400 pages of text');
  });

  it('never says 0 or 100 percent when it is not so', () => {
    expect(percentFull(0)).toBe(0);
    expect(percentFull(0.001)).toBe(1);
    expect(percentFull(0.999)).toBe(99);
    expect(percentFull(1.4)).toBe(100);
  });
});
