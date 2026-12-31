import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../spec';
import { clustersOf, solidsOf } from '../measure';
import { rotation, solveDesign, transformPoint } from '../solve';
import { aim, assemble, buildComponent, designComponents, findComponent, mounted, readValues, type ComponentModule } from './index';

// Every component, over the range of every figure it takes: whole, joined up, and the size it says.

const FIGURES_NOT_SIZES = /blades|teeth|fins|spokes|turns|slats|layers|taper|extension|thickness|cant|sweep|dihedral|tilt|voltage|power|capacity|amps|discs|calipers|regulator|rake|holes|module/;

const variants = (c: ComponentModule): Record<string, unknown>[] => {
  const out: Record<string, unknown>[] = [{}];
  for (const [name, p] of Object.entries(c.params)) {
    if (p.type === 'choice') for (const choice of p.choices) out.push({ [name]: choice });
    else if (p.type === 'flag') out.push({ [name]: !p.initial });
    else if (p.type === 'color') out.push({ [name]: '#ff0000' });
    else out.push({ [name]: Math.max(p.min, p.initial * 0.45) }, { [name]: Math.min(p.max, (p.initial || 100) * 2.2) });
  }
  const scaled = (k: number) => Object.fromEntries(Object.entries(c.params).flatMap(([name, p]) => (p.type === 'number' && (!FIGURES_NOT_SIZES.test(name) || (c.use === 'screen' && name === 'thickness')) ? [[name, p.initial * k]] : [])));
  return [...out, scaled(0.2), scaled(5)];
};

describe('the component library', () => {
  it.each(designComponents().map((c) => [c.use, c] as const))('%s: whole and joined up at every size and in every style', (_use, c) => {
    for (const v of variants(c)) {
      const what = `${c.use} ${JSON.stringify(v).slice(0, 80)}`;
      const built = buildComponent({ id: 'c', name: 'C', use: c.use, params: readValues(c, v).params });
      expect(built, what).toBeTruthy();
      if (!built) continue;
      const solved = solveDesign({ parts: built.parts, components: [{ id: 'c', name: 'C', use: c.use, params: {}, extent: built.extent }] });
      expect(built.extent.flat().every(Number.isFinite), what).toBe(true);
      expect(solved.warnings, what).toEqual([]);
      expect(Number.isFinite(solved.mass) && solved.mass > 0, what).toBe(true);
      expect(solved.parts.filter((p) => !p.size.every((n) => n > 0)).map((p) => p.part.id), what).toEqual([]);
      expect(new Set(built.parts.map((p) => p.id)).size, what).toBe(built.parts.length);
      // Landing gear is several legs that meet only in the craft it is mounted on.
      if (c.use !== 'landing_gear') expect(clustersOf(solidsOf(solved), Math.max(0.05, Math.max(...solved.size) * 0.003)).slice(1).map((g) => g.solids[0].part.id), what).toEqual([]);
    }
  });

  it('is the size it was asked to be', () => {
    const size = (use: string, params: Record<string, number>): Vec3 => {
      const e = buildComponent({ id: 'c', name: 'C', use, params })!.extent;
      return [e[1][0] - e[0][0], e[1][1] - e[0][1], e[1][2] - e[0][2]];
    };
    expect(size('wheel', { diameter: 600 })[2]).toBeCloseTo(600, -1);
    expect(size('propeller', { diameter: 254, blades: 2 })[0]).toBeCloseTo(254, 0);
    expect(size('battery_pack', { width: 60, length: 130, height: 40 })[0]).toBeCloseTo(62, 0);
    expect(size('heatsink', { width: 60, length: 50, height: 25 })[2]).toBeCloseTo(25, 0);
    expect(size('fuselage', { length: 600 })[1]).toBeCloseTo(600, 0);
  });

  it("keeps a delta wing's trailing edge straight, whatever its span and chord", () => {
    for (const [span, root] of [[500, 360], [900, 520], [1400, 600]]) {
      const skin = buildComponent({ id: 'w', name: 'W', use: 'aircraft_wing', params: { span, root, plan: 'delta' } })!.parts.find((p) => p.id === 'w-skin')!;
      const ends = skin.stations!.filter((s) => s.at < 0.2 || s.at > 0.95).map((s) => (s.back ?? 0) + s.chord);
      for (const end of ends) expect(end).toBeCloseTo(root, 1);
    }
  });

  it('knows other words for a component and says what it did not understand', () => {
    expect(findComponent('Tyre')?.use).toBe('wheel');
    expect(findComponent('EDF')?.use).toBe('ducted_fan');
    expect(findComponent('gimbal camera')?.use).toBe('camera');
    expect(findComponent('unicorn')).toBeUndefined();
    const { notes, components } = assemble([{ id: 'w', use: 'wheel', params: { style: 'square', diameter: 300 } }, { id: 'x', use: 'unicorn' }], []);
    expect(components).toHaveLength(1);
    expect(notes.join(' ')).toMatch(/style is one of spoke/);
    expect(notes.join(' ')).toMatch(/"unicorn" is not in the library/);
  });
});

describe('ports', () => {
  it('turns any direction exactly', () => {
    for (let i = 0; i < 400; i += 1) {
      const d: Vec3 = [Math.sin(i * 1.3 + 1), Math.sin(i * 2.7 + 2), Math.sin(i * 3.9 + 3)];
      const n = Math.hypot(...d);
      for (const axis of ['x', 'z'] as const) {
        const v = transformPoint(rotation(aim(d, [0, 0, 1], axis)), axis === 'z' ? [0, 0, 1] : [1, 0, 0]);
        expect(Math.hypot(v[0] - d[0] / n, v[1] - d[1] / n, v[2] - d[2] / n)).toBeLessThan(1e-4);
      }
    }
    expect(mounted({ at: [1, 2, 3], dir: [0, 0, 1] }).position).toEqual([1, 2, 3]);
  });

  it('puts a wheel on a leaning fork, axle in axle, and carries it along when the fork changes', () => {
    const build = (length: number) => {
      const a = assemble([{ id: 'fork', use: 'fork', params: { length }, position: [0, -700, 300], rotation: [-25, 0, 0] }, { id: 'wheel', use: 'wheel', on: 'fork.axle' }, { id: 'bars', use: 'handlebar', on: 'fork.clamp' }], []);
      expect(a.notes).toEqual([]);
      return solveDesign(a);
    };
    const at = (s: ReturnType<typeof build>, id: string): Vec3 => s.frames.find((f) => f.component.id === id)!.matrices[0].slice(12, 15) as Vec3;
    const short = build(600);
    at(short, 'wheel').forEach((v, k) => expect(v).toBeCloseTo([0, -700, 300][k], 3));
    expect(at(build(800), 'bars')[2]).toBeGreaterThan(at(short, 'bars')[2] + 150);
  });

  it('says which ports there are when a name is wrong', () => {
    expect(assemble([{ id: 'm', use: 'motor' }, { id: 'p', use: 'propeller', on: 'm.top' }], []).notes.join(' ')).toMatch(/no port "top"; it has shaft, base/);
  });
});
