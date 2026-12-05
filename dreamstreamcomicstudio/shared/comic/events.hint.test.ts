import { describe, expect, it } from 'vitest';
import { hintPageId, normalizeStudioHint } from './events.js';

describe('normalizeStudioHint', () => {
  it('keeps a well-formed hint', () => {
    expect(normalizeStudioHint({ surface: 'phone', input: 'touch', viewing: 'chat' })).toEqual({ surface: 'phone', input: 'touch', viewing: 'chat' });
    expect(normalizeStudioHint({ surface: 'desktop', input: 'voice', viewing: 'page:pg_ab12', voice: 'simple', fixed: 3 })).toEqual({
      surface: 'desktop',
      input: 'voice',
      viewing: 'page:pg_ab12',
      voice: 'simple',
      fixed: 3
    });
  });

  it.each([
    null,
    undefined,
    'phone',
    42,
    [],
    {},
    { surface: 'watch', input: 'touch', viewing: 'chat' },
    { surface: 'phone', input: 'keyboard', viewing: 'chat' },
    { surface: 'phone', input: 'touch', viewing: 'settings' },
    { surface: 'phone', input: 'touch', viewing: 'page:' },
    { surface: 'phone', input: 'touch', viewing: 'page:../../etc' },
    { surface: 'phone', input: 'touch', viewing: `page:${'x'.repeat(65)}` },
    { surface: 'phone', input: 'touch' },
    { input: 'touch', viewing: 'chat' }
  ])('rejects junk: %j', (raw) => {
    expect(normalizeStudioHint(raw)).toBeUndefined();
  });

  it('drops optional fields that do not read, keeping the rest', () => {
    expect(normalizeStudioHint({ surface: 'tablet', input: 'pen', viewing: 'board', voice: 'young', fixed: 201 })).toEqual({ surface: 'tablet', input: 'pen', viewing: 'board' });
    expect(normalizeStudioHint({ surface: 'tablet', input: 'pen', viewing: 'board', voice: 'loud', fixed: -1 })).toEqual({ surface: 'tablet', input: 'pen', viewing: 'board' });
    expect(normalizeStudioHint({ surface: 'tablet', input: 'pen', viewing: 'board', fixed: 1.5 })).toEqual({ surface: 'tablet', input: 'pen', viewing: 'board' });
    // Unknown keys (a user agent, a device id) are never carried.
    expect(normalizeStudioHint({ surface: 'phone', input: 'touch', viewing: 'reader', userAgent: 'x', device: 'y' })).toEqual({ surface: 'phone', input: 'touch', viewing: 'reader' });
  });

  it('hintPageId reads page:<id> only', () => {
    expect(hintPageId({ surface: 'phone', input: 'touch', viewing: 'page:pg_1' })).toBe('pg_1');
    expect(hintPageId({ surface: 'phone', input: 'touch', viewing: 'board' })).toBeUndefined();
    expect(hintPageId(undefined)).toBeUndefined();
  });
});
