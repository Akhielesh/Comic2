// One line for figures shown together must be as careful as the least fresh of them.
import { describe, expect, it } from 'vitest';
import type { DataStamp } from '../apiTypes';
import { stampTogether } from './dataStamp';

const live: DataStamp = { source: 'One', at: '2026-12-29T20:00:00.000Z', timing: 'live' };

describe('one stamp for several figures', () => {
  it('never says live when one of them is not, and gives the time of the oldest', () => {
    const late: DataStamp = { source: 'One', at: '2026-12-29T19:40:00.000Z', timing: 'delayed', delayMin: 20 };
    const later: DataStamp = { source: 'One', at: '2026-12-29T19:45:00.000Z', timing: 'delayed', delayMin: 15 };
    expect(stampTogether([live, later, late])).toMatchObject({ source: 'One', timing: 'delayed', delayMin: 20, at: late.at });
    expect(stampTogether([live, { source: 'One', at: '2026-12-28T21:00:00.000Z', timing: 'kept' }])?.timing).toBe('kept');
  });

  it('names every source once, and links only a page they share', () => {
    expect(stampTogether([live, { source: 'Two', timing: 'live' }, { source: 'Three', timing: 'live' }, live])?.source).toBe('One, Two and Three');
    const url = 'https://example.com/prices';
    expect(stampTogether([{ ...live, url }, { ...live, url }])?.url).toBe(url);
    expect(stampTogether([{ ...live, url }, { ...live, url: `${url}/2` }])).not.toHaveProperty('url');
  });

  it('says nothing without a stamp', () => {
    expect(stampTogether([undefined, undefined])).toBeUndefined();
    expect(stampTogether([undefined, live])).toBe(live);
  });
});
