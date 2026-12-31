import { describe, expect, it } from 'vitest';
import { createDesignSession } from '../session';
import { designBases, findBase } from './index';

// A base is where most designs begin, so it is held to the same review as anything a model makes, and must pass it
// clean: nothing floating, nothing that turns hitting anything, the right proportions, every engine satisfied.

const CASES: [string, Record<string, unknown>][] = [
  ...['street', 'futuristic', 'cafe', 'sport', 'adventure'].map((style) => ['motorcycle', { style }] as [string, Record<string, unknown>]),
  ['motorcycle', { wheelbase: 1300, seat_height: 760, battery_kwh: 5 }],
  ['motorcycle', { wheelbase: 1600, rake: 32, trail: 130, seat_height: 700, battery_kwh: 14 }],
  ['aircraft', { span: 420, length: 420, altitude: 3500, lights: true }],
  ['aircraft', { span: 600, length: 560, altitude: 2000, lights: true }],
  ['aircraft', {}],
  ['aircraft', { plan: 'cranked', style: 'stealth', drive: 'jet', span: 1400 }],
  ['aircraft', { plan: 'ogive', drive: 'twin_pusher', span: 1100 }],
  ['aircraft', { plan: 'flying_wing', drive: 'pusher', span: 1200 }],
  ['aircraft', { plan: 'straight', style: 'survey', drive: 'tractor', span: 1800 }],
  ['aircraft', { plan: 'swept', drive: 'twin_pusher', span: 2400 }],
  ['aircraft', { plan: 'delta', drive: 'pusher', span: 700, gear: 'skids' }],
  ['multicopter', {}],
  ['multicopter', { style: 'shell', propeller: 220 }],
  ['multicopter', { style: 'heavy', rotors: 'six', propeller: 380 }],
  ['multicopter', { rotors: 'eight', style: 'heavy', propeller: 500 }],
  ['multicopter', { rotors: 'six', guards: true }],
  ['robot_arm', {}],
  ['robot_arm', { reach: 1800, shoulder: 10, elbow: 60, fingers: 'three' }],
  ['rover', {}],
  ['rover', { wheels: 'four', deck: 'cargo', length: 600 }]
];

describe('the bases', () => {
  it.each(CASES)('%s %o passes its own review', (use, params) => {
    const r = createDesignSession(null).apply({ base: { use, params } });
    expect(r.findings?.filter((f) => f.level === 'must').map((f) => f.text)).toEqual([]);
    expect(r.content).not.toMatch(/Put right for you/);
    expect(r.content).not.toMatch(/Not understood/);
    expect(r.data!.parts.length).toBeGreaterThan(50);
    expect(r.data!.object).toBe(findBase(use)!.object);
  });

  it('every base is tried above', () => {
    for (const b of designBases()) expect(CASES.some(([use]) => use === b.use), b.use).toBe(true);
  });

  it('is the size asked for, and flies as asked', () => {
    const r = createDesignSession(null).apply({ base: { use: 'delta_drone', params: { span: 600, length: 560, altitude: 2000 } } });
    // To within one percent, with the winglets, the nose probe and the nozzles counted.
    expect(Math.abs(r.solved!.size[0] - 600)).toBeLessThan(6);
    expect(Math.abs(r.solved!.size[1] - 560)).toBeLessThan(5.6);
    const aero = r.reports!.find((x) => x.id === 'aero')!;
    expect(aero.headline).toMatch(/steady in pitch/);
    expect(aero.checks.map((c) => c.text).join(' ')).toMatch(/air is 18% thinner/);
  });

  it('lays a motorcycle out on its steering geometry', () => {
    const r = createDesignSession(null).apply({ base: { use: 'motorbike', params: { wheelbase: 1430, rake: 24.5, trail: 100 } } });
    const at = (id: string) => r.solved!.frames.find((f) => f.component.id === id)!.matrices[0].slice(12, 15);
    expect(at('rear-wheel')[1] - at('front-wheel')[1]).toBeCloseTo(1430, 0);
    // Trail: from where the steering axis meets the ground back to the tyre's contact.
    const fork = r.data!.components!.find((c) => c.id === 'fork')!;
    const rake = (24.5 * Math.PI) / 180;
    expect((300 * Math.sin(rake) - Number(fork.params.lead)) / Math.cos(rake)).toBeCloseTo(100, 0);
    expect(r.solved!.mass / 1000).toBeGreaterThan(150);
    expect(r.solved!.mass / 1000).toBeLessThan(230);
  });
});
