import { describe, expect, it } from 'vitest';
import { figurePaths, frameOf, GROUND, MILKY_WAY, nearest, onPaper, placeLabels, ringOf, starPaths, starsNow, starsOfNight, stepAround, textWidth, toPlot, turnedBy } from './draw';

const at = Date.parse('2026-12-31T02:45:00Z');
const NEW_YORK = { label: 'New York', lat: 40.7128, lng: -74.006, tz: 'America/New_York' };

describe('where things go on the sky plot', () => {
  it('held over the head: the way faced at the foot, east on the left when facing south', () => {
    const f = frameOf('whole', 300, 300, 180);
    const [south, north, east, top] = [toPlot(f, { alt: 0, az: 180 })!, toPlot(f, { alt: 0, az: 0 })!, toPlot(f, { alt: 0, az: 90 })!, toPlot(f, { alt: 90, az: 12 })!];
    expect(south.y).toBeCloseTo(150 + f.r, 5);
    expect(north.y).toBeCloseTo(150 - f.r, 5);
    expect(east.x).toBeCloseTo(150 - f.r, 5);
    expect([top.x, top.y].map((n) => Math.round(n))).toEqual([150, 150]);
    // Half way up is inside half way in, as a disc held overhead has it.
    expect(150 - toPlot(f, { alt: 45, az: 0 })!.y).toBeCloseTo(f.r * Math.tan(Math.PI / 8), 5);
  });
  it('one way: the horizon is flat, higher is up, west is right of south, and behind is not drawn', () => {
    const f = frameOf('one', 400, 200, 180);
    const [south, west] = [toPlot(f, { alt: 0, az: 180 })!, toPlot(f, { alt: 0, az: 225 })!];
    expect(south).toEqual({ x: 200, y: 200 - GROUND });
    expect(west.y).toBeCloseTo(south.y, 5);
    expect(west.x).toBeGreaterThan(south.x);
    expect(toPlot(f, { alt: 30, az: 180 })!.y).toBeLessThan(south.y);
    expect(toPlot(f, { alt: 20, az: 0 })).toBeNull();
    expect(toPlot(f, { alt: -3, az: 180 })).toBeNull();
    expect(onPaper(f, toPlot(f, { alt: 80, az: 180 }))).toBe(true);
  });
  it('a drag turns the sky the way the hand goes', () => {
    const one = frameOf('one', 400, 200, 180);
    // Pulling the sky to the right brings what is on the left (the east) into view.
    expect(turnedBy(one, { x: 100, y: 50 }, { x: 160, y: 50 })).toBeLessThan(0);
    const f = frameOf('whole', 300, 300, 180);
    const [a, b] = [toPlot(f, { alt: 0, az: 180 })!, toPlot(f, { alt: 0, az: 160 })!];
    const turned = frameOf('whole', 300, 300, 180 + turnedBy(f, a, b));
    // What was under the finger at the start is under it at the end.
    expect(toPlot(turned, { alt: 0, az: 180 })!.x).toBeCloseTo(b.x, 4);
    expect([stepAround(180, 1), stepAround(200, -1), stepAround(315, 1)]).toEqual([225, 135, 0]);
  });
  it('the stars that show get fewer in a city, and the figures go with them', () => {
    const f = frameOf('whole', 380, 380, 180);
    const spots = starsNow(starsOfNight(at).stars, NEW_YORK, at);
    const [dark, city] = [6.3, 3.6].map((limit) => ({ stars: starPaths(f, spots, limit, 1), figures: figurePaths(f, spots, limit) }));
    expect(dark.stars.shown).toBeGreaterThan(150);
    expect(city.stars.shown).toBeLessThan(dark.stars.shown * 0.75);
    expect(city.stars.shown).toBeGreaterThan(20);
    expect(dark.figures.map((x) => x.name)).toContain('Orion');
    expect(city.figures.length).toBeLessThan(dark.figures.length);
    for (const g of dark.figures) expect(g.d).not.toMatch(/NaN|undefined/);
    expect(ringOf(f, 30)).toMatch(/^M[\d.]+ [\d.]+L/);
    expect(starPaths(f, spots, -4, 1).shown).toBe(0);
  });
  it('the Milky Way runs through Cygnus, Cassiopeia and Sagittarius', () => {
    const off = (ra: number, dec: number) => Math.min(...MILKY_WAY.map((p) => Math.hypot((((p.ra - ra + 540) % 360) - 180) * Math.cos((dec * Math.PI) / 180), p.dec - dec)));
    // The middle of the galaxy, and Deneb and Shedar, which lie a little beside the line.
    expect(off(266.405, -28.936)).toBeLessThan(0.1);
    expect(off(310.36, 45.28)).toBeLessThan(4.5);
    expect(off(10.13, 56.54)).toBeLessThan(8);
    // Vega is well off it, and the Big Dipper far away.
    expect(off(279.23, 38.78)).toBeGreaterThan(12);
    expect(off(165.9, 61.75)).toBeGreaterThan(40);
  });
  it('names stand beside their marks and never on each other', () => {
    const f = frameOf('one', 320, 170, 180);
    const wanted = [
      { id: 'a', text: 'Saturn', at: { x: 160, y: 60 }, r: 4, must: true },
      { id: 'b', text: 'the Moon', at: { x: 186, y: 62 }, r: 8, must: true },
      { id: 'c', text: 'Vega', at: { x: 312, y: 60 }, r: 2 },
      { id: 'd', text: 'Altair', at: { x: 158, y: 66 }, r: 2 },
      { id: 'e', text: 'Orion', at: { x: 160, y: 60 }, r: 0, middle: true }
    ];
    const got = placeLabels(f, wanted);
    const box = (l: (typeof got)[number]) => ({ x: l.anchor === 'end' ? l.x - textWidth(l.text) : l.anchor === 'middle' ? l.x - textWidth(l.text) / 2 : l.x, y: l.y - 11, w: textWidth(l.text), h: 14 });
    expect(got.map((l) => l.id)).toEqual(expect.arrayContaining(['a', 'b', 'c']));
    expect(got.map((l) => l.id)).not.toContain('e');
    // Near the edge the name goes to the other side.
    expect(got.find((l) => l.id === 'c')!.anchor).toBe('end');
    for (const [i, a] of got.entries()) for (const b of got.slice(i + 1)) {
      const [p, q] = [box(a), box(b)];
      expect(p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h, `${a.id} on ${b.id}`).toBe(false);
    }
  });
  it('a tap finds the nearest mark within reach', () => {
    const marks = [{ id: 'a', at: { x: 10, y: 10 }, r: 4 }, { id: 'b', at: { x: 30, y: 10 }, r: 4 }];
    expect([nearest(marks, { x: 18, y: 10 }, 16), nearest(marks, { x: 24, y: 12 }, 16), nearest(marks, { x: 100, y: 90 }, 16)]).toEqual(['a', 'b', null]);
  });
});
