import { describe, expect, it } from 'vitest';
import { lineHolds, sameName, slug } from './names.js';

describe('sameName', () => {
  it.each([
    ['Machu Picchu', 'Machu Picchu', true],
    ['the Machu Picchu ruins', 'Machu Picchu', true],
    ['Sagrada Família', 'Basilica of the Sagrada Familia', true],
    ['Uffizi', 'Uffizi Gallery', true],
    ['Tower of Belém', 'Belém Tower', true],
    ['Cusco Cathedral', 'Cathedral', true],
    ['Machu Picchu', 'Machu Picchu Mountain', false],
    ['Qorikancha', 'Qorikancha Museum', false],
    ['Louvre', 'Louvre Pyramid', false],
    ['Cathedral', 'Temple', false],
    ['San Blas', 'San Francisco', false],
    ['Church', 'Church of the Society of Jesus', false],
    ['', 'Cusco', false]
  ])('%s and %s: %s', (a, b, same) => {
    expect(sameName(a, b, ['Cusco', 'Peru'])).toBe(same);
    expect(sameName(b, a, ['Cusco', 'Peru'])).toBe(same);
  });
});

describe('lineHolds and slug', () => {
  it('needs every word of the name in one line', () => {
    expect(lineHolds('Plaza de Armas (Cusco) at night', 'Plaza de Armas')).toBe(true);
    expect(lineHolds('Plaza San Francisco', 'Plaza de Armas')).toBe(false);
    expect(lineHolds('Anything', 'the ruins')).toBe(false);
  });
  it('makes short keys', () => {
    expect(slug('Museo de Arte Precolombino (MAP)')).toBe('museo-arte-precolombino-map');
    expect(slug('東京')).toBe('東京');
    expect(slug('!!!')).toBe('place');
  });
});
