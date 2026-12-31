// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { SkyTonightArtifact } from '../../../../apiTypes';
import { bodySpot, HOUR_MS, sunSpot } from '../../../../shared/sky/frame';
import { canSee, faintest, type SiteId } from '../../../../shared/sky/judge';
import { nightNow, nightOf } from '../../../../shared/sky/night';
import { STARS } from '../../../../shared/sky/stars';
import type { SkyNight, SkyPlace } from '../../../../shared/sky/types';
import { momentThere, plusDays } from '../../../../shared/sky/when';
import { starsNow, starsOfNight } from './draw';
import { facingFor, pickWords, tonightThere } from './model';

const at = (label: string, lat: number, lng: number, tz: string): SkyPlace => ({ label, lat, lng, tz });
const TROMSO = at('Tromsø', 69.6496, 18.956, 'Europe/Oslo');
const NEW_YORK = at('New York', 40.7128, -74.006, 'America/New_York');
const PLACES = [TROMSO, NEW_YORK, at('Longyearbyen', 78.2232, 15.6267, 'Arctic/Longyearbyen'), at('Sydney', -33.8688, 151.2093, 'Australia/Sydney'), at('Ushuaia', -54.8, -68.3, 'America/Argentina/Ushuaia'), at('Quito', -0.1807, -78.4678, 'America/Guayaquil')];
const text = (ms: number) => String(ms);

describe('which night it is there now', () => {
  it('stays the night before while the Sun is down, also where it does not rise at all', () => {
    const night = nightOf(TROMSO, '2026-12-30');
    expect(night.sunrise).toBeUndefined();
    const on = (time: string) => tonightThere(night, TROMSO, momentThere('2026-12-31', time, TROMSO.tz));
    expect([on('00:10'), on('01:30'), on('08:00'), on('13:00'), on('23:30')]).toEqual(['2026-12-30', '2026-12-30', '2026-12-30', '2026-12-31', '2026-12-31']);
  });
  it('is the night the server would name, at every hour of the day and through the year', () => {
    for (const place of PLACES) for (const day of ['2026-12-30', '2027-03-13', '2027-06-20', '2027-10-30']) {
      const night = nightOf(place, day);
      for (const after of [0, 1, 6]) for (let h = 0; h < 24; h += 1) {
        const now = momentThere(plusDays(day, after), `${String(h).padStart(2, '0')}:20`, place.tz);
        // A few minutes round sunrise the two may differ, and a card from last week knows last week's sunrise.
        const edge = after > 1 ? 0.8 * HOUR_MS : HOUR_MS / 12;
        if (nightNow(now - edge, place) !== nightNow(now + edge, place)) continue;
        expect([place.label, day, after, h, tonightThere(night, place, now)]).toEqual([place.label, day, after, h, nightNow(now, place)]);
      }
    }
  });
});

describe('a star that is picked', () => {
  const card = (night: SkyNight, place: SkyPlace) => ({ place, night, ahead: [], checks: [], checkedAt: '' }) as unknown as SkyTonightArtifact;
  it('is told as in sight exactly when the map draws it, wherever they look from', () => {
    for (const place of [NEW_YORK, PLACES[3]]) {
      const night = nightOf(place, '2026-12-30');
      const { stars } = starsOfNight(night.lowest.at);
      for (const site of ['city', 'suburb', 'country'] as SiteId[]) for (const ms of [night.lowest.at, night.lowest.at - 3 * HOUR_MS, night.from + HOUR_MS]) {
        const limit = faintest(sunSpot(night, place, ms).alt, bodySpot(night, place, night.moon, ms).alt, night.moon.lit, site);
        for (const { i, spot } of starsNow(stars, place, ms)) {
          const [, , mag, , name] = STARS[i];
          // At the very edge of what shows, the two may round apart.
          if (!name || canSee(mag, spot.alt, limit - 0.02) !== canSee(mag, spot.alt, limit + 0.02)) continue;
          const line = pickWords(card(night, place), night, name, ms, text, text, site)!.line;
          expect([name, site, line !== 'Not in sight at this hour.']).toEqual([name, site, canSee(mag, spot.alt, limit)]);
          if (canSee(mag, spot.alt, limit)) expect(Math.abs(facingFor(night, place, name, ms) - spot.az) % 359).toBeLessThan(1.5);
        }
      }
    }
  });
});
