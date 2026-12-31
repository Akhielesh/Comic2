import { describe, expect, it } from 'vitest';
import { DRONE_DESIGN_DEMO } from '../../components/chat/artifacts/design3d/demoDesign';
import {
  DESIGN_LIMITS,
  applyDesignUpdate,
  buildPreview,
  describeCurrentDesign,
  describeUpdate,
  massWords,
  normalizeDesignData,
  normalizeParts,
  normalizeScene,
  partVolume,
  sizeWords,
  solveDesign,
  type DesignPart,
  type DesignScene
} from './index';

const scene = normalizeScene(DRONE_DESIGN_DEMO) as DesignScene;
const solved = solveDesign(scene);
const part = (id: string) => solved.parts.find((p) => p.part.id === id)!;

describe('reading a design someone else wrote', () => {
  it('keeps the demo exactly as written', () => {
    expect(scene.parts.map((p) => p.id)).toEqual(DRONE_DESIGN_DEMO.parts.map((p) => p.id));
    expect(scene.version).toBe(3);
  });

  it('drops what it cannot draw and says why', () => {
    const { parts, dropped } = normalizeParts([
      { id: 'a', name: 'Body', kind: 'box', size: [10, 20, 30] },
      { id: 'b', name: 'Mystery', kind: 'hyperboloid' },
      { id: 'c', name: 'No size', kind: 'box' },
      'nonsense',
      { name: 'Rod', shape: 'rod', diameter: 8, length: 100 }
    ]);
    expect(parts.map((p) => [p.id, p.kind])).toEqual([
      ['a', 'box'],
      ['rod', 'cylinder']
    ]);
    expect(parts[1]).toMatchObject({ radius: 4, height: 100 });
    expect(dropped).toHaveLength(3);
  });

  it('makes ids unique and bounds every size and string', () => {
    const { parts } = normalizeParts([
      { id: 'Arm 1!', name: 'x'.repeat(500), kind: 'sphere', radius: 1e12 },
      { id: 'arm-1', name: 'Arm', kind: 'sphere', radius: -4 },
      { id: 'arm-1', name: 'Arm <b>two</b>', kind: 'sphere', radius: 5, color: 'F00', note: 'a\u0000b' }
    ]);
    expect(parts.map((p) => p.id)).toEqual(['arm-1', 'arm-1-2']);
    expect(parts[0].radius).toBe(DESIGN_LIMITS.maxMm);
    expect(parts[0].name).toHaveLength(DESIGN_LIMITS.name);
    expect(parts[1]).toMatchObject({ name: 'Arm b two /b', color: '#ff0000', note: 'a b' });
  });

  it('keeps at most the part limit', () => {
    const many = Array.from({ length: DESIGN_LIMITS.parts + 20 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, kind: 'sphere', radius: 1 }));
    expect(normalizeParts(many).parts).toHaveLength(DESIGN_LIMITS.parts);
  });

  it('reads a card payload with its marks, and nothing from an empty one', () => {
    const data = normalizeDesignData({ ...DRONE_DESIGN_DEMO, changed: ['camera', 'ghost'], focus: ['motor'], density: 'compact' });
    expect(data?.changed).toEqual(['camera']);
    expect(data?.focus).toEqual(['motor']);
    expect(data?.callouts).toHaveLength(2);
    expect(data?.density).toBe('compact');
    expect(normalizeDesignData({ title: 'Empty', parts: [] })).toBeNull();
    expect(normalizeDesignData(null)).toBeNull();
  });
});

describe('the solver', () => {
  it('repeats a part and everything attached to it', () => {
    expect(part('arm').instances).toHaveLength(4);
    expect(part('motor').instances).toHaveLength(4);
    expect(part('propeller').instances).toHaveLength(4);
    expect(part('landing-pad').instances).toHaveLength(4);
    expect(part('standoff-front').instances).toHaveLength(2);
    expect(solved.instanceCount).toBe(1 + 4 + 2 + 2 + 1 + 4 + 4 + 1 + 1 + 1 + 1 + 1 + 4);
  });

  it('puts the four arms on an X', () => {
    const centres = part('arm').instances.map((i) => i.center.map((n) => Math.round(n)));
    const d = Math.round(70 * Math.SQRT1_2);
    expect(centres).toEqual(
      expect.arrayContaining([
        [d, d, 0],
        [-d, d, 0],
        [-d, -d, 0],
        [d, -d, 0]
      ])
    );
  });

  it('sits an attached part flush on the named face', () => {
    const bottom = part('bottom-plate').instances[0].bounds;
    const top = part('top-plate').instances[0].bounds;
    expect(top.min[2]).toBeCloseTo(bottom.max[2] + 25, 6);
    const motor = part('motor').instances[0].bounds;
    const arm = part('arm').instances[0].bounds;
    expect(motor.min[2]).toBeCloseTo(arm.max[2], 6);
    const prop = part('propeller').instances[0].bounds;
    expect(prop.min[2]).toBeCloseTo(motor.max[2] + 3, 6);
    // A turned part is measured after it is turned: the lens lies along Y and touches the camera's front.
    const lens = part('lens');
    expect(lens.instances[0].bounds.max[1] - lens.instances[0].bounds.min[1]).toBeLessThan(12);
  });

  it('mirrors across the parent', () => {
    const xs = part('standoff-front').instances.map((i) => Math.round(i.center[0]));
    expect(xs.sort((a, b) => a - b)).toEqual([-16, 16]);
  });

  it('measures the whole design and finds nothing wrong with the demo', () => {
    expect(solved.warnings).toEqual([]);
    expect(solved.size[0]).toBeGreaterThan(250);
    expect(solved.size[0]).toBeLessThan(400);
    expect(solved.size[0]).toBeCloseTo(solved.size[1], 0);
    expect(solved.mass).toBeGreaterThan(150);
    expect(solved.mass).toBeLessThan(900);
    expect(solved.balance).not.toBeNull();
    expect(Math.abs(solved.balance![0])).toBeLessThan(1);
    expect(solved.assumedMaterial).toBe(false);
  });

  it('knows the volume of each shape', () => {
    const v = (p: Partial<DesignPart>) => partVolume({ id: 'x', name: 'x', kind: 'box', ...p } as DesignPart);
    expect(v({ kind: 'box', size: [10, 20, 30] })).toBe(6000);
    expect(v({ kind: 'cylinder', radius: 10, height: 10 })).toBeCloseTo(Math.PI * 1000, 6);
    expect(v({ kind: 'cone', radius: 10, height: 30 })).toBeCloseTo(Math.PI * 1000, 6);
    expect(v({ kind: 'sphere', radius: 3 })).toBeCloseTo(36 * Math.PI, 6);
    expect(v({ kind: 'tube', radius: 10, innerRadius: 8, height: 10 })).toBeCloseTo(Math.PI * 360, 6);
    expect(v({ kind: 'torus', radius: 10, tubeRadius: 2 })).toBeCloseTo(2 * Math.PI * Math.PI * 40, 6);
    expect(v({ kind: 'capsule', radius: 5, height: 30 })).toBeCloseTo(Math.PI * 25 * 20 + (4 / 3) * Math.PI * 125, 6);
    expect(v({ kind: 'extrude', height: 2, profile: [[0, 0], [10, 0], [10, 10], [0, 10]], holes: [{ x: 5, y: 5, w: 2, h: 5 }] })).toBe(180);
    // A solid cylinder written as a turned cross-section.
    expect(v({ kind: 'lathe', profile: [[0, 0], [10, 0], [10, 10], [0, 10]] })).toBeCloseTo(Math.PI * 1000, 6);
    expect(v({ kind: 'pipe', radius: 1, path: [[0, 0, 0], [0, 0, 20]] })).toBeCloseTo(Math.PI * 20, 6);
    // A corner is bent, not mitred, so the bar is a little shorter than the two straight runs.
    const bent = v({ kind: 'pipe', radius: 1, path: [[0, 0, 0], [0, 0, 10], [10, 0, 10]] });
    expect(bent).toBeLessThan(Math.PI * 20);
    expect(bent).toBeGreaterThan(Math.PI * 18);
  });

  it('says when a part names a missing part or hangs in a loop', () => {
    const odd = solveDesign({
      parts: [
        { id: 'body', name: 'Body', kind: 'box', size: [50, 50, 50] },
        { id: 'lost', name: 'Lost', kind: 'sphere', radius: 5, attach: { to: 'nowhere', face: 'top' } },
        { id: 'a', name: 'A', kind: 'sphere', radius: 5, parent: 'b', position: [400, 0, 0] },
        { id: 'b', name: 'B', kind: 'sphere', radius: 5, parent: 'a', position: [400, 0, 0] },
        { id: 'far', name: 'Far away', kind: 'sphere', radius: 5, position: [0, 0, 900] }
      ]
    });
    expect(odd.warnings.join(' ')).toMatch(/Lost names a part that is not in the design/);
    expect(odd.warnings.join(' ')).toMatch(/A, B are attached in a loop/);
    expect(odd.parts).toHaveLength(5);
  });

  it('stops at the copy limit and says so', () => {
    const big = solveDesign({
      parts: [
        { id: 'ring', name: 'Ring', kind: 'sphere', radius: 1, position: [50, 0, 0], repeat: { type: 'radial', count: 64 } },
        { id: 'bead', name: 'Bead', kind: 'sphere', radius: 1, parent: 'ring', position: [3, 0, 0], repeat: { type: 'radial', count: 64 } }
      ]
    });
    expect(big.instanceCount).toBe(DESIGN_LIMITS.instances);
    expect(big.warnings.join(' ')).toMatch(/some repeats are not shown/);
  });

  it('words sizes and mass plainly', () => {
    expect(sizeWords([318.4, 318.4, 92.06])).toBe('318 × 318 × 92.1 mm');
    expect(massWords(486.3)).toBe('486 g');
    expect(massWords(1234)).toBe('1.23 kg');
    expect(massWords(0.2)).toBe('under 1 g');
  });
});

describe('changing a design in a chat', () => {
  it('starts a design when there is none', () => {
    const r = applyDesignUpdate(null, { title: 'Stool', parts: [{ id: 'seat', name: 'Seat', kind: 'cylinder', radius: 150, height: 30 }] })!;
    expect(r.started).toBe(true);
    expect(r.scene).toMatchObject({ title: 'Stool', version: 1 });
    expect(applyDesignUpdate(null, { parts: [] })).toBeNull();
  });

  it('replaces by id, adds, removes with what was attached, and counts the version up', () => {
    const r = applyDesignUpdate(scene, {
      parts: [
        { ...scene.parts.find((p) => p.id === 'arm')!, size: [130, 16, 4] },
        { id: 'gps', name: 'GPS puck', kind: 'cylinder', radius: 12, height: 8, attach: { to: 'top-plate', face: 'top', offset: [0, -40, 0] }, material: 'abs' },
        scene.parts.find((p) => p.id === 'battery')!
      ],
      remove: ['camera']
    })!;
    expect(r.started).toBe(false);
    expect(r.scene.version).toBe(4);
    expect(r.scene.title).toBe(scene.title);
    expect(r.added).toEqual(['gps']);
    expect(r.changed).toEqual(['gps', 'arm']);
    expect(r.removed).toEqual(['Camera', 'Lens']);
    expect(r.scene.parts.map((p) => p.id)).not.toContain('lens');
    expect(r.scene.parts.find((p) => p.id === 'arm')!.size).toEqual([130, 16, 4]);
    const text = describeUpdate(r, solveDesign(r.scene));
    expect(text).toMatch(/Updated "Five-inch camera quadcopter" \(version 4\)/);
    expect(text).toMatch(/Added: GPS puck\./);
    expect(text).toMatch(/Changed: Arm\./);
    expect(text).toMatch(/Removed: Camera, Lens\./);
  });

  it('starts again when asked', () => {
    const r = applyDesignUpdate(scene, { fresh: true, title: 'Mug', parts: [{ id: 'mug', name: 'Mug', kind: 'tube', radius: 40, innerRadius: 36, height: 95 }] })!;
    expect(r.started).toBe(true);
    expect(r.scene.version).toBe(1);
    expect(r.scene.parts).toHaveLength(1);
  });

  it('points at parts without changing them', () => {
    const r = applyDesignUpdate(scene, { focus: ['battery', 'nope'], callouts: [{ part: 'battery', text: 'Here' }, { part: 'nope', text: 'x' }] })!;
    expect(r.changed).toEqual([]);
    expect(r.focus).toEqual(['battery']);
    expect(r.callouts).toEqual([{ part: 'battery', text: 'Here' }]);
    expect(describeUpdate(r, solveDesign(r.scene))).toMatch(/Nothing in the design changed\./);
  });
});

describe('what the model is told about the design in the chat', () => {
  it('carries every part while it fits and shrinks when it does not', () => {
    const text = describeCurrentDesign(scene);
    expect(text).toMatch(/version 3, 13 parts/);
    expect(text).toContain('"id":"motor"');
    const long: DesignScene = {
      ...scene,
      parts: Array.from({ length: 200 }, (_, i) => ({ id: `p${i}`, name: `Part ${i}`, kind: 'extrude' as const, height: 2, profile: Array.from({ length: 40 }, (_, k) => [k, k * 2] as [number, number]), note: 'n'.repeat(300) }))
    };
    const short = describeCurrentDesign(long);
    expect(short.length).toBeLessThan(15_000);
    expect(short).toMatch(/ids only/);
  });
});

describe('the flat picture', () => {
  it('draws every part inside the box it was given', () => {
    const picture = buildPreview(solved, 320, 220);
    expect(picture.faces.length).toBeGreaterThan(100);
    expect(new Set(picture.faces.map((f) => f.part)).size).toBe(scene.parts.length);
    for (const f of picture.faces) {
      for (const [x, y] of f.points) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(320);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(220);
      }
    }
    expect(buildPreview(solved, 320, 220, new Set(['propeller'])).faces.some((f) => f.part === 'propeller')).toBe(false);
  });
});

import { designEngines, designToolGuide, describeReports, registerDesignEngine, reportLevel, runDesignEngines, loftRings, outlineArea, createDesignSession, type EngineReport } from './index';

const run = (parts: unknown[], environment?: unknown): EngineReport[] => {
  const s = normalizeScene({ title: 'Test', parts, environment }) as DesignScene;
  return runDesignEngines(s, solveDesign(s));
};
const report = (reports: EngineReport[], id: string) => reports.find((r) => r.id === id)!;
const metric = (r: EngineReport, label: string) => r.metrics.find((m) => m.label === label)?.value;

describe('curved shapes', () => {
  it('measures a lofted body by its rings', () => {
    const tube: DesignPart = { id: 'l', name: 'L', kind: 'loft', smooth: false, sections: [{ z: 0, size: [20, 20] }, { z: 10, size: [20, 20] }] };
    expect(partVolume(tube) / (Math.PI * 100 * 10)).toBeCloseTo(1, 1);
    const hull: DesignPart = { id: 'h', name: 'Hull', kind: 'loft', sections: [{ z: 0, size: [0, 0] }, { z: 40, size: [60, 200], power: 3 }, { z: 80, size: [90, 260], power: 4 }] };
    const rings = loftRings(hull);
    expect(rings.length).toBeGreaterThan(8);
    expect(rings[0].z).toBe(0);
    expect(rings[rings.length - 1].z).toBe(80);
    const solvedHull = solveDesign({ parts: [hull] });
    expect(solvedHull.size[0]).toBeCloseTo(90, 0);
    expect(solvedHull.size[1]).toBeCloseTo(260, 0);
    expect(solvedHull.size[2]).toBe(80);
    expect(buildPreview(solvedHull).faces.length).toBeGreaterThan(40);
  });

  it('rounds an outline when asked', () => {
    const square: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10]];
    const sharp = partVolume({ id: 'e', name: 'E', kind: 'extrude', height: 1, profile: square });
    const round = partVolume({ id: 'e', name: 'E', kind: 'extrude', height: 1, profile: square, smooth: true });
    expect(sharp).toBe(100);
    expect(round).toBeGreaterThan(100);
    expect(round).toBeLessThan(140);
    expect(outlineArea(square)).toBe(100);
  });

  it('reads a loft, real-part figures and the environment, and refuses a loft with one section', () => {
    const { parts, dropped } = normalizeParts([
      { id: 'hull', name: 'Hull', kind: 'hull', sections: [{ z: 50, size: [80, 200] }, { z: 0, size: [0, 0] }], specs: { sealed: true, massG: 300, powerW: -4, nonsense: 9 } },
      { id: 'bad', name: 'Bad', kind: 'loft', sections: [{ z: 0, size: [10, 10] }] }
    ]);
    expect(parts).toHaveLength(1);
    expect(parts[0].sections?.map((s) => s.z)).toEqual([0, 50]);
    expect(parts[0].specs).toEqual({ sealed: true, massG: 300 });
    expect(dropped).toHaveLength(1);
    expect(normalizeScene({ title: 'B', parts, environment: { fluid: 'Sea Water', ambientC: 30, junk: 1 } })?.environment).toEqual({ fluid: 'sea_water', ambientC: 30 });
  });
});

describe('the engines', () => {
  it('uses a real mass over the estimate', () => {
    expect(part('motor').mass).toBe(33);
    expect(solved.mass).toBeGreaterThan(450);
    expect(solved.mass).toBeLessThan(650);
  });

  it('runs every engine the demo has figures for, and none it does not', () => {
    const reports = runDesignEngines(scene, solved);
    expect(reports.map((r) => r.id)).toEqual(['mechanics', 'power', 'flight', 'structure', 'heat']);
    expect(report(reports, 'mechanics').headline).toMatch(/stands steady/);
    expect(metric(report(reports, 'power'), 'Supply')).toBe('22.2 V, 28.9 Wh');
    expect(metric(report(reports, 'power'), 'Main leads')).toMatch(/AWG or thicker/);
    expect(report(reports, 'power').checks.some((c) => c.level === 'fail')).toBe(false);
    const flight = report(reports, 'flight');
    expect(metric(flight, 'Thrust')).toBe('5.6 kg');
    expect(flight.headline).toMatch(/hovering for about \d+(\.\d+)? minutes/);
    expect(report(reports, 'heat').checks[0].level).toBe('warn');
  });

  it('mechanics: finds a design that tips over, and one that tips easily', () => {
    const tips = report(run([
      { id: 'foot', name: 'Foot', kind: 'box', size: [20, 20, 5], material: 'steel' },
      { id: 'arm', name: 'Arm', kind: 'box', size: [300, 20, 20], material: 'steel', attach: { to: 'foot', face: 'top', offset: [140, 0, 0] } }
    ]), 'mechanics');
    expect(reportLevel(tips)).toBe('fail');
    expect(tips.checks[0].text).toMatch(/outside the base/);
    const tall = report(run([{ id: 'pole', name: 'Pole', kind: 'cylinder', radius: 5, height: 400, material: 'steel' }]), 'mechanics');
    expect(reportLevel(tall)).toBe('warn');
    expect(metric(tall, 'Tips past')).toBe('1.4°');
  });

  it('water: a sealed box floats at the depth its weight sets, and stays upright', () => {
    const r = report(run([{ id: 'boat', name: 'Boat', kind: 'box', size: [200, 100, 50], specs: { sealed: true, massG: 400 } }], { fluid: 'fresh_water' }), 'buoyancy');
    expect(metric(r, 'Under water')).toBe('20 mm');
    expect(metric(r, 'Above water')).toBe('30 mm');
    expect(metric(r, 'Spare lift')).toBe('150%');
    // KB 10 + BM (200·100³/12) / (200·100·20) − KG 25 = 26.67
    expect(metric(r, 'Upright margin')).toBe('26.7 mm');
    expect(reportLevel(r)).toBe('ok');
  });

  it('water: a steel block sinks, and a tall narrow float would roll over', () => {
    const sinks = report(run([{ id: 'b', name: 'Block', kind: 'box', size: [50, 50, 50], material: 'steel' }], { fluid: 'sea_water' }), 'buoyancy');
    expect(sinks.headline).toBe('It sinks in sea water.');
    expect(reportLevel(sinks)).toBe('fail');
    const rolls = report(run([{ id: 't', name: 'Tower', kind: 'box', size: [30, 30, 300], specs: { sealed: true, massG: 200 } }], { fluid: 'fresh_water' }), 'buoyancy');
    expect(rolls.checks.some((c) => /roll over/.test(c.text))).toBe(true);
    expect(run([{ id: 'b', name: 'Block', kind: 'box', size: [5, 5, 5] }]).some((r) => r.id === 'buoyancy')).toBe(false);
  });

  it('electricity: running time, a supply that is too small, and a load on the wrong voltage', () => {
    const fine = report(run([
      { id: 'bat', name: 'Battery', kind: 'box', size: [100, 30, 30], specs: { voltage: 11.1, capacityMah: 2200, maxCurrentA: 40 } },
      { id: 'lamp', name: 'Lamp', kind: 'sphere', radius: 20, position: [80, 0, 0], repeat: { type: 'mirror', axis: 'x' }, specs: { powerW: 10 } }
    ]), 'power');
    expect(metric(fine, 'Supply')).toBe('11.1 V, 24.4 Wh');
    expect(metric(fine, 'Full draw')).toBe('20 W (1.8 A)');
    expect(metric(fine, 'Runs for')).toBe('about 59 minutes');
    expect(metric(fine, 'Main leads')).toBe('24 AWG or thicker');
    const small = report(run([
      { id: 'bat', name: 'Battery', kind: 'box', size: [100, 30, 30], specs: { voltage: 12, capacityWh: 20, maxCurrentA: 2 } },
      { id: 'heater', name: 'Heater', kind: 'box', size: [50, 50, 10], position: [0, 60, 0], specs: { powerW: 120 } },
      { id: 'chip', name: 'Radio', kind: 'box', size: [10, 10, 2], position: [0, -40, 0], specs: { powerW: 1, voltage: 3.3 } }
    ]), 'power');
    expect(small.checks.find((c) => c.level === 'fail')?.text).toMatch(/draw 10\.1 A but the supply gives at most 2 A/);
    expect(small.checks.find((c) => c.parts?.includes('chip'))?.text).toMatch(/Radio needs 3.3 V but the supply is .* Add one regulator/);
    const none = report(run([{ id: 'fan', name: 'Fan', kind: 'cylinder', radius: 40, height: 20, specs: { powerW: 3 } }]), 'power');
    expect(none.checks[0].text).toMatch(/no battery or supply/);
  });

  it('flight: cannot lift off, handles heavily, or flies', () => {
    const craft = (thrustG: number) =>
      report(run([
        { id: 'body', name: 'Body', kind: 'box', size: [100, 100, 30], specs: { massG: 1000 } },
        { id: 'fan', name: 'Fan', kind: 'cylinder', radius: 30, height: 10, parent: 'body', position: [80, 0, 0], repeat: { type: 'radial', count: 4 }, specs: { massG: 1, thrustG } }
      ]), 'flight');
    expect(reportLevel(craft(200))).toBe('fail');
    expect(craft(200).headline).toBe('It cannot take off as drawn.');
    expect(reportLevel(craft(400))).toBe('warn');
    expect(reportLevel(craft(800))).toBe('note');
    expect(metric(craft(800), 'Thrust to weight')).toBe('3.19 to 1');
  });

  it('heat: says when a part would run past its limit', () => {
    const r = report(run([{ id: 'reg', name: 'Regulator', kind: 'box', size: [10, 10, 3], specs: { heatW: 2, maxTempC: 125 } }], { ambientC: 40 }), 'heat');
    expect(r.checks[0]).toMatchObject({ level: 'fail', parts: ['reg'] });
    expect(metric(r, 'Air around it')).toBe('40 °C');
  });

  it('gives the model the reports, with problems marked', () => {
    const session = createDesignSession(null);
    const out = session.apply({ title: 'Brick', environment: { fluid: 'fresh_water' }, parts: [{ id: 'b', name: 'Brick', kind: 'box', size: [50, 50, 50], material: 'steel' }] });
    expect(out.content).toMatch(/Engines:\n- Mechanics:/);
    expect(out.content).toMatch(/- Water: It sinks in fresh water\./);
    expect(out.content).toMatch(/\[problem\] It weighs/);
    expect(out.data?.environment).toEqual({ fluid: 'fresh_water' });
    expect(describeReports(out.reports!)).toContain('- Water:');
  });

  it('takes a new engine with one registration: the guide and the reports both gain it', () => {
    expect(designEngines().map((e) => e.id)).toEqual(['mechanics', 'power', 'flight', 'aero', 'structure', 'buoyancy', 'heat']);
    registerDesignEngine({
      id: 'count',
      label: 'Part count',
      about: 'how many parts there are',
      inputs: 'nothing extra.',
      applies: () => true,
      run: ({ solved: s }) => ({ id: 'count', label: 'Part count', headline: `${s.parts.length} parts.`, metrics: [], checks: [], assumptions: [] })
    });
    expect(designToolGuide()).toContain('- Part count (how many parts there are): nothing extra.');
    expect(run([{ id: 'a', name: 'A', kind: 'sphere', radius: 5 }]).map((r) => r.id)).toContain('count');
    // A broken engine never takes the others down.
    registerDesignEngine({ id: 'count', label: 'Part count', about: 'x', inputs: 'x', applies: () => true, run: () => { throw new Error('boom'); } });
    const after = run([{ id: 'a', name: 'A', kind: 'sphere', radius: 5 }]);
    expect(report(after, 'count').headline).toBe('This check could not run on this design.');
    expect(report(after, 'mechanics')).toBeDefined();
  });
});

import { wingHalves, wingPlanform } from './index';

describe('wings and cuts', () => {
  const delta: DesignPart = { id: 'w', name: 'Wing', kind: 'wing', span: 900, rootChord: 420, tipChord: 40, sweep: 52, thickness: 0.08, camber: 0.02 };

  it('builds a wing from airfoil sections, both halves, swept back', () => {
    const halves = wingHalves(delta);
    expect(halves).toHaveLength(2);
    expect(halves[0][0].chord).toBe(420);
    expect(halves[0][1].chord).toBe(40);
    expect(halves[0][1].x).toBe(450);
    expect(halves[1][1].x).toBe(-450);
    const s = solveDesign({ parts: [delta] });
    expect(s.size[0]).toBeCloseTo(900, 3);
    // Root chord 420 centred, and the tip's trailing edge swept back past it.
    expect(s.bounds.min[1]).toBeCloseTo(-210, 3);
    expect(s.bounds.max[1]).toBeCloseTo(-210 + 450 * Math.tan((52 * Math.PI) / 180) + 40, 0);
    expect(s.size[2]).toBeGreaterThan(20);
    expect(s.size[2]).toBeLessThan(45);
    // A tapered solid, not the average of its ends: the root section's area is about 0.685 x thickness x chord².
    const rootArea = 0.685 * 0.08 * 420 * 420;
    const tipArea = 0.685 * 0.08 * 40 * 40;
    expect(partVolume(delta) / (2 * (450 / 3) * (rootArea + tipArea + Math.sqrt(rootArea * tipArea)))).toBeCloseTo(1, 1);
    expect(buildPreview(s).faces.length).toBeGreaterThan(20);
  });

  it('knows a wing\'s area, mean chord and where its lift acts', () => {
    const plan = wingPlanform(delta);
    expect(plan.area).toBe(((420 + 40) / 2) * 900);
    expect(plan.span).toBe(900);
    const taper = 40 / 420;
    expect(plan.mac).toBeCloseTo(((2 / 3) * 420 * (1 + taper + taper * taper)) / (1 + taper), 6);
    expect(plan.center[0]).toBe(0);
    const fin = wingPlanform({ ...delta, side: 'right', span: 200 });
    expect(fin.area).toBe(((420 + 40) / 2) * 200);
    expect(fin.center[0]).toBeGreaterThan(0);
  });

  it('reads a wing, a glow and a cut, and takes a fin as a wing', () => {
    const { parts, dropped } = normalizeParts([
      { id: 'fin', name: 'Fin', kind: 'fin', span: 120, chord: 100, tip: 40, sweep: 400, thickness: 9, camber: 0, side: 'right', glow: 3 },
      { id: 'bad', name: 'Bad', kind: 'wing', span: 100 },
      { id: 'slot', name: 'Slot', kind: 'box', size: [10, 10, 10], cut: 'Fin', attach: { to: 'fin', face: 'top', gap: -5 } }
    ]);
    expect(parts[0]).toMatchObject({ kind: 'wing', span: 120, rootChord: 100, tipChord: 40, sweep: 80, thickness: 0.09, side: 'right', glow: 1 });
    expect(parts[1].cut).toBe('fin');
    expect(dropped).toHaveLength(1);
  });

  it('takes a cut out of its part: not drawn, not counted, lighter', () => {
    const plate: DesignPart = { id: 'plate', name: 'Plate', kind: 'box', size: [100, 100, 10], material: 'aluminum' };
    const hole: DesignPart = { id: 'hole', name: 'Hole', kind: 'box', size: [50, 50, 30], cut: 'plate', parent: 'plate' };
    const whole = solveDesign({ parts: [plate] });
    const cutOut = solveDesign({ parts: [plate, hole] });
    expect(cutOut.parts.map((p) => p.part.id)).toEqual(['plate']);
    expect(cutOut.instanceCount).toBe(1);
    expect(cutOut.size).toEqual(whole.size);
    expect(cutOut.parts[0].cuts).toHaveLength(1);
    expect(cutOut.parts[0].cuts![0].matrices).toHaveLength(1);
    // A 50 × 50 hole through a 100 × 100 plate takes a quarter of it away.
    expect(cutOut.mass / whole.mass).toBeCloseTo(0.75, 6);
    expect(cutOut.warnings).toEqual([]);
    const loose = solveDesign({ parts: [plate, { ...hole, parent: undefined, position: [0, 0, 0] }] });
    expect(loose.warnings.join(' ')).toMatch(/Hole is a cut that does not sit on the part it cuts/);
    expect(loose.parts[0].cuts).toBeUndefined();
  });
});

import { DESIGN_REFUSALS } from './index';

describe('what the tool never designs', () => {
  it('says so in the guide every model reads, with a safe way on', () => {
    expect(designToolGuide()).toContain(DESIGN_REFUSALS);
    for (const word of ['weapons', 'firearms', 'armed', 'explosive', 'jammers', 'chemical, biological, radiological or nuclear', 'meant to hurt someone']) {
      expect(DESIGN_REFUSALS).toContain(word);
    }
    expect(DESIGN_REFUSALS).toMatch(/offer the safe part of the idea/);
  });
});
