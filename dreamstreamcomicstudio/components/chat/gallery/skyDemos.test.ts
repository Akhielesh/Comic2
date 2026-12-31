import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChatArtifact } from '../../../apiTypes';
import { summarizeTile } from '../../../shared/board/summarize';
import { nightOf } from '../../../shared/sky/night';
import type { SkyBody, SkyNight } from '../../../shared/sky/types';
import { faceOf } from '../board/tileFace';
import { SKY_SAMPLES } from './skyDemos';

afterEach(() => vi.useRealTimers());

describe('the skies in the gallery are the real ones', () => {
  it.each(Object.entries(SKY_SAMPLES))('%s stands where the sums put it', (_name, d) => {
    const again: SkyNight = nightOf(d.place, d.night.date);
    expect(again.kind).toBe(d.night.kind);
    expect(again.moon.phase).toBe(d.night.moon.phase);
    for (const [i, b] of d.night.bodies.entries()) {
      const c: SkyBody = again.bodies[i];
      expect(c.id).toBe(b.id);
      expect(c.track.ra[0]).toBeCloseTo(b.track.ra[0], 1);
      expect(c.track.dec[0]).toBeCloseTo(b.track.dec[0], 1);
      expect(c.disc).toEqual(b.disc);
      expect(Math.abs((c.set ?? 0) - (b.set ?? 0))).toBeLessThan(60_000);
    }
  });
});

describe('a small tile and the board brief say the same as the card', () => {
  const face = (data: unknown) => faceOf({ type: 'sky_tonight', data } as ChatArtifact);
  const say = (data: unknown, now: Date) => summarizeTile({ tool: 'sky_tonight', args: {}, label: '' } as never, { type: 'sky_tonight', data }, now);
  it('the best hour, and what is up in it', () => {
    vi.useFakeTimers({ now: Date.parse(SKY_SAMPLES.full.checkedAt) });
    expect(face(SKY_SAMPLES.full)).toEqual({ value: expect.stringMatching(/9:45|21:45/), caption: 'Best hour, with Saturn, Jupiter and Mars' });
    const said = say(SKY_SAMPLES.full, new Date(SKY_SAMPLES.full.checkedAt));
    expect(said?.headline).toMatch(/^The best hour is .*, with Saturn, Jupiter and Mars up$/);
    expect(said?.subject).toBe('New York');
    expect(said?.dates?.map((x) => x.label)).toContain('Quadrantids');
  });
  it('a night with no night in it', () => {
    const north = { lat: 69.65, lng: 18.96, tz: 'Europe/Oslo', label: 'Tromsø' };
    const data = { ...SKY_SAMPLES.bright, place: north, night: nightOf(north, '2027-06-21'), cloud: undefined };
    expect(face(data)).toEqual({ value: 'No night', caption: 'The Sun does not set here' });
  });
  it('a card from an older version is no reason to break', () => {
    expect(face({})).toBeNull();
    expect(say({}, new Date())).not.toBeUndefined();
  });
});
