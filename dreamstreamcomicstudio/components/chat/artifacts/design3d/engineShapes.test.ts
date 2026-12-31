// @vitest-environment node
import { EdgesGeometry, type BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { runDesignEngines } from '../../../../shared/design3d/engines';
import '../../../../shared/design3d/engines/index';
import { normalizeDesignData, normalizeParts } from '../../../../shared/design3d/normalize';
import { solveDesign } from '../../../../shared/design3d/solve';
import type { DesignPart } from '../../../../shared/design3d/spec';
import { DELTA_WING_DEMO, DRONE_DESIGN_DEMO } from './demoDesign';
import { cutGeometry, featureEdges, placedCutters } from './engineCuts';
import { buildShape, disposeShape, shapeKey } from './engineShapes';
import { partGeometry, partGuides, signedVolume } from './geometry';

// The shapes the stage draws: every one must be a closed solid whose faces point outward (lighting, a printer's
// file and a cut all depend on it), an opening must really be taken out, and the sample design must be one the
// solver and every engine accept.

/** Edges of a three-corners-per-face shape that are not matched by the same edge running the other way. */
const openEdges = (g: BufferGeometry): number => {
  const pos = g.getAttribute('position');
  const at = (i: number) => `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
  const edges = new Map<string, number>();
  for (let f = 0; f < pos.count; f += 3) {
    for (let e = 0; e < 3; e += 1) {
      const a = at(f + e);
      const b = at(f + ((e + 1) % 3));
      if (a !== b) edges.set(`${a}|${b}`, (edges.get(`${a}|${b}`) ?? 0) + 1);
    }
  }
  let open = 0;
  for (const [key, n] of edges) {
    const [a, b] = key.split('|');
    if ((edges.get(`${b}|${a}`) ?? 0) !== n) open += 1;
  }
  return open;
};

const part = (p: Partial<DesignPart> & Pick<DesignPart, 'kind'>): DesignPart => ({ id: 'p', name: 'Part', ...p });

const EVERY_KIND: DesignPart[] = [
  part({ kind: 'box', size: [10, 20, 30] }),
  part({ kind: 'box', size: [10, 20, 30], round: 2 }),
  part({ kind: 'cylinder', radius: 10, height: 30 }),
  part({ kind: 'cylinder', radius: 10, radiusTop: 4, height: 30, sides: 6 }),
  part({ kind: 'cone', radius: 10, height: 30 }),
  part({ kind: 'sphere', radius: 10 }),
  part({ kind: 'capsule', radius: 5, height: 30 }),
  part({ kind: 'torus', radius: 20, tubeRadius: 4 }),
  part({ kind: 'tube', radius: 10, innerRadius: 8, height: 30 }),
  part({ kind: 'extrude', height: 5, profile: [[0, 0], [40, 0], [40, 20], [0, 30]], holes: [{ x: 10, y: 10, d: 6 }] }),
  part({ kind: 'lathe', profile: [[0, 0], [20, 0], [24, 10], [14, 40], [0, 40]] }),
  part({ kind: 'lathe', smooth: true, profile: [[10, 0], [20, 0], [24, 10], [14, 40], [8, 30]] }),
  part({ kind: 'loft', sections: [{ z: 0, size: [0, 0] }, { z: 30, size: [40, 30] }, { z: 120, size: [60, 40], power: 4 }, { z: 220, size: [0, 0] }] }),
  part({ kind: 'loft', sections: [{ z: 0, size: [30, 30] }, { z: 100, size: [50, 20], offset: [5, 10] }] }),
  part({ kind: 'pipe', radius: 2, path: [[0, 0, 0], [0, 14, 22], [0, 20, 58]] })
];

const WINGS: [string, DesignPart][] = [
  ['a tapered wing', part({ kind: 'wing', span: 800, rootChord: 200, tipChord: 80, sweep: 20, dihedral: 4 })],
  ['a delta whose tip is a point', part({ kind: 'wing', span: 900, rootChord: 600, tipChord: 0, sweep: 55, thickness: 0.06 })],
  ['a twisted wing', part({ kind: 'wing', span: 900, rootChord: 300, tipChord: 100, sweep: 30, twist: -4 })],
  ['a right-hand fin', part({ kind: 'wing', side: 'right', span: 150, rootChord: 180, tipChord: 60, sweep: 40, camber: 0 })],
  ['a left-hand canted fin with a pointed tip', part({ kind: 'wing', side: 'left', span: 150, rootChord: 180, tipChord: 0, sweep: 40, camber: 0, dihedral: 30 })],
  ['a forward-swept panel', part({ kind: 'wing', side: 'right', span: 500, rootChord: 72, tipChord: 56, sweep: -5, thickness: 0.12, camber: 0 })]
];

describe('part shapes', () => {
  it.each(EVERY_KIND.map((p) => [`${p.kind}${p.round ? ' rounded' : p.smooth ? ' smooth' : p.sides ? ' with flat sides' : ''}`, p] as const))('%s is a closed solid facing outward', (_name, p) => {
    const g = partGeometry(p);
    expect(g.getAttribute('position').count).toBeGreaterThan(9);
    expect(openEdges(g)).toBe(0);
    expect(signedVolume(g)).toBeGreaterThan(0);
  });

  it.each(WINGS)('%s is a closed solid facing outward', (_name, p) => {
    const g = partGeometry(p);
    // More than the 12 faces of the block a shape falls back to when it cannot be built.
    expect(g.getAttribute('position').count / 3).toBeGreaterThan(40);
    expect(openEdges(g)).toBe(0);
    expect(signedVolume(g)).toBeGreaterThan(0);
    g.computeBoundingBox();
    const size = g.boundingBox?.max.x ?? 0;
    expect(Math.max(size, -(g.boundingBox?.min.x ?? 0))).toBeGreaterThan(100);
  });

  it('gives a smooth shape construction lines and leaves a shape with its own edges alone', () => {
    expect(partGuides(WINGS[0][1])?.length).toBeGreaterThan(0);
    expect(partGuides(EVERY_KIND[12])?.length).toBeGreaterThan(0);
    expect(partGuides(EVERY_KIND[0])).toBeNull();
  });
});

describe('openings', () => {
  const block = part({ kind: 'box', size: [100, 60, 40] });
  const hole = part({ kind: 'cylinder', radius: 10, height: 80, cut: 'p' });
  const through = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 20, 0, 0, 1];

  it('takes the opening out of the part and keeps it facing outward', () => {
    const base = partGeometry(block);
    const cutters = placedCutters([{ part: hole, matrices: [through] }]);
    const cut = cutGeometry(base, cutters);
    expect(cut).not.toBeNull();
    const lost = (signedVolume(base) - signedVolume(cut as BufferGeometry)) / 6;
    // A round hole through 40 mm, as many flat sides: a little under π r² h.
    expect(lost).toBeGreaterThan(Math.PI * 100 * 40 * 0.97);
    expect(lost).toBeLessThan(Math.PI * 100 * 40 * 1.001);
  });

  it('draws only the real edges of a cut shape: the block\'s own and the rim of the hole', () => {
    const base = partGeometry(block);
    const cut = cutGeometry(base, placedCutters([{ part: hole, matrices: [through] }])) as BufferGeometry;
    const edges = featureEdges(cut, 28).getAttribute('position');
    // The usual way finds an edge wherever a cut left a corner part-way along a neighbour's side.
    expect(edges.count).toBeLessThanOrEqual(new EdgesGeometry(cut, 28).getAttribute('position').count);
    for (let i = 0; i < edges.count; i += 2) {
      const [x, y, z] = [(edges.getX(i) + edges.getX(i + 1)) / 2, (edges.getY(i) + edges.getY(i + 1)) / 2, (edges.getZ(i) + edges.getZ(i + 1)) / 2];
      const onBlockEdge = [Math.abs(Math.abs(x) - 50) < 1e-3, Math.abs(Math.abs(y) - 30) < 1e-3, Math.abs(Math.abs(z) - 20) < 1e-3].filter(Boolean).length >= 2;
      const onRim = Math.abs(Math.abs(z) - 20) < 1e-3 && Math.abs(Math.hypot(x - 20, y) - 10) < 0.2;
      expect(onBlockEdge || onRim).toBe(true);
    }
    // Both rims are there, all the way round.
    let rim = 0;
    for (let i = 0; i < edges.count; i += 2) if (Math.abs(Math.hypot(edges.getX(i) - 20, edges.getY(i)) - 10) < 0.2) rim += 1;
    expect(rim).toBeGreaterThanOrEqual(2 * 40);
  });

  it('agrees with the usual edges on a shape with no openings', () => {
    const g = partGeometry(EVERY_KIND[9]);
    expect(featureEdges(g, 28).getAttribute('position').count).toBe(new EdgesGeometry(g, 28).getAttribute('position').count);
  });

  it('draws the part whole when an opening would swallow it', () => {
    const base = partGeometry(part({ kind: 'box', size: [10, 10, 10] }));
    const cutters = placedCutters([{ part: part({ kind: 'box', size: [50, 50, 50], cut: 'p' }), matrices: [[1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]] }]);
    expect(cutGeometry(base, cutters)).toBeNull();
  });
});

describe('the sample designs', () => {
  it('the delta wing is written exactly as the gate keeps it', () => {
    expect(normalizeParts(DELTA_WING_DEMO.parts).dropped).toEqual([]);
    const data = normalizeDesignData(DELTA_WING_DEMO);
    const sorted = (v: unknown): string => JSON.stringify(v, (_k, value) => (value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b))) : value));
    expect(sorted(data?.parts)).toBe(sorted(DELTA_WING_DEMO.parts));
    expect(data?.callouts).toEqual(DELTA_WING_DEMO.callouts);
    expect(data?.changed).toEqual(DELTA_WING_DEMO.changed);
  });

  it.each([
    ['the delta wing', DELTA_WING_DEMO],
    ['the quadcopter', DRONE_DESIGN_DEMO]
  ])('%s solves with no warnings', (_name, demo) => {
    expect(normalizeParts(demo.parts).dropped).toEqual([]);
    expect(solveDesign(demo).warnings).toEqual([]);
  });

  it('the delta wing is 35 to 55 parts and every engine that runs on it finds nothing wrong', () => {
    expect(DELTA_WING_DEMO.parts.length).toBeGreaterThanOrEqual(35);
    expect(DELTA_WING_DEMO.parts.length).toBeLessThanOrEqual(55);
    const solved = solveDesign(DELTA_WING_DEMO);
    const reports = runDesignEngines(DELTA_WING_DEMO, solved);
    expect(reports.map((r) => r.id)).toEqual(expect.arrayContaining(['mechanics', 'power', 'aero', 'heat']));
    expect(reports.flatMap((r) => r.checks.filter((c) => c.level === 'warn' || c.level === 'fail').map((c) => `${r.id}: ${c.text}`))).toEqual([]);
  });

  it('the delta wing uses what the language offers: a loft, wings, openings, a turned shape, glass and light', () => {
    const kinds = new Set(DELTA_WING_DEMO.parts.map((p) => p.kind));
    for (const kind of ['loft', 'wing', 'lathe', 'tube', 'pipe', 'extrude'] as const) expect(kinds.has(kind)).toBe(true);
    expect(DELTA_WING_DEMO.parts.filter((p) => p.cut).length).toBeGreaterThanOrEqual(3);
    expect(DELTA_WING_DEMO.parts.filter((p) => p.glow).length).toBeGreaterThanOrEqual(4);
    expect(DELTA_WING_DEMO.parts.some((p) => p.repeat?.type === 'mirror')).toBe(true);
    expect(DELTA_WING_DEMO.parts.some((p) => p.specs?.thrustG && p.specs.powerW)).toBe(true);
    expect(DELTA_WING_DEMO.parts.some((p) => p.specs?.capacityMah && p.specs.voltage)).toBe(true);
  });

  it('builds a real shape for every part of the delta wing, with the openings cut out of the body', () => {
    const solved = solveDesign(DELTA_WING_DEMO);
    for (const sp of solved.parts) {
      const shape = buildShape(sp, shapeKey(sp));
      // The fallback for a shape that cannot be built is a 1 mm block.
      expect(shape.box.max.distanceTo(shape.box.min)).toBeGreaterThan(5);
      expect(signedVolume(shape.geometry)).toBeGreaterThan(0);
      if (sp.cuts?.length) {
        const whole = partGeometry(sp.part);
        expect(signedVolume(shape.geometry)).toBeLessThan(signedVolume(whole) * 0.999);
        expect(shape.edges.getAttribute('position').count).toBeGreaterThan(new EdgesGeometry(whole, 28).getAttribute('position').count);
      }
      disposeShape(shape);
    }
  });

  it('keys a shape by what decides its triangles, so an unchanged part is not rebuilt', () => {
    const solved = solveDesign(DELTA_WING_DEMO);
    const body = solved.parts.find((p) => p.part.id === 'fuselage');
    const again = solveDesign({ parts: DELTA_WING_DEMO.parts.map((p) => (p.id === 'fuselage' ? { ...p, note: 'Another note', color: '#112233' } : p)) }).parts.find((p) => p.part.id === 'fuselage');
    const moved = solveDesign({ parts: DELTA_WING_DEMO.parts.map((p) => (p.id === 'vent' ? { ...p, repeat: { type: 'linear' as const, count: 5, step: [0, 0, -30] as [number, number, number] } } : p)) }).parts.find((p) => p.part.id === 'fuselage');
    expect(body && again && moved).toBeTruthy();
    if (!body || !again || !moved) return;
    expect(shapeKey(again)).toBe(shapeKey(body));
    expect(shapeKey(moved)).not.toBe(shapeKey(body));
  });
});
