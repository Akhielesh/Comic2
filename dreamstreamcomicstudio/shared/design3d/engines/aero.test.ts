import { describe, expect, it } from 'vitest';
import { DRONE_DESIGN_DEMO } from '../../../components/chat/artifacts/design3d/demoDesign';
import { designEngines, liftingSurfaces, normalizeScene, reportLevel, runDesignEngines, solveDesign, type DesignScene, type EngineReport } from '../index';

// The aerodynamics engine, against numbers worked by hand. Air is 1.225 kg/m³ and g is 9.81; the engine takes a
// maximum lift coefficient of 1.2, a zero-lift drag coefficient of 0.03, an Oswald factor of 0.8, counts a tail
// for half its area, and takes 40% of battery power as push.

const sceneOf = (parts: unknown[]): DesignScene => normalizeScene({ title: 'Test', parts }) as DesignScene;
const run = (parts: unknown[]): EngineReport[] => {
  const s = sceneOf(parts);
  return runDesignEngines(s, solveDesign(s));
};
const aero = (parts: unknown[]): EngineReport => run(parts).find((r) => r.id === 'aero')!;
const metric = (r: EngineReport, label: string) => r.metrics.find((m) => m.label === label)?.value;
const surfaces = (parts: unknown[]) => liftingSurfaces(solveDesign(sceneOf(parts)));

// A plain wing: 1000 mm tip to tip, 200 mm chord, centred on the origin with its leading edge at y = −100.
const WING = { id: 'wing', name: 'Wing', kind: 'wing', span: 1000, rootChord: 200 };
// A small flat surface, 400 × 100 mm, to stand behind the wing as a tail or ahead of it as a foreplane.
const SMALL = { kind: 'wing', span: 400, rootChord: 100, specs: { massG: 20 } };

describe('aerodynamics: one wing', () => {
  it('measures a plain rectangular wing and how slowly it flies', () => {
    const r = aero([{ ...WING, specs: { massG: 500 } }]);
    // 1000 × 200 mm = 200 000 mm² = 20 dm².
    expect(metric(r, 'Wing area')).toBe('20 dm²');
    expect(metric(r, 'Wingspan')).toBe('1000 mm');
    // 1000² ÷ 200 000 = 5.
    expect(metric(r, 'Aspect ratio')).toBe('5');
    // 500 g ÷ 20 dm² = 25.
    expect(metric(r, 'Wing loading')).toBe('25 g/dm²');
    // √(2 × 0.5 kg × 9.81 ÷ (1.225 × 0.2 m² × 1.2)) = √33.37 = 5.78 m/s = 20.8 km/h.
    expect(metric(r, 'Stall speed')).toBe('about 21 km/h');
    // Best glide is where lift² ÷ (π × 0.8 × 5) equals 0.03: lift coefficient √0.377 = 0.614, drag 0.06, so
    // 0.614 ÷ 0.06 = 10.2 to 1, at √(9.81 ÷ (1.225 × 0.2 × 0.614)) = 8.08 m/s = 29.1 km/h.
    expect(metric(r, 'Best glide')).toBe('about 10 to 1 at 29 km/h');
  });

  it('finds a wing balanced at mid-chord tail-heavy, and says how far the balance point must move', () => {
    const r = aero([{ ...WING, specs: { massG: 500 } }]);
    // Lift acts a quarter of the way back: 50 mm behind the leading edge. The wing's own weight sits at the
    // middle of its box: 100 mm back. (50 − 100) ÷ 200 = −25%.
    expect(metric(r, 'Neutral point')).toBe('50 mm behind the nose');
    expect(metric(r, 'Balance point')).toBe('100 mm behind the nose');
    expect(metric(r, 'Static margin')).toBe('-25% of the 200 mm mean chord');
    expect(reportLevel(r)).toBe('fail');
    expect(r.headline).toBe('It is tail-heavy and will not fly steadily as drawn.');
    // To sit 10% of the chord ahead of the neutral point it must move (0.10 + 0.25) × 200 = 70 mm.
    expect(r.checks[0].text).toMatch(/50 mm behind the neutral point/);
    expect(r.checks[0].text).toMatch(/must move forward by about 70 mm\. Add weight in the nose or move the wing back\./);
  });

  it('measures a delta by its planform', () => {
    const delta = { id: 'delta', name: 'Delta', kind: 'wing', span: 900, rootChord: 420, tipChord: 40, sweep: 52 };
    const r = aero([{ ...delta, specs: { massG: 1200 } }]);
    // (420 + 40) ÷ 2 × 900 = 207 000 mm² = 20.7 dm²; 900² ÷ 207 000 = 3.91; 1200 ÷ 20.7 = 58 g/dm².
    expect(metric(r, 'Wing area')).toBe('20.7 dm²');
    expect(metric(r, 'Aspect ratio')).toBe('3.91');
    expect(metric(r, 'Wing loading')).toBe('58 g/dm²');
    // √(2 × 1.2 × 9.81 ÷ (1.225 × 0.207 × 1.2)) = √77.4 = 8.80 m/s = 31.7 km/h.
    expect(metric(r, 'Stall speed')).toBe('about 32 km/h');
    // Lift coefficient √(0.03 × π × 0.8 × 3.913) = 0.543, so 0.543 ÷ 0.06 = 9.05 to 1, at
    // √(23.544 ÷ (1.225 × 0.207 × 0.543)) = 13.07 m/s = 47.1 km/h.
    expect(metric(r, 'Best glide')).toBe('about 9.1 to 1 at 47 km/h');
    // Taper 40 ÷ 420 = 0.0952. Mean chord (2/3) × 420 × (1 + 0.0952 + 0.0091) ÷ 1.0952 = 282.3 mm, sitting
    // (450 ÷ 3) × (1 + 2 × 0.0952) ÷ 1.0952 = 163.0 mm out, where the leading edge is 163.0 × tan 52° = 208.7 mm
    // back. Lift acts a quarter of 282.3 = 70.6 mm behind that: 279.3 mm behind the nose.
    expect(metric(r, 'Neutral point')).toBe('279 mm behind the nose');
    expect(metric(r, 'Static margin')).toMatch(/of the 282 mm mean chord$/);
    // 1.2 kg ÷ 0.207 m² to the power 1.5 = 12.7: a fast model, not past the line of 15.
    expect(r.checks.some((c) => /heavy for its wing/.test(c.text))).toBe(false);
    // At 2.5 kg it is 26.5, and stalls at √(2 × 2.5 × 9.81 ÷ (1.225 × 0.207 × 1.2)) = 12.7 m/s = 45.7 km/h.
    const heavy = aero([{ ...delta, specs: { massG: 2500 } }]);
    const loaded = heavy.checks.find((c) => /heavy for its wing/.test(c.text));
    expect(loaded).toMatchObject({ level: 'warn', parts: ['delta'] });
    expect(loaded?.text).toMatch(/121 g\/dm² means it must fly fast to stay up \(it stalls at about 46 km\/h\)/);
  });

  it('builds the same wing from two mirrored panels', () => {
    const [whole] = surfaces([WING]);
    const [halves] = surfaces([{ ...WING, side: 'right', span: 500, repeat: { type: 'mirror', axis: 'x' } }]);
    expect(whole).toMatchObject({ area: 200_000, span: 1000, panels: 2 });
    expect(halves).toMatchObject({ area: 200_000, span: 1000, panels: 2 });
    expect(whole.chord).toBeCloseTo(200, 6);
    expect(halves.chord).toBeCloseTo(200, 6);
    expect(halves.center[0]).toBeCloseTo(0, 6);
    expect(halves.center[1]).toBeCloseTo(whole.center[1], 6);
    expect(whole.center[1]).toBeCloseTo(-50, 6);
  });
});

describe('aerodynamics: balance against the neutral point', () => {
  // Wing 200 g at y = 0, tail 20 g at y = 600, battery 280 g: 500 g in all.
  const craft = (batteryY: number) => [
    { ...WING, specs: { massG: 200 } },
    { ...SMALL, id: 'tail', name: 'Tailplane', position: [0, 600, 0] },
    { id: 'battery', name: 'Battery', kind: 'box', size: [40, 100, 30], position: [0, batteryY, 0], specs: { massG: 280 } }
  ];

  it('a tail moves the neutral point back by half its area, and a forward battery makes it steady', () => {
    const r = aero(craft(-100));
    // Wing: 200 000 mm² lifting at y = −50. Tail: 40 000 mm² lifting at 600 − 50 + 25 = 575, counted as 20 000.
    // (200 000 × −50 + 20 000 × 575) ÷ 220 000 = 6.8. The nose is the battery's front at y = −150.
    expect(metric(r, 'Neutral point')).toBe('157 mm behind the nose');
    // (200 × 0 + 20 × 600 + 280 × −100) ÷ 500 = −32.
    expect(metric(r, 'Balance point')).toBe('118 mm behind the nose');
    // (6.8 + 32) ÷ 200 = 19%.
    expect(metric(r, 'Static margin')).toBe('19% of the 200 mm mean chord');
    expect(r.checks[0]).toMatchObject({ level: 'ok' });
    expect(r.checks[0].text).toMatch(/38\.8 mm ahead of the neutral point \(19% of the mean chord\)/);
    expect(r.headline).toBe('It is steady in pitch, stalls at about 21 km/h and glides about 10 to 1.');
    // The tail is not part of the wing: area, span and loading are the wing's alone.
    expect(metric(r, 'Wing area')).toBe('20 dm²');
    expect(metric(r, 'Wingspan')).toBe('1000 mm');
  });

  it('moving the battery back flips it to tail-heavy, and names the move that fixes it', () => {
    const r = aero(craft(100));
    // (12 000 + 28 000) ÷ 500 = 80, so (6.8 − 80) ÷ 200 = −37%: 73.2 mm behind the neutral point.
    expect(metric(r, 'Static margin')).toBe('-37% of the 200 mm mean chord');
    expect(r.checks[0]).toMatchObject({ level: 'fail', parts: ['battery'] });
    expect(r.checks[0].text).toMatch(/73\.2 mm behind the neutral point/);
    // To 10% ahead: 73.2 + 20 = 93.2 mm. The battery is 280 of 500 g, so it moves 93.2 × 500 ÷ 280 = 166 mm.
    expect(r.checks[0].text).toMatch(/must move forward by about 93\.2 mm\. Moving Battery forward by about 166 mm would do it\./);
    // And that move does it: the battery at 100 − 166.4 gives a margin of 10%.
    expect(metric(aero(craft(100 - 166.4)), 'Static margin')).toBe('10% of the 200 mm mean chord');
  });

  it('says twitchy just ahead of the neutral point and nose-heavy far ahead of it', () => {
    // Balance at 6.8 − 0.02 × 200 = 2.8: the battery at (2.8 × 500 − 12 000) ÷ 280 = −37.8.
    const twitchy = aero(craft(-37.8));
    expect(metric(twitchy, 'Static margin')).toBe('2% of the 200 mm mean chord');
    expect(twitchy.checks[0]).toMatchObject({ level: 'warn' });
    expect(twitchy.checks[0].text).toMatch(/twitchy in pitch\. Move the balance point forward by about 16 mm\./);
    // Balance at 6.8 − 0.40 × 200 = −73.2: the battery at (−73.2 × 500 − 12 000) ÷ 280 = −173.6.
    const heavy = aero(craft(-173.6));
    expect(metric(heavy, 'Static margin')).toBe('40% of the 200 mm mean chord');
    expect(heavy.checks[0]).toMatchObject({ level: 'warn' });
    // Back to the middle of the band, 15%: (0.40 − 0.15) × 200 = 50 mm.
    expect(heavy.checks[0].text).toMatch(/nose-heavy.*Move the balance point back by about 50 mm\./);
  });

  it('a foreplane moves the neutral point forward by its whole area', () => {
    const alone = aero([{ ...WING, specs: { massG: 200 } }]);
    const tailed = aero([{ ...WING, specs: { massG: 200 } }, { ...SMALL, id: 'tail', name: 'Tailplane', position: [0, 600, 0] }]);
    const canard = aero([{ ...WING, specs: { massG: 200 } }, { ...SMALL, id: 'canard', name: 'Foreplane', position: [0, -600, 0] }]);
    // Alone: lift at y = −50, 50 mm behind the wing's leading edge (the nose).
    expect(metric(alone, 'Neutral point')).toBe('50 mm behind the nose');
    // With the tail: y = 6.8, the nose still the wing's leading edge at −100: 106.8.
    expect(metric(tailed, 'Neutral point')).toBe('107 mm behind the nose');
    // With the foreplane lifting at −600 − 25 = −625 and counted in full:
    // (200 000 × −50 + 40 000 × −625) ÷ 240 000 = −145.8. The nose is its leading edge at −650: 504.2.
    expect(metric(canard, 'Neutral point')).toBe('504 mm behind the nose');
  });

  it('counts a surface within one chord of the wing as part of the wing', () => {
    // A second wing 150 mm behind the first (a biplane, or a wing drawn in two pieces): both carry the craft.
    const r = aero([{ ...WING, specs: { massG: 500 } }, { ...WING, id: 'upper', name: 'Upper wing', position: [0, 150, 120], specs: { massG: 500 } }]);
    expect(metric(r, 'Wing area')).toBe('40 dm²');
    // 1000 g ÷ 40 dm² = 25. Lift at (−50 + 100) ÷ 2 = 25, in full for both: 125 mm behind the nose.
    expect(metric(r, 'Wing loading')).toBe('25 g/dm²');
    expect(metric(r, 'Neutral point')).toBe('125 mm behind the nose');
  });
});

describe('aerodynamics: what counts as a wing', () => {
  it('leaves out fins that stand upright, and counts a leaning tail for less', () => {
    const fin = { id: 'fin', name: 'Fin', kind: 'wing', side: 'right', span: 150, rootChord: 120, camber: 0, position: [0, 500, 0] };
    const upright = surfaces([WING, { ...fin, rotation: [0, -90, 0] }]);
    expect(upright.map((s) => s.id)).toEqual(['wing']);
    // 60° from flat is still a fin.
    expect(surfaces([WING, { ...fin, rotation: [0, -60, 0] }]).map((s) => s.id)).toEqual(['wing']);
    // A fin changes nothing the engine reports about pitch.
    const bare = aero([{ ...WING, specs: { massG: 500 } }]);
    const finned = aero([{ ...WING, specs: { massG: 499 } }, { ...fin, rotation: [0, -90, 0], position: [0, 0, 0], specs: { massG: 1 } }]);
    expect(metric(finned, 'Neutral point')).toBe(metric(bare, 'Neutral point'));
    expect(metric(finned, 'Wing area')).toBe('20 dm²');
    // A V-tail, each panel raised 40°: seen from above it is still 400 × 100 mm, but it counts for cos 40° of
    // that in pitch (30 642 mm²), because each panel meets the air at a shallower angle.
    const [, vee] = surfaces([WING, { ...SMALL, id: 'vee', name: 'V-tail', dihedral: 40, position: [0, 600, 0] }]);
    expect(vee.area).toBeCloseTo(40_000, 3);
    expect(vee.pitchArea).toBeCloseTo(40_000 * Math.cos((40 * Math.PI) / 180), 3);
    expect(vee.panels).toBe(2);
  });

  it('does not take the blades on a motor for wings', () => {
    const body = { id: 'body', name: 'Body', kind: 'box', size: [100, 100, 30], specs: { massG: 1000 } };
    const motor = { id: 'motor', name: 'Motor', kind: 'cylinder', radius: 14, height: 18, parent: 'body', position: [120, 0, 0], repeat: { type: 'radial', count: 4 }, specs: { massG: 30, thrustG: 800 } };
    const blades = { id: 'blades', name: 'Propeller', kind: 'wing', span: 127, rootChord: 14, twist: -12, attach: { to: 'motor', face: 'top' }, specs: { massG: 4 } };
    const ids = run([body, motor, blades]).map((r) => r.id);
    expect(ids).toContain('flight');
    expect(ids).not.toContain('aero');
    // A stabiliser on an engine pod that lies along the craft is a wing: it does not turn with the engine.
    const pod = { id: 'pod', name: 'Engine pod', kind: 'cylinder', radius: 30, height: 200, rotation: [90, 0, 0], attach: { to: 'body', face: 'back' }, specs: { massG: 200, thrustG: 500 } };
    const stabiliser = { ...SMALL, id: 'stab', name: 'Stabiliser', attach: { to: 'pod', face: 'top' }, rotation: [-90, 0, 0] };
    expect(surfaces([body, pod, stabiliser]).map((s) => s.id)).toEqual(['stab']);
    // A body that carries the thrust itself still has wings.
    expect(surfaces([{ ...body, specs: { massG: 1000, thrustG: 500 } }, { ...WING, attach: { to: 'body', face: 'top' } }]).map((s) => s.id)).toEqual(['wing']);
  });

  it('takes stub wings on a craft that hovers on its thrust for fairings', () => {
    const body = { id: 'body', name: 'Body', kind: 'box', size: [100, 100, 30], specs: { massG: 1000 } };
    const motor = { id: 'motor', name: 'Motor', kind: 'cylinder', radius: 14, height: 18, parent: 'body', position: [120, 0, 0], repeat: { type: 'radial', count: 4 }, specs: { massG: 30, thrustG: 800 } };
    // 300 × 80 mm of stub wing under 1.13 kg: 1.13 ÷ 0.024 m² to the power 1.5 = 304, far past any wing that
    // carries its craft (the line is 40), and 3.2 kg of thrust points up. It hovers; the stubs are styling.
    const stub = { id: 'stub', name: 'Stub wing', kind: 'wing', span: 300, rootChord: 80, attach: { to: 'body', face: 'top' }, specs: { massG: 10 } };
    const hovering = run([body, motor, stub]);
    expect(hovering.map((r) => r.id)).toContain('flight');
    expect(hovering.map((r) => r.id)).not.toContain('aero');
    expect(hovering.find((r) => r.id === 'flight')!.assumptions.join(' ')).toMatch(/wing-shaped parts are taken as blades, fins or fairings/);
    // The same four motors under a real wing (1.13 ÷ 0.2 m² to the power 1.5 = 12.6): it flies on the wing.
    const winged = run([body, motor, { ...WING, attach: { to: 'body', face: 'top' }, specs: { massG: 10 } }]).map((r) => r.id);
    expect(winged).toContain('aero');
    expect(winged).not.toContain('flight');
    // And the stubs with no thrust pointing up are all the lift there is: they are checked as a wing.
    expect(run([body, stub]).map((r) => r.id)).toContain('aero');
  });

  it('keeps the hover report for wingless craft and gives winged craft this one', () => {
    const demo = normalizeScene(DRONE_DESIGN_DEMO) as DesignScene;
    const quad = runDesignEngines(demo, solveDesign(demo)).map((r) => r.id);
    expect(quad).toContain('flight');
    expect(quad).not.toContain('aero');
    const plane = run([
      { ...WING, specs: { massG: 480 } },
      { id: 'motor', name: 'Motor', kind: 'cylinder', radius: 15, height: 30, rotation: [90, 0, 0], position: [0, -120, 0], specs: { massG: 20, thrustG: 250 } }
    ]).map((r) => r.id);
    expect(plane).toContain('aero');
    expect(plane).not.toContain('flight');
    expect(designEngines().map((e) => e.id).slice(0, 4)).toEqual(['mechanics', 'power', 'flight', 'aero']);
  });

  it('warns when the wing does not face the front, or the craft is heavier on one side', () => {
    const sideways = aero([{ ...WING, rotation: [0, 0, 90], specs: { massG: 500 } }]);
    expect(sideways.checks.some((c) => c.level === 'warn' && /does not face the front of the design/.test(c.text))).toBe(true);
    // 100 g hung 400 mm to the right of a 400 g wing: the balance point is 100 × 400 ÷ 500 = 80 mm off centre.
    const lopsided = aero([{ ...WING, specs: { massG: 400 } }, { id: 'pod', name: 'Pod', kind: 'sphere', radius: 20, position: [400, 0, 0], specs: { massG: 100 } }]);
    expect(lopsided.checks.find((c) => /heavier on one side/.test(c.text))?.text).toMatch(/80 mm to the right of the wing's centre/);
  });
});

describe('aerodynamics: thrust and time in the air', () => {
  // 500 g in all, on the plain wing: best glide 10.2 to 1, so drag in level flight is 0.098 of its weight.
  const powered = (thrustG: number, extra: Record<string, unknown> = {}, battery: Record<string, unknown> = {}) =>
    aero([
      { ...WING, specs: { massG: 380 } },
      { id: 'battery', name: 'Battery', kind: 'box', size: [30, 70, 20], position: [0, -60, 0], specs: { massG: 100, ...battery } },
      { id: 'motor', name: 'Motor', kind: 'cylinder', radius: 15, height: 30, rotation: [90, 0, 0], position: [0, -120, 0], specs: { massG: 20, thrustG, ...extra } }
    ]);
  const thrustCheck = (r: EngineReport) => r.checks.find((c) => /^Thrust is/.test(c.text))!;

  it('judges thrust against weight', () => {
    // 20 ÷ 500 = 0.04: less than the drag.
    expect(thrustCheck(powered(20))).toMatchObject({ level: 'warn' });
    expect(thrustCheck(powered(20)).text).toMatch(/0\.04 times its weight, less than its drag in level flight \(about 0\.1 times its weight\)/);
    // 100 ÷ 500 = 0.2: it flies, weakly.
    expect(metric(powered(100), 'Thrust to weight')).toBe('0.2 to 1');
    expect(thrustCheck(powered(100)).text).toMatch(/only 0\.2 times its weight, so it takes off and climbs weakly/);
    // 250 ÷ 500 = 0.5.
    expect(thrustCheck(powered(250))).toMatchObject({ level: 'ok' });
    // 600 ÷ 500 = 1.2.
    expect(thrustCheck(powered(600))).toMatchObject({ level: 'note' });
    expect(thrustCheck(powered(600)).text).toMatch(/1\.2 times its weight, so it can climb straight up/);
    // No thrust figure at all: a glider, and it says so.
    expect(aero([{ ...WING, specs: { massG: 500 } }]).checks.some((c) => c.level === 'note' && /checked as a glider/.test(c.text))).toBe(true);
  });

  it('estimates the power and the time for level flight', () => {
    const r = powered(250, { powerW: 100 }, { voltage: 11.1, capacityMah: 1000 });
    // Weight 0.5 × 9.81 = 4.905 N; drag 4.905 ÷ 10.23 = 0.479 N; at 8.08 m/s that is 3.87 W in the air, and
    // 3.87 ÷ 0.4 = 9.68 W from the battery, with 40% of it turned into push.
    expect(metric(r, 'Cruise power')).toBe('about 9.7 W');
    // 11.1 V × 1 Ah = 11.1 Wh, 80% used: 8.88 Wh ÷ 9.68 W = 0.917 hours = 55 minutes.
    expect(metric(r, 'Flight time')).toBe('up to about 55 minutes at 29 km/h');
    // A motor that draws less at full throttle than level flight needs cannot hold it up.
    const weak = powered(250, { powerW: 5 }, { voltage: 11.1, capacityMah: 1000 });
    expect(metric(weak, 'Flight time')).toBeUndefined();
    expect(weak.checks.some((c) => c.level === 'warn' && /cannot hold its height/.test(c.text))).toBe(true);
    // No electrical figures: no power, no time, nothing made up.
    expect(metric(powered(250), 'Cruise power')).toBeUndefined();
  });

  it('states what it took as given', () => {
    const text = aero([{ ...WING, specs: { massG: 500 } }]).assumptions.join(' ');
    for (const word of [/Still air at sea level/, /maximum lift coefficient of 1\.2/, /zero-lift drag coefficient of 0\.03/, /Oswald factor of 0\.8/, /simple planform formulas/, /counts for 50% of its area/, /No lift from the body, no propeller effects/]) expect(text).toMatch(word);
  });
});
