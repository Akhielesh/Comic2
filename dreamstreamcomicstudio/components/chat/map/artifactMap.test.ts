import { describe, expect, it } from 'vitest';
import type { MapArtifact } from '../../../apiTypes';
import { artifactMap, artifactPins, commonEnd, readLabel } from './artifactMap';

const eiffel = { lat: 48.8584, lng: 2.2945 };
const louvre = { lat: 48.8606, lng: 2.3376 };
const sacre = { lat: 48.8867, lng: 2.3431 };

it('reads the number of a stop out of its label', () => {
  expect(readLabel('2. Louvre')).toEqual({ n: '2', name: 'Louvre' });
  expect(readLabel('12: Pier')).toEqual({ n: '12', name: 'Pier' });
  expect(readLabel('221B Baker Street')).toEqual({ name: '221B Baker Street' });
  expect(readLabel('5')).toEqual({ name: '5' });
});

it('finds what several names end in, and leaves each a name of its own', () => {
  expect(commonEnd(['Eiffel Tower, Paris', 'Louvre, Paris'])).toEqual(['Paris']);
  expect(commonEnd(['Paris', 'Paris'])).toEqual([]);
  expect(commonEnd(['Eiffel Tower, Paris'])).toEqual([]);
});

describe('a map from a tool', () => {
  it('says the area once and writes short names on the pins', () => {
    const map = artifactMap({ markers: [{ ...eiffel, label: 'Eiffel Tower, Paris' }, { ...louvre, label: 'Louvre, Paris' }, { ...sacre, label: 'Sacré-Cœur, Paris' }] });
    expect(map.places.map((p) => p.name)).toEqual(['Eiffel Tower', 'Louvre', 'Sacré-Cœur']);
    expect(map.area).toBe('Paris');
    expect(map.far).toMatch(/^All within [\d.]+ km of each other$/);
  });
  it('takes the area from the addresses when the names do not say it, without postcodes', () => {
    const map = artifactMap({ markers: [{ ...eiffel, label: 'Eiffel Tower', description: '5, Avenue Anatole France, Paris, Île-de-France, 75007, France' }, { ...louvre, label: 'Louvre', description: 'Rue de Rivoli, Paris, Île-de-France, 75007, France' }] });
    expect(map.area).toBe('Paris, France');
    expect(map.far).toMatch(/apart in a straight line$/);
  });
  it('never gives a travel time nobody measured', () => {
    const data: MapArtifact = { markers: [{ ...eiffel, label: '1. Eiffel Tower' }, { ...louvre, label: '2. Louvre' }, { ...sacre, label: '3. Sacré-Cœur' }], route: [eiffel, louvre, sacre], routeInfo: { mode: 'walk' } };
    const map = artifactMap(data);
    expect(map.far).toMatch(/^6 km in a straight line from stop to stop$|^6\.\d km in a straight line from stop to stop$/);
    expect(map.far).not.toMatch(/min|h /);
    expect(map.lines[0].dashed).toBe(true);
    expect(map.places[1].before?.name).toBe('Eiffel Tower');
    // What a router did measure is passed on.
    expect(artifactMap({ ...data, routeInfo: { mode: 'drive', durationMin: 35, distanceKm: 7.4 } }).far).toBe('About 35 min by car, 7.4 km');
  });
  it('draws a real road solid', () => {
    const map = artifactMap({ markers: [{ ...eiffel, label: 'A' }, { ...louvre, label: 'B' }], route: [eiffel, { lat: 48.86, lng: 2.31 }, louvre] });
    expect(map.lines[0].dashed).toBe(false);
    expect(map.far).toMatch(/along the route$/);
  });
  it('leaves out what is not a place and colours that are not colours', () => {
    const map = artifactMap({ markers: [{ lat: Number.NaN, lng: 1, label: 'Nowhere' }, { ...eiffel, label: 'Eiffel Tower', color: 'url(https://example.com/x)' }] });
    expect(map.places).toHaveLength(1);
    expect(map.places[0].colour).toBeUndefined();
  });
  it('makes a legend of the days, or of the kinds, but not of one thing', () => {
    const day = artifactMap({ markers: [{ ...eiffel, label: '1. A', color: '#3b82f6' }, { ...louvre, label: '2. B', color: '#3b82f6' }, { ...sacre, label: '1. C', color: '#10b981' }], segments: [{ points: [eiffel, louvre], label: 'Day 1', color: '#3b82f6' }, { points: [louvre, sacre], label: 'Day 2', color: '#10b981' }, { points: [eiffel, sacre], arc: true }] });
    expect(day.legend.map((l) => [l.label, l.count])).toEqual([['Day 1', 2], ['Day 2', 2]]);
    const pins = artifactPins(day, day.legend[0]);
    expect(pins.map((p) => p.look)).toEqual([undefined, undefined, 'dot']);
    const kinds = artifactMap({ markers: [{ ...eiffel, label: 'A', category: 'cafe' }, { ...louvre, label: 'B', category: 'cafe' }, { ...sacre, label: 'C', category: 'bar' }, { lat: 48.85, lng: 2.35, label: 'D', category: 'cafe' }] });
    expect(kinds.legend.map((l) => [l.label, l.count])).toEqual([['Cafés', 3], ['Bars', 1]]);
    expect(artifactMap({ markers: [{ ...eiffel, label: 'A', category: 'cafe' }] }).legend).toEqual([]);
  });
  it('keeps the same key for the same place when other data around it changes', () => {
    const a = artifactMap({ markers: [{ ...eiffel, label: 'Eiffel Tower' }, { ...louvre, label: 'Louvre' }] });
    const b = artifactMap({ markers: [{ ...louvre, label: 'Louvre', description: 'Now with a note' }] });
    expect(b.places[0].key).toBe(a.places[1].key);
  });
});

it('in a list, leaves out of an address what every address repeats', () => {
  const map = artifactMap({ markers: [{ ...eiffel, label: 'Eiffel Tower', description: 'Tour Eiffel, 5, Avenue Anatole France, Paris, 75007, France' }, { ...louvre, label: 'Louvre', description: 'Louvre, Rue de Rivoli, Paris, 75001, France' }] });
  expect(map.places.map((p) => p.where)).toEqual(['Tour Eiffel, 5, Avenue Anatole France, 75007', 'Rue de Rivoli, 75001']);
  expect(map.places[0].said).toContain('Paris, 75007, France');
  // A note that is not an address stays as it is.
  expect(artifactMap({ markers: [{ ...eiffel, label: 'A', description: 'Start' }, { ...louvre, label: 'B', description: 'Afternoon' }] }).places[0].where).toBeUndefined();
});

describe('a way over the date line', () => {
  const cities = {
    tokyo: { lat: 35.55, lng: 139.78 }, losAngeles: { lat: 33.94, lng: -118.41 },
    auckland: { lat: -37.01, lng: 174.79 }, santiago: { lat: -33.39, lng: -70.79 }
  };
  const ways: [keyof typeof cities, keyof typeof cities][] = [['tokyo', 'losAngeles'], ['losAngeles', 'tokyo'], ['auckland', 'santiago'], ['santiago', 'auckland']];
  const steps = (points: readonly { lng: number }[]) => points.slice(1).map((p, i) => p.lng - points[i].lng);
  const wide = (points: readonly { lng: number }[]) => Math.max(...points.map((p) => p.lng)) - Math.min(...points.map((p) => p.lng));
  it.each(ways)('from %s to %s goes the short way over the Pacific, as a flight, a leg or a route', (from, to) => {
    const [a, b] = [cities[from], cities[to]];
    const markers = [{ ...a, label: from }, { ...b, label: to }];
    for (const data of [{ markers, segments: [{ points: [a, b], arc: true }] }, { markers, segments: [{ points: [a, b] }] }, { markers, route: [a, b] }] as MapArtifact[]) {
      const map = artifactMap(data);
      const line = map.lines[0].points;
      expect(line[0].lng).toBeCloseTo(a.lng);
      // Eastwards from Asia and from New Zealand, westwards from the Americas, and never back.
      expect(steps(line).every((d) => (a.lng > 0 ? d > 0 : d < 0))).toBe(true);
      expect(wide(line)).toBeLessThan(125);
      // The first view holds the ocean between them, not the whole world.
      expect(wide(map.points)).toBeLessThan(125);
    }
  });
  it('keeps both ends of a leg over the date line lit when that leg is picked', () => {
    const { tokyo, losAngeles, auckland } = cities;
    const map = artifactMap({ markers: [{ ...losAngeles, label: 'Los Angeles' }, { ...tokyo, label: 'Tokyo' }, { ...auckland, label: 'Auckland' }], segments: [{ points: [losAngeles, tokyo], arc: true, label: 'Out' }, { points: [tokyo, auckland], arc: true, label: 'On' }] });
    expect(artifactPins(map, map.legend[0]).map((p) => p.look)).toEqual([undefined, undefined, 'dot']);
  });
});
