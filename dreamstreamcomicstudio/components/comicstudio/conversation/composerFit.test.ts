import { describe, expect, it } from 'vitest';
import { ROOMY_PX, composerRoomy } from './composerFit';

describe('composerRoomy: the composer goes by its own width', () => {
  it('before the first measure, a phone stands in for tight and anything else for roomy', () => {
    expect(composerRoomy(0, true)).toBe(false);
    expect(composerRoomy(0, false)).toBe(true);
  });

  it('measured, the cut is the width alone: a narrow column on a laptop is as tight as a phone', () => {
    expect(ROOMY_PX).toBe(400);
    for (const phone of [true, false]) {
      expect(composerRoomy(387, phone)).toBe(false);
      expect(composerRoomy(400, phone)).toBe(true);
    }
  });
});
