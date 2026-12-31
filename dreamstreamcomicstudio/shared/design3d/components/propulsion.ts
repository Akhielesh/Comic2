// What makes things move: brushless and drive motors, propellers and ducted fans. Figures nobody gives are worked out
// from size by the ordinary rules of thumb for hobby and light industrial parts, and marked as estimates by the engines.

import type { DesignWingStation, Vec3 } from '../spec.js';
import { ALONG, B, C, K, N, TONE, defineComponent } from './kit.js';

const RAD = Math.PI / 180;

export const motor = defineComponent({
  use: 'motor',
  also: ['brushless_motor', 'outrunner', 'bldc'],
  label: 'Brushless motor',
  about: 'an outrunner standing on its mounting face, shaft up +Z: windings, magnets, slotted bell. Port: shaft (for a propeller), base.',
  params: {
    diameter: N(28, 6, 400, 'over the bell'),
    height: N(0, 0, 400, 'without the shaft; 0 picks one'),
    thrust: N(0, 0, 200000, 'most thrust with its propeller, in grams'),
    power: N(0, 0, 60000, 'most electrical power, W'),
    voltage: N(0, 0, 900, ''),
    mass: N(0, 0, 60000, 'g'),
    color: K(TONE.ink, 'the bell'),
    accent: K(TONE.red, 'a ring on the bell')
  },
  build: ({ n, s }, k) => {
    const r = n.diameter / 2;
    const H = n.height || n.diameter * 0.72;
    const mass = n.mass || Math.PI * r * r * H * 0.0036;
    // About 4 g of thrust a watt at full throttle, or 5 W for each gram of motor, are normal burst figures.
    const power = n.power || (n.thrust ? n.thrust / (3.6 + n.diameter * 0.03) : mass * 5);
    k.add('base', 'mounting base', { kind: 'extrude', profile: [0, 90, 180, 270].flatMap((a) => [[-14, 0.98], [14, 0.98], [31, 0.5], [59, 0.5]].map(([d, f]) => [r * f * Math.cos((a + d) * RAD), r * f * Math.sin((a + d) * RAD)] as [number, number])), smooth: true, height: H * 0.1, position: [0, 0, H * 0.05], material: 'aluminum', color: s.color, specs: { massG: mass * 0.08 } });
    k.bolts('screws', 'mounting screws', { circle: r * 1.6, count: 4, size: Math.max(0.8, r * 0.1), at: [0, 0, H * 0.1] });
    k.add('stator', 'windings', { kind: 'cylinder', radius: r * 0.38, height: H * 0.62, position: [0, 0, H * 0.38], material: 'steel', specs: { massG: mass * 0.1 } });
    k.add('coils', 'copper coils', { kind: 'capsule', radius: r * 0.13, height: H * 0.52, position: [r * 0.5, 0, H * 0.38], material: 'copper', color: TONE.copper, repeat: { type: 'radial', count: 12 }, specs: { massG: mass * 0.025 } });
    k.add('magnets', 'magnets', { kind: 'box', size: [r * 0.09, r * 0.3, H * 0.44], position: [r * 0.82, 0, H * 0.42], material: 'magnet', repeat: { type: 'radial', count: 14 }, specs: { massG: mass * 0.012 } });
    k.add('bell', 'bell', { kind: 'lathe', profile: [[r * 0.88, H * 0.22], [r, H * 0.22], [r, H * 0.82], [r * 0.93, H * 0.92], [r * 0.9, H * 0.84], [r * 0.88, H * 0.78]], material: 'steel', color: s.color, specs: { massG: mass * 0.24 }, note: 'The outer shell; it carries the magnets and turns with the shaft.' });
    k.add('ring', 'colour ring', { kind: 'torus', radius: r * 0.995, tubeRadius: r * 0.03, position: [0, 0, H * 0.7], material: 'aluminum', color: s.accent, specs: { massG: mass * 0.005 } });
    k.add('arms', 'bell spokes', { kind: 'pipe', path: [[r * 0.2, 0, H * 0.95], [r * 0.6, r * 0.12, H * 0.94], [r * 0.93, r * 0.3, H * 0.87]], smooth: true, section: [r * 0.2, H * 0.09], power: 3, material: 'aluminum', color: s.color, repeat: { type: 'radial', count: 6 }, specs: { massG: mass * 0.01 } });
    k.add('cap', 'hub', { kind: 'lathe', profile: [[0, H * 0.86], [r * 0.3, H * 0.86], [r * 0.3, H * 0.96], [r * 0.24, H], [0, H]], material: 'aluminum', color: s.color, specs: { massG: mass * 0.05 } });
    const shaft = Math.max(1, r * 0.11);
    k.add('shaft', 'shaft', {
      kind: 'cylinder',
      radius: shaft,
      height: H * 0.95,
      position: [0, 0, H * 0.9],
      material: 'steel',
      specs: { massG: mass * 0.045, powerW: power, heatW: power * 0.16, duty: 0.3, maxTempC: 120, cooling: 'air', ...(n.voltage ? { voltage: n.voltage } : {}), ...(n.thrust ? { thrustG: n.thrust } : {}) },
      note: 'Turns the propeller. The motor\'s electrical figures are kept here.'
    });
    k.add('leads', 'motor leads', { kind: 'pipe', radius: Math.max(0.6, r * 0.075), smooth: true, path: [[r * 0.5, -r * 0.12, H * 0.14], [r * 1.05, -r * 0.14, H * 0.1], [r * 1.5, -r * 0.1, H * 0.07]], material: 'silicone', color: TONE.ink, repeat: { type: 'linear', count: 3, step: [0, r * 0.17, 0] } });
    k.port('shaft', [0, 0, H], [0, 0, 1]);
    k.port('base', [0, 0, 0], [0, 0, -1]);
  }
});

/** A blade from hub to tip: chord fullest at a third, twist from the pitch, thinning outward. */
const bladeStations = (radius: number, inner: number, chord: number, pitch: number, raked: number): DesignWingStation[] =>
  [0, 0.12, 0.3, 0.55, 0.8, 0.94, 1].map((at) => {
    const r = inner + (radius - inner) * at;
    const angle = Math.atan2(pitch, 2 * Math.PI * r) / RAD;
    const width = chord * (at < 0.12 ? 0.62 : at < 0.4 ? 1 : at < 0.7 ? 0.9 : at < 0.9 ? 0.66 : at < 0.99 ? 0.42 : 0.16);
    return { at, chord: width, back: (chord * 0.62 - width) * 0.4 + raked * chord * at * at, twist: Math.min(58, angle), thickness: at < 0.1 ? 0.24 : at < 0.4 ? 0.13 : 0.085 };
  });

export const propeller = defineComponent({
  use: 'propeller',
  also: ['prop', 'rotor', 'fan_blades'],
  label: 'Propeller',
  about: 'twisted airfoil blades on a hub, turning about +Z; mounts on a motor\'s "shaft" port. pitch is how far it would screw forward in one turn.',
  params: { diameter: N(127, 10, 12000, ''), pitch: N(0, 0, 12000, '0 picks one'), blades: N(3, 2, 9, ''), chord: N(0, 0, 900, 'widest blade width; 0 picks one'), rake: N(0.25, 0, 2, 'how far the tips sweep back: 1.2 is a scimitar'), spin: C(['ccw', 'cw'], ''), spinner: B(false, 'a pointed nose cone'), guard: B(false, 'a ring round the tips'), color: K('#33383f', ''), accent: K('', 'coloured tips') },
  build: ({ n, s, b }, k) => {
    const R = n.diameter / 2;
    const hub = Math.max(R * 0.09, 2.5);
    const chord = n.chord || R * (n.blades > 3 ? 0.19 : 0.23);
    const pitch = n.pitch || n.diameter * 0.75;
    const tall = Math.max(hub * 0.9, chord * 0.42);
    const count = Math.round(n.blades);
    const stations = bladeStations(R, hub * 0.7, chord, pitch, n.rake);
    const cw = s.spin === 'cw';
    // A blade is a wing: its leading edge is at -Y. Turning anticlockwise seen from above, the blade on +X moves to +Y,
    // so that blade is drawn as the left panel turned round.
    k.add('blades', 'blades', {
      kind: 'wing',
      span: R - hub * 0.7,
      rootChord: stations[0].chord,
      side: cw ? 'right' : 'left',
      stations,
      camber: 0.045,
      position: cw ? [hub * 0.7, 0, tall * 0.5] : [hub * 0.7, 0, tall * 0.5],
      ...(cw ? {} : { rotation: [0, 0, 180] as Vec3 }),
      material: 'carbon_fiber',
      color: s.color,
      fill: 0.75,
      repeat: { type: 'radial', count, about: [0, 0, 0] },
      note: 'Each blade is twisted so that every part of it meets the air at the same small angle.'
    });
    k.add('hub', 'hub', { kind: 'cylinder', radius: hub, height: tall, position: [0, 0, tall / 2], material: 'carbon_fiber', color: s.color });
    if (b.spinner) k.add('spinner', 'spinner', { kind: 'lathe', smooth: false, profile: [[0, tall * 0.7], [hub * 1.5, tall * 0.7], [hub * 1.45, tall * 1.1], [hub * 1.15, tall * 1.1 + hub * 1.1], [hub * 0.6, tall * 1.1 + hub * 2], [0, tall * 1.1 + hub * 2.4]], material: 'aluminum', color: s.accent || TONE.silver });
    else k.add('nut', 'prop nut', { kind: 'cylinder', radius: hub * 0.55, height: hub * 0.7, sides: 6, position: [0, 0, tall + hub * 0.35], material: 'aluminum', color: s.accent || TONE.red });
    if (b.guard) {
      const gap = R * 1.05;
      k.add('guard', 'guard ring', { kind: 'lathe', profile: [[gap, -tall * 0.2], [gap + R * 0.05, -tall * 0.1], [gap + R * 0.05, tall * 1.1], [gap, tall * 1.3]], material: 'carbon_fiber', color: TONE.ink });
      k.bar('guard-arm', 'guard arm', [hub * 0.8, 0, -tall * 0.3], [gap + R * 0.03, 0, -tall * 0.05], Math.max(0.8, R * 0.02), { material: 'carbon_fiber', repeat: { type: 'radial', count: 3 } });
    }
    k.port('hub', [0, 0, 0], [0, 0, -1]);
    k.sweep({ at: [0, 0, tall / 2], radius: R, half: tall / 2, what: 'the propeller' });
  }
});

export const ductedFan = defineComponent({
  use: 'ducted_fan',
  also: ['edf', 'fan_jet', 'jet', 'turbine', 'thruster'],
  label: 'Ducted fan',
  about: 'an electric jet: lipped intake at +Z, rotor and stator inside, nozzle at -Z (the origin is its middle). Point +Z the way the craft goes.',
  params: { diameter: N(80, 15, 3000, 'outside'), length: N(0, 0, 6000, '0 picks one'), blades: N(11, 3, 24, ''), thrust: N(0, 0, 900000, 'g; 0 estimates it from size'), voltage: N(22.2, 1, 900, ''), nozzle: C(['round', 'petal'], 'petal is a jet-style iris'), color: K(TONE.graphite, ''), glow: K('#6fd6ff', 'light in the nozzle; "#000000" for none') },
  build: ({ n, s }, k) => {
    const R = n.diameter / 2;
    const L = n.length || n.diameter * 1.35;
    const bore = R * 0.9;
    const top = L / 2;
    // A 70 mm fan gives about 2 kg, and thrust goes with the area swept.
    const thrust = n.thrust || 2000 * (n.diameter / 78) ** 2;
    const power = thrust * 0.95;
    const mass = 210 * (n.diameter / 78) ** 2.4;
    k.add('duct', 'duct', { kind: 'lathe', profile: [[bore, top * 0.72], [R * 0.95, top * 0.95], [R * 1.02, top], [R * 1.07, top * 0.92], [R, top * 0.62], [R, -top * 0.3], [R * 0.84, -top], [R * 0.78, -top], [bore, -top * 0.3]], material: 'carbon_fiber', color: s.color, specs: { massG: mass * 0.4 }, note: 'Keeps the air from spilling round the blade tips, so a small fan pushes hard.' });
    k.add('rotor', 'fan blades', { kind: 'wing', span: bore * 0.66, rootChord: R * 0.42, side: 'left', stations: [{ at: 0, chord: R * 0.36, twist: 52, thickness: 0.12 }, { at: 0.5, chord: R * 0.44, back: -R * 0.02, twist: 40, thickness: 0.09 }, { at: 1, chord: R * 0.46, back: R * 0.02, twist: 31, thickness: 0.07 }], position: [bore * 0.31, 0, top * 0.5], rotation: [0, 0, 180], material: 'aluminum', color: TONE.silver, repeat: { type: 'radial', count: Math.round(n.blades), about: [0, 0, 0] }, specs: { massG: (mass * 0.12) / Math.round(n.blades) } });
    k.add('spinner', 'spinner', { kind: 'lathe', profile: [[0, top * 0.36], [bore * 0.34, top * 0.36], [bore * 0.34, top * 0.58], [bore * 0.26, top * 0.8], [bore * 0.12, top * 0.96], [0, top]], material: 'aluminum', color: TONE.silver, specs: { massG: mass * 0.06 } });
    k.add('stator', 'stator vanes', { kind: 'pipe', path: [[bore * 0.28, 0, top * 0.18], [bore * 0.99, 0, top * 0.18]], section: [R * 0.05, L * 0.2], power: 2.4, material: 'carbon_fiber', color: s.color, repeat: { type: 'radial', count: 5 }, specs: { massG: mass * 0.01 } });
    k.add('core', 'motor and tail cone', { kind: 'lathe', profile: [[0, top * 0.36], [bore * 0.33, top * 0.36], [bore * 0.33, -top * 0.2], [bore * 0.2, -top * 0.72], [0, -top * 0.95]], material: 'aluminum', color: TONE.gunmetal, specs: { massG: mass * 0.36, powerW: power, voltage: n.voltage, heatW: power * 0.15, duty: 0.35, maxTempC: 120, cooling: 'air', thrustG: thrust } });
    if (s.nozzle === 'petal') k.add('petals', 'nozzle petals', { kind: 'pipe', path: [[0, R * 0.86, -top * 0.82], [0, R * 0.8, -top * 1.08], [0, R * 0.66, -top * 1.3]], section: [R * 0.4, R * 0.05], power: 5, scale: [1.05, 0.98, 0.82], material: 'titanium', color: '#6b6460', repeat: { type: 'radial', count: 12 } });
    if (s.glow !== '#000000') k.add('light', 'nozzle light', { kind: 'torus', radius: R * 0.62, tubeRadius: R * 0.035, position: [0, 0, -top * 0.9], material: 'acrylic', color: s.glow, glow: 1, specs: { massG: 2 } });
    if (s.glow !== '#000000') k.add('light-arms', 'light holder', { kind: 'pipe', path: [[R * 0.6, 0, -top * 0.9], [R * 0.86, 0, -top * 0.84]], radius: R * 0.02, material: 'steel', repeat: { type: 'radial', count: 3 } });
    k.port('intake', [0, 0, top], [0, 0, 1]);
    k.port('nozzle', [0, 0, -top], [0, 0, -1]);
    k.sweep({ at: [0, 0, top * 0.5], radius: bore, half: R * 0.15, what: 'the fan' });
  }
});

export const driveMotor = defineComponent({
  use: 'drive_motor',
  also: ['electric_motor', 'traction_motor', 'mid_drive', 'gearmotor'],
  label: 'Drive motor',
  about: 'a finned electric motor lying along X, centred on its shaft: end bells, bolts, terminal box, phase cables. Ports: shaft (out along +X), left.',
  params: { diameter: N(220, 15, 1500, ''), length: N(210, 10, 2000, ''), fins: N(18, 0, 40, ''), power: N(12000, 1, 900000, 'peak W'), voltage: N(72, 1, 900, ''), mass: N(0, 0, 900000, 'g'), box: B(true, 'terminal box and cables'), color: K(TONE.gunmetal, ''), accent: K(TONE.silver, 'end bells') },
  build: ({ n, s, b }, k) => {
    const r = n.diameter / 2;
    const L = n.length;
    const mass = n.mass || Math.PI * r * r * L * 0.0030;
    const fins = Math.round(n.fins);
    const core = fins ? r * 0.86 : r;
    k.add('case', 'motor case', { kind: 'cylinder', radius: core, height: L * 0.72, rotation: ALONG.x, material: 'aluminum', color: s.color, specs: { massG: mass * 0.72, powerW: n.power, voltage: n.voltage, duty: 0.2, heatW: n.power * 0.08, maxTempC: 140, cooling: 'air' }, note: 'Turns battery power into drive, with full pull from standstill.' });
    if (fins) k.add('fins', 'cooling fins', { kind: 'box', size: [L * 0.66, r * 0.05, r * 0.2], round: r * 0.012, position: [0, 0, r * 0.9], material: 'aluminum', color: s.color, repeat: { type: 'radial', count: fins, axis: 'x', about: [0, 0, 0] } });
    for (const side of [1, -1] as const) {
      const tag = side > 0 ? 'right' : 'left';
      k.add(`bell-${tag}`, 'end bell', { kind: 'lathe', profile: [[r * 0.2, side * L * 0.36], [r * 0.98, side * L * 0.36], [r * 0.98, side * L * 0.42], [r * 0.86, side * L * 0.47], [r * 0.42, side * L * 0.48], [r * 0.38, side * L * 0.5], [r * 0.2, side * L * 0.5]], rotation: ALONG.x, material: 'aluminum', color: s.accent, specs: { massG: mass * 0.12 } });
      k.bolts(`bolts-${tag}`, 'end bolts', { circle: r * 1.72, count: 8, size: Math.max(1.2, r * 0.045), at: [side * L * 0.425, 0, 0], axis: 'x', out: side });
    }
    k.bar('shaft', 'shaft', [-L * 0.2, 0, 0], [L * 0.6, 0, 0], r * 0.16, { material: 'steel', specs: { massG: mass * 0.04 } });
    if (b.box) {
      k.add('box', 'terminal box', { kind: 'box', size: [L * 0.42, r * 0.72, r * 0.42], round: r * 0.06, position: [0, -r * 0.2, r * 1.06], material: 'aluminum', color: s.accent });
      k.add('cables', 'phase cables', { kind: 'pipe', radius: r * 0.075, smooth: true, path: [[-L * 0.12, -r * 0.5, r * 1.06], [-L * 0.12, -r * 0.9, r * 1.12], [-L * 0.12, -r * 1.15, r * 1.4]], material: 'silicone', color: '#e0701c', repeat: { type: 'linear', count: 3, step: [L * 0.12, 0, 0] } });
    }
    k.port('shaft', [L * 0.6, 0, 0], [1, 0, 0]);
    k.port('left', [-L * 0.5, 0, 0], [-1, 0, 0]);
    k.port('top', [0, 0, r], [0, 0, 1]);
  }
});

export const PROPULSION = [motor, propeller, ductedFan, driveMotor];
