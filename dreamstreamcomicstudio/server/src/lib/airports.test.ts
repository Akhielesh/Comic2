import { describe, expect, it } from 'vitest';
import { airportByCode, kmBetween, nearestAirports } from './airports.js';
import { AIRPORT_ROWS } from '../data/airports.js';

const codes = (lat: number, lng: number, opts?: { country?: string; max?: number }) => nearestAirports(lat, lng, opts).map((a) => a.iata);

describe('airports', () => {
  it('knows an airport by its code, however it is written', () => {
    expect(airportByCode(' cuz ')).toMatchObject({ iata: 'CUZ', city: 'Cusco', country: 'PE', size: 'large' });
    expect(airportByCode('CDG')?.city).toBe('Paris');
    expect(airportByCode('QQQ')).toBeNull();
  });
  it('holds only whole rows with a real position', () => {
    const rows = AIRPORT_ROWS.split('\n').map((r) => r.split('|'));
    expect(rows.length).toBeGreaterThan(4000);
    const good = (r: string[]) =>
      r.length === 7 && /^[A-Z]{3}$/.test(r[0]) && !!r[1] && /^[A-Z]{2}$/.test(r[3]) && Math.abs(Number(r[4])) <= 90 && Math.abs(Number(r[5])) <= 180 && /^[LMS]$/.test(r[6]);
    expect(rows.filter((r) => !good(r))).toEqual([]);
    expect(new Set(rows.map((r) => r[0])).size).toBe(rows.length);
  });
  it('finds the airports people use for a place, not just the closest runway', () => {
    expect(codes(-13.517, -71.978, { country: 'PE' })[0]).toBe('CUZ');
    // Aguas Calientes has no airport of its own.
    expect(nearestAirports(-13.155, -72.525, { country: 'PE' })[0]).toMatchObject({ iata: 'CUZ', km: 76 });
    expect(codes(38.846, -77.306, { country: 'US' }).sort()).toEqual(['BWI', 'DCA', 'IAD']);
  });
  it.each([
    ['Chicago', 41.88, -87.63, 'ORD'], ['Paris', 48.857, 2.352, 'CDG'], ['Milan', 45.464, 9.19, 'MXP'], ['Osaka', 34.694, 135.502, 'KIX'],
    ['Taipei', 25.038, 121.564, 'TPE'], ['Houston', 29.76, -95.37, 'IAH'], ['Bangkok', 13.756, 100.502, 'BKK'], ['Seoul', 37.567, 126.978, 'ICN']
  ])('starts a trip from the main airport of %s', (_, lat, lng, iata) => expect(codes(lat, lng)[0]).toBe(iata));
  it('still offers the closer one', () => expect(codes(41.88, -87.63)).toContain('MDW'));
  it('prefers an airport on the same side of the border', () => {
    // Detroit is a short walk from Windsor, Canada.
    expect(codes(42.331, -83.046, { country: 'US', max: 1 })).toEqual(['DTW']);
  });
  it('looks further when there is nothing near, and says nothing for the middle of an ocean', () => {
    expect(codes(-45, -130)).toEqual([]);
    expect(codes(NaN, 3)).toEqual([]);
    // Pitcairn: the nearest scheduled flights leave from Mangareva, more than 500 km away.
    expect(nearestAirports(-25.066, -130.1)[0]).toMatchObject({ iata: 'GMR' });
  });
  it('measures a straight line across the date line', () => {
    expect(Math.round(kmBetween({ lat: 0, lng: 179.5 }, { lat: 0, lng: -179.5 }))).toBe(111);
  });
});
