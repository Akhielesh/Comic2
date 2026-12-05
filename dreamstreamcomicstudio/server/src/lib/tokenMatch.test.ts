// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { tokenMatches } from './tokenMatch.js';

const TOKEN = 'synthetic-shared-token-0123456789';

describe('tokenMatches', () => {
  it('accepts the exact token, and either of several', () => {
    expect(tokenMatches(TOKEN, [TOKEN])).toBe(true);
    expect(tokenMatches('second-token', [TOKEN, 'second-token'])).toBe(true);
  });

  it('refuses a wrong token of any length', () => {
    expect(tokenMatches('x', [TOKEN])).toBe(false);
    expect(tokenMatches(`${TOKEN}0`, [TOKEN])).toBe(false);
    expect(tokenMatches(TOKEN.slice(0, -1), [TOKEN])).toBe(false);
    expect(tokenMatches('z'.repeat(4096), [TOKEN])).toBe(false);
    expect(tokenMatches(TOKEN.toUpperCase(), [TOKEN])).toBe(false);
  });

  it('refuses multibyte input without throwing, including one as long as the token in characters', () => {
    const sameCharLength = 'é'.repeat(TOKEN.length);
    expect(() => tokenMatches(sameCharLength, [TOKEN])).not.toThrow();
    expect(tokenMatches(sameCharLength, [TOKEN])).toBe(false);
    expect(tokenMatches('🙂🙂🙂', [TOKEN])).toBe(false);
  });

  it('refuses an empty or non-string value, and anything when no token is expected', () => {
    expect(tokenMatches('', [TOKEN])).toBe(false);
    expect(tokenMatches(undefined, [TOKEN])).toBe(false);
    expect(tokenMatches([TOKEN], [TOKEN])).toBe(false);
    expect(tokenMatches(TOKEN, [])).toBe(false);
    expect(tokenMatches('', [''])).toBe(false);
  });
});
