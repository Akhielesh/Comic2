import { describe, expect, it } from 'vitest';
import { healthWords } from './SystemDashboard';

describe('healthWords', () => {
  const t = { id: 'x', label: 'X', ok: true };
  it('says what is known, and never "undefined ms"', () => {
    expect(healthWords({ ...t, idle: true })).toBe('Not asked yet');
    expect(healthWords({ ...t, lastOkAt: new Date().toISOString() })).toBe('Answered just now');
    expect(healthWords({ ...t, latencyMs: 40 })).toBe('40 ms');
    expect(healthWords(t)).toBe('Answers');
    expect(healthWords({ ...t, ok: false, error: 'Its share for today is used up' })).toBe('Its share for today is used up');
  });
});
