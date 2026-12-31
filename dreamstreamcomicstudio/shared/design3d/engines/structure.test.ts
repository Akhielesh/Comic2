import { describe, expect, it } from 'vitest';
import { DRONE_DESIGN_DEMO } from '../../../components/chat/artifacts/design3d/demoDesign';
import { MATERIAL_STRENGTH, designEngines, normalizeScene, reportLevel, runDesignEngines, solveDesign, wingRootModulus, type DesignPart, type DesignScene, type EngineReport } from '../index';

// The structure engine, against numbers worked by hand. Stress is bending ÷ section modulus, in N·mm ÷ mm³ = MPa;
// g is 9.81; wings carry 4 times the craft's weight; the safety factor is the material's typical strength ÷ stress.

const run = (parts: unknown[]): EngineReport[] => {
  const s = normalizeScene({ title: 'Test', parts }) as DesignScene;
  return runDesignEngines(s, solveDesign(s));
};
const structure = (parts: unknown[]): EngineReport | undefined => run(parts).find((r) => r.id === 'structure');
const metric = (r: EngineReport | undefined, label: string) => r?.metrics.find((m) => m.label === label)?.value;

describe('structure: a bar that carries a motor', () => {
  const body = { id: 'body', name: 'Body', kind: 'box', size: [40, 40, 20], specs: { massG: 500 } };
  // The arm runs from x = 20 to x = 220; the motor stands on it, centred at x = 120 + 90 = 210.
  const arm = (material: string, thick: number) => ({ id: 'arm', name: 'Arm', kind: 'box', size: [200, 20, thick], parent: 'body', position: [120, 0, 0], material });
  const motor = (thrustG: number) => ({ id: 'motor', name: 'Motor', kind: 'cylinder', radius: 10, height: 20, attach: { to: 'arm', face: 'top', offset: [90, 0, 0] }, specs: { massG: 30, thrustG } });

  it('bends it by the thrust, from where it is held to where the motor stands', () => {
    const r = structure([body, arm('aluminum', 5), motor(1000)])!;
    // Held at its inner end, x = 20: the motor is 190 mm out. 1 kg × 9.81 = 9.81 N × 190 mm = 1864 N·mm.
    // A 20 × 5 mm bar bent the flat way: 20 × 5² ÷ 6 = 83.3 mm³. 1864 ÷ 83.3 = 22.4 MPa. Aluminium takes 240:
    // 240 ÷ 22.4 = 10.7.
    expect(metric(r, 'Weakest')).toBe('Arm, safety factor 11');
    expect(metric(r, 'Parts checked')).toBe('1');
    expect(r.checks).toEqual([{ level: 'ok', text: 'Arm has a safety factor of 11 against the full thrust of what it carries.', parts: ['arm'] }]);
    expect(r.headline).toBe('The parts that carry the loads of flight are strong enough; the weakest is Arm, with a safety factor of 11.');
  });

  it('says when it would break, and when it is close', () => {
    // PLA, 3 mm thick: 20 × 3² ÷ 6 = 30 mm³; 1864 ÷ 30 = 62.1 MPa against 45: 0.72.
    const breaks = structure([body, arm('pla', 3), motor(1000)])!;
    expect(reportLevel(breaks)).toBe('fail');
    expect(breaks.headline).toBe('Arm would break under the loads of flight as drawn.');
    expect(breaks.checks[0].text).toBe('Arm would break: the full thrust of what it carries puts about 62.1 MPa on the end where it is held, and PLA plastic takes about 45 MPa (safety factor 0.7). Make it deeper or shorter, or use a stronger material.');
    // PLA, 5 mm thick, 1.6 kg of thrust: 15.70 N × 190 = 2982 N·mm ÷ 83.3 = 35.8 MPa against 45: 1.26.
    const close = structure([body, arm('pla', 5), motor(1600)])!;
    expect(reportLevel(close)).toBe('warn');
    expect(close.checks[0].text).toMatch(/^Arm is close to its limit: .* puts about 35\.8 MPa .* \(safety factor 1\.3; aim for 1\.5 or more\)/);
  });

  it('checks a tube, and only the thrust that pushes across it', () => {
    // A carbon tube along X from x = 20 to 320, with the motor on its far end pushing upward: the motor is
    // 20 mm long, so it is centred 10 mm past the end, 310 mm from where the tube is held.
    const boom = { id: 'boom', name: 'Boom', kind: 'tube', radius: 5, innerRadius: 4, height: 300, rotation: [0, 90, 0], parent: 'body', position: [170, 0, 0], material: 'carbon_fiber' };
    const up = { id: 'motor', name: 'Motor', kind: 'cylinder', radius: 10, height: 20, rotation: [0, -90, 0], attach: { to: 'boom', face: 'top' }, specs: { massG: 30, thrustG: 500 } };
    // 0.5 kg × 9.81 = 4.905 N × 310 = 1521 N·mm. Tube: π × (5⁴ − 4⁴) ÷ (4 × 5) = 57.96 mm³. 26.2 MPa
    // against 500: 19.1.
    expect(metric(structure([body, boom, up]), 'Weakest')).toBe('Boom, safety factor 19');
    // The same motor turned to push along the tube bends nothing, so there is nothing to report.
    expect(structure([body, boom, { ...up, rotation: undefined }])).toBeUndefined();
  });

  it('holds the first part of a design at the balance point, and does not add the two sides together', () => {
    // A 400 mm bar with a motor 190 mm either side of the middle, and the weight hanging in the middle.
    const bar = { id: 'bar', name: 'Cross bar', kind: 'box', size: [400, 20, 10], material: 'aluminum' };
    const motors = { id: 'motor', name: 'Motor', kind: 'cylinder', radius: 10, height: 20, parent: 'bar', position: [190, 0, 15], repeat: { type: 'mirror', axis: 'x' }, specs: { massG: 30, thrustG: 1000 } };
    const battery = { id: 'battery', name: 'Battery', kind: 'box', size: [40, 80, 30], attach: { to: 'bar', face: 'bottom' }, specs: { massG: 300 } };
    const r = structure([bar, motors, battery])!;
    // Each side: 9.81 N × 190 mm = 1864 N·mm on 20 × 10² ÷ 6 = 333 mm³: 5.59 MPa against 240: 42.9.
    expect(metric(r, 'Weakest')).toBe('Cross bar, safety factor over 20');
    // One side alone would break a thinner PLA bar: 20 × 4² ÷ 6 = 53.3 mm³, 34.9 MPa against 45: 1.29.
    const thin = structure([{ ...bar, size: [400, 20, 4], material: 'pla' }, motors, battery])!;
    expect(metric(thin, 'Weakest')).toBe('Cross bar, safety factor 1.3');
  });

  it('checks the arms of the quadcopter demo', () => {
    const demo = normalizeScene(DRONE_DESIGN_DEMO) as DesignScene;
    const r = runDesignEngines(demo, solveDesign(demo)).find((x) => x.id === 'structure')!;
    // Each motor gives 1.4 kg: 13.73 N, standing 100 mm from the arm's inner end: 1373 N·mm. The arm is
    // 16 × 4 mm carbon: 16 × 4² ÷ 6 = 42.7 mm³, so 32.2 MPa against 500: 15.5.
    expect(metric(r, 'Weakest')).toBe('Arm, safety factor 16');
    expect(reportLevel(r)).toBe('ok');
  });
});

describe('structure: a wing', () => {
  // 1000 mm tip to tip, 200 mm chord, 12% thick (24 mm), a symmetric section. Each panel is 500 × 200 mm.
  const wing = (massG: number, material: string | null = 'foam') => ({ id: 'wing', name: 'Wing', kind: 'wing', span: 1000, rootChord: 200, thickness: 0.12, camber: 0, ...(material ? { material } : {}), specs: { massG } });
  // A carbon tube, 8 mm across with a 1 mm wall, lying along the span inside the wing.
  const spar = (length: number, extra: Record<string, unknown> = {}) => ({ id: 'spar', name: 'Spar', kind: 'tube', radius: 4, innerRadius: 3, height: length, rotation: [0, 90, 0], parent: 'wing', position: [0, -30, 0], material: 'carbon_fiber', specs: { massG: 1 }, ...extra });

  it('measures the root section from the drawn airfoil', () => {
    // Summing the four-digit section's thickness formula gives a bending stiffness of 0.0392 × chord × thickness³,
    // with the far edge half a thickness from the middle: 0.0392 × 200 × 24³ ÷ 12 = 9032 mm³.
    const z = wingRootModulus(wing(500) as unknown as DesignPart);
    expect(z / 9032).toBeGreaterThan(0.99);
    expect(z / 9032).toBeLessThan(1.001);
    // Twice as thick is four times as strong; a part that is one fifth solid is one fifth as strong.
    expect(wingRootModulus({ ...wing(500), thickness: 0.24 } as unknown as DesignPart) / z).toBeCloseTo(4, 1);
    expect(wingRootModulus({ ...wing(500), fill: 0.2 } as unknown as DesignPart) / z).toBeCloseTo(0.2, 6);
  });

  it('bends each panel by its share of four times the weight', () => {
    const r = structure([wing(500)])!;
    // 4 × 0.5 kg × 9.81 = 19.62 N, half on each panel: 9.81 N acting 250 mm out = 2452 N·mm.
    // 2452 ÷ 8973 mm³ (the drawn section) = 0.273 MPa. Foam takes 0.5: 1.83.
    expect(metric(r, 'Load on the wing')).toBe('4 × its weight (19.6 N)');
    expect(metric(r, 'Weakest')).toBe('Wing, safety factor 1.8');
    expect(r.checks[0]).toEqual({ level: 'ok', text: 'Wing has a safety factor of 1.8 against a pull-up at 4 times its weight.', parts: ['wing'] });
    // At 1 kg the stress doubles to 0.547 MPa: 0.91.
    const heavy = structure([wing(1000)])!;
    expect(reportLevel(heavy)).toBe('fail');
    expect(heavy.checks[0].text).toBe('Wing would break: a pull-up at 4 times its weight puts about 0.55 MPa on its root, and foam takes about 0.5 MPa (safety factor 0.9). Add a spar along the span, make the root thicker, or use a stronger material.');
  });

  it('lets a spar along the span carry the wing', () => {
    // 1 kg in all. Root bending 19.62 N × 250 mm = 4905 N·mm. The tube: π × (4⁴ − 3⁴) ÷ (4 × 4) = 34.36 mm³,
    // so 142.8 MPa against 500: 3.50. The spar ends 300 mm out; past it 200 mm of panel loads the foam alone:
    // 0.03924 N per mm of span × 200² ÷ 2 = 785 N·mm ÷ 8973 = 0.087 MPa against 0.5: 5.7. The spar governs.
    const r = structure([wing(999), spar(600)])!;
    expect(metric(r, 'Weakest')).toBe('Wing, safety factor 3.5');
    expect(r.checks[0].text).toBe('Wing has a safety factor of 3.5 against a pull-up at 4 times its weight, carried by Spar.');
  });

  it('checks the wing alone past the end of a short spar', () => {
    // The spar ends 100 mm out: 0.03924 × 400² ÷ 2 = 3139 N·mm on the foam: 0.35 MPa against 0.5: 1.43.
    const r = structure([wing(999), spar(200)])!;
    expect(reportLevel(r)).toBe('warn');
    expect(r.checks[0].text).toBe('Wing is close to its limit: a pull-up at 4 times its weight puts about 0.35 MPa on its own section past the end of Spar, and foam takes about 0.5 MPa (safety factor 1.4; aim for 1.5 or more). Run the spar further out toward the tip.');
  });

  it('does not take a bar outside the wing, or one lying across it, for a spar', () => {
    expect(reportLevel(structure([wing(999), spar(600, { position: [0, 400, 0] })])!)).toBe('fail');
    expect(reportLevel(structure([wing(999), spar(600, { rotation: [90, 0, 0], position: [0, 0, 0] })])!)).toBe('fail');
  });

  it('checks the wing, not the tail', () => {
    // A thin foam tailplane behind the wing: it carries little of the weight, and how much is not known here.
    const tail = { id: 'tail', name: 'Tailplane', kind: 'wing', span: 400, rootChord: 100, thickness: 0.06, camber: 0, material: 'foam', position: [0, 600, 0], specs: { massG: 20 } };
    const r = structure([wing(480), tail])!;
    expect(r.checks.map((c) => c.parts)).toEqual([['wing']]);
    expect(metric(r, 'Parts checked')).toBe('1');
    expect(r.assumptions.join(' ')).toMatch(/Not checked: tails, foreplanes and control surfaces/);
  });

  it('does not bend an elevon as if it were held at one end, but does check a tip panel', () => {
    // A thin foam elevon fixed along the trailing edge, inside the wing's span: the wing holds it along its length.
    const elevon = { id: 'elevon', name: 'Elevon', kind: 'wing', side: 'right', span: 300, rootChord: 40, thickness: 0.1, camber: 0, material: 'foam', parent: 'wing', position: [150, 120, 0], repeat: { type: 'mirror', axis: 'x' }, specs: { massG: 5 } };
    expect(structure([wing(490), elevon])!.checks.map((c) => c.parts)).toEqual([['wing']]);
    // The same piece fixed to the tip reaches 300 mm past it: it is a panel of the wing, held at its root.
    const tip = { ...elevon, id: 'tip', name: 'Tip panel', position: [500, 0, 0] };
    expect(structure([wing(490), tip])!.checks.map((c) => c.parts)).toEqual([['tip'], ['wing']]);
  });

  it('says so when a material has no strength figure, and makes nothing up', () => {
    const r = structure([wing(500, null)])!;
    expect(r.checks).toEqual([{ level: 'note', text: 'Wing is not checked: there is no strength figure for a part with no material.', parts: ['wing'] }]);
    expect(metric(r, 'Parts checked')).toBe('0');
    expect(metric(r, 'Weakest')).toBeUndefined();
    expect(r.headline).toBe('Nothing here could be checked: the parts that carry the loads have no material.');
    // A spar of a known material is still checked when the wing around it is not.
    expect(metric(structure([wing(999, null), spar(600)]), 'Weakest')).toBe('Wing, safety factor 3.5');
  });

  it('states what it took as given, and that the strengths are typical', () => {
    const text = structure([wing(500)])!.assumptions.join(' ');
    for (const word of [/4 times the craft's weight/, /held at its root/, /one spar along its span/, /typical for each material/, /not a guarantee/, /Not checked: tails, foreplanes and control surfaces, twisting, flutter/]) expect(text).toMatch(word);
    expect(MATERIAL_STRENGTH).toMatchObject({ aluminum: 240, carbon_fiber: 500, pla: 45, foam: 0.5 });
    // Nothing structural is claimed for materials that are not: they have no figure at all.
    for (const soft of ['rubber', 'silicone', 'fabric', 'battery', 'generic'] as const) expect(MATERIAL_STRENGTH[soft]).toBeUndefined();
  });
});

describe('structure: where it sits among the engines', () => {
  it('follows aerodynamics, and stays out of designs with no wing and no motor arm', () => {
    expect(designEngines().map((e) => e.id)).toEqual(['mechanics', 'power', 'flight', 'aero', 'structure', 'buoyancy', 'heat']);
    expect(structure([{ id: 'seat', name: 'Seat', kind: 'cylinder', radius: 160, height: 30, material: 'plywood' }])).toBeUndefined();
  });
});
