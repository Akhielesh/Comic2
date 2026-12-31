import { describe, expect, it } from 'vitest';
import type { DesignPart } from './spec';
import { repairDesign } from './repair';
import { createDesignSession } from './session';
import { solveDesign } from './solve';
import { clustersOf, gapBetween, nearestOf, solidsOf, touchTolerance } from './measure';

// What really touches what, measured from the true shapes.

const solids = (parts: Partial<DesignPart>[]) => solidsOf(solveDesign({ parts: parts.map((p, i) => ({ id: `p${i}`, name: `P${i}`, ...p }) as DesignPart) }));
const gap = (a: Partial<DesignPart>, b: Partial<DesignPart>): number => {
  const [x, y] = solids([a, b]);
  return gapBetween(x, y).distance;
};
const box = (size: [number, number, number], position: [number, number, number] = [0, 0, 0]): Partial<DesignPart> => ({ kind: 'box', size, position });

describe('the gap between two shapes', () => {
  it('is right for every shape against a plate beside it', () => {
    // Each stands 10 mm from the plate's face at x = 50, at its nearest.
    const plate = box([10, 200, 200], [55, 0, 0]);
    const shapes: Partial<DesignPart>[] = [
      { kind: 'sphere', radius: 20, position: [20, 0, 0] },
      { kind: 'cylinder', radius: 20, height: 60, position: [20, 0, 0] },
      { kind: 'cylinder', radius: 8, height: 60, position: [10, 0, 0], rotation: [0, 90, 0] },
      { kind: 'capsule', radius: 10, height: 60, position: [30, 0, 0] },
      { kind: 'tube', radius: 20, innerRadius: 15, height: 40, position: [20, 0, 0] },
      { kind: 'torus', radius: 15, tubeRadius: 5, position: [20, 0, 0] },
      { kind: 'extrude', profile: [[-20, -20], [20, -20], [20, 20], [-20, 20]], height: 10, position: [20, 0, 0] },
      { kind: 'lathe', profile: [[0, -10], [20, -10], [20, 10], [0, 10]], position: [20, 0, 0] },
      { kind: 'loft', sections: [{ z: -20, size: [40, 40], power: 10 }, { z: 20, size: [40, 40], power: 10 }], position: [20, 0, 0] },
      { kind: 'pipe', path: [[0, 0, 0], [37, 0, 0]], radius: 3, position: [3, 0, 0] },
      { kind: 'pipe', path: [[36, -50, 0], [36, 50, 0]], section: [8, 2] },
      { kind: 'wing', span: 80, rootChord: 40, tipChord: 40 }
    ];
    for (const s of shapes) expect(gap(s, plate), JSON.stringify(s).slice(0, 60)).toBeGreaterThan(9.3);
    for (const s of shapes) expect(gap(s, plate), JSON.stringify(s).slice(0, 60)).toBeLessThan(10.8);
  });

  it('is zero or less for shapes that touch or overlap, and sees through the hole in a ring', () => {
    expect(gap(box([20, 20, 20]), box([20, 20, 20], [20, 0, 0]))).toBeLessThanOrEqual(0.001);
    expect(gap(box([20, 20, 20]), box([20, 20, 20], [15, 3, 2]))).toBeLessThan(0);
    // A ball in the middle of a ring touches nothing, though the boxes round them overlap completely.
    expect(gap({ kind: 'torus', radius: 50, tubeRadius: 5 }, { kind: 'sphere', radius: 10 })).toBeGreaterThan(33);
  });

  it('says which way to go to close it', () => {
    const [a, b] = solids([box([10, 10, 10], [0, 0, 60]), box([100, 100, 10])]);
    const g = gapBetween(a, b);
    expect(g.distance).toBeCloseTo(50, 1);
    expect(g.move[2]).toBeCloseTo(-50, 1);
  });
});

describe('the groups of a design', () => {
  it('finds a pair that touch each other while both hang in the air', () => {
    // The old check asked only whether a part was near any other part: these two were near each other, so it passed them.
    const parts: Partial<DesignPart>[] = [box([100, 100, 20]), { name: 'Fin', ...box([4, 30, 30], [90, 0, 0]) }, { name: 'Light', ...box([6, 6, 6], [94, 0, 0]) }];
    const solved = solveDesign({ parts: parts.map((p, i) => ({ id: `p${i}`, name: `P${i}`, ...p }) as DesignPart) });
    const [main, ...loose] = clustersOf(solidsOf(solved), touchTolerance(solved));
    expect(main.solids.map((s) => s.part.id)).toEqual(['p0']);
    expect(loose).toHaveLength(1);
    expect(loose[0].solids.map((s) => s.part.name).sort()).toEqual(['Fin', 'Light']);
    expect(nearestOf(loose[0].solids, main.solids)?.gap.distance).toBeCloseTo(38, 0);
  });
});

describe('the most a design may cost to measure', () => {
  // A crowd of parts, spread out so that nothing joins up: the server does this for everyone.
  const kinds = ['box', 'cylinder', 'torus', 'loft', 'wing', 'pipe', 'extrude'] as const;
  const parts = Array.from({ length: 60 }, (_, i): DesignPart => ({
    id: `p${i}`,
    name: `Part ${i}`,
    kind: kinds[i % kinds.length],
    size: [30, 20, 24],
    radius: kinds[i % kinds.length] === 'pipe' ? 3 : 14,
    tubeRadius: 4,
    height: 30,
    profile: Array.from({ length: 60 }, (_, k) => [14 * Math.cos((k / 30) * Math.PI), 14 * Math.sin((k / 30) * Math.PI)] as [number, number]),
    sections: Array.from({ length: 24 }, (_, k) => ({ z: k * 2, size: [20 + (k % 5), 18] as [number, number] })),
    span: 46,
    rootChord: 26,
    tipChord: 8,
    path: Array.from({ length: 90 }, (_, k) => [Math.cos(k / 4) * 12, Math.sin(k / 4) * 12, k * 0.5] as [number, number, number]),
    position: [150 + (i % 20) * 52, 0, (i % 7) * 34],
    repeat: { type: 'radial', count: 8, start: i * 4.6 }
  }));

  it('has a ceiling, and the design is still judged', () => {
    const r = createDesignSession(null).apply({ parts });
    expect(r.solved!.parts.reduce((n, p) => n + p.instances.length, 0)).toBe(480);
    expect(r.content).toMatch(/more groups of parts float in the air/);
  });

  it('is far from spent on a real machine', () => {
    const { solids } = repairDesign(createDesignSession(null).apply({ base: { use: 'motorcycle' } }).data!);
    expect(solids[0].meter.spent).toBeLessThan(solids[0].meter.most / 20);
  });

  it('trusts the boxes once the work is spent, and accuses nothing wrongly', () => {
    const solved = solveDesign({ parts: parts.slice(0, 4).map((p, i) => ({ ...p, position: [i * 10, 0, 0], repeat: undefined })) });
    const spent = { spent: 2, most: 1 };
    expect(clustersOf(solidsOf(solved, spent), touchTolerance(solved))).toHaveLength(1);
  });
});
