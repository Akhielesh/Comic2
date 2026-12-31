import { describe, expect, it } from 'vitest';
import { bearing, besidePins, compassWord, distanceKm, formatKm, greatCircle, inOnePiece, isPlace, middleOf, nearLng, pathKm, sliceLine } from './geo';

const lisbon = { lat: 38.72, lng: -9.14 };
const chicago = { lat: 41.98, lng: -87.9 };
const tokyo = { lat: 35.68, lng: 139.69 };

describe('distances', () => {
  it('measures over the ground', () => {
    expect(distanceKm(lisbon, { lat: 41.15, lng: -8.61 })).toBeGreaterThan(270);
    expect(distanceKm(lisbon, { lat: 41.15, lng: -8.61 })).toBeLessThan(280);
    expect(pathKm([lisbon])).toBe(0);
  });
  it('is written the way a person says it', () => {
    expect(formatKm(0.164)).toBe('160 m');
    expect(formatKm(0.002)).toBe('10 m');
    expect(formatKm(0.999)).toBe('1 km');
    expect(formatKm(7.42)).toBe('7.4 km');
    expect(formatKm(336.4)).toBe('336 km');
    expect(formatKm(Number.NaN)).toBe('unknown');
  });
});

describe('a place from outside', () => {
  it('is used only when it is one', () => {
    expect(isPlace(lisbon)).toBe(true);
    for (const bad of [null, undefined, {}, { lat: '38', lng: 9 }, { lat: Number.NaN, lng: 9 }, { lat: 91, lng: 0 }, { lat: 0, lng: 200 }]) expect(isPlace(bad as never)).toBe(false);
  });
});

describe('a flight', () => {
  it('takes the shortest way over the globe: north of both ends between two northern cities', () => {
    const way = greatCircle(chicago, lisbon);
    expect(way[0].lat).toBeCloseTo(chicago.lat);
    expect(way.at(-1)!.lng).toBeCloseTo(lisbon.lng);
    expect(Math.max(...way.map((p) => p.lat))).toBeGreaterThan(45);
  });
  it('crosses the date line in one piece', () => {
    const way = greatCircle(chicago, tokyo);
    for (let i = 1; i < way.length; i += 1) expect(Math.abs(way[i].lng - way[i - 1].lng)).toBeLessThan(30);
    expect(way.at(-1)!.lng).toBeCloseTo(tokyo.lng - 360);
  });
  it('between a place and itself is a point, not nonsense', () => {
    expect(greatCircle(lisbon, lisbon).every((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))).toBe(true);
  });
  it('writes a longitude on the near side of the world', () => {
    expect(nearLng(139.69, -87.9)).toBeCloseTo(-220.31);
    expect(nearLng(-9, -87)).toBe(-9);
  });
});

describe('a line over the date line', () => {
  const auckland = { lat: -37.01, lng: 174.79 };
  const santiago = { lat: -33.39, lng: -70.79 };
  it('goes the short way in both directions, also without a curve', () => {
    expect(inOnePiece([auckland, santiago]).map((p) => p.lng)).toEqual([174.79, 289.21]);
    expect(inOnePiece([santiago, auckland]).map((p) => p.lng)).toEqual([-70.79, 174.79 - 360]);
    const near = [lisbon, chicago];
    expect(inOnePiece(near)).toBe(near);
  });
  it('is drawn where its pins are: from both ends when they stand on two sides of the map', () => {
    // The map stands around Auckland, so Santiago and Lima are drawn at 289 and 283 degrees.
    const on = besidePins([santiago, { lat: -12.02, lng: -77.11 }], auckland.lng);
    expect(on).toHaveLength(1);
    expect(on[0].map((p) => Math.round(p.lng))).toEqual([289, 283]);
    expect(besidePins([auckland, santiago], auckland.lng)).toHaveLength(1);
    const both = besidePins(greatCircle(tokyo, chicago), 0);
    expect(both.map((w) => [Math.round(w[0].lng), Math.round(w.at(-1)!.lng)])).toEqual([[140, 272], [-220, -88]]);
    expect(besidePins([], 0)).toEqual([]);
  });
});

describe('drawing a line in', () => {
  const line = [{ lat: 0, lng: 0 }, { lat: 0, lng: 10 }, { lat: 0, lng: 20 }];
  it('shows the first part by length', () => {
    expect(sliceLine(line, 0.25)).toEqual([{ lat: 0, lng: 0 }, { lat: 0, lng: 5 }]);
    expect(sliceLine(line, 1)).toEqual(line);
  });
  it('finds the middle for its label', () => {
    expect(middleOf(line)).toEqual({ lat: 0, lng: 10 });
    expect(middleOf([])).toBeNull();
  });
});

it('says which way a place is', () => {
  expect(compassWord(bearing(lisbon, { lat: 41.15, lng: -8.61 }))).toBe('north');
  expect(compassWord(bearing(lisbon, { lat: 38.72, lng: -12 }))).toBe('west');
  expect(compassWord(359)).toBe('north');
});
