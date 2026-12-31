import { describe, expect, it } from 'vitest';
import { normalizeScene, runDesignEngines, solveDesign, type DesignScene, type EngineReport } from '../index';

// The hover report counts only thrust that points up: a motor pushes along its own axis (its Z until it is turned).

const run = (parts: unknown[], environment?: unknown): EngineReport[] => {
  const s = normalizeScene({ title: 'Test', parts, environment }) as DesignScene;
  return runDesignEngines(s, solveDesign(s));
};
const flight = (parts: unknown[]): EngineReport | undefined => run(parts).find((r) => r.id === 'flight');
const metric = (r: EngineReport | undefined, label: string) => r?.metrics.find((m) => m.label === label)?.value;

const body = (massG: number) => ({ id: 'body', name: 'Body', kind: 'box', size: [200, 300, 60], specs: { massG } });
const fan = (extra: Record<string, unknown>) => ({ id: 'fan', name: 'Lift fan', kind: 'cylinder', radius: 40, height: 20, attach: { to: 'body', face: 'top' }, ...extra });

describe('flight: which way the thrust points', () => {
  it('says nothing about a craft whose thrust all points along the ground', () => {
    // A boat's motor, turned to push along Y: it cannot hold the boat up and is not asked to.
    const thruster = { id: 'thruster', name: 'Thruster', kind: 'cylinder', radius: 20, height: 60, rotation: [90, 0, 0], attach: { to: 'body', face: 'back' }, specs: { massG: 50, thrustG: 400 } };
    const ids = run([{ ...body(950), specs: { massG: 950, sealed: true } }, thruster], { fluid: 'fresh_water' }).map((r) => r.id);
    expect(ids).toContain('buoyancy');
    expect(ids).not.toContain('flight');
  });

  it('counts the fan that points up and leaves out the one that pushes along', () => {
    const lift = fan({ specs: { massG: 50, thrustG: 1000, powerW: 200 } });
    const push = { id: 'push', name: 'Push fan', kind: 'cylinder', radius: 30, height: 20, rotation: [90, 0, 0], attach: { to: 'body', face: 'back' }, specs: { massG: 50, thrustG: 400, powerW: 300 } };
    const battery = { id: 'battery', name: 'Battery', kind: 'box', size: [40, 80, 20], attach: { to: 'body', face: 'bottom' }, specs: { massG: 100, voltage: 11.1, capacityMah: 1000 } };
    const r = flight([body(300), lift, push, battery])!;
    // 500 g in all, held up by the lift fan alone: 1000 ÷ 500 = 2.
    expect(metric(r, 'Thrust')).toBe('1 kg');
    expect(metric(r, 'Thrust to weight')).toBe('2 to 1');
    // Hover power is the lift fan's: 200 W × (1 ÷ 2) to the power 1.5 × 1.35 = 95.5 W. The push fan is off.
    expect(metric(r, 'Hover power')).toBe('95.5 W');
    expect(r.assumptions.join(' ')).toMatch(/Only thrust that points up holds it up/);
  });

  it('counts a leaning motor by the share of its thrust that points up', () => {
    // Leaning 30°: 1000 g × cos 30° = 866 g. Leaning 70° it is left out, and there is nothing to report.
    expect(metric(flight([body(450), fan({ rotation: [30, 0, 0], specs: { massG: 50, thrustG: 1000 } })]), 'Thrust')).toBe('866 g');
    expect(flight([body(450), fan({ rotation: [70, 0, 0], specs: { massG: 50, thrustG: 1000 } })])).toBeUndefined();
  });

  it('takes a thruster with no axis to read as pointing up', () => {
    const block = { id: 'jet', name: 'Lift jet', kind: 'box', size: [40, 40, 40], rotation: [90, 0, 0], attach: { to: 'body', face: 'top' }, specs: { massG: 50, thrustG: 1000 } };
    expect(metric(flight([body(450), block]), 'Thrust')).toBe('1 kg');
  });
});
