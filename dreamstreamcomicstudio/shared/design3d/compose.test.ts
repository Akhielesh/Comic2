import { describe, expect, it } from 'vitest';
import type { Design3DData, Vec3 } from './spec';
import { describeCurrentDesign, describeKnowledge } from './describe';
import { normalizeDesignData } from './normalize';
import { requestDesignOf } from './request';
import { rebuildScene } from './compose';
import { createDesignSession, readRequestDesign } from './session';
import { recognise } from './knowledge';

const bike = (): Design3DData => createDesignSession(null).apply({ base: { use: 'motorcycle' } }).data!;
/** What the server has on the next turn: the page's design, sent as JSON and read back. */
const next = (d: Design3DData) => readRequestDesign(JSON.parse(JSON.stringify(requestDesignOf(normalizeDesignData(d)!))))!;

describe('a design made of components', () => {
  it('is read by the page exactly as it was measured', () => {
    for (const use of ['motorcycle', 'aircraft', 'multicopter', 'robot_arm', 'rover']) {
      const data = createDesignSession(null).apply({ base: { use } }).data!;
      expect(normalizeDesignData(JSON.parse(JSON.stringify(data)))!.parts, use).toEqual(data.parts);
    }
  });

  it('goes to the page and back and is the same design, sent small', () => {
    const data = bike();
    const sent = requestDesignOf(data);
    expect(sent.parts.every((p) => !p.of)).toBe(true);
    expect(JSON.stringify(sent).length).toBeLessThan(JSON.stringify(data).length / 3);
    expect(next(data).parts).toEqual(data.parts);
    // And again: nothing creeps.
    expect(rebuildScene(next(data))!.parts).toEqual(data.parts);
  });

  it('is described to the model by its components, not by all their parts', () => {
    const text = describeCurrentDesign(next(bike()));
    expect(text).toMatch(/"id":"front-wheel".*"use":"wheel"/);
    expect(text).not.toMatch(/front-wheel-spokes/);
    expect(text.length).toBeLessThan(26_000);
  });

  it('changes only what is named, by id and by one field', () => {
    const before = bike();
    const s = createDesignSession(next(before));
    const r = s.apply({ components: [{ id: 'front-wheel', params: { style: 'aero' } }, { id: 'rear-wheel', style: 'turbine' }], parts: [{ id: 'cowl', color: '#ffffff' }, { id: 'front-wheel-tyre', color: '#222222' }] });
    const now = r.data!;
    const of = (d: Design3DData, id: string) => d.components!.find((c) => c.id === id)!;
    expect(of(now, 'front-wheel').params).toEqual({ ...of(before, 'front-wheel').params, style: 'aero' });
    expect(of(now, 'front-wheel').on).toBe('fork.axle');
    expect(of(now, 'rear-wheel').params.style).toBe('turbine');
    expect(now.parts.find((p) => p.id === 'front-wheel-tyre')!.color).toBe('#222222');
    const [a, b] = [before, now].map((d) => d.parts.find((p) => p.id === 'cowl')!);
    expect(b).toEqual({ ...a, color: '#ffffff' });
    expect(now.version).toBe(2);
    expect(now.changed!.every((id) => /^(front-wheel|rear-wheel|cowl)/.test(id))).toBe(true);
  });

  it('takes things out with whatever stood on them, and one part of a component by itself', () => {
    const s = createDesignSession(next(bike()));
    const r = s.apply({ remove: ['fork', 'seat-pad'] });
    const ids = r.data!.components!.map((c) => c.id);
    // The wheel, bars and lamp are mounted on the fork.
    for (const gone of ['fork', 'front-wheel', 'bars', 'headlight']) expect(ids).not.toContain(gone);
    expect(ids).toContain('seat');
    expect(r.data!.parts.some((p) => p.id === 'seat-pad')).toBe(false);
    expect(r.data!.parts.some((p) => p.id === 'seat-base')).toBe(true);
  });

  it('keeps two components given one id apart', () => {
    const r = createDesignSession(null).apply({ components: [{ id: 'w', use: 'wheel' }, { id: 'w', use: 'wheel', position: [300, 0, 0] }] });
    expect(r.data!.components!.map((c) => c.id)).toEqual(['w', 'w-2']);
  });
});

describe('placing in the design\'s own sense', () => {
  const lying = [{ id: 'body', name: 'Body', kind: 'loft', sections: [{ z: -100, size: [40, 30], power: 4 }, { z: 100, size: [40, 30], power: 4 }], rotation: [90, 0, 0], position: [0, 0, 100], material: 'abs' }];
  const centre = (r: ReturnType<ReturnType<typeof createDesignSession>['apply']>, id: string): Vec3 => r.solved!.parts.find((p) => p.part.id === id)!.instances[0].center;

  it('"top" is up and "front" is -Y on a body that was turned to lie down', () => {
    const s = createDesignSession(null);
    const r = s.apply({
      parts: [
        ...lying,
        { id: 'mast', name: 'Mast', kind: 'cylinder', radius: 4, height: 50, material: 'steel', attach: { to: 'body', face: 'top', offset: [5, -40, 0] } },
        { id: 'plate', name: 'Plate', kind: 'box', size: [30, 20, 4], material: 'steel', attach: { to: 'mast', face: 'top' } },
        { id: 'cap', name: 'Cap', kind: 'box', size: [20, 6, 10], material: 'abs', attach: { to: 'body', face: 'front' } },
        { id: 'ribs', name: 'Ribs', kind: 'box', size: [44, 3, 5], material: 'abs', parent: 'body', position: [0, -60, 15], repeat: { type: 'linear', count: 4, step: [0, 30, 0] } }
      ]
    });
    centre(r, 'mast').forEach((v, k) => expect(v).toBeCloseTo([5, -40, 140][k], 1));
    centre(r, 'plate').forEach((v, k) => expect(v).toBeCloseTo([5, -40, 167][k], 1));
    centre(r, 'cap').forEach((v, k) => expect(v).toBeCloseTo([0, -103, 100][k], 1));
    expect(r.solved!.parts.find((p) => p.part.id === 'ribs')!.instances.map((i) => Math.round(i.center[1]))).toEqual([-60, -30, 0, 30]);
    // A later change of colour leaves it where it stands.
    centre(s.apply({ parts: [{ id: 'mast', color: '#ff0000' }] }), 'mast').forEach((v, k) => expect(v).toBeCloseTo([5, -40, 140][k], 1));
  });

  it('mounts a component upright on it too', () => {
    const r = createDesignSession(null).apply({ parts: lying, components: [{ id: 'gps', use: 'antenna', attach: { to: 'body', face: 'top' } }] });
    expect(centre(r, 'gps-puck')[2]).toBeGreaterThan(115);
    expect(r.solved!.warnings).toEqual([]);
  });
});

describe('what is known about a thing', () => {
  it('is found from what people write, spelling and all', () => {
    const of = (t: string) => recognise(t)?.id;
    expect(of('an eletric motor bike with a round headlight')).toBe('motorcycle');
    expect(of('a delta wing glider for the beach')).toBe('fixed_wing');
    expect(of('design a drone that carries a camera')).toBe('quadcopter');
    expect(of('a desk lamp for reading')).toBe('lamp');
    expect(of('robot dog')).toBe('quadruped');
    expect(of('jet engine cutaway')).toBe('engine');
    expect(of('hello there')).toBeUndefined();
  });

  it('stays with the design in the chat: a "bike" is the motorcycle there', () => {
    const scene = next(bike());
    expect(describeKnowledge('make the bike look more futuristic', scene)).toMatch(/A MOTORCYCLE/);
    expect(describeKnowledge('make the bike look more futuristic', scene)).not.toMatch(/BICYCLE/);
    expect(describeKnowledge('now design a desk lamp', scene)).toMatch(/A LAMP/);
  });
});
